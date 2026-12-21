import { db, teamsTable } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { parentTrainingCalendarForTeam } from "./parent-training-calendar";
import { availabilityCalendarTime } from "./availability-workflow";
import { parentTrainingOccurrence } from "@workspace/api-zod";
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type MemberEvent = { key:string; kind:string; title:string; starts_at:Date; team_id:number|null; status:string|null; team_ids?:number[]; section?:string|null; reply_required?:boolean; reply_deadline?:string|null };
export async function memberEvents(tx:Pick<Tx,"execute"|"select">,club:number,user:number,key?:string,matchId?:number,appointmentsOnly=false):Promise<MemberEvent[]> {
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
      SELECT 'match:'||id AS key, 'match' AS kind, opponent AS title, kickoff AS starts_at, team_id, ARRAY[team_id] AS team_ids, NULL::text AS section, false AS reply_required, NULL::text AS reply_deadline, ARRAY[id] AS match_ids
      FROM fixtures WHERE tournament_id IS NULL AND coalesce(competition,'') !~* '^torneo'
      UNION ALL
      SELECT 'tournament:'||s.id||':'||x.team_id,'tournament',s.name,(s.start_date::timestamp AT TIME ZONE 'Europe/Rome'),x.team_id,ARRAY[x.team_id],NULL,false,NULL,
        ARRAY(SELECT f.id FROM fixtures f WHERE f.tournament_id=s.id AND f.team_id=x.team_id)
      FROM shared_tournaments s JOIN shared_tournament_teams x ON x.tournament_id=s.id
      WHERE s.club_id=${club} AND x.team_id IN (SELECT id FROM team_access)
      UNION ALL
      SELECT 'legacy:'||team_id||':'||coalesce(season_id::text,'none')||':'||lower(btrim(competition)),
        'tournament',min(competition),min(kickoff),team_id,ARRAY[team_id],NULL,false,NULL,array_agg(id)
      FROM fixtures WHERE tournament_id IS NULL AND competition ~* '^torneo'
      GROUP BY team_id,season_id,lower(btrim(competition))
      UNION ALL
      SELECT 'event:'||e.id||CASE WHEN occurrence.day::date=e.date_from THEN '' ELSE ':'||occurrence.day::date::text END,'event',e.title,
        ((occurrence.day::date + e.start_time::time) AT TIME ZONE 'Europe/Rome'),
        CASE WHEN jsonb_array_length(e.team_ids)=1 THEN (e.team_ids->>0)::int ELSE null END,
        ARRAY(SELECT value::int FROM jsonb_array_elements_text(e.team_ids)),
        CASE WHEN e.category IN ('evento_generico','riunione','evento_societario') AND e.target_mode='all'
          AND jsonb_array_length(e.team_ids)=0 AND jsonb_array_length(e.member_ids)=0 AND jsonb_array_length(e.player_ids)=0 THEN NULL ELSE e.section END,
        (e.requires_availability=1),e.family_reply_deadline::text,ARRAY[]::int[]
      FROM calendar_extra_events e
      CROSS JOIN LATERAL generate_series(GREATEST(e.date_from,(now() AT TIME ZONE 'Europe/Rome')::date),
        LEAST(e.date_to,${key?.startsWith("event:") ? /^event:\d+:\d{4}-\d{2}-\d{2}$/.test(key) ? sql`${key.split(":")[2]}::date` : sql`e.date_from` : sql`(now() AT TIME ZONE 'Europe/Rome')::date+60`}),interval '1 day') occurrence(day)
      WHERE e.club_id=${club} AND e.target_audience<>'parents' AND EXISTS (SELECT 1 FROM membership)
        AND (e.frequency<>'selected_days' OR e.weekdays @> to_jsonb(ARRAY[extract(dow FROM occurrence.day)::int]))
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
      AND ${matchId ? sql`${matchId}=ANY(e.match_ids)` : key ? sql`e.key=${key}` : sql`e.starts_at<now()+interval '60 days'`}
      AND (${!appointmentsOnly} OR e.kind='event')
    ORDER BY e.starts_at
  `);
  const rows = raw.map(row=>({...row,starts_at:new Date(row.starts_at)})).filter(row=>Number.isFinite(row.starts_at.getTime()));
  if (appointmentsOnly || matchId || (key && !key.startsWith("training:"))) return rows;
  const teams=await tx.select().from(teamsTable).where(and(eq(teamsTable.clubId,club),sql`
    (${teamsTable.coachId}=${user} OR EXISTS(SELECT 1 FROM team_staff_assignments a
      WHERE a.club_id=${club} AND a.team_id=${teamsTable.id} AND a.user_id=${user}))
    AND EXISTS(SELECT 1 FROM club_memberships m WHERE m.club_id=${club} AND m.user_id=${user} AND m.role<>'parent'
      AND NOT EXISTS(SELECT 1 FROM member_dismissals d WHERE d.club_id=m.club_id AND d.user_id=m.user_id AND d.role=m.role AND d.effective_date<=CURRENT_DATE))
  `));
  const requestedTrainingDate=key?.match(/^training:\d+-(\d{4}-\d{2}-\d{2})-/)?.[1];
  const fromDate=requestedTrainingDate ? new Date(`${requestedTrainingDate}T00:00:00`) : new Date();
  const training = (await Promise.all(teams.map(async team=>{
    const calendar=await parentTrainingCalendarForTeam(team,fromDate);
    const {rows:prepared}=await tx.execute<{title:string;scheduled_at:Date|string}>(sql`SELECT title,scheduled_at FROM training_sessions
      WHERE club_id=${club} AND team_id=${team.id} AND session_kind='regular' AND status NOT IN ('cancelled','canceled')
        AND scheduled_at>=${fromDate}::timestamptz - interval '1 day' AND scheduled_at<${fromDate}::timestamptz+interval '46 days'`);
    const existing=new Set(calendar.map(row=>parentTrainingOccurrence(team.id,availabilityCalendarTime(String(row.scheduledAt)))));
    for(const session of prepared) {
      const at=new Date(session.scheduled_at),id=parentTrainingOccurrence(team.id,at);
      if(existing.has(id)) continue;
      calendar.push({id,title:session.title,scheduledAt:at.toISOString(),status:"scheduled"});
      existing.add(id);
    }
    return calendar.filter(row=>!["cancelled","canceled","relocated"].includes(String(row.status)))
      .map(row=>({key:`training:${row.id}`,kind:"training",title:`${row.title} · ${team.name}`,starts_at:availabilityCalendarTime(String(row.scheduledAt)),
        team_id:team.id,team_ids:[team.id],section:team.clubSection,status:null}));
  }))).flat().filter(event=>key?event.key===key||`training:${parentTrainingOccurrence(event.team_id,event.starts_at)}`===key:event.starts_at.getTime()>Date.now());
  const {rows: replies}=await tx.execute<{event_key:string;status:string}>(sql`
    SELECT event_key,status FROM member_event_availability WHERE club_id=${club} AND user_id=${user} AND event_key LIKE 'training:%'
  `);
  const byKey=new Map(replies.map(row=>[row.event_key,row.status]));
  return [...rows,...training.map(event=>({...event,status:byKey.get(event.key)??null}))]
    .sort((a,b)=>a.starts_at.getTime()-b.starts_at.getTime());
}
