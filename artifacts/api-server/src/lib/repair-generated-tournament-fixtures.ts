import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { ensureCallupRulesStorage, sqlRows } from "./callup-rule-storage";
import { ensureSharedTournamentTables } from "./shared-tournament-storage";
import { ensurePlayerLoans } from "./player-loans";
import { splitPublicNotesAndPlan } from "./match-plan-notes";

type Entry = { id:string; date:string; homeTeam:string; awayTeam:string; kind?:string; ownSide?:"home"|"away"|"none" };
const normal = (value:string) => value.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
const day = (date:string) => new Date(date).toLocaleDateString("sv-SE",{timeZone:"Europe/Rome"});
const pair = (entry:Entry) => [day(entry.date),...([normal(entry.homeTeam),normal(entry.awayTeam)].sort())].join("|");
// A duplicate with a real formation must stay operational until an operator can
// identify the correct destination. Its opponent or kickoff may be wrong.
function hasSavedFormation(data: unknown): boolean {
  const match=data as {match_plan?: unknown; notes?: string|null};
  const plan=match.match_plan??splitPublicNotesAndPlan(match.notes??null).plan;
  function populated(value:unknown):boolean {
    if(!value||typeof value!=="object")return false;
    if(Array.isArray(value))return value.some(populated);
    const part=value as Record<string,unknown>;
    if(Array.isArray(part.lineupPlayerIds)&&part.lineupPlayerIds.length>0&&part.lineupStarterCount!==0)return true;
    return Object.values(part).some(populated);
  }
  return populated(plan);
}
const generated = (entry:Entry) => /^auto-match-\d+-\d+$/.test(entry.id);
const clockMinute=(entry:Entry)=>{
  const [hours,minutes]=new Date(entry.date).toLocaleTimeString("en-GB",{timeZone:"Europe/Rome",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).split(":").map(Number);
  return hours*60+minutes;
};

/** Some legacy saves replaced the original auto IDs. Recover only the distinctive
 * uninterrupted 15-minute sequence which wraps around midnight on the same day,
 * where every extra pairing already exists in the unaffected programme. */
export function generatedDuplicateEntries(program:Entry[]) {
  const marked=program.filter(generated);
  if(marked.length){
    const source=new Set(program.filter(entry=>!generated(entry)&&(!entry.kind||entry.kind==="match")).map(pair));
    return marked.filter(entry=>source.has(pair(entry)));
  }
  if(program.length<12 || program.some(entry=>entry.kind&&entry.kind!=="match") ||
    new Set(program.map(entry=>day(entry.date))).size!==1)return [];
  const candidates:Entry[][]=[];
  for(let originalCount=3;originalCount<program.length/2;originalCount++){
    const length=program.length-originalCount;
    if(length>=96||600+15*(program.length-1)<1440)continue;
    const minutes=new Set(Array.from({length},(_,index)=>(600+15*(originalCount+index))%1440));
    const extra=program.filter(entry=>minutes.has(clockMinute(entry)));
    if(extra.length!==length||new Set(extra.map(clockMinute)).size!==length)continue;
    const original=program.filter(entry=>!minutes.has(clockMinute(entry)));
    const pairs=new Set(original.map(pair));
    if(original.length!==originalCount||pairs.size!==originalCount||!extra.every(entry=>pairs.has(pair(entry))))continue;
    candidates.push(extra);
  }
  return candidates.length===1?candidates[0]:[];
}

/** Repeated pairs from the legacy automatic generator are identifiable by their persisted IDs.
 * Keep imported/manual fixtures and any fixture referenced by sporting or family records. */
export async function repairGeneratedTournamentFixtures() {
  await Promise.all([ensureSharedTournamentTables(),ensurePlayerLoans(),ensureCallupRulesStorage()]);
  await db.execute(sql`CREATE TABLE IF NOT EXISTS tournament_fixture_repair_archive (
    match_id integer PRIMARY KEY, club_id integer NOT NULL, state_id integer NOT NULL,
    match_data jsonb NOT NULL, entry_data jsonb NOT NULL, repaired_at timestamptz NOT NULL DEFAULT now()
  )`);
  await db.execute(sql`ALTER TABLE tournament_fixture_repair_archive ADD COLUMN IF NOT EXISTS callup_data jsonb NOT NULL DEFAULT '[]'::jsonb`);
  await db.execute(sql`ALTER TABLE tournament_fixture_repair_archive ADD COLUMN IF NOT EXISTS publication_data jsonb`);
  const states=sqlRows<{id:number}>(await db.execute(sql`
    SELECT id FROM tournament_states WHERE jsonb_typeof(program)='array' AND jsonb_array_length(program)>=2
  `));
  let removed=0;
  for(const state of states) await db.transaction(async tx=>{
    const [row]=sqlRows<{id:number;club_id:number;team_id:number;competition:string;program:Entry[];scores:Record<string,unknown>}>(await tx.execute(sql`
      SELECT id,club_id,team_id,competition,program,scores FROM tournament_states WHERE id=${state.id} FOR UPDATE
    `));
    if(!row||!Array.isArray(row.program))return;
    const remove=new Set<string>();
    // A previous repair may have removed only unplanned duplicates. Reconstruct the
    // original programme from its archive to identify the remainder by the same evidence.
    const archived=sqlRows<{entry_data:Entry}>(await tx.execute(sql`SELECT entry_data FROM tournament_fixture_repair_archive WHERE state_id=${row.id} AND club_id=${row.club_id}`));
    const reconstructed=[...row.program,...archived.map(item=>item.entry_data).filter(entry=>!row.program.some(current=>current.id===entry.id))];
    const duplicateIds=new Set(generatedDuplicateEntries(reconstructed).map(entry=>entry.id));
    for(const entry of row.program.filter(entry=>duplicateIds.has(entry.id))){
      if(row.scores?.[entry.id])continue;
      const opponent=entry.homeTeam+" - "+entry.awayTeam;
      const matches=sqlRows<{id:number;data:unknown}>(await tx.execute(sql`
        SELECT m.id,to_jsonb(m) AS data FROM matches m WHERE m.club_id=${row.club_id} AND m.team_id=${row.team_id}
          AND m.competition=${row.competition} AND m.date=${entry.date}::timestamptz AND m.opponent=${opponent}
          AND coalesce(m.result,'')='' AND coalesce(m.pre_match_notes,'')='' AND coalesce(m.post_match_notes,'')=''
          AND (m.match_plan IS NULL OR (coalesce(m.match_plan->>'postMatchReport','')='' AND coalesce(m.match_plan->>'postMatchConfirmation','')=''))
          AND (coalesce(m.notes,'')='' OR (m.notes LIKE '__tournamentLogistics=%' AND position(chr(10) in m.notes)=0))
          AND NOT EXISTS(SELECT 1 FROM shared_tournament_matches s WHERE s.match_id=m.id)
          AND NOT EXISTS(SELECT 1 FROM championship_fixtures cf WHERE cf.match_id=m.id)
          AND NOT EXISTS(SELECT 1 FROM player_event_requests r WHERE r.club_id=m.club_id AND r.kind='match' AND r.event_id=m.id)
        FOR UPDATE OF m
      `));
      if(matches.length!==1)continue;
      // A genuine repeat at the same time and same orientation is ambiguous.
      if(row.program.some(other=>other.id!==entry.id && other.date===entry.date && normal(other.homeTeam)===normal(entry.homeTeam)&&normal(other.awayTeam)===normal(entry.awayTeam)))continue;
      const match=matches[0];
      if(hasSavedFormation(match.data))continue;
      const [reportTable]=sqlRows<{present:boolean}>(await tx.execute(sql`SELECT to_regclass('piccoli_amici_match_reports') IS NOT NULL AS present`));
      if(reportTable?.present && sqlRows(await tx.execute(sql`SELECT match_id FROM piccoli_amici_match_reports WHERE match_id=${match.id}`)).length)continue;
      await tx.execute(sql`INSERT INTO tournament_fixture_repair_archive(match_id,club_id,state_id,match_data,entry_data,callup_data,publication_data)
        VALUES(${match.id},${row.club_id},${row.id},${JSON.stringify(match.data)}::jsonb,${JSON.stringify(entry)}::jsonb,
          (SELECT coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) FROM call_ups c WHERE c.match_id=${match.id}),
          (SELECT to_jsonb(p) FROM match_callup_publications p WHERE p.match_id=${match.id}))
        ON CONFLICT(match_id) DO NOTHING`);
      await tx.execute(sql`DELETE FROM matches WHERE id=${match.id} AND club_id=${row.club_id}`);
      remove.add(entry.id);
    }
    let remaining=row.program.filter(entry=>!remove.has(entry.id));
    // The operator confirmed the society name in the source programme for this
    // already-imported legacy tournament. Other programmes use stored ownership only.
    const [club]=sqlRows<{name:string}>(await tx.execute(sql`SELECT name FROM clubs WHERE id=${row.club_id}`));
    const verifiedRufina=normal(club?.name??"")==="asd fortis juventus 1909"&&normal(row.competition)==="torneo rufina winter cup piccoli amici"&&
      remaining.length===28&&remaining.every(entry=>day(entry.date)==="2026-12-19")&&new Set(remaining.map(pair)).size===28&&
      remaining.filter(entry=>[normal(entry.homeTeam),normal(entry.awayTeam)].includes("borgo san lorenzo")).length===7;
    if(verifiedRufina)remaining=remaining.map(entry=>({...entry,ownSide:normal(entry.homeTeam)==="borgo san lorenzo"?"home":normal(entry.awayTeam)==="borgo san lorenzo"?"away":"none"}));
    if(remaining.every(entry=>entry.ownSide!==undefined)){
      for(const entry of remaining){
        const [fixture]=sqlRows<{id:number;data:unknown;protected:boolean}>(await tx.execute(sql`
          SELECT m.id,to_jsonb(m) AS data, (coalesce(m.result,'')<>'' OR coalesce(m.post_match_notes,'')<>''
            OR coalesce(m.pre_match_notes,'')<>'' OR coalesce(m.match_plan->>'postMatchReport','')<>'' OR coalesce(m.match_plan->>'postMatchConfirmation','')<>''
            OR EXISTS(SELECT 1 FROM player_event_requests r WHERE r.club_id=m.club_id AND r.kind='match' AND r.event_id=m.id)
            OR EXISTS(SELECT 1 FROM championship_fixtures c WHERE c.match_id=m.id)) AS protected
          FROM matches m WHERE m.club_id=${row.club_id} AND m.team_id=${row.team_id} AND m.competition=${row.competition}
            AND m.date=${entry.date}::timestamptz AND m.opponent=${entry.homeTeam+" - "+entry.awayTeam}
            AND NOT EXISTS(SELECT 1 FROM shared_tournament_matches s WHERE s.match_id=m.id) FOR UPDATE OF m
        `));
        if(!fixture||fixture.protected)continue;
        const [reportTable]=sqlRows<{present:boolean}>(await tx.execute(sql`SELECT to_regclass('piccoli_amici_match_reports') IS NOT NULL AS present`));
        if(reportTable?.present&&sqlRows(await tx.execute(sql`SELECT match_id FROM piccoli_amici_match_reports WHERE match_id=${fixture.id}`)).length)continue;
        if(entry.ownSide==="none"){
          if(hasSavedFormation(fixture.data))continue;
          await tx.execute(sql`INSERT INTO tournament_fixture_repair_archive(match_id,club_id,state_id,match_data,entry_data,callup_data,publication_data)
            VALUES(${fixture.id},${row.club_id},${row.id},${JSON.stringify(fixture.data)}::jsonb,${JSON.stringify(entry)}::jsonb,
              (SELECT coalesce(jsonb_agg(to_jsonb(c)),'[]'::jsonb) FROM call_ups c WHERE c.match_id=${fixture.id}),
              (SELECT to_jsonb(p) FROM match_callup_publications p WHERE p.match_id=${fixture.id})) ON CONFLICT(match_id) DO NOTHING`);
          await tx.execute(sql`DELETE FROM matches WHERE id=${fixture.id} AND club_id=${row.club_id}`);
        }else{
          await tx.execute(sql`UPDATE matches SET opponent=${entry.ownSide==="home"?entry.awayTeam:entry.homeTeam},home_away=${entry.ownSide}
            WHERE id=${fixture.id} AND club_id=${row.club_id}`);
        }
      }
    }
    if(remove.size||verifiedRufina){
      await tx.execute(sql`UPDATE tournament_states SET program=${JSON.stringify(remaining)}::jsonb,updated_at=now() WHERE id=${row.id}`);
      removed+=remove.size;
    }
  });
  return removed;
}
