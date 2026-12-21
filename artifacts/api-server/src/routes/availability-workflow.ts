import { memberEvents } from "../lib/member-availability-events";
import { ensureFamilyEventStorage } from "../lib/family-event-storage";
import { ensureTrainingCalendarOverridesTable } from "../lib/training-calendar-storage";
import { Router } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import { resolveAllowedClubSections } from "../lib/club-scope";
import { ensureParentTournamentAvailability } from "../lib/parent-tournament-availability";
import { availabilityCoverManagers, coverManagersForEvent, memberAvailabilityDeadline, availabilityManagers, consumeAvailabilityUnlock, ensureAvailabilityWorkflow, notifyAvailabilityMembers, requestAvailabilityUnlock } from "../lib/availability-workflow";

const router = Router();
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
class AvailabilityError extends Error { constructor(public status:number, message:string) { super(message); } }

router.use("/availability-workflow", requireAuth, async (req,res,next)=>{
  if (!req.session.clubId || !req.session.userId || req.session.role==="parent") { res.sendStatus(403); return; }
  await ensureAvailabilityWorkflow();
  await ensureParentTournamentAvailability();
  await ensureTrainingCalendarOverridesTable();
  await ensureFamilyEventStorage();
  next();
});

const scopeSql = (sections:string[]|undefined) => sections === undefined ? sql`true` :
  sections.length ? sql`t.club_section IN (${sql.join(sections.map(section=>sql`${section}`),sql`,`)})` : sql`false`;

const noticeScope=(club:number,user:number,role:string)=>sql`n.club_id=${club} AND n.type='availability' AND n.target_user_ids @> to_jsonb(ARRAY[${user}::int]) AND (${role!=="secretary"} OR (n.availability_event_key LIKE 'event:%' OR n.title LIKE 'Calendario:%'))`;

router.get("/availability-workflow/event",async(req,res)=>{
  const key=typeof req.query.key==="string"&&req.query.key.length<=1000 ? req.query.key : undefined;
  const matchId=Number(req.query.matchId);
  if(!key&&(!Number.isSafeInteger(matchId)||matchId<=0)){res.sendStatus(400);return;}
  const [event]=await memberEvents(db,req.session.clubId!,req.session.userId!,key,key?undefined:matchId);
  if(req.session.role==="secretary"&&event?.kind!=="event"){res.json(null);return;}
  res.json(event?{...event,deadline:memberAvailabilityDeadline(event)}:null);
});

router.get("/availability-workflow/notices",async(req,res)=>{
  const club=req.session.clubId!, user=req.session.userId!;
  const from=sql`FROM club_notifications n LEFT JOIN availability_member_notice_reads r ON r.notification_id=n.id AND r.user_id=${user} WHERE ${noticeScope(club,user,req.session.role!)}`;
  const {rows:[count]}=await db.execute<{count:number}>(sql`SELECT count(*)::int AS count ${from} AND r.read_at IS NULL`);
  const pendingEvents=(await memberEvents(db,club,user,undefined,undefined,true)).filter(event=>(req.session.role!=="secretary"||event.kind==="event")&&event.reply_required&&!event.status&&event.starts_at>new Date());
  if(req.query.summary==="1") {res.json({unread:count.count,pending:pendingEvents.length});return;}
  const {rows}=await db.execute(sql`SELECT n.id,n.title,n.message,n.created_at,r.read_at ${from} ORDER BY (r.read_at IS NOT NULL),n.created_at DESC,n.id DESC LIMIT 100`);
  res.json({unread:count.count,notices:rows,pending:pendingEvents.length,pendingEvents});
});

router.patch("/availability-workflow/notices/:id",async(req,res)=>{
  const club=req.session.clubId!,user=req.session.userId!,id=Number(req.params.id);
  if(!Number.isSafeInteger(id)||id<=0){res.sendStatus(400);return;}
  const {rows}=await db.execute(sql`INSERT INTO availability_member_notice_reads(notification_id,user_id)
    SELECT n.id,${user} FROM club_notifications n WHERE ${noticeScope(club,user,req.session.role!)} AND n.id=${id}
    ON CONFLICT(notification_id,user_id) DO UPDATE SET read_at=availability_member_notice_reads.read_at RETURNING read_at`);
  if(!rows.length){res.sendStatus(404);return;}
  res.json(rows[0]);
});

