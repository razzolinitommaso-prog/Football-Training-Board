import { ensureFamilyEventStorage } from "./family-event-storage";
import { db, pool, teamsTable } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { availabilityCalendarTime, availabilityDeadline, memberAvailabilityDeadline, notifyAvailabilityMembers } from "./availability-workflow";
import { memberEvents } from "./member-availability-events";
import { parentTournamentCatalog } from "./parent-tournament-availability";
import { parentTrainingCalendarForTeam } from "./parent-training-calendar";

const day = 86_400_000;

export async function scheduleAvailabilityReminders() {
  await ensureFamilyEventStorage();
  const now=new Date();
  const due=(deadline:Date,start:Date=deadline)=>start>now&&deadline.getTime()<=now.getTime()+day
    && (deadline>now||start.getTime()<=now.getTime()+2*day);
  const {rows: families}=await db.execute<{club_id:number;player_id:number;team_id:number}>(sql`
    SELECT DISTINCT p.club_id,p.id AS player_id,p.team_id
    FROM web_push_devices d JOIN player_parent_delegates a
      ON a.id=d.delegate_id AND a.club_id=d.club_id AND a.is_active AND a.access_version IS NOT DISTINCT FROM d.access_version
    JOIN players p ON p.club_id=d.club_id AND p.team_id IS NOT NULL
      AND (p.id=a.player_id OR EXISTS (SELECT 1 FROM parent_delegate_children l WHERE l.delegate_id=a.id AND l.player_id=p.id))
    WHERE d.role='parent' AND p.status IN ('active','pending')
  `);
  const calendars=new Map<number,ReturnType<typeof parentTrainingCalendarForTeam>>();
  await db.execute(sql`
    INSERT INTO availability_family_notices(club_id,player_id,dedupe_key,title,message)
    SELECT DISTINCT p.club_id,p.id,'match:'||m.id||':'||extract(epoch from COALESCE(m.reschedule_date,m.date))::bigint,
      'Disponibilità per la partita', 'Indica la disponibilità per la partita contro '||m.opponent||'.'
    FROM matches m JOIN players p ON p.club_id=m.club_id AND p.team_id=m.team_id
    WHERE p.status IN ('active','pending') AND NOT m.reschedule_tbd AND NOT (m.is_postponed AND m.reschedule_date IS NULL)
      AND coalesce(m.competition,'') !~* '^torneo'
      AND NOT EXISTS(SELECT 1 FROM shared_tournament_matches s WHERE s.match_id=m.id)
      AND COALESCE(m.reschedule_date,m.date)>now()
      AND ((((COALESCE(m.reschedule_date,m.date) AT TIME ZONE 'Europe/Rome')::date - 6)::timestamp AT TIME ZONE 'Europe/Rome')
        BETWEEN now() AND now()+interval '24 hours' OR COALESCE(m.reschedule_date,m.date)<=now()+interval '2 days')
      AND NOT EXISTS(SELECT 1 FROM call_ups c WHERE c.match_id=m.id AND c.player_id=p.id
        AND coalesce(c.parent_availability_status,c.status) IN ('available','unavailable'))
      AND EXISTS(SELECT 1 FROM web_push_devices d JOIN player_parent_delegates a ON a.id=d.delegate_id
        AND a.club_id=d.club_id AND a.is_active AND a.access_version IS NOT DISTINCT FROM d.access_version
        WHERE d.club_id=m.club_id AND d.role='parent' AND (a.player_id=p.id OR EXISTS(
          SELECT 1 FROM parent_delegate_children l WHERE l.delegate_id=a.id AND l.player_id=p.id)))
    ON CONFLICT DO NOTHING
  `);
  for(const family of families) {
    const {club_id:club,player_id:player,team_id:teamId}=family;
    if(!calendars.has(teamId)) {
      const [team]=await db.select().from(teamsTable).where(and(eq(teamsTable.id,teamId),eq(teamsTable.clubId,club)));
      calendars.set(teamId,team?parentTrainingCalendarForTeam(team,now):Promise.resolve([]));
    }
    const training=(await calendars.get(teamId)!).filter(row=>!["cancelled","canceled","relocated"].includes(String(row.status))
      && due(availabilityCalendarTime(String(row.scheduledAt))));
    for(const entry of training) await db.execute(sql`
      INSERT INTO availability_family_notices(club_id,player_id,dedupe_key,title,message)
      SELECT ${club},${player},${"training:"+entry.id},'Disponibilità per l’allenamento',
        'Segnala un’eventuale indisponibilità di tuo figlio. In assenza di comunicazioni è previsto presente.'
      WHERE NOT EXISTS(SELECT 1 FROM parent_training_availabilities a WHERE a.club_id=${club} AND a.player_id=${player}
        AND a.occurrence_id=${String(entry.id)} AND a.status IN ('available','unavailable'))
      ON CONFLICT DO NOTHING
    `);
    await db.execute(sql`
      INSERT INTO availability_family_notices(club_id,player_id,dedupe_key,title,message)
      SELECT e.club_id,p.id,'event:'||e.id||':'||coalesce(e.family_reply_deadline,e.date_from),'Adesione da indicare','Risposta obbligatoria: indica se partecipi a '||e.title||'.'
      FROM calendar_extra_events e JOIN players p ON p.club_id=e.club_id AND p.id=${player}
      WHERE e.club_id=${club} AND e.target_audience<>'staff' AND (e.requires_availability=1 OR e.family_reply_deadline IS NOT NULL)
        AND (e.target_audience IN ('all','parents') OR e.notify_parents=1)
        AND ((coalesce(e.family_reply_deadline,e.date_from)+1)::timestamp AT TIME ZONE 'Europe/Rome') BETWEEN now() AND now()+interval '24 hours'
        AND NOT EXISTS(SELECT 1 FROM calendar_event_family_replies r WHERE r.club_id=e.club_id AND r.event_id=e.id AND r.player_id=p.id)
        AND CASE
          WHEN jsonb_array_length(e.player_ids)>0 THEN e.player_ids @> to_jsonb(ARRAY[p.id])
          WHEN jsonb_array_length(e.team_ids)>0 THEN e.team_ids @> to_jsonb(ARRAY[p.team_id])
          ELSE jsonb_array_length(e.member_ids)=0 AND e.target_mode='all' AND e.target_audience<>'teams'
            AND (e.section=p.club_section OR e.category IN ('evento_generico','riunione','evento_societario'))
        END
      ON CONFLICT DO NOTHING
    `);
    const groups=await parentTournamentCatalog(pool,club,player);
    for(const group of groups) if(!group.parentAvailability&&due(availabilityDeadline(new Date(group.firstDate),7),new Date(group.firstDate))) {
      await db.execute(sql`INSERT INTO availability_family_notices(club_id,player_id,dedupe_key,title,message)
        VALUES(${club},${player},${`tournament:${group.key}:${group.firstDate}`},'Disponibilità per il torneo',
          ${`Indica la disponibilità per ${group.name}.`}) ON CONFLICT DO NOTHING`);
    }
  }

  const {rows: members}=await db.execute<{user_id:number;club_id:number;field_access:boolean}>(sql`
    SELECT user_id,club_id,bool_or(role<>'secretary') AS field_access FROM web_push_devices WHERE role<>'parent' AND user_id IS NOT NULL GROUP BY user_id,club_id
  `);
  for(const member of members) {
    const {user_id:user,club_id:club}=member;
    const events=await memberEvents(db,club,user);
    for(const event of events) if((member.field_access||event.kind==="event")&&!event.status&&due(memberAvailabilityDeadline(event),event.starts_at)) {
      await db.transaction(async tx=>{
        const {rows}=await tx.execute(sql`INSERT INTO availability_member_reminders(club_id,user_id,reminder_key)
          VALUES(${club},${user},${event.key+":"+event.starts_at.toISOString()}) ON CONFLICT DO NOTHING RETURNING user_id`);
        if(rows.length) await notifyAvailabilityMembers(tx,club,[user],"Promemoria disponibilità",
          `${event.title}. ${event.kind==="training"?"Segnala un’eventuale indisponibilità; in assenza di comunicazioni sei previsto presente.":event.reply_required?"Risposta obbligatoria. Apri Disponibilità e sostituzioni per rispondere.":"Apri Disponibilità e sostituzioni per rispondere."}`,event.key);
      });
    }
  }
}
