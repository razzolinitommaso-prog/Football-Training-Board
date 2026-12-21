import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

export const eventPartyKeys = ["athlete", "adult", "guestAdult", "guestChild"] as const;
export type EventPartyKey = typeof eventPartyKeys[number];
export type EventPrices = Partial<Record<EventPartyKey, number>>;

let storage: Promise<unknown> | undefined;
export function ensureFamilyEventStorage() {
  return storage ??= db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73319842)`);
    await tx.execute(sql`ALTER TABLE calendar_extra_events ADD COLUMN IF NOT EXISTS family_prices jsonb, ADD COLUMN IF NOT EXISTS family_reply_deadline date, ADD COLUMN IF NOT EXISTS requires_availability integer NOT NULL DEFAULT 0`);
    await tx.execute(sql`
      CREATE TABLE IF NOT EXISTS calendar_event_family_replies (
        club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
        event_id integer NOT NULL REFERENCES calendar_extra_events(id) ON DELETE CASCADE,
        player_id integer NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        attending boolean NOT NULL,
        counts jsonb NOT NULL,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY(event_id, player_id)
      )`);
  }).catch(error => { storage = undefined; throw error; });
}

export function parseEventPrices(value: unknown): EventPrices | null {
  if (value == null) return {};
  if (typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (!entries.every(([key, price]) => eventPartyKeys.includes(key as EventPartyKey) && Number.isSafeInteger(price) && price >= 0 && price <= 100000)) return null;
  return Object.fromEntries(entries);
}
