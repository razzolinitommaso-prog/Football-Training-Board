import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { db, playersTable } from "@workspace/db";
import { sql } from "drizzle-orm";
import { parentPlayedMinutes } from "@workspace/api-zod";
import { motorTestHistory } from "./motor-test-storage";
import { readPlayerPhoto, supplementalTrainingTeam } from "./training-roster-policy";
import { ensureCallupRulesStorage } from "./callup-rule-storage";
import { ensureWarehouseKitSchema } from "./warehouse-kit";

export const archiveFormat = "ftb-player-archive";
export const archiveLimit = 64 * 1024 * 1024;
type Player = typeof playersTable.$inferSelect;
type Row = Record<string, unknown>;
export type PlayerArchive = {
  source: { club: string; clubId: number; playerId: number; exportedAt: string };
  profile: ReturnType<typeof portableProfile>;
  photo: string | null;
  history: Record<string, Row[]>;
};
const profileKeys = [
  "firstName", "lastName", "dateOfBirth", "nationality", "position", "jerseyNumber", "height", "weight", "phone", "email",
  "phoneOwnerType", "parentFirstName", "parentLastName", "parentPhone", "parentEmail", "parentRelation",
  "secondaryContactFirstName", "secondaryContactLastName", "secondaryContactPhone", "secondaryContactEmail",
  "secondaryContactRelation", "taxCode", "birthPlace", "address",
] as const;
function portableProfile(player: Player) {
  return Object.fromEntries(profileKeys.map(key => [key, player[key]])) as Pick<Player, typeof profileKeys[number]>;
}