async function coverageManagers(tx:Pick<Tx,"execute">,club:number,key:string) {
  const { rows }=await tx.execute<{user_id:number}>(sql`SELECT DISTINCT m.user_id FROM club_memberships m
    WHERE m.club_id=${club} AND m.role IN (${sql.join(coverManagersForEvent(key).map(role=>sql`${role}`),sql`,`)})
      AND NOT EXISTS(SELECT 1 FROM member_dismissals d WHERE d.club_id=m.club_id AND d.user_id=m.user_id AND d.role=m.role AND d.effective_date<=CURRENT_DATE)`);
  return rows.map(row=>row.user_id);
}

async function activeCandidates(tx:Pick<Tx,"execute">,club:number,team:number|null) {
  return (await tx.execute<{id:number;name:string;assigned:boolean}>(sql`
    SELECT u.id,concat(u.first_name,' ',u.last_name) AS name,
      EXISTS(SELECT 1 FROM team_staff_assignments a WHERE a.club_id=${club} AND a.team_id=${team} AND a.user_id=u.id AND a.role IN ('collaboratore','collaborator','secondo_allenatore')) AS assigned
    FROM users u WHERE EXISTS (SELECT 1 FROM club_memberships m WHERE m.club_id=${club} AND m.user_id=u.id
      AND m.role IN ('coach','technical_director','fitness_coach','athletic_director','collaborator','team_manager','sporting_director')
      AND NOT EXISTS (SELECT 1 FROM member_dismissals d WHERE d.club_id=m.club_id AND d.user_id=m.user_id AND d.role=m.role AND d.effective_date<=CURRENT_DATE))
    ORDER BY name,u.id
  `)).rows;
}

router.get("/availability-workflow", async(req,res)=>{
  const club=req.session.clubId!, user=req.session.userId!, role=req.session.role!;
  const manager=availabilityCoverManagers.includes(role);
  const sections=manager ? await resolveAllowedClubSections(req,undefined) : [];
  const focus=typeof req.query.focus==="string"&&req.query.focus.length<=1000?req.query.focus:undefined;
  const events = (await memberEvents(db,club,user)).filter(event=>role!=="secretary"||event.kind==="event");
  if(focus&&(role!=="secretary"||focus.startsWith("event:"))&&!events.some(event=>event.key===focus)) events.push(...await memberEvents(db,club,user,focus));
  const {rows:teams}=await db.execute<{id:number;name:string;club_section:string}>(sql`SELECT id,name,club_section FROM teams WHERE club_id=${club}`);
  const coverQuery=sql`SELECT c.*,concat(u.first_name,' ',u.last_name) AS candidate_name,
      concat(absent.first_name,' ',absent.last_name) AS absent_name FROM member_event_cover c JOIN users absent ON absent.id=c.absent_user_id
      LEFT JOIN teams t ON t.id=c.team_id LEFT JOIN users u ON u.id=c.candidate_id
      WHERE c.club_id=${club} AND (${role!=="secretary"} OR c.event_key LIKE 'event:%') AND (c.candidate_id=${user} OR (${manager} AND ${scopeSql(sections)}))`;
  const [requests, cover, closedCover, candidates] = await Promise.all([
    db.execute(sql`SELECT r.*, CASE WHEN r.kind='member' THEN concat(u.first_name,' ',u.last_name)
        ELSE concat(p.first_name,' ',p.last_name) END AS subject_name
      FROM availability_requests r LEFT JOIN teams t ON t.id=r.team_id
      LEFT JOIN users u ON r.kind='member' AND u.id=r.subject_id
      LEFT JOIN players p ON r.kind<>'member' AND p.id=r.subject_id AND p.club_id=r.club_id
      WHERE r.club_id=${club} AND (${role!=="secretary"} OR r.event_key LIKE 'event:%') AND ((r.kind='member' AND r.subject_id=${user}) OR
        (${manager} AND r.state='pending' AND (r.kind='member' OR ${availabilityManagers.includes(role)}) AND ${scopeSql(sections)}))
      ORDER BY r.created_at DESC LIMIT 100`),
    db.execute(sql`${coverQuery} AND c.state<>'closed' ORDER BY c.starts_at LIMIT 100`),
    db.execute(sql`${coverQuery} AND c.state='closed' ORDER BY c.starts_at DESC LIMIT 100`),
    manager ? activeCandidates(db,club,null) : [],
  ]);
  const visibleTeamIds=new Set([...events.flatMap(event=>event.team_ids??(event.team_id?[event.team_id]:[])),...cover.rows.map(row=>Number(row.team_id)),...closedCover.rows.map(row=>Number(row.team_id)),...requests.rows.map(row=>Number(row.team_id))]);
  res.json({ events:events.map(event=>({...event,deadline:memberAvailabilityDeadline(event)})),teams:teams.filter(team=>visibleTeamIds.has(team.id)),
    requests:requests.rows, cover:cover.rows, closedCover:closedCover.rows, candidates, manager });
});

