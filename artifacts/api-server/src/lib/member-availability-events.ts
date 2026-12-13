import { db, teamsTable } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { parentTrainingCalendarForTeam } from "./parent-training-calendar";
import { availabilityCalendarTime } from "./availability-workflow";
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type MemberEvent = { key:string; kind:string; title:string; starts_at:Date; team_id:number|null; status:string|null };
export async function memberEvents(tx:Pick<Tx,"execute"|"select">,club:number,user:number,key?:string) {
  const { rows: raw } = await tx.execute<Omit<MemberEvent,"starts_at"> & {starts_at:Date|string}>(sql`
    WITH membership AS (
      SELECT * FROM club_memberships m WHERE m.club_id=${club} AND m.user_id=${user} AND m.role<>'parent'
        AND NOT EXISTS (SELECT 1 FROM member_dismissals d WHERE d.club_id=m.club_id AND d.user_id=m.user_id AND d.role=m.role AND d.effective_date<=CURRENT_DATE)
    ), team_access AS (
      SELECT t.id,t.club_section FROM teams t WHERE t.club_id=${club} AND EXISTS (SELECT 1 FROM membership)
        AND (t.coach_id=${user} OR EXISTS(SELECT 1 FROM team_staff_assignments a WHERE a.club_id=${club} AND a.team_id=t.id AND a.user_id=${user}))
    ), fixtures AS (
      SELECT m.*,tournament.tournament_id,
        COALESCE(m.reschedule_date,m.date) AS kickoff
      FROM matches m LEFT JOIN shared_tournament_matches tournament ON tournament.match_id=m.id
      WHERE m.club_id=${club} AND m.team_id IN (SELECT id FROM team_access)
        AND NOT m.reschedule_tbd AND NOT (m.is_postponed AND m.reschedule_date IS NULL)
    ), events AS (
      SELECT 'match:'||id AS key, 'match' AS kind, opponent AS title, kickoff AS starts_at, team_id
      FROM fixtures WHERE tournament_id IS NULL AND coalesce(competition,'') !~* '^torneo'
      UNION ALL
      SELECT 'tournament:'||s.id||':'||x.team_id,'tournament',s.name,(s.start_date::timestamp AT TIME ZONE 'Europe/Rome'),x.team_id
      FROM shared_tournaments s JOIN shared_tournament_teams x ON x.tournament_id=s.id
      WHERE s.club_id=${club} AND x.team_id IN (SELECT id FROM team_access)
      UNION ALL
      SELECT 'legacy:'||team_id||':'||coalesce(season_id::text,'none')||':'||lower(btrim(competition)),
        'tournament',min(competition),min(kickoff),team_id
      FROM fixtures WHERE tournament_id IS NULL AND competition ~* '^torneo'
      GROUP BY team_id,season_id,lower(btrim(competition))
      UNION ALL
      SELECT 'event:'||e.id,'event',e.title,
        ((e.date_from + e.start_time::time) AT TIME ZONE 'Europe/Rome'),
        CASE WHEN jsonb_array_length(e.team_ids)=1 THEN (e.team_ids->>0)::int ELSE null END
      FROM calendar_extra_events e
      WHERE e.club_id=${club} AND e.target_audience<>'parents' AND EXISTS (SELECT 1 FROM membership)
        AND CASE
          WHEN jsonb_array_length(e.member_ids)>0 THEN e.member_ids @> to_jsonb(ARRAY[${user}::int])
          WHEN jsonb_array_length(e.team_ids)>0 THEN EXISTS(SELECT 1 FROM team_access t WHERE e.team_ids @> to_jsonb(ARRAY[t.id]))
          ELSE e.target_mode='all' AND (e.category IN ('evento_generico','riunione','evento_societario')
            OR EXISTS (SELECT 1 FROM membership m WHERE e.section=ANY(m.club_section)))
        END
    )
    SELECT e.*,a.status FROM events e LEFT JOIN member_event_availability a
      ON a.club_id=${club} AND a.user_id=${user} AND a.event_key=e.key
    WHERE e.starts_at>=(now() AT TIME ZONE 'Europe/Rome')::date AT TIME ZONE 'Europe/Rome'
      AND ${key ? sql`e.key=${key}` : sql`e.starts_at<now()+interval '60 days'`}
    ORDER BY e.starts_at LIMIT 250
  `);
  const rows = raw.map(row=>({...row,starts_at:new Date(row.starts_at)})).filter(row=>Number.isFinite(row.starts_at.getTime()));
  if (key && !key.startsWith("training:")) return rows;
  const teams=await tx.select().from(teamsTable).where(and(eq(teamsTable.clubId,club),sql`
    (${teamsTable.coachId}=${user} OR EXISTS(SELECT 1 FROM team_staff_assignments a
      WHERE a.club_id=${club} AND a.team_id=${teamsTable.id} AND a.user_id=${user}))
    AND EXISTS(SELECT 1 FROM club_memberships m WHERE m.club_id=${club} AND m.user_id=${user} AND m.role<>'parent'
      AND NOT EXISTS(SELECT 1 FROM member_dismissals d WHERE d.club_id=m.club_id AND d.user_id=m.user_id AND d.role=m.role AND d.effective_date<=CURRENT_DATE))
  `));
  const training = (await Promise.all(teams.map(async team=>(await parentTrainingCalendarForTeam(team,new Date()))
    .filter(row=>!["cancelled","canceled","relocated"].includes(String(row.status)))
    .map(row=>({key:`training:${row.id}`,kind:"training",title:`${row.title} · ${team.name}`,starts_at:availabilityCalendarTime(String(row.scheduledAt)),
      team_id:team.id,status:null})) ))).flat().filter(event=>key?event.key===key:event.starts_at.getTime()>Date.now());
  const {rows: replies}=await tx.execute<{event_key:string;status:string}>(sql`
    SELECT event_key,status FROM member_event_availability WHERE club_id=${club} AND user_id=${user} AND event_key LIKE 'training:%'
  `);
  const byKey=new Map(replies.map(row=>[row.event_key,row.status]));
  return [...rows,...training.map(event=>({...event,status:byKey.get(event.key)??null}))]
    .sort((a,b)=>a.starts_at.getTime()-b.starts_at.getTime()).slice(0,250);
}
