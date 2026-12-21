import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type AvailabilityRequestState = "pending" | "approved" | "rejected" | "used";
export const availabilityManagers = ["sporting_director", "technical_director"];
export const availabilityCoverManagers = [...availabilityManagers, "admin", "presidente", "director", "secretary"];
export const coverManagersForEvent = (key:string) => key.startsWith("event:") ? availabilityCoverManagers : availabilityCoverManagers.filter(role=>role!=="secretary");

export function availabilityDeadline(start: Date, days: number) {
  const local = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit" }).format(start);
  const day = new Date(local + "T12:00:00Z");
  day.setUTCDate(day.getUTCDate() - days);
  const parts = new Intl.DateTimeFormat("en", { timeZone: "Europe/Rome", timeZoneName: "longOffset" }).formatToParts(new Date(day.getTime() + 10 * 3600000));
  return new Date(day.toISOString().slice(0, 10) + "T23:59:59.999" + (parts.find(part => part.type === "timeZoneName")?.value.slice(3) || "+01:00"));
}

export function availabilityCalendarTime(value:string) {
  if (/[zZ]$|[+-]\d\d:\d\d$/.test(value)) return new Date(value);
  const local = new Date(value + "Z");
  const parts = new Intl.DateTimeFormat("en", {timeZone:"Europe/Rome",timeZoneName:"longOffset"}).formatToParts(local);
  return new Date(value + (parts.find(part=>part.type==="timeZoneName")?.value.slice(3) || "+01:00"));
}

export function memberAvailabilityDeadline(event:{kind:string;starts_at:Date;reply_required?:boolean;reply_deadline?:string|null}) {
  if(event.kind==="training") return event.starts_at;
  if(event.kind==="event"&&event.reply_required) {
    const deadline=event.reply_deadline ? availabilityDeadline(new Date(event.reply_deadline+"T12:00:00Z"),0) : event.starts_at;
    return new Date(Math.min(deadline.getTime(),event.starts_at.getTime()));
  }
  return availabilityDeadline(event.starts_at,15);
}

let ready: Promise<unknown> | undefined;
export function ensureAvailabilityWorkflow() {
  return ready ??= db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('ftb-availability-workflow'))`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS availability_requests (
      id serial PRIMARY KEY, club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      team_id integer REFERENCES teams(id) ON DELETE CASCADE,
      kind text NOT NULL CHECK(kind IN ('match','tournament','member')),
      event_key text NOT NULL, title text NOT NULL, starts_at timestamptz NOT NULL,
      subject_id integer NOT NULL, reason text NOT NULL,
      state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','approved','rejected','used')),
      created_at timestamptz NOT NULL DEFAULT now(),
      decided_at timestamptz, decided_by integer REFERENCES users(id) ON DELETE SET NULL
    )`);
    await tx.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS availability_requests_active_key
      ON availability_requests(club_id,kind,event_key,subject_id) WHERE state IN ('pending','approved')`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS member_event_availability (
      club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      event_key text NOT NULL, status text NOT NULL CHECK(status IN ('available','unavailable')),
      reason text, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(club_id,user_id,event_key)
    )`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS member_event_cover (
      id serial PRIMARY KEY, club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      team_id integer NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      event_key text NOT NULL, title text NOT NULL, starts_at timestamptz NOT NULL,
      absent_user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      candidate_id integer REFERENCES users(id) ON DELETE SET NULL,
      state text NOT NULL DEFAULT 'open' CHECK(state IN ('open','pending','confirmed','closed')),
      rejected_ids integer[] NOT NULL DEFAULT '{}',
      UNIQUE(club_id,event_key,absent_user_id)
    )`);
    await tx.execute(sql`ALTER TABLE member_event_cover ADD COLUMN IF NOT EXISTS duty text`);
    await tx.execute(sql`ALTER TABLE club_notifications ADD COLUMN IF NOT EXISTS availability_event_key text`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS availability_member_notice_reads (
      notification_id integer NOT NULL REFERENCES club_notifications(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      read_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(notification_id,user_id)
    )`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS availability_member_reminders (
      club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reminder_key text NOT NULL, PRIMARY KEY (club_id,user_id,reminder_key)
    )`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS availability_family_notices (
      id serial PRIMARY KEY, club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      player_id integer NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      dedupe_key text NOT NULL, title text NOT NULL, message text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(club_id,player_id,dedupe_key)
    )`);
    await tx.execute(sql`ALTER TABLE availability_family_notices ADD COLUMN IF NOT EXISTS is_read boolean NOT NULL DEFAULT false`);
  }).catch(error => { ready = undefined; throw error; });
}

type Target = { clubId:number; kind:"match"|"tournament"|"member"; key:string; subjectId:number };
export async function activeAvailabilityRequest(tx: Pick<Tx,"execute">, target: Target) {
  const { rows } = await tx.execute<{id:number; state:AvailabilityRequestState}>(sql`
    SELECT id,state FROM availability_requests WHERE club_id=${target.clubId} AND kind=${target.kind}
      AND event_key=${target.key} AND subject_id=${target.subjectId} ORDER BY id DESC LIMIT 1
  `);
  return rows[0] ?? null;
}

export async function notifyAvailabilityMembers(tx: Pick<Tx,"execute">, clubId:number, recipients:number[], title:string, message:string,eventKey?:string) {
  if (!recipients.length) return;
  await tx.execute(sql`INSERT INTO club_notifications(club_id,title,message,type,target_audience,target_user_ids,availability_event_key)
    VALUES(${clubId},${title},${message},'availability','staff',${JSON.stringify(recipients)}::jsonb,${eventKey??null})`);
}

export async function requestAvailabilityUnlock(tx: Pick<Tx,"execute">, target: Target & {
  teamId:number|null; startsAt:Date; title:string; reason:string;
}) {
  const inserted = await tx.execute<{id:number}>(sql`
    INSERT INTO availability_requests(club_id,team_id,kind,event_key,title,starts_at,subject_id,reason)
    VALUES(${target.clubId},${target.teamId},${target.kind},${target.key},${target.title},${target.startsAt},${target.subjectId},${target.reason})
    ON CONFLICT (club_id,kind,event_key,subject_id) WHERE state IN ('pending','approved') DO NOTHING RETURNING id
  `);
  if (inserted.rows.length) {
    const roles = target.kind === "member" ? coverManagersForEvent(target.key) : availabilityManagers;
    const { rows } = await tx.execute<{user_id:number}>(sql`
      SELECT DISTINCT user_id FROM club_memberships WHERE club_id=${target.clubId}
        AND role IN (${sql.join(roles.map(role => sql`${role}`), sql`,`)})
        AND (${target.kind !== "member"} OR user_id<>${target.subjectId})
    `);
    await notifyAvailabilityMembers(tx,target.clubId,rows.map(row=>row.user_id),"Richiesta di sblocco disponibilità",
      `${target.title}. Apri Disponibilità e sostituzioni per esaminare la richiesta.`, target.key);
  }
  return activeAvailabilityRequest(tx,target);
}

export async function consumeAvailabilityUnlock(tx: Pick<Tx,"execute">, target:Target) {
  const { rows } = await tx.execute(sql`
    UPDATE availability_requests SET state='used'
    WHERE club_id=${target.clubId} AND kind=${target.kind} AND event_key=${target.key}
      AND subject_id=${target.subjectId} AND state='approved' RETURNING id
  `);
  return rows.length > 0;
}
