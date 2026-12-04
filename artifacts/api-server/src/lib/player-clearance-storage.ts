import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
let ready:Promise<void>|undefined;
export function ensurePlayerClearanceStorage() {
  return ready ??= db.execute(sql`ALTER TABLE IF EXISTS player_season_status
    ADD COLUMN IF NOT EXISTS clearance_start_date date,
    ADD COLUMN IF NOT EXISTS clearance_expiry_date date`).then(()=>{}).catch(error=>{ready=undefined;throw error;});
}
