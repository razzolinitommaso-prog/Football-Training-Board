import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { sqlRows } from "./callup-rule-storage";

let storage: Promise<unknown> | undefined;
export function ensurePlayerLoans() {
  return storage ??= db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('ftb-player-loans-storage'))`);
    await tx.execute(sql`
    CREATE TABLE IF NOT EXISTS player_event_requests (
      id SERIAL PRIMARY KEY,
      club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      player_id integer NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      primary_team_id integer NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      supplemental_team_id integer NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      requester_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reviewer_id integer REFERENCES users(id) ON DELETE SET NULL,
      kind text NOT NULL CHECK (kind IN ('training','match')),
      event_id integer NOT NULL,
      primary_session_id integer REFERENCES training_sessions(id) ON DELETE SET NULL,
      event_day date NOT NULL,
      deadline timestamptz NOT NULL,
      state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','approved','rejected')),
      created_at timestamptz NOT NULL DEFAULT now(),
      reviewed_at timestamptz,
      UNIQUE (club_id, kind, event_id, player_id)
    )
  `);
    await tx.execute(sql`ALTER TABLE player_event_requests ADD COLUMN IF NOT EXISTS revoked_by integer REFERENCES users(id) ON DELETE SET NULL`);
    await tx.execute(sql`ALTER TABLE player_event_requests ADD COLUMN IF NOT EXISTS revoked_at timestamptz`);
    await tx.execute(sql`ALTER TABLE player_event_requests DROP CONSTRAINT IF EXISTS player_event_requests_state_check`);
    await tx.execute(sql`ALTER TABLE player_event_requests ADD CONSTRAINT player_event_requests_state_check CHECK (state IN ('pending','approved','rejected','revoked'))`);
    await tx.execute(sql`ALTER TABLE player_event_requests DROP CONSTRAINT IF EXISTS player_event_requests_club_id_kind_event_id_player_id_key`);
    await tx.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS player_event_requests_active_event_unique
      ON player_event_requests(club_id,kind,event_id,player_id) WHERE state <> 'revoked'
  `);
  }).catch(error => { storage = undefined; throw error; });
}

export async function matchLoanBlocks(clubId: number, teamId: number, day: string) {
  await ensurePlayerLoans();
  return sqlRows<{ playerId: number; team: string; eventId: number }>(await db.execute(sql`
    SELECT r.player_id AS "playerId", t.name AS team, r.event_id AS "eventId"
    FROM player_event_requests r
    JOIN matches m ON m.id=r.event_id AND m.club_id=r.club_id AND m.team_id=r.supplemental_team_id
    JOIN teams t ON t.id=r.supplemental_team_id
    WHERE r.club_id=${clubId} AND r.primary_team_id=${teamId} AND r.kind='match'
      AND r.state='approved' AND (m.is_postponed IS NOT TRUE OR
        (m.reschedule_tbd IS NOT TRUE AND m.reschedule_date IS NOT NULL))
      AND ((CASE WHEN m.is_postponed THEN m.reschedule_date ELSE m.date END) AT TIME ZONE 'Europe/Rome')::date=${day}::date
  `));
}

export async function trainingLoanLocks(clubId: number, sessionId: number, playerId: number) {
  await ensurePlayerLoans();
  const result = await db.execute(sql`
    SELECT r.id FROM player_event_requests r
    JOIN training_sessions s ON s.id=r.event_id AND s.club_id=r.club_id
    WHERE r.club_id=${clubId} AND r.kind='training' AND r.state='approved'
      AND r.primary_session_id=${sessionId} AND r.player_id=${playerId}
      AND s.status NOT IN ('cancelled','canceled')
  `);
  return sqlRows(result).length > 0;
}