router.patch("/availability-workflow/reply",async(req,res)=>{
  const club=req.session.clubId!, user=req.session.userId!;
  const {key,status,action}=req.body ?? {};
  const reason=String(req.body?.reason??"").trim();
  if(req.session.role==="secretary"&&typeof key==="string"&&!key.startsWith("event:")){res.sendStatus(403);return;}
  if (typeof key!=="string"||key.length>1000|| !["available","unavailable"].includes(status)||reason.length>1000
    || ((status==="unavailable"||action==="unlock")&&!reason)) { res.status(400).json({error:"Indica la disponibilità e il motivo quando richiesto."});return; }
  try {
    const result=await db.transaction(async tx=>{
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`member-event:${club}:${user}:${key}`}))`);
      const [event]=await memberEvents(tx,club,user,key);
      const now=new Date();
      if(!event||now>=event.starts_at) throw new AvailabilityError(409,"Evento non modificabile.");
      const late=event.kind!=="training"&&now>memberAvailabilityDeadline(event);
      const target={clubId:club,kind:"member" as const,key,subjectId:user};
      if(action==="unlock") {
        if(!late) throw new AvailabilityError(409,"La risposta è ancora modificabile.");
        return requestAvailabilityUnlock(tx,{...target,teamId:event.team_id,title:event.title,startsAt:event.starts_at,reason});
      }
      if(event.status===status) return {status};
      if(late&&!(event.status==="unavailable"&&status==="available")&&!(await consumeAvailabilityUnlock(tx,target))) {
        throw new AvailabilityError(409,"Prima chiedi lo sblocco ai tuoi superiori.");
      }
      await tx.execute(sql`INSERT INTO member_event_availability (club_id,user_id,event_key,status,reason)
        VALUES(${club},${user},${key},${status},${status==="unavailable"?reason:null})
        ON CONFLICT(club_id,user_id,event_key) DO UPDATE SET status=excluded.status,reason=excluded.reason,updated_at=now()`);
      if(event.team_id&&status==="unavailable") {
        const { rows:[assignment] }=await tx.execute<{role:string}>(sql`
          SELECT role FROM team_staff_assignments WHERE club_id=${club} AND team_id=${event.team_id} AND user_id=${user} ORDER BY id LIMIT 1
        `);
        const duty=assignment?.role?.replaceAll("_"," ")??"allenatore";
        const {rows:busy}=await tx.execute<{user_id:number}>(sql`
          SELECT user_id FROM member_event_availability WHERE club_id=${club} AND event_key=${key} AND status='unavailable'
          UNION SELECT candidate_id FROM member_event_cover WHERE club_id=${club} AND event_key=${key} AND state IN ('confirmed','pending')
        `);
        const excluded=new Set(busy.map(row=>row.user_id));
        const candidate=(await activeCandidates(tx,club,event.team_id)).find(item=>item.id!==user&&item.assigned&&!excluded.has(item.id));
        const { rows }=await tx.execute(sql`INSERT INTO member_event_cover(club_id,team_id,event_key,title,starts_at,absent_user_id,candidate_id,state,duty)
          VALUES(${club},${event.team_id},${key},${event.title},${event.starts_at},${user},${candidate?.id??null},${candidate?"pending":"open"},${duty})
          ON CONFLICT(club_id,event_key,absent_user_id) DO UPDATE SET candidate_id=excluded.candidate_id,state=excluded.state,rejected_ids='{}'
          WHERE member_event_cover.state='closed' RETURNING id`);
        if(candidate&&rows.length) await notifyAvailabilityMembers(tx,club,[candidate.id],"Richiesta di sostituzione",
          `${duty} · ${event.title} · ${event.starts_at.toLocaleString("it-IT",{timeZone:"Europe/Rome"})}. Conferma subito la disponibilità.`);
        if(!candidate&&rows.length) await notifyAvailabilityMembers(tx,club,await coverageManagers(tx,club,key),
          "Incarico scoperto",`${duty} · ${event.title}. Scegli un sostituto in Disponibilità e sostituzioni.`);
      }
      if(status==="unavailable"&&!event.team_id) {
        const {rows:[member]}=await tx.execute<{name:string}>(sql`SELECT concat(first_name,' ',last_name) AS name FROM users WHERE id=${user}`);
        await notifyAvailabilityMembers(tx,club,(await coverageManagers(tx,club,key)).filter(id=>id!==user),"Indisponibilità segnalata",
          `${member?.name || "Il membro"} · ${event.title} · ${event.starts_at.toLocaleString("it-IT",{timeZone:"Europe/Rome"})} · ${reason}`,key);
      }
      if(status==="available") {
        const {rows}=await tx.execute<{candidate_id:number|null}>(sql`UPDATE member_event_cover SET state='closed'
          WHERE club_id=${club} AND event_key=${key} AND absent_user_id=${user} AND state<>'closed' RETURNING candidate_id`);
        const candidate=rows[0]?.candidate_id;
        if(candidate) await notifyAvailabilityMembers(tx,club,[candidate],"Sostituzione annullata",`${event.title}. Il membro assegnato è tornato disponibile.`);
        if(event.status==="unavailable") {
          const {rows:[member]}=await tx.execute<{name:string}>(sql`SELECT concat(first_name,' ',last_name) AS name FROM users WHERE id=${user}`);
          const managers=(await coverageManagers(tx,club,key)).filter(id=>id!==user&&id!==candidate);
          const message=`${member?.name || "Il membro"} è tornato disponibile · ${event.title} · ${event.starts_at.toLocaleString("it-IT",{timeZone:"Europe/Rome"})}.`;
          await notifyAvailabilityMembers(tx,club,managers,"Indisponibilità revocata",rows.length?`${message} La sostituzione è stata annullata.`:message,key);
        }
      }
      return {status};
    });
    res.json(result);
  }catch(error){if(error instanceof AvailabilityError)res.status(error.status).json({error:error.message});else throw error;}
});

router.patch("/availability-workflow/request/:id",async(req,res)=>{
  const club=req.session.clubId!,user=req.session.userId!,role=req.session.role!,id=Number(req.params.id);
  const decision=req.body?.decision;
  if(!availabilityCoverManagers.includes(role)||!Number.isSafeInteger(id)||!["approved","rejected"].includes(decision)){res.sendStatus(403);return;}
  const sections=await resolveAllowedClubSections(req,undefined);
  const updated=await db.transaction(async tx=>{
    const {rows:[row]}=await tx.execute<{kind:string;subject_id:number;title:string;event_key:string}>(sql`
      UPDATE availability_requests r SET state=${decision},decided_by=${user},decided_at=now()
      WHERE r.id=${id} AND r.club_id=${club} AND r.state='pending' AND (${role!=="secretary"} OR r.event_key LIKE 'event:%')
        AND ((r.kind='member' AND r.subject_id<>${user}) OR (r.kind<>'member' AND ${availabilityManagers.includes(role)}))
        AND (${sections===undefined} OR EXISTS(SELECT 1 FROM teams t WHERE t.id=r.team_id AND t.club_id=r.club_id AND ${scopeSql(sections)}))
      RETURNING kind,subject_id,title,event_key
    `);
    if(!row)return false;
    const title=decision==="approved"?"Sblocco disponibilità approvato":"Sblocco disponibilità respinto";
    if(row.kind==="member") await notifyAvailabilityMembers(tx,club,[row.subject_id],title,row.title,row.event_key);
    else await tx.execute(sql`INSERT INTO availability_family_notices(club_id,player_id,dedupe_key,title,message)
      VALUES(${club},${row.subject_id},${"unlock:"+id},${title},${row.title}) ON CONFLICT DO NOTHING`);
    return true;
  });
  if(!updated){res.status(409).json({error:"Richiesta non disponibile o già valutata."});return;}
  res.json({state:decision});
});

router.patch("/availability-workflow/cover/:id",async(req,res)=>{
  const club=req.session.clubId!,user=req.session.userId!,role=req.session.role!,id=Number(req.params.id);
  const action=req.body?.action,candidateId=Number(req.body?.candidateId);
  const assigning=action==="assign";
  if(!Number.isSafeInteger(id)||!["assign","accept","decline"].includes(action)||
    (assigning&&(!availabilityCoverManagers.includes(role)||!Number.isSafeInteger(candidateId)))){res.sendStatus(403);return;}
  const sections=assigning?await resolveAllowedClubSections(req,undefined):[];
  try{
    const result=await db.transaction(async tx=>{
      const {rows:[row]}=await tx.execute<{candidate_id:number|null;absent_user_id:number;team_id:number;title:string;starts_at:Date;state:string;rejected_ids:number[];event_key:string;duty:string|null}>(sql`
        SELECT c.* FROM member_event_cover c JOIN teams t ON t.id=c.team_id AND t.club_id=c.club_id
        WHERE c.id=${id} AND c.club_id=${club} AND (${role!=="secretary"} OR c.event_key LIKE 'event:%') AND c.state IN ('open','pending')
          AND c.starts_at>=((now() AT TIME ZONE 'Europe/Rome')::date AT TIME ZONE 'Europe/Rome')
          AND ${assigning?scopeSql(sections):sql`c.state='pending' AND c.candidate_id=${user}`} FOR UPDATE OF c
      `);
      if(!row)throw new AvailabilityError(409,"Richiesta non disponibile.");
      if(assigning) {
        const candidates=await activeCandidates(tx,club,row.team_id);
        const {rows: conflicts}=await tx.execute(sql`
          SELECT 1 FROM member_event_availability WHERE club_id=${club} AND event_key=${row.event_key} AND user_id=${candidateId} AND status='unavailable'
          UNION ALL SELECT 1 FROM member_event_cover WHERE club_id=${club} AND event_key=${row.event_key} AND candidate_id=${candidateId} AND state IN ('confirmed','pending') AND id<>${id}
        `);
        if(conflicts.length||candidateId===row.absent_user_id||row.rejected_ids.includes(candidateId)||!candidates.some(item=>item.id===candidateId)) {
          throw new AvailabilityError(400,"Scegli un altro membro idoneo.");
        }
        await tx.execute(sql`UPDATE member_event_cover SET candidate_id=${candidateId},state='pending' WHERE id=${id}`);
        if(row.candidate_id&&row.candidate_id!==candidateId) await notifyAvailabilityMembers(tx,club,[row.candidate_id],"Richiesta di sostituzione ritirata",row.title);
        await notifyAvailabilityMembers(tx,club,[candidateId],"Richiesta di sostituzione",
          `${row.duty ?? "Incarico di squadra"} · ${row.title} · ${new Date(row.starts_at).toLocaleString("it-IT",{timeZone:"Europe/Rome"})}. Conferma subito la disponibilità.`);
        return "pending";
      }
      if(action==="decline") await tx.execute(sql`UPDATE member_event_cover SET candidate_id=NULL,state='open',rejected_ids=array_append(rejected_ids,${user}) WHERE id=${id}`);
      else await tx.execute(sql`UPDATE member_event_cover SET state='confirmed' WHERE id=${id}`);
      await notifyAvailabilityMembers(tx,club,await coverageManagers(tx,club,row.event_key),action==="decline"?"Sostituzione rifiutata":"Sostituzione confermata",row.title);
      return action==="decline"?"open":"confirmed";
    });
    res.json({state:result});
  }catch(error){if(error instanceof AvailabilityError)res.status(error.status).json({error:error.message});else throw error;}
});
export default router;
