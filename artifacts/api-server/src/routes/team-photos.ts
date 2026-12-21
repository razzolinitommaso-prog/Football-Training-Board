import { Router, type Request } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import { requireCurrentParentAccess } from "../lib/parent-delegate-access";
import { getAssignedTeamIds, isClubWideListRole, normalizeSessionRole, resolveAllowedClubSections } from "../lib/club-scope";
import { parseDocumentUpload } from "../lib/document-upload";

const router = Router();
let storage: Promise<unknown> | undefined;
function ensureStorage() {
  storage ??= db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('ftb-team-photo-storage'))`);
    await tx.execute(sql`
    CREATE TABLE IF NOT EXISTS team_photo_versions (
      id serial PRIMARY KEY, club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      team_id integer NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      season_id integer, season_name text, file_name text NOT NULL,
      data_url text NOT NULL, thumbnail_url text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(), created_by integer,
      is_current boolean NOT NULL DEFAULT true
    )`);
    await tx.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS team_photo_current_idx
      ON team_photo_versions(club_id,team_id,coalesce(season_id,0)) WHERE is_current`);
  }).catch(error => { storage = undefined; throw error; });
  return storage;
}

type TeamScope = { teamId: number; seasonId: number | null; seasonName: string | null; photoId: number | null; canEdit: boolean };
async function teamScope(req: Request): Promise<TeamScope[]> {
  const clubId = req.session.clubId;
  const role = normalizeSessionRole(req.session.role);
  if (!clubId) return [];
  const parent = role === "parent";
  const wide = isClubWideListRole(role);
  const assigned = !parent && !wide && req.session.userId ? await getAssignedTeamIds(req.session.userId, clubId) : [];
  const sections = parent ? undefined : await resolveAllowedClubSections(req, undefined);
  const { rows } = await db.execute<Omit<TeamScope, "canEdit">>(sql`
    SELECT t.id AS "teamId", s.id AS "seasonId", s.name AS "seasonName", p.id AS "photoId"
    FROM teams t
    LEFT JOIN LATERAL (
      SELECT id,name FROM seasons WHERE club_id=t.club_id AND (id=t.season_id OR (t.season_id IS NULL AND is_active))
      ORDER BY id DESC LIMIT 1
    ) s ON true
    LEFT JOIN team_photo_versions p ON p.club_id=t.club_id AND p.team_id=t.id AND p.is_current
      AND p.season_id IS NOT DISTINCT FROM s.id
    WHERE t.club_id=${clubId}
      AND ${sections === undefined ? sql`true` : sections.length ? sql`t.club_section IN (${sql.join(sections.map(section => sql`${section}`), sql`,`)})` : sql`false`}
      AND ${parent ? sql`EXISTS (SELECT 1 FROM players WHERE club_id=t.club_id AND id=${req.session.parentPlayerId ?? 0} AND team_id=t.id)` :
        wide ? sql`true` : assigned.length ? sql`t.id IN (${sql.join(assigned.map(id => sql`${id}`), sql`,`)})` : sql`false`}
  `);
  const canEdit = ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director", "coach", "team_manager"].includes(role);
  return rows.map(row => ({ ...row, canEdit }));
}

router.use("/team-photos", requireAuth, requireCurrentParentAccess, async (req, res, next) => {
  if (!req.session.clubId) { res.sendStatus(403); return; }
  await ensureStorage();
  next();
});

router.get("/team-photos", async (req, res) => res.json(await teamScope(req)));

router.get("/team-photos/:teamId/history", async (req, res) => {
  const team = (await teamScope(req)).find(row => row.teamId === Number(req.params.teamId));
  if (!team || req.session.role === "parent") { res.sendStatus(403); return; }
  const { rows } = await db.execute(sql`
    SELECT id, season_id AS "seasonId", season_name AS "seasonName", created_at AS "createdAt", is_current AS "isCurrent"
    FROM team_photo_versions WHERE club_id=${req.session.clubId!} AND team_id=${team.teamId}
    ORDER BY created_at DESC,id DESC
  `);
  res.json(rows);
});

router.get("/team-photos/:teamId/image/:photoId", async (req, res) => {
  const team = (await teamScope(req)).find(row => row.teamId === Number(req.params.teamId));
  const photoId = Number(req.params.photoId);
  if (!team || !Number.isSafeInteger(photoId) || (req.session.role === "parent" && team.photoId !== photoId)) {
    res.sendStatus(403); return;
  }
  const { rows: [photo] } = await db.execute(sql`
    SELECT ${req.query.thumbnail === "1" ? sql`thumbnail_url` : sql`data_url`} AS "dataUrl"
    FROM team_photo_versions WHERE club_id=${req.session.clubId!} AND team_id=${team.teamId} AND id=${photoId}
  `);
  if (!photo) { res.sendStatus(404); return; }
  res.setHeader("Cache-Control", "private, no-store");
  res.json(photo);
});

router.put("/team-photos/:teamId", async (req, res) => {
  const team = (await teamScope(req)).find(row => row.teamId === Number(req.params.teamId));
  if (!team?.canEdit) { res.sendStatus(403); return; }
  if (req.body?.seasonId !== team.seasonId) { res.status(409).json({error:"La stagione è cambiata. Riapri la scheda."}); return; }
  const name = req.body?.fileName;
  const photo = parseDocumentUpload({ fileName:name, fileType:"image/jpeg", fileData:req.body?.photo }, 4 * 1024 * 1024);
  const thumbnail = parseDocumentUpload({ fileName:name, fileType:"image/jpeg", fileData:req.body?.thumbnail }, 512 * 1024);
  if ("error" in photo || "error" in thumbnail) { res.status(400).json({error:"Foto JPEG non valida o troppo grande."}); return; }
  if (![photo.attachment,thumbnail.attachment].every(item => item.fileData.startsWith("data:image/jpeg;base64,/9j/"))) {
    res.status(400).json({error:"Foto JPEG non valida."}); return;
  }
  const club = req.session.clubId!;
  await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`team-photo:${club}:${team.teamId}:${team.seasonId}`}))`);
    await tx.execute(sql`UPDATE team_photo_versions SET is_current=false
      WHERE club_id=${club} AND team_id=${team.teamId} AND season_id IS NOT DISTINCT FROM ${team.seasonId} AND is_current`);
    await tx.execute(sql`INSERT INTO team_photo_versions(club_id,team_id,season_id,season_name,file_name,data_url,thumbnail_url,created_by)
      VALUES(${club},${team.teamId},${team.seasonId},${team.seasonName},${photo.attachment.fileName},${photo.attachment.fileData},${thumbnail.attachment.fileData},${req.session.userId ?? null})`);
  });
  res.json({ok:true});
});

router.delete("/team-photos/:teamId", async (req, res) => {
  const team = (await teamScope(req)).find(row => row.teamId === Number(req.params.teamId));
  if (!team?.canEdit) { res.sendStatus(403); return; }
  if (Number(req.query.photoId) !== team.photoId) { res.status(409).json({error:"La foto è cambiata. Riapri la scheda."}); return; }
  await db.execute(sql`UPDATE team_photo_versions SET is_current=false WHERE club_id=${req.session.clubId!} AND team_id=${team.teamId} AND id=${team.photoId} AND is_current`);
  res.json({ok:true});
});

export default router;
