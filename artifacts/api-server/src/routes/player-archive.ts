import { Router, json, type Request, type Response } from "express";
import { db, playersTable } from "@workspace/db";
import { and, eq, sql } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import { normalizeSessionRole, resolveAllowedClubSections } from "../lib/club-scope";
import { assertCanCreateWithinPlan } from "../lib/plan-limits";
import { archiveDigest, archiveLimit, openPlayerArchive, readPlayerArchives } from "../lib/player-archive";

const router = Router();
const validKitId = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0 && id <= 2147483647;
const archiveJson = json({ limit: archiveLimit + 4096 });
function requireArchiveSecretary(req: Request,res: Response,next: () => void) {
  if (!req.session.clubId || normalizeSessionRole(req.session.role) !== "secretary") { res.sendStatus(403); return; }
  next();
}

router.post(["/player-archive/preview", "/player-archive/import"], requireAuth, requireArchiveSecretary, archiveJson, async (req,res) => {
  const club = req.session.clubId!;
  const snapshots = await openPlayerArchive(req.body?.file);
  if (!snapshots) { res.status(400).json({ error:"Scegli un archivio FTB originale e integro." }); return; }
  const latest = snapshots[0];
  const profile = latest.profile;
  const scope = await resolveAllowedClubSections(req,undefined);
  const scopeSql = scope ? scope.length ? sql`AND club_section IN (${sql.join(scope.map(value => sql`${value}`),sql`,`)})` : sql`AND false` : sql``;
  const identity = sql`(
    (nullif(trim(${profile.taxCode}::text),'') IS NOT NULL AND upper(trim(tax_code))=upper(trim(${profile.taxCode}::text)))
    OR (nullif(trim(${profile.dateOfBirth}::text),'') IS NOT NULL
      AND date_of_birth=${profile.dateOfBirth} AND lower(trim(first_name))=lower(trim(${profile.firstName}))
      AND lower(trim(last_name))=lower(trim(${profile.lastName}))
      AND (tax_code IS NULL OR ${profile.taxCode}::text IS NULL OR upper(trim(tax_code))=upper(trim(${profile.taxCode}::text))))
  )`;
  const candidates = sql`SELECT id,first_name AS "firstName",last_name AS "lastName",date_of_birth AS "dateOfBirth"
    FROM players WHERE club_id=${club} AND ${identity}`;
  if (req.path.endsWith("/preview")) {
    const [players, teams] = await Promise.all([
      db.execute(sql`${candidates} ${scopeSql}`),
      db.execute(sql`SELECT id,name,club_section AS section FROM teams WHERE club_id=${club} ${scopeSql} ORDER BY name`),
    ]);
    res.set("Cache-Control","no-store").json({ profile, players:players.rows, teams:teams.rows,
      sources:snapshots.map(({source,history}) => ({ source, counts:Object.fromEntries(Object.entries(history).map(([key,rows]) => [key,rows.length])) })) });
    return;
  }
  const { playerId, teamId } = req.body;
  if (playerId != null ? !validKitId(playerId) : !validKitId(teamId)) { res.sendStatus(400); return; }
  if (playerId == null) {
    const limit = await assertCanCreateWithinPlan(club,"players");
    if (!limit.ok) { res.status(limit.status).json(limit.body); return; }
  }
  const outcome = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"ftb-player-transfer:"+club}))`);
    let target: number;
    if (playerId != null) {
      const match = await tx.execute(sql`${candidates} ${scopeSql} AND id=${playerId} FOR UPDATE`);
      if (!match.rows.length) return null;
      const [existing] = await tx.select().from(playersTable).where(and(eq(playersTable.id,playerId),eq(playersTable.clubId,club)));
      const missing = Object.fromEntries(Object.entries(profile).filter(([key,value]) =>
        value !== null && value !== "" && (existing[key as keyof typeof profile] == null || existing[key as keyof typeof profile] === "")));
      if (Object.keys(missing).length) await tx.update(playersTable).set(missing).where(and(eq(playersTable.id,playerId),eq(playersTable.clubId,club)));
      target = playerId;
    } else {
      const match = await tx.execute(candidates);
      if (match.rows.length) return null;
      const { rows:[team] } = await tx.execute<{ id:number; section:string }>(sql`SELECT id,club_section AS section
        FROM teams WHERE club_id=${club} AND id=${teamId} ${scopeSql}`);
      if (!team) return null;
      const notes = latest.photo && /^data:image\/(?:png|jpeg|webp);base64,/.test(latest.photo)
        ? "[FTB_PLAYER_META]" + JSON.stringify({ imageUrl:latest.photo }) : null;
      const [created] = await tx.insert(playersTable).values({ ...profile, clubId:club, teamId:team.id, clubSection:team.section, notes })
        .returning({ id:playersTable.id });
      target = created.id;
    }
    for (const snapshot of snapshots) {
      await tx.execute(sql`INSERT INTO player_imported_archives (club_id,player_id,digest,snapshot)
        VALUES (${club},${target},${archiveDigest(snapshot)},${JSON.stringify(snapshot)}::jsonb) ON CONFLICT DO NOTHING`);
    }
    return target;
  });
  if (outcome === null) { res.status(409).json({ error:"Controlla annata e scheda esistente. Riapri l’anteprima se i dati sono cambiati." }); return; }
  res.status(201).json({ playerId:outcome });
});

router.get("/player-archive/history/:id", requireAuth, requireArchiveSecretary, async (req,res) => {
  const club = req.session.clubId!;
  const id = Number(req.params.id);
  if (!validKitId(id)) { res.sendStatus(400); return; }
  const sections = await resolveAllowedClubSections(req,undefined);
  const [player] = await db.select({ section:playersTable.clubSection }).from(playersTable)
    .where(and(eq(playersTable.clubId,club),eq(playersTable.id,id)));
  if (!player || (sections && !sections.includes(player.section))) { res.sendStatus(404); return; }
  res.set("Cache-Control","no-store").json(await readPlayerArchives(club,id));
});

export default router;