let storage: Promise<string> | undefined;
export function ensurePlayerArchiveStorage() {
  storage ??= db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('ftb-player-archive'))`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS player_archive_signing (
      singleton boolean PRIMARY KEY CHECK (singleton), secret text NOT NULL
    )`);
    await tx.execute(sql`INSERT INTO player_archive_signing VALUES (true,${randomBytes(32).toString("hex")}) ON CONFLICT DO NOTHING`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS player_imported_archives (
      club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      player_id integer NOT NULL REFERENCES players(id) ON DELETE CASCADE,
      digest text NOT NULL, snapshot jsonb NOT NULL,
      PRIMARY KEY (club_id,player_id,digest)
    )`);
    const { rows } = await tx.execute<{ secret: string }>(sql`SELECT secret FROM player_archive_signing WHERE singleton`);
    return rows[0].secret;
  }).catch(error => { storage = undefined; throw error; });
  return storage;
}

export async function readPlayerArchives(clubId: number, playerId: number) {
  await ensurePlayerArchiveStorage();
  const result = await db.execute<{ snapshot: PlayerArchive }>(sql`SELECT snapshot FROM player_imported_archives
    WHERE club_id=${clubId} AND player_id=${playerId} ORDER BY snapshot->'source'->>'exportedAt' DESC`);
  return result.rows.map(row => row.snapshot);
}

export function archiveDigest(snapshot: PlayerArchive) {
  // The source identity and timestamp identify one immutable export across JSONB round-trips.
  return createHash("sha256").update(JSON.stringify([
    snapshot.source.clubId, snapshot.source.playerId, snapshot.source.exportedAt,
  ])).digest("hex");
}

export async function sealPlayerArchive(snapshots: PlayerArchive[]) {
  const secret = await ensurePlayerArchiveStorage();
  const payload = JSON.stringify(snapshots);
  return { format: archiveFormat, version: 1, payload, signature: createHmac("sha256", secret).update(payload).digest("hex") };
}

export async function openPlayerArchive(file: unknown): Promise<PlayerArchive[] | null> {
  const input = file as { format?: string; version?: number; payload?: string; signature?: string } | null;
  if (input?.format !== archiveFormat || input.version !== 1 || typeof input.payload !== "string"
    || typeof input.signature !== "string" || !/^[a-f0-9]{64}$/.test(input.signature)) return null;
  const secret = await ensurePlayerArchiveStorage();
  const expected = createHmac("sha256", secret).update(input.payload).digest();
  if (!timingSafeEqual(expected, Buffer.from(input.signature, "hex"))) return null;
  const snapshots = JSON.parse(input.payload) as PlayerArchive[];
  return snapshots.length ? snapshots : null;
}

export async function snapshotPlayer(player: Player, club: string): Promise<PlayerArchive> {
  const { clubId, id } = player;
  await Promise.all([ensureCallupRulesStorage(), ensureWarehouseKitSchema()]);
  const selectors = {
    registration: sql`SELECT r.status,r.registration_date AS date,s.name AS season FROM registrations r
      LEFT JOIN seasons s ON s.id=r.season_id AND s.club_id=r.club_id WHERE r.club_id=${clubId} AND r.player_id=${id}`,
    documents: sql`SELECT type,valid_from AS "validFrom",expiry_date AS "expiryDate",file_name AS "fileName",
      file_type AS "fileType",file_data AS "fileData",notes,created_at AS date FROM player_documents WHERE club_id=${clubId} AND player_id=${id}`,
    attendance: sql`SELECT s.title,s.scheduled_at AS date,t.name AS team,a.status,
      (SELECT ss.name FROM seasons ss WHERE ss.club_id=a.club_id AND s.scheduled_at::date BETWEEN ss.start_date AND ss.end_date ORDER BY ss.start_date DESC LIMIT 1) AS season,
      (SELECT r.conduct FROM training_conduct_reviews r WHERE r.club_id=a.club_id AND r.player_id=a.player_id AND r.session_id=s.id) AS conduct
      FROM training_attendances a JOIN training_sessions s ON s.id=a.training_session_id AND s.club_id=a.club_id
      LEFT JOIN teams t ON t.id=s.team_id AND t.club_id=s.club_id WHERE a.club_id=${clubId} AND a.player_id=${id} ORDER BY s.scheduled_at DESC`,
    payments: sql`SELECT amount,due_date AS "dueDate",payment_date AS "paymentDate",status,payment_type AS type,
      payment_method AS method,description,created_at AS date,
      (SELECT s.name FROM seasons s WHERE s.club_id=p.club_id AND coalesce(p.payment_date,p.due_date,p.created_at::date)
        BETWEEN s.start_date AND s.end_date ORDER BY s.start_date DESC LIMIT 1) AS season
      FROM player_payments p WHERE p.club_id=${clubId} AND p.player_id=${id}`,
    kit: sql`SELECT kit_assigned AS "kitAssigned",training_kit AS "trainingKit",match_kit AS "matchKit",created_at AS date
      FROM equipment_assignments WHERE club_id=${clubId} AND player_id=${id}`,
    kitDeliveries: sql`SELECT w.name,w.size,r.quantity,r.status,r.created_at AS date FROM warehouse_kit_requests r
      JOIN warehouse_items w ON w.id=r.item_id AND w.club_id=r.club_id WHERE r.club_id=${clubId} AND r.player_id=${id}`,
    fitness: sql`SELECT date,activity_type AS type,endurance,strength,speed,height_cm AS height,weight_kg AS weight,observed_role AS role,parent_note AS note FROM player_fitness_data WHERE club_id=${clubId} AND player_id=${id}`,
  };
  const history: Record<string, Row[]> = Object.fromEntries(await Promise.all(
    Object.entries(selectors).map(async ([key, query]) => [key, (await db.execute(query)).rows] as const),
  ));
  const optional = await db.execute<{ kitOrders: boolean; extraTime: boolean }>(sql`
    SELECT to_regclass('family_kit_orders') IS NOT NULL AS "kitOrders",
      to_regclass('extra_time_participants') IS NOT NULL AS "extraTime"`);
  if (optional.rows[0].kitOrders) {
    history.kitOrders = (await db.execute(sql`SELECT item_name AS name, size, quantity, original_cents AS "originalCents",
      proposed_cents AS "proposedCents",due_date AS "dueDate",state,created_at AS date,cancelled_at AS "cancelledAt"
      FROM family_kit_orders WHERE club_id=${clubId} AND player_id=${id}`)).rows;
  }
  if (optional.rows[0].extraTime) {
    history.extraTime = (await db.execute(sql`SELECT e.formula,a.share_cents AS "shareCents",e.created_at AS date
      FROM extra_time_packages e JOIN extra_time_participants a ON a.package_id=e.id
      WHERE e.club_id=${clubId} AND a.player_id=${id}`)).rows;
  }
  const callups = await db.execute<Row & { plan: Record<string, unknown> | null }>(sql`
    SELECT m.opponent, m.date, m.competition, s.name AS season, t.name AS team,c.status,m.match_plan AS plan
    FROM call_ups c JOIN matches m ON m.id=c.match_id
    LEFT JOIN seasons s ON s.id=m.season_id AND s.club_id=m.club_id
    LEFT JOIN teams t ON t.id=m.team_id AND t.club_id=m.club_id
    WHERE c.player_id=${id} AND m.club_id=${clubId} ORDER BY m.date DESC`);
  history.matches = callups.rows.map(({ plan, ...row }) => ({ ...row, minutes: parentPlayedMinutes(plan, id) }));
  history.motorTests = (await motorTestHistory(clubId, id, [player.teamId, supplementalTrainingTeam(player.notes)].filter((team): team is number => team !== null))).map(row => ({ ...row }));
  const teams = await db.execute(sql`SELECT t.name,s.name AS season FROM teams t LEFT JOIN seasons s ON s.id=t.season_id AND s.club_id=t.club_id
    WHERE t.id=${player.teamId} AND t.club_id=${clubId}`);
  history.teams = teams.rows;
  history.profileHistory = [
    { registered: player.registered, registrationNumber: player.registrationNumber, medicalCertificateExpiry: player.medicalCertificateExpiry },
    ...(player.profileHistory ? [player.profileHistory.entry, ...player.profileHistory.changes] : []),
  ];
  return { source: { club, clubId, playerId: id, exportedAt: new Date().toISOString() }, profile: portableProfile(player),
    photo: readPlayerPhoto(player.notes), history };
}
