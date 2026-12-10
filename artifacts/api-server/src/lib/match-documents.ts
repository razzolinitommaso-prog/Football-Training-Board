import { createHash } from "node:crypto";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import type { RefertoTemplate } from "@workspace/api-zod";

let ready: Promise<unknown> | undefined;
export function ensureMatchDocumentsStorage() {
  ready ??= Promise.resolve(db.execute(sql`
    CREATE TABLE IF NOT EXISTS match_referto_templates (
      id serial PRIMARY KEY, club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      name text NOT NULL, season text NOT NULL, region text NOT NULL, delegation text NOT NULL,
      page_count integer NOT NULL, marks jsonb NOT NULL, pdf bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
    )
  `)).then(() => db.execute(sql`
    CREATE TABLE IF NOT EXISTS match_referto_template_teams (
      team_id integer NOT NULL REFERENCES teams(id) ON DELETE CASCADE, season text NOT NULL,
      template_id integer NOT NULL REFERENCES match_referto_templates(id) ON DELETE CASCADE,
      PRIMARY KEY (team_id, season)
    )
  `)).then(() => db.execute(sql`
    CREATE TABLE IF NOT EXISTS match_lineup_documents (
      id serial PRIMARY KEY, match_id integer NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      digest text NOT NULL, filename text NOT NULL, pdf bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (match_id, digest)
    )
  `)).catch(error => { ready = undefined; throw error; });
  return ready;
}

export function matchDocumentRows<T>(result: unknown): T[] {
  return Array.isArray(result) ? result : (result as {rows: T[]}).rows;
}

export async function archiveLineupPdf(matchId: number, filename: string, pdf: Buffer) {
  await ensureMatchDocumentsStorage();
  await db.execute(sql`
    INSERT INTO match_lineup_documents(match_id, digest, filename, pdf)
    VALUES (${matchId}, ${createHash("sha256").update(pdf).digest("hex")}, ${filename}, decode(${pdf.toString("base64")}, 'base64'))
    ON CONFLICT (match_id, digest) DO NOTHING
  `);
}

export async function matchRefertoTemplate(matchId: number, clubId: number) {
  const [template] = matchDocumentRows<RefertoTemplate & { region: string; delegation: string }>(await db.execute(sql`
    SELECT t.id, t.name, t.marks, t.page_count AS "pageCount", t.region, t.delegation
    FROM matches m LEFT JOIN piccoli_amici_match_reports r ON r.match_id = m.id
    LEFT JOIN teams team ON team.id = m.team_id
    LEFT JOIN seasons s ON s.id = coalesce(m.season_id, team.season_id)
    LEFT JOIN match_referto_template_teams a ON a.team_id = m.team_id
      AND a.season = coalesce(s.name, CASE WHEN EXTRACT(MONTH FROM m.date AT TIME ZONE 'Europe/Rome') >= 7
        THEN concat(EXTRACT(YEAR FROM m.date AT TIME ZONE 'Europe/Rome')::int, '/', EXTRACT(YEAR FROM m.date AT TIME ZONE 'Europe/Rome')::int + 1)
        ELSE concat(EXTRACT(YEAR FROM m.date AT TIME ZONE 'Europe/Rome')::int - 1, '/', EXTRACT(YEAR FROM m.date AT TIME ZONE 'Europe/Rome')::int) END)
    JOIN match_referto_templates t ON t.id = CASE WHEN r.match_id IS NULL THEN a.template_id ELSE r.template_id END
    WHERE m.id = ${matchId} AND m.club_id = ${clubId} AND t.club_id = ${clubId}
  `));
  return template ?? null;
}
