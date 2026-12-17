import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

let schema: Promise<unknown> | undefined;

export function ensureExtraTimeStorage() {
  schema ??= db.execute(sql`
    CREATE TABLE IF NOT EXISTS extra_time_packages (
      id serial PRIMARY KEY, club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      formula text NOT NULL, agreement text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
    )
  `).then(() => db.execute(sql`
    CREATE TABLE IF NOT EXISTS extra_time_participants (
      id serial PRIMARY KEY, package_id integer NOT NULL REFERENCES extra_time_packages(id) ON DELETE CASCADE,
      player_id integer NOT NULL REFERENCES players(id) ON DELETE CASCADE, share_cents integer NOT NULL CHECK (share_cents > 0),
      UNIQUE (package_id, player_id)
    )
  `)).then(() => db.execute(sql`
    CREATE TABLE IF NOT EXISTS extra_time_receipts (
      participant_id integer NOT NULL REFERENCES extra_time_participants(id) ON DELETE CASCADE,
      payment_id integer PRIMARY KEY REFERENCES player_payments(id) ON DELETE CASCADE
    )
  `)).then(() => db.execute(sql`
    CREATE TABLE IF NOT EXISTS extra_time_requests (
      id serial PRIMARY KEY, club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      player_id integer NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      formula text NOT NULL, availability text NOT NULL DEFAULT '',
      package_id integer REFERENCES extra_time_packages(id) ON DELETE CASCADE,
      cancelled_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
    )
  `)).then(() => db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS extra_time_requests_open_idx ON extra_time_requests (club_id,player_id,formula)
      WHERE package_id IS NULL AND cancelled_at IS NULL
  `)).then(() => db.execute(sql`
    CREATE TABLE IF NOT EXISTS extra_time_coach_teams (
      club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      coach_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      team_id integer NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      PRIMARY KEY (club_id,coach_id,team_id)
    )
  `)).then(() => db.execute(sql`
    ALTER TABLE extra_time_requests ADD COLUMN IF NOT EXISTS coach_id integer REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS target_coach_id integer REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS preferred_coach_id integer REFERENCES users(id) ON DELETE SET NULL,
      ADD COLUMN IF NOT EXISTS sent_at timestamptz,
      ADD COLUMN IF NOT EXISTS secretary_notified boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS slot_day date, ADD COLUMN IF NOT EXISTS slot_time time, ADD COLUMN IF NOT EXISTS slot_space text
  `)).then(() => db.execute(sql`
    CREATE TABLE IF NOT EXISTS extra_time_coach_declines (
      request_id integer NOT NULL REFERENCES extra_time_requests(id) ON DELETE CASCADE,
      coach_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (request_id,coach_id)
    )
  `)).catch(error => { schema = undefined; throw error; });
  return schema;
}
