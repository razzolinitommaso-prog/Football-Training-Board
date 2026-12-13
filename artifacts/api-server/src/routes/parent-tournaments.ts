import { availabilityDeadline, ensureAvailabilityWorkflow, requestAvailabilityUnlock } from "../lib/availability-workflow";
import { Router } from "express";
import { db, pool } from "@workspace/db";
import { ensureParentTournamentAvailability, parentTournamentCatalog, syncTournamentReplies, tournamentReplyLock } from "../lib/parent-tournament-availability";

export function parentTournamentDeadline(firstDate: string) {
  return availabilityDeadline(new Date(firstDate), 7);
}
const labels: Record<string,string> = {illness:"malattia",catechism:"catechismo",family:"motivi familiari",other:"altro"};
const present = ({matches: _matches, ...group}: any, availabilityUnlock:string|null = null) => ({...group, parentAvailability: group.parentAvailability ? {...group.parentAvailability, reasonLabel: labels[group.parentAvailability.reason] ?? null} : null,
  parentAvailabilityDeadline: parentTournamentDeadline(group.firstDate).toISOString(), availabilityUnlock, parentAvailabilityLocked: new Date() > parentTournamentDeadline(group.firstDate) && availabilityUnlock !== "approved"});
const router = Router();
router.use("/parent/tournaments", (req,res,next) => {
  if(req.session.role!=="parent" || !req.session.clubId || !req.session.parentPlayerId){res.status(403).json({error:"Accesso genitore e figlio collegato richiesti"});return;}
  next();
});
router.get("/parent/tournaments", async(req,res) => {
  await ensureParentTournamentAvailability();
  await ensureAvailabilityWorkflow();
  const clubId = req.session.clubId!, playerId = Number(req.session.parentPlayerId);
  const groups = await parentTournamentCatalog(pool,clubId,playerId);
  const { rows } = await pool.query("SELECT DISTINCT ON (event_key) event_key,state FROM availability_requests WHERE club_id=$1 AND subject_id=$2 AND kind='tournament' ORDER BY event_key,id DESC",[clubId,playerId]);
  const states = new Map(rows.map(row=>[row.event_key,row.state]));
  res.json(groups.map(group=>present(group,states.get(group.key) ?? null)));
});
router.patch("/parent/tournaments", async(req,res) => {
  const {key}=req.body ?? {};
  const requestingUnlock = req.body?.action === "unlock";
  const unlockReason = String(req.body?.unlockReason ?? "").trim();
  const mode=req.body?.mode??'all';
  const status=mode==='dates'?'available':req.body?.status;
  const reason=String(req.body?.reason??"").trim(),notes=String(req.body?.notes??"").trim();
  if(typeof key!=="string"||key.length>1000||!['all','dates'].includes(mode)||(!requestingUnlock&&!["available","unavailable"].includes(status))){res.status(400).json({error:"Scegli tutto il torneo oppure le date di disponibilità"});return;}
  if(mode==='dates'&&(!Array.isArray(req.body.dates)||!req.body.dates.length||req.body.dates.length>366||req.body.dates.some((d:unknown)=>typeof d!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d)))){res.status(400).json({error:"Seleziona almeno una data valida del torneo"});return;}
  if(status==="unavailable"&&(!Object.hasOwn(labels,reason)||(reason==="other"&&!notes))){res.status(400).json({error:"Indica il motivo dell’indisponibilità"});return;}
  if(notes.length>2000){res.status(400).json({error:"Le note non possono superare 2.000 caratteri"});return;}
  const clubId=req.session.clubId!,playerId=Number(req.session.parentPlayerId);
  await ensureParentTournamentAvailability();
  await ensureAvailabilityWorkflow();
  const client=await pool.connect();
  try{
    await client.query("BEGIN");
    const {rows:[player]}=await client.query("SELECT team_id FROM players WHERE id=$1 AND club_id=$2",[playerId,clubId]);
    if(!player?.team_id){await client.query("ROLLBACK");res.status(403).json({error:"Squadra del figlio non disponibile"});return;}
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))",[tournamentReplyLock(clubId,player.team_id)]);
    const group=(await parentTournamentCatalog(client,clubId,playerId)).find(g=>g.key===key);
    if(!group){await client.query("ROLLBACK");res.status(404).json({error:"Torneo non collegato alla squadra del figlio"});return;}
    const late = new Date() > parentTournamentDeadline(group.firstDate);
    const lastDay = group.dates.at(-1) ?? group.lastDate.slice(0,10);
    if (new Date() > availabilityDeadline(new Date(lastDay+"T12:00:00+01:00"),0)) {
      await client.query("ROLLBACK"); res.status(409).json({error:"Il torneo è terminato."}); return;
    }
    if (requestingUnlock) {
      await client.query("ROLLBACK");
      if (!late || !unlockReason || unlockReason.length>1000) {
        res.status(400).json({error:"Indica un motivo valido dopo la scadenza."}); return;
      }
      const request = await db.transaction(tx=>requestAvailabilityUnlock(tx,{clubId,teamId:group.teamId,kind:"tournament",key,
        subjectId:playerId,startsAt:new Date(group.firstDate),title:group.name,reason:unlockReason}));
      res.json(present(group,request?.state)); return;
    }
    const dates:string[]=mode==='dates'?[...new Set<string>(req.body.dates)].sort():[];
    if(dates.some(day=>!group.dates.includes(day))){await client.query("ROLLBACK");res.status(400).json({error:"Puoi selezionare soltanto le date previste per questo torneo"});return;}
    const hasUnavailableDays=status==='unavailable'||(mode==='dates'&&dates.length<group.dates.length);
    if(hasUnavailableDays&&(!Object.hasOwn(labels,reason)||(reason==='other'&&!notes))){await client.query("ROLLBACK");res.status(400).json({error:"Indica il motivo per le giornate non disponibili"});return;}
    if (late) {
      const unlocked = await client.query("UPDATE availability_requests SET state='used' WHERE club_id=$1 AND kind='tournament' AND event_key=$2 AND subject_id=$3 AND state='approved' RETURNING id",[clubId,key,playerId]);
      if (!unlocked.rowCount) { await client.query("ROLLBACK");res.status(409).json({error:"Chiedi lo sblocco al DS o al DT per modificare la risposta."});return; }
    }
    await client.query(`INSERT INTO parent_tournament_availability(club_id,team_id,player_id,tournament_id,tournament_key,status,reason,notes,response_mode,available_dates)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb) ON CONFLICT(club_id,team_id,player_id,tournament_key)
      DO UPDATE SET status=excluded.status,reason=excluded.reason,notes=excluded.notes,response_mode=excluded.response_mode,available_dates=excluded.available_dates,updated_at=now()`,
      [clubId,group.teamId,playerId,group.tournamentId,key,status,hasUnavailableDays?reason:null,hasUnavailableDays?notes||null:null,mode,JSON.stringify(dates)]);
    await syncTournamentReplies(client,clubId,group.teamId,key);
    const updated=(await parentTournamentCatalog(client,clubId,playerId)).find(g=>g.key===key);
    await client.query("COMMIT");res.json(present(updated));
  }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
});
export default router;
