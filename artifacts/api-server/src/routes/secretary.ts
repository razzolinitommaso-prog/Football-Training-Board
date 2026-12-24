import { ensureSocietyStorage } from "../lib/society-storage";
import { ensureWarehouseCatalog, saveWarehouseDetails, warehousePhoto, warehouseAudience, playerCatalogScope } from "../lib/warehouse-catalog";
import { isPlayerRequestNotification, PLAYER_REQUEST_PENDING } from "../lib/player-request-notifications";
import { isForecastPlayer, standaloneAnnualBalance, standaloneQuoteRows, registrationAnnualAdjustment } from "@workspace/api-zod";
import { supplementalTrainingTeam } from "../lib/training-roster-policy";
import { parseDocumentUpload } from "../lib/document-upload";
import { Router, type IRouter, type Request, type Response } from "express";
import {
  db,
  registrationsTable,
  playerPaymentsTable,
  playerPaymentKitItemsTable,
  playerDocumentsTable,
  equipmentAssignmentsTable,
  playersTable,
  platformAnnouncementsTable,
  trainingSessionsTable,
  matchesTable,
  teamsTable,
  seasonsTable,
  clubNotificationsTable,
  clubNotificationReadsTable,
  clubSecretarySharedFilesTable,
  warehouseItemsTable,
} from "@workspace/db";
import { eq, and, desc, gte, lte, asc, getTableColumns, inArray, notInArray, sql } from "drizzle-orm";
import { requireAuth, requireRole } from "../lib/auth";
import { extraTimeCatalog, extraTimeShareCents, trainingLocalDate, archivedPlayerStatuses } from "@workspace/api-zod";
import { ensureExtraTimeStorage } from "../lib/extra-time-storage";
import { reconcilePaymentAvailability } from "../lib/payment-availability";
import { preservePaymentKitRows, readPaymentKitRow, removePaymentKitRow, syncPaymentKitRow, type PaymentKitArticle } from "../lib/payment-kit";
import { normalizeSessionRole, resolveAllowedClubSections, getPlayerMeasurementTeamScope } from "../lib/club-scope";
import { calendarStaffMessage, encodeCalendarCommunication, readCalendarAudience } from "../lib/parent-calendar-communication";

import {
  advanceKitRequest, cleanKitSlots, ensureWarehouseKitSchema, KitRequestError,
  listKitRequests, lockKitPlayer, requestKitRow, validateKitLinks,
} from "../lib/warehouse-kit";

const router: IRouter = Router();
const requireRegistrationAccess = requireRole("admin", "secretary", "sporting_director");

const PAYMENT_VIEW_ROLES = new Set(["admin", "presidente", "director", "secretary"]);
const PAYMENT_EDIT_ROLES = new Set(["secretary"]);
const WAREHOUSE_VIEW_ROLES = new Set(["admin", "presidente", "director", "secretary", "sporting_director"]);
const WAREHOUSE_EDIT_ROLES = new Set(["secretary"]);
let ensuredClubNotificationTargetColumns = false;

async function ensureClubNotificationTargetColumns() {
  if (ensuredClubNotificationTargetColumns) return;
  await db.execute(sql`ALTER TABLE club_notifications ADD COLUMN IF NOT EXISTS target_audience TEXT NOT NULL DEFAULT 'all'`);
  await db.execute(sql`ALTER TABLE club_notifications ADD COLUMN IF NOT EXISTS target_roles JSONB NOT NULL DEFAULT '[]'::jsonb`);
  await db.execute(sql`ALTER TABLE club_notifications ADD COLUMN IF NOT EXISTS target_user_ids JSONB NOT NULL DEFAULT '[]'::jsonb`);
  ensuredClubNotificationTargetColumns = true;
}

const STAFF_NOTIFICATION_ROLES = new Set([
  "admin",
  "presidente",
  "director",
  "secretary",
  "sporting_director",
  "technical_director",
  "coach",
  "fitness_coach",
  "athletic_director",
]);

function notificationVisibleToUser(
  notification: typeof clubNotificationsTable.$inferSelect,
  userId: number,
  role?: string | null,
) {
  const normalizedRole = normalizeSessionRole(role);
  const row = notification as typeof notification & { targetAudience?: string | null; targetRoles?: unknown; targetUserIds?: unknown };
  const targetUserIds = Array.isArray(row.targetUserIds)
    ? row.targetUserIds.map((id: unknown) => Number(id)).filter((id: number) => Number.isInteger(id))
    : [];
  const targetRoles = Array.isArray(row.targetRoles)
    ? row.targetRoles.map((item: unknown) => normalizeSessionRole(String(item)))
    : [];

  if (isPlayerRequestNotification(notification.type, notification.title)) {
    if (notification.title === PLAYER_REQUEST_PENDING) return targetRoles.includes(normalizedRole);
    return normalizedRole === "coach" && targetUserIds.includes(userId);
  }

  if (notification.createdByUserId === userId) return true;
  if (targetUserIds.length > 0) return targetUserIds.includes(userId);
  if (targetRoles.length > 0) return targetRoles.includes(normalizedRole);
  if (row.targetAudience === "staff") return STAFF_NOTIFICATION_ROLES.has(normalizedRole);
  if (row.targetAudience === "parents") return false;

  return true;
}

function canViewFinancials(role?: string | null): boolean {
  return PAYMENT_VIEW_ROLES.has(normalizeSessionRole(role));
}

function canEditFinancials(role?: string | null): boolean {
  return PAYMENT_EDIT_ROLES.has(normalizeSessionRole(role));
}

function canViewWarehouse(role?: string | null): boolean {
  return WAREHOUSE_VIEW_ROLES.has(normalizeSessionRole(role));
}

function canEditWarehouse(role?: string | null): boolean {
  return WAREHOUSE_EDIT_ROLES.has(normalizeSessionRole(role));
}

function cleanNumber(value: unknown, fallback = 0) {
  const n = Number(value ?? fallback);
  return Number.isFinite(n) ? n : fallback;
}

function cleanPrice(value: unknown) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function warehouseSlugPart(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 18);
}

function makeWarehouseCode(section: string, name: string, category?: string | null, size?: string | null) {
  const prefix = section === "field" ? "CAMPO" : "ABB";
  return [prefix, warehouseSlugPart(category || name), warehouseSlugPart(size || "")]
    .filter(Boolean)
    .join("-");
}

function makeWarehouseItemType(section: string, itemType: unknown, name: string, category?: string | null) {
  const explicit = itemType ? String(itemType).trim() : "";
  if (["registration_fee", "annual_fee", "insurance_fee", "shuttle_fee", "kit", "inventory"].includes(explicit)) return explicit;
  const label = `${category ?? ""} ${name}`.toLowerCase();
  if (label.includes("assicur")) return "insurance_fee";
  if (label.includes("pulmino")) return "shuttle_fee";
  if (label.includes("quota") || label.includes("annuale") || label.includes("iscrizione")) return "annual_fee";
  return section === "apparel" && label.includes("kit") ? "kit" : "inventory";
}

function todayDateOnly(): string {
  return new Date().toISOString().slice(0, 10);
}

async function ensureClubNotificationUserState(notificationId: number, userId: number, trashed: boolean) {
  const [existing] = await db
    .select()
    .from(clubNotificationReadsTable)
    .where(and(
      eq(clubNotificationReadsTable.notificationId, notificationId),
      eq(clubNotificationReadsTable.userId, userId),
    ))
    .limit(1);

  const nextState = {
    isTrashed: trashed,
    trashedAt: trashed ? new Date() : null,
  };

  if (existing) {
    await db
      .update(clubNotificationReadsTable)
      .set(nextState)
      .where(eq(clubNotificationReadsTable.id, existing.id));
    return;
  }

  await db.insert(clubNotificationReadsTable).values({
    notificationId,
    userId,
    ...nextState,
  });
}

async function withPlayerName<T extends { playerId: number; clubId: number }>(records: T[]) {
  return Promise.all(records.map(async (r) => {
    const [player] = await db.select().from(playersTable).where(and(eq(playersTable.id, r.playerId), eq(playersTable.clubId, r.clubId)));
    return { ...r, playerName: player ? `${player.firstName} ${player.lastName}` : null };
  }));
}

async function getScopedPlayerIds(req: Request, clubId: number): Promise<number[] | null> {
  const sections = await resolveAllowedClubSections(req, typeof req.query.section === "string" ? req.query.section : undefined);
  if (!sections) return null;
  if (sections.length === 0) return [];
  const rows = await db.select({ id: playersTable.id }).from(playersTable)
    .where(and(eq(playersTable.clubId, clubId), inArray(playersTable.clubSection, sections)));
  return rows.map(r => r.id);
}

router.get("/registrations", requireRegistrationAccess, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  let where: any = eq(registrationsTable.clubId, clubId);
  const scopedPlayerIds = await getScopedPlayerIds(req, clubId);
  if (scopedPlayerIds) {
    const ids = scopedPlayerIds;
    where = ids.length > 0
      ? and(eq(registrationsTable.clubId, clubId), inArray(registrationsTable.playerId, ids))
      : and(eq(registrationsTable.clubId, clubId), sql`false`);
  }
  const records = await db.select().from(registrationsTable).where(where).orderBy(desc(registrationsTable.createdAt));
  res.json(await withPlayerName(records));
});

router.post("/registrations", requireRegistrationAccess, async (req, res): Promise<void> => {
  const { playerId, seasonId, status, registrationDate, notes } = req.body;
  const clubId = req.session.clubId!;
  const playerKey = Number(playerId);
  const seasonKey = seasonId == null ? null : Number(seasonId);
  if (!Number.isSafeInteger(playerKey) || playerKey <= 0 || (seasonKey !== null && (!Number.isSafeInteger(seasonKey) || seasonKey <= 0))) {
    res.status(400).json({ error: "Giocatore o stagione non validi" }); return;
  }
  const scope = await getScopedPlayerIds(req, clubId);
  const [player] = await db.select({ id: playersTable.id }).from(playersTable)
    .where(and(eq(playersTable.id, playerKey), eq(playersTable.clubId, clubId)));
  const [season] = seasonKey === null ? [] : await db.select({ id: seasonsTable.id }).from(seasonsTable)
    .where(and(eq(seasonsTable.id, seasonKey), eq(seasonsTable.clubId, clubId)));
  if (!player || (scope && !scope.includes(playerKey)) || (seasonKey !== null && !season)) {
    res.sendStatus(404); return;
  }
  const [record] = await db.insert(registrationsTable).values({
    clubId, playerId: playerKey, seasonId: seasonKey,
    status: status ?? "pending", registrationDate: registrationDate ?? null, notes: notes ?? null,
  }).returning();
  res.status(201).json(record);
});

router.patch("/registrations/:id", requireRegistrationAccess, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const { status, registrationDate, notes } = req.body;
  const updates: Record<string, unknown> = {};
  if (status !== undefined) updates.status = status;
  if (registrationDate !== undefined) updates.registrationDate = registrationDate;
  if (notes !== undefined) updates.notes = notes;
  const scope = await getScopedPlayerIds(req, req.session.clubId!);
  const playerFilter = scope ? (scope.length ? inArray(registrationsTable.playerId, scope) : sql`false`) : undefined;
  const [record] = await db.update(registrationsTable).set(updates)
    .where(and(eq(registrationsTable.id, id), eq(registrationsTable.clubId, req.session.clubId!), playerFilter)).returning();
  if (!record) { res.status(404).json({ error: "Not found" }); return; }
  res.json(record);
});

router.delete("/registrations/:id", requireRegistrationAccess, async (req, res): Promise<void> => {
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const scope = await getScopedPlayerIds(req, req.session.clubId!);
  const playerFilter = scope ? (scope.length ? inArray(registrationsTable.playerId, scope) : sql`false`) : undefined;
  await db.delete(registrationsTable).where(and(eq(registrationsTable.id, id), eq(registrationsTable.clubId, req.session.clubId!), playerFilter));
  res.sendStatus(204);
});

let paymentKitSchema: Promise<unknown> | undefined;
export function ensurePaymentKitSchema() {
  paymentKitSchema ??= db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73319822)`);
    await tx.execute(sql`
      CREATE TABLE IF NOT EXISTS player_payment_kit_items (
        payment_id INTEGER PRIMARY KEY REFERENCES player_payments(id) ON DELETE CASCADE,
        article JSONB NOT NULL
      )
    `);
  }).catch(error => {
    paymentKitSchema = undefined;
    throw error;
  });
  return paymentKitSchema;
}

let receiptTimeSchema: Promise<unknown> | undefined;
function ensureReceiptTimeSchema() {
  receiptTimeSchema ??= db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73319823)`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS player_payment_receipt_times (
      payment_id integer PRIMARY KEY REFERENCES player_payments(id) ON DELETE CASCADE,
      receipt_date date NOT NULL,
      receipt_time time NOT NULL
    )`);
  }).catch(error => { receiptTimeSchema = undefined; throw error; });
  return receiptTimeSchema;
}

function validReceiptTime(value: unknown) {
  return value == null || (typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value));
}

async function writeReceiptTime(tx: Pick<typeof db, "execute">, id: number, date: string | null, time?: string | null) {
  if (time && date) {
    await tx.execute(sql`INSERT INTO player_payment_receipt_times (payment_id, receipt_date, receipt_time)
      VALUES (${id}, ${date}::date, ${time}::time) ON CONFLICT (payment_id) DO UPDATE
      SET receipt_date = EXCLUDED.receipt_date, receipt_time = EXCLUDED.receipt_time`);
  } else {
    await tx.execute(sql`DELETE FROM player_payment_receipt_times WHERE payment_id = ${id}
      AND (${time === null || !date} OR receipt_date IS DISTINCT FROM ${date}::date)`);
  }
}

async function paymentKitArticle(clubId: number, itemId: number, playerId?: number) {
  await ensureWarehouseCatalog();
  const [article] = await db.select({
    id: warehouseItemsTable.id, name: warehouseItemsTable.name,
    code: warehouseItemsTable.code, size: warehouseItemsTable.size,
  }).from(warehouseItemsTable)
    .leftJoin(sql`warehouse_catalog_details d`, sql`d.item_id=${warehouseItemsTable.id}`).where(and(
    eq(warehouseItemsTable.clubId, clubId), eq(warehouseItemsTable.id, itemId),
    playerId === undefined ? undefined : playerCatalogScope(clubId, playerId),
    eq(warehouseItemsTable.section, "apparel"), eq(warehouseItemsTable.isActive, 1),
    sql`${warehouseItemsTable.itemType} NOT IN ('annual_fee', 'registration_fee', 'insurance_fee', 'shuttle_fee')`,
  ));
  return article;
}

router.get("/player-payments/overdue-players", requireAuth, async (req, res): Promise<void> => {
  if (!canViewFinancials(req.session.role) || !req.session.clubId) { res.sendStatus(403); return; }
  const clubId = req.session.clubId;
  const seasonId = req.query.seasonId === undefined ? undefined : Number(req.query.seasonId);
  if (seasonId !== undefined && (!Number.isSafeInteger(seasonId) || seasonId <= 0)) {
    res.status(400).json({ error: "Stagione non valida." }); return;
  }
  const scope = await getScopedPlayerIds(req, clubId);
  if (scope && !scope.length) { res.json({ enrolledIds: [], overdueIds: [] }); return; }
  const enrolled = await db.select({ id: playersTable.id }).from(playersTable).where(and(
    eq(playersTable.clubId, clubId),
    scope ? inArray(playersTable.id, scope) : undefined,
    notInArray(playersTable.status, [...archivedPlayerStatuses, "training_trial"]),
    sql`(${playersTable.registered} IS TRUE OR EXISTS (
      SELECT 1 FROM ${registrationsTable} r
      WHERE r.club_id = ${clubId} AND r.player_id = ${playersTable.id} AND r.status = 'approved'
        ${seasonId === undefined ? sql`AND r.season_id IS NULL` : sql`AND (r.season_id IS NULL OR r.season_id = ${seasonId})`}
    ))`,
  ));
  const enrolledIds = enrolled.map(player => player.id);
  const overdue = enrolledIds.length ? await db.selectDistinct({ playerId: playerPaymentsTable.playerId })
    .from(playerPaymentsTable).where(and(
      eq(playerPaymentsTable.clubId, clubId), inArray(playerPaymentsTable.playerId, enrolledIds),
      sql`${playerPaymentsTable.status} <> 'paid' AND ${playerPaymentsTable.amount} > 0
        AND (${playerPaymentsTable.status} = 'overdue' OR ${playerPaymentsTable.dueDate} < ${trainingLocalDate()}::date)`,
    )) : [];
  res.json({ enrolledIds, overdueIds: overdue.map(row => row.playerId) });
});

router.get("/player-payments", requireAuth, async (req, res): Promise<void> => {
  if (!canViewFinancials(req.session.role)) {
    res.status(403).json({ error: "Non autorizzato a vedere i pagamenti" });
    return;
  }
  const clubId = req.session.clubId!;
  let where: any = eq(playerPaymentsTable.clubId, clubId);
  const scopedPlayerIds = await getScopedPlayerIds(req, clubId);
  if (scopedPlayerIds) {
    const ids = scopedPlayerIds;
    where = ids.length > 0
      ? and(eq(playerPaymentsTable.clubId, clubId), inArray(playerPaymentsTable.playerId, ids))
      : and(eq(playerPaymentsTable.clubId, clubId), sql`false`);
  }
  await Promise.all([ensurePaymentKitSchema(), ensureReceiptTimeSchema()]);
  const records = await db.select({
    ...getTableColumns(playerPaymentsTable),
    forecastEligible: sql<boolean>`(NOT coalesce(${playersTable.isTest},false) AND coalesce(${playersTable.registered},false) AND ${playersTable.status} NOT IN ('withdrawn','not_renewed','transferred','retired_definitive','clearance_transfer','training_trial'))`,
    isTest: playersTable.isTest,
    kitArticle: playerPaymentKitItemsTable.article,
    playerName: sql<string | null>`${playersTable.firstName} || ' ' || ${playersTable.lastName}`,
    teamId: teamsTable.id,
    teamName: teamsTable.name,
    teamSeason: seasonsTable.name,
    playerNotes: playersTable.notes,
    paymentTime: sql<string | null>`(SELECT to_char(receipt_time, 'HH24:MI') FROM player_payment_receipt_times
      WHERE payment_id = ${playerPaymentsTable.id} AND receipt_date = ${playerPaymentsTable.paymentDate}
      AND ${playerPaymentsTable.status} = 'paid')`,
  }).from(playerPaymentsTable)
    .leftJoin(playerPaymentKitItemsTable, eq(playerPaymentKitItemsTable.paymentId, playerPaymentsTable.id))
    .leftJoin(playersTable, and(eq(playersTable.id, playerPaymentsTable.playerId), eq(playersTable.clubId, playerPaymentsTable.clubId)))
    .leftJoin(teamsTable, and(eq(teamsTable.id, playersTable.teamId), eq(teamsTable.clubId, playerPaymentsTable.clubId)))
    .leftJoin(seasonsTable, and(eq(seasonsTable.id, teamsTable.seasonId), eq(seasonsTable.clubId, playerPaymentsTable.clubId)))
    .where(where).orderBy(desc(playerPaymentsTable.createdAt));
  res.json(records.filter(p=>!p.isTest).map(({ playerNotes, ...payment }) => ({ ...payment, supplementalTeamId: supplementalTrainingTeam(playerNotes) })));
});

const receiptMethods = new Set(["cash", "card", "bank_transfer"]);

function validReceiptMethod(value: unknown): value is string {
  return typeof value === "string" && receiptMethods.has(value);
}

router.post("/player-payments", requireAuth, async (req, res): Promise<void> => {
  if (!canEditFinancials(req.session.role)) {
    res.status(403).json({ error: "Solo la segreteria puo modificare quote e rate" });
    return;
  }
  const { playerId, amount, dueDate, status, paymentDate, description, paymentType, installmentNumber, totalInstallments, annualFeeTotal, availabilityBlocking, paymentMethod, kitItemId, paymentTime, kitQuantity, kitSlot } = req.body;
  if (!validReceiptTime(paymentTime) || (paymentTime && status !== "paid")) { res.status(400).json({ error: "Orario di incasso non valido." }); return; }
  if (!playerId || amount == null) { res.status(400).json({ error: "playerId and amount required" }); return; }
  if (status === "paid" && !validReceiptMethod(paymentMethod)) {
    res.status(400).json({ error: "Indica il metodo di incasso." });
    return;
  }
  const clubId = req.session.clubId!;
  const [player] = await db.select({ id: playersTable.id }).from(playersTable)
    .where(and(eq(playersTable.id, Number(playerId)), eq(playersTable.clubId, clubId))).limit(1);
  if (!player) { res.status(404).json({ error: "Giocatore non trovato." }); return; }
  const guardedQuote = ["registration_fee", "annual_fee", "annual_fee_installment"].includes(paymentType ?? "annual_fee_installment");
  const paidDate = status === "paid" ? paymentDate || new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" }) : null;
  if (paidDate !== null && !isPaymentPlanDate(paidDate)) {
    res.status(400).json({ error: "Data di incasso non valida." });
    return;
  }
  if (paymentType === "kit_article" || (kitItemId !== undefined && (paymentType !== "kit_payment" || !validKitId(kitItemId) ||
      !(paymentPlanCents(amount) > 0) || (status !== "paid" && (status !== "pending" || !isPaymentPlanDate(dueDate)))))) {
    res.status(400).json({ error: "Controlla articolo, importo, stato e scadenza del kit." }); return;
  }
  const scope = kitItemId !== undefined ? await getScopedPlayerIds(req, clubId) : null;
  if (scope && !scope.includes(player.id)) { res.status(404).json({ error: "Giocatore non trovato." }); return; }
  const article = kitItemId !== undefined ? await paymentKitArticle(clubId, kitItemId, player.id) : undefined;
  if (kitItemId !== undefined && !article) { res.status(404).json({ error: "Articolo kit non più disponibile." }); return; }
  const kitDescription = article ? ["Kit", article.name, article.size, typeof description === "string" ? description.trim() : ""].filter(Boolean).join(" · ") : null;
  const values = {
    clubId, playerId: player.id, amount: Number(amount),
    dueDate: dueDate ?? null, status: status ?? "pending", description: kitDescription ?? description ?? null,
    paymentDate: paidDate,
    paymentType: article ? "kit_article" : paymentType ?? "annual_fee_installment",
    installmentNumber: installmentNumber ? Number(installmentNumber) : null,
    totalInstallments: totalInstallments ? Number(totalInstallments) : null,
    annualFeeTotal: annualFeeTotal != null ? Number(annualFeeTotal) : null,
    availabilityBlocking: availabilityBlocking === 0 || availabilityBlocking === false ? 0 : 1,
    paymentMethod: status === "paid" ? paymentMethod : null,
  };
  if (article) await Promise.all([ensurePaymentKitSchema(), ensureWarehouseKitSchema()]);
  if (paymentTime) await ensureReceiptTimeSchema();
  try {
  const record = article || paymentTime || guardedQuote ? await db.transaction(async tx => {
    if (guardedQuote) {
      await tx.select({id:playersTable.id}).from(playersTable).where(and(eq(playersTable.clubId,clubId),eq(playersTable.id,player.id))).for("update");
      const quotes = await tx.select().from(playerPaymentsTable).where(and(eq(playerPaymentsTable.clubId,clubId),eq(playerPaymentsTable.playerId,player.id)));
      const conflicting = paymentType === "registration_fee"
        ? standaloneQuoteRows(quotes).some(row => row.paymentType !== "registration_fee")
        : quotes.some(row => row.paymentType === "registration_fee");
      if (conflicting && paymentType === "registration_fee" && req.body.registrationWithinAnnual === true) {
        const signature = (rows: {id:number;amount:number;status:string}[]) => JSON.stringify(rows.map(row=>[row.id,Math.round(Number(row.amount)*100),row.status]).sort((a,b)=>Number(a[0])-Number(b[0])));
        if (!Array.isArray(req.body.expectedQuoteRows) || signature(standaloneQuoteRows(quotes)) !== signature(req.body.expectedQuoteRows)) throw new KitRequestError(409,"Le quote sono cambiate: ricarica prima di registrare l’iscrizione.");
        try {
          if (!(paymentPlanCents(amount)>0)) throw new Error("Importo iscrizione non valido.");
          const adjustment = registrationAnnualAdjustment(quotes,Number(amount));
          if (!adjustment?.pendingId) throw new Error("Nessun residuo annuale da ripartire: verifica il piano quote.");
          await tx.update(playerPaymentsTable).set({amount:adjustment.residual}).where(eq(playerPaymentsTable.id,adjustment.pendingId));
        } catch(error) { throw new KitRequestError(409,error instanceof Error ? error.message : "Iscrizione non registrata."); }
      } else if (conflicting) throw new KitRequestError(409,"L’iscrizione è inclusa nell’annuale. Usa Totale quota annuale oppure aggiorna il piano quote: non aggiungere due debiti indipendenti.");
    }
    if (article) await lockKitPlayer(tx, clubId, player.id);
    const [payment] = await tx.insert(playerPaymentsTable).values(values).returning();
    const linked = article ? await syncPaymentKitRow(tx, clubId, payment, article, { quantity: kitQuantity, slotKey: kitSlot }) : undefined;
    if (paymentTime) await writeReceiptTime(tx, payment.id, paidDate, paymentTime);
    return { ...payment, kitArticle: linked?.article, paymentTime: paymentTime ?? null };
  }) : (await db.insert(playerPaymentsTable).values(values).returning())[0];
  await reconcilePaymentAvailability(clubId, player.id, undefined, status === "paid");
  res.status(201).json(record);
  } catch (error) { if (!sendKitError(res, error)) throw error; }
});

router.post("/player-payments/annual-total", requireAuth, async (req, res): Promise<void> => {
  if (!canEditFinancials(req.session.role)) { res.sendStatus(403); return; }
  const clubId = req.session.clubId!;
  const { playerId, total, dueDate, expectedQuoteRows, description } = req.body ?? {};
  if (!validKitId(playerId) || !(paymentPlanCents(total) > 0) || !isPaymentPlanDate(dueDate) || !Array.isArray(expectedQuoteRows)) {
    res.status(400).json({ error: "Controlla totale annuale, giocatore e scadenza." }); return;
  }
  const scope = await getScopedPlayerIds(req, clubId);
  if (scope && !scope.includes(playerId)) { res.sendStatus(404); return; }
  const fingerprint = (rows: { id: number; amount: number; status: string }[]) => JSON.stringify(rows.map(row => [row.id, Math.round(Number(row.amount) * 100), row.status]).sort((a,b) => Number(a[0])-Number(b[0])));
  try {
    const record = await db.transaction(async tx => {
      // Lock the parent so two annual-total requests cannot create duplicate residuals.
      const [player] = await tx.select({ id: playersTable.id }).from(playersTable).where(and(eq(playersTable.clubId, clubId),eq(playersTable.id,playerId))).for("update");
      if (!player) throw new Error("Giocatore non trovato.");
      const rows = await tx.select().from(playerPaymentsTable).where(and(eq(playerPaymentsTable.clubId,clubId),eq(playerPaymentsTable.playerId,playerId))).for("update");
      if (fingerprint(standaloneQuoteRows(rows)) !== fingerprint(expectedQuoteRows)) throw new Error("Le quote sono cambiate: ricarica i pagamenti prima di confermare.");
      const balance = standaloneAnnualBalance(rows, Number(total));
      if (!balance.residual) throw new Error("La quota annuale è già interamente registrata: non occorre aggiungere un movimento.");
      if (balance.pendingId) {
        return (await tx.update(playerPaymentsTable).set({ amount:balance.residual,annualFeeTotal:Number(total),dueDate })
          .where(and(eq(playerPaymentsTable.clubId,clubId),eq(playerPaymentsTable.id,balance.pendingId))).returning())[0];
      }
      return (await tx.insert(playerPaymentsTable).values({clubId,playerId,amount:balance.residual,annualFeeTotal:Number(total),dueDate,status:"pending",paymentType:"annual_fee_installment",description:typeof description === "string" ? description.trim() || "Saldo quota annuale" : "Saldo quota annuale",availabilityBlocking:1}).returning())[0];
    });
    await reconcilePaymentAvailability(clubId,playerId);
    res.json(record);
  } catch (error) {
    res.status(409).json({error:error instanceof Error ? error.message : "Totale annuale non aggiornato."});
  }
});

router.patch("/player-payments/:id/kit-item", requireAuth, async (req, res): Promise<void> => {
  if (!canEditFinancials(req.session.role)) { res.status(403).json({ error: "Solo la Segreteria può collegare l’articolo." }); return; }
  const id = Number(req.params.id);
  const itemId = req.body?.kitItemId;
  if (!validKitId(id) || !validKitId(itemId)) { res.status(400).json({ error: "Seleziona un articolo del kit." }); return; }
  const clubId = req.session.clubId!;
  const scope = await getScopedPlayerIds(req, clubId);
  const article = await paymentKitArticle(clubId, itemId);
  if (!article) { res.status(404).json({ error: "Articolo kit non più disponibile." }); return; }
  await Promise.all([ensurePaymentKitSchema(), ensureWarehouseKitSchema()]);
  try {
  const record = await db.transaction(async tx => {
    const [owner] = await tx.select({ playerId: playerPaymentsTable.playerId }).from(playerPaymentsTable)
      .where(and(eq(playerPaymentsTable.id, id), eq(playerPaymentsTable.clubId, clubId)));
    if (!owner || (scope && !scope.includes(owner.playerId))) return null;
    await lockKitPlayer(tx, clubId, owner.playerId);
    const [payment] = await tx.select().from(playerPaymentsTable).where(and(
      eq(playerPaymentsTable.id, id), eq(playerPaymentsTable.clubId, clubId),
      eq(playerPaymentsTable.paymentType, "kit_payment"), sql`${playerPaymentsTable.installmentNumber} IS NULL`,
    )).for("update");
    if (!payment || (scope && !scope.includes(payment.playerId))) return null;
    const title = `Kit · ${article.name}${article.size ? " · " + article.size : ""}`;
    const note = payment.description?.trim();
    const description = note && !["kit", "kit giocatore"].includes(note.toLocaleLowerCase("it")) ? title + " · " + note : title;
    const [updated] = await tx.update(playerPaymentsTable).set({ paymentType: "kit_article", description })
      .where(eq(playerPaymentsTable.id, id)).returning();
    const linked = await syncPaymentKitRow(tx, clubId, updated, article, { quantity: req.body.kitQuantity, slotKey: req.body.kitSlot });
    return { ...updated, kitArticle: linked.article };
  });
  if (!record) { res.status(404).json({ error: "Movimento kit non collegabile o già collegato." }); return; }
  res.json(record);
  } catch (error) { if (!sendKitError(res, error)) throw error; }
});

router.get("/player-payments/:id/kit-order", requireAuth, async (req, res): Promise<void> => {
  if (!canViewFinancials(req.session.role)) { res.sendStatus(403); return; }
  const id = Number(req.params.id), clubId = req.session.clubId!;
  if (!validKitId(id)) { res.sendStatus(400); return; }
  await Promise.all([ensurePaymentKitSchema(), ensureWarehouseKitSchema()]);
  const [record] = await db.select({ payment: getTableColumns(playerPaymentsTable), article: playerPaymentKitItemsTable.article })
    .from(playerPaymentsTable).innerJoin(playerPaymentKitItemsTable, eq(playerPaymentKitItemsTable.paymentId, playerPaymentsTable.id))
    .where(and(eq(playerPaymentsTable.id, id), eq(playerPaymentsTable.clubId, clubId), eq(playerPaymentsTable.paymentType, "kit_article")));
  const scope = await getScopedPlayerIds(req, clubId);
  if (!record || (scope && !scope.includes(record.payment.playerId))) { res.sendStatus(404); return; }
  const { row } = await readPaymentKitRow(db, clubId, record.payment.playerId, id);
  const requests = (await listKitRequests(clubId, record.payment.playerId)).filter(line => line.rowKey === `payment:${id}` && !line.archived);
  res.json({ ...record, row: row ?? null, requests });
});

router.post("/player-payments/:id/kit-order", requireAuth, async (req, res): Promise<void> => {
  if (!canEditFinancials(req.session.role)) { res.sendStatus(403); return; }
  const id = Number(req.params.id), clubId = req.session.clubId!;
  if (!validKitId(id)) { res.sendStatus(400); return; }
  const scope = await getScopedPlayerIds(req, clubId);
  await Promise.all([ensurePaymentKitSchema(), ensureWarehouseKitSchema()]);
  try {
    const linked = await db.transaction(async tx => {
      const [owner] = await tx.select({ playerId: playerPaymentsTable.playerId }).from(playerPaymentsTable)
        .where(and(eq(playerPaymentsTable.id, id), eq(playerPaymentsTable.clubId, clubId)));
      if (!owner || (scope && !scope.includes(owner.playerId))) throw new KitRequestError(404, "Movimento non trovato.");
      await lockKitPlayer(tx, clubId, owner.playerId);
      const [record] = await tx.select({ payment: getTableColumns(playerPaymentsTable), article: playerPaymentKitItemsTable.article })
        .from(playerPaymentsTable).innerJoin(playerPaymentKitItemsTable, eq(playerPaymentKitItemsTable.paymentId, playerPaymentsTable.id))
        .where(and(eq(playerPaymentsTable.id, id), eq(playerPaymentsTable.clubId, clubId), eq(playerPaymentsTable.paymentType, "kit_article"))).for("update", { of: playerPaymentsTable });
      if (!record) throw new KitRequestError(404, "Collega prima un articolo al movimento kit.");
      return syncPaymentKitRow(tx, clubId, record.payment, record.article, req.body ?? {});
    });
    res.json(linked);
  } catch (error) { if (!sendKitError(res, error)) throw error; }
});

const paymentPlanTypes = new Set([
  "registration_fee", "annual_fee", "annual_fee_installment", "insurance_fee", "shuttle_monthly",
  "kit_payment", "player_total_installment",
]);
const depositPurposes = new Set(["Generale", "Iscrizione", "Quota annuale", "Assicurazione", "Kit", "Pulmino", "Extra Time"]);

function paymentPlanCents(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 20000
    ? Math.round(value * 100) : Number.NaN;
}

function isPaymentPlanDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

type ExtraTimeMovement = { amount: number; status: "paid" | "pending"; date: string; method?: string };
type ExtraTimeParticipant = { playerId: number; movements: ExtraTimeMovement[] };
type PaymentTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function validExtraTimeMovement(movement: ExtraTimeMovement) {
  return movement && paymentPlanCents(movement.amount) > 0 && isPaymentPlanDate(movement.date) &&
    ["paid", "pending"].includes(movement.status) && (movement.status !== "paid" || validReceiptMethod(movement.method));
}

async function insertExtraTimeMovements(tx: PaymentTransaction, clubId: number, playerId: number, participantId: number, name: string, movements: ExtraTimeMovement[]) {
  if (!movements.length) return;
  const payments = await tx.insert(playerPaymentsTable).values(movements.map(movement => ({
    clubId, playerId, amount: paymentPlanCents(movement.amount) / 100,
    paymentType: "extra_time_fee", status: movement.status, description: `Extra Time · ${name}`,
    dueDate: movement.status === "pending" ? movement.date : null,
    paymentDate: movement.status === "paid" ? movement.date : null,
    paymentMethod: movement.status === "paid" ? movement.method : null,
  }))).returning({ id: playerPaymentsTable.id });
  await tx.execute(sql`
    INSERT INTO extra_time_receipts (participant_id, payment_id)
    VALUES ${sql.join(payments.map(payment => sql`(${participantId}, ${payment.id})`), sql`, `)}
  `);
}

const activeExtraTimeCoach = (club: number, user: number | ReturnType<typeof sql>) => sql`
  EXISTS (SELECT 1 FROM club_memberships m WHERE m.club_id=${club} AND m.user_id=${user} AND m.role='coach')
  AND NOT EXISTS (SELECT 1 FROM member_dismissals m WHERE m.club_id=${club} AND m.user_id=${user}
    AND m.role='coach' AND m.effective_date<=CURRENT_DATE)`;

router.get("/extra-time/coaches/:id", requireAuth, async (req, res) => {
  const club = req.session.clubId;
  const user = Number(req.params.id);
  if (!club || normalizeSessionRole(req.session.role) !== "secretary") { res.sendStatus(403); return; }
  if (!validKitId(user)) { res.sendStatus(400); return; }
  await ensureExtraTimeStorage();
  const result = await db.execute(sql`
    SELECT t.id,t.name,t.club_section AS section, (a.team_id IS NOT NULL) AS assigned
    FROM teams t LEFT JOIN extra_time_coach_teams a ON a.club_id=t.club_id AND a.team_id=t.id AND a.coach_id=${user}
    WHERE t.club_id=${club} ORDER BY t.club_section,t.name
  `);
  res.json(result.rows);
});

router.put("/extra-time/coaches/:id", requireAuth, async (req, res) => {
  const club = req.session.clubId;
  const user = Number(req.params.id);
  if (!club || normalizeSessionRole(req.session.role) !== "secretary") { res.sendStatus(403); return; }
  const ids = req.body?.teamIds;
  if (!validKitId(user) || !Array.isArray(ids) || ids.length > 200 || ids.some(id => !validKitId(id)) || new Set(ids).size !== ids.length) {
    res.sendStatus(400); return;
  }
  await Promise.all([ensureExtraTimeStorage(), ensureSocietyStorage()]);
  const outcome = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"extra-time-coach:" + club + ":" + user}))`);
    const { rows } = await tx.execute(sql`SELECT 1 WHERE ${activeExtraTimeCoach(club,user)}`);
    if (!rows.length) return 404;
    if (ids.length) {
      const teams = await tx.select({ id: teamsTable.id }).from(teamsTable)
        .where(and(eq(teamsTable.clubId,club),inArray(teamsTable.id,ids)));
      if (teams.length !== ids.length) return 400;
    }
    await tx.execute(sql`DELETE FROM extra_time_coach_teams WHERE club_id=${club} AND coach_id=${user}`);
    for (const team of ids) await tx.execute(sql`INSERT INTO extra_time_coach_teams VALUES (${club},${user},${team})`);
    await tx.execute(sql`UPDATE extra_time_requests r SET coach_id=NULL FROM players p
      WHERE r.club_id=${club} AND r.coach_id=${user} AND r.package_id IS NULL AND p.id=r.player_id
        AND NOT EXISTS (SELECT 1 FROM extra_time_coach_teams a WHERE a.club_id=r.club_id AND a.coach_id=${user} AND a.team_id=p.team_id)`);
    await tx.execute(sql`UPDATE extra_time_requests r SET target_coach_id=NULL,sent_at=NULL FROM players p
      WHERE r.club_id=${club} AND r.target_coach_id=${user} AND r.package_id IS NULL AND p.id=r.player_id
        AND NOT EXISTS (SELECT 1 FROM extra_time_coach_teams a WHERE a.club_id=r.club_id AND a.coach_id=${user} AND a.team_id=p.team_id)`);
    return 204;
  });
  res.sendStatus(outcome);
});

router.get("/extra-time/coach/requests", requireAuth, async (req, res) => {
  const { clubId: club, userId: user } = req.session;
  if (!club || !user || normalizeSessionRole(req.session.role) !== "coach") { res.sendStatus(403); return; }
  await Promise.all([ensureExtraTimeStorage(), ensureSocietyStorage()]);
  const assignments = await db.execute(sql`SELECT 1 FROM extra_time_coach_teams a WHERE a.club_id=${club}
    AND a.coach_id=${user} AND ${activeExtraTimeCoach(club,user)} LIMIT 1`);
  if (!assignments.rows.length) { res.json({ enabled:false, requests:[] }); return; }
  const result = await db.execute(sql`SELECT r.id,r.formula,r.availability,t.name AS "teamName",
    concat_ws(' ',p.first_name,p.last_name) AS "playerName",(r.coach_id=${user}) AS confirmed, r.slot_day::text AS "slotDay",
    to_char(r.slot_time,'HH24:MI') AS "slotTime",r.slot_space AS "slotSpace"
    FROM extra_time_requests r JOIN players p ON p.id=r.player_id AND p.club_id=r.club_id
    JOIN extra_time_coach_teams a ON a.club_id=r.club_id AND a.team_id=p.team_id AND a.coach_id=${user}
    JOIN teams t ON t.id=a.team_id AND t.club_id=a.club_id
    WHERE r.club_id=${club} AND r.sent_at IS NOT NULL AND r.package_id IS NULL AND r.cancelled_at IS NULL
      AND (r.coach_id=${user} OR r.coach_id IS NULL) AND (r.target_coach_id IS NULL OR r.target_coach_id=${user})
      AND NOT EXISTS (SELECT 1 FROM extra_time_coach_declines d WHERE d.request_id=r.id AND d.coach_id=${user})
    ORDER BY r.created_at,r.id`);
  res.json({ enabled:true, requests:result.rows });
});

router.patch("/extra-time/coach/requests/:id", requireAuth, async (req, res) => {
  const { clubId: club, userId: user } = req.session;
  const id = Number(req.params.id);
  const available = req.body?.available;
  if (!club || !user || normalizeSessionRole(req.session.role) !== "coach") { res.sendStatus(403); return; }
  if (!validKitId(id) || typeof available !== "boolean") { res.sendStatus(400); return; }
  await Promise.all([ensureExtraTimeStorage(), ensureSocietyStorage()]);
  const saved = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"extra-time-coach:" + club + ":" + user}))`);
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"extra-time-schedule:" + club}))`);
    const result = await tx.execute(sql`UPDATE extra_time_requests r SET coach_id=${available ? user : null}
      FROM players p WHERE r.id=${id} AND r.club_id=${club} AND p.id=r.player_id AND p.club_id=r.club_id
        AND r.sent_at IS NOT NULL AND r.package_id IS NULL AND r.cancelled_at IS NULL AND (r.coach_id IS NULL OR r.coach_id=${user})
        AND (r.target_coach_id IS NULL OR r.target_coach_id=${user})
        AND ${activeExtraTimeCoach(club,user)}
        AND EXISTS (SELECT 1 FROM extra_time_coach_teams a WHERE a.club_id=r.club_id AND a.coach_id=${user} AND a.team_id=p.team_id)
        AND NOT EXISTS (SELECT 1 FROM extra_time_coach_declines d WHERE d.request_id=r.id AND d.coach_id=${user})
        AND (NOT ${available} OR NOT EXISTS (
          SELECT 1 FROM extra_time_requests other WHERE other.club_id=r.club_id AND other.id<>r.id
            AND other.cancelled_at IS NULL AND (other.coach_id=${user} OR other.target_coach_id=${user})
            AND other.slot_day=r.slot_day AND abs(extract(epoch FROM (other.slot_time-r.slot_time)))<3600
        ))
      RETURNING r.id`);
    if (!result.rows.length) return false;
    if (!available) await tx.execute(sql`INSERT INTO extra_time_coach_declines VALUES (${id},${user}) ON CONFLICT DO NOTHING`);
    return true;
  });
  res.sendStatus(saved ? 204 : 409);
});

router.get(["/parent/extra-time-requests", "/extra-time/requests"], requireAuth, async (req, res) => {
  const parent = req.path.startsWith("/parent/");
  const club = req.session.clubId;
  const player = Number(req.session.parentPlayerId);
  if (!club || (parent ? normalizeSessionRole(req.session.role) !== "parent" || !validKitId(player)
    : !canViewFinancials(req.session.role))) { res.sendStatus(403); return; }
  const scope = parent ? [player] : await getScopedPlayerIds(req, club);
  if (scope?.length === 0) { res.json([]); return; }
  await Promise.all([ensureExtraTimeStorage(), ensureSocietyStorage()]);
  const result = await db.execute(sql`
    SELECT r.id,r.formula,r.availability,r.player_id AS "playerId",
      concat_ws(' ',p.first_name,p.last_name) AS "playerName",
      t.name AS "teamName",r.package_id AS "packageId",
      CASE WHEN NOT ${parent} THEN NULLIF(concat_ws(' ',m.first_name,m.last_name),'') END AS "coachName",
      r.coach_id AS "coachId",r.target_coach_id AS "targetCoachId",r.preferred_coach_id AS "preferredCoachId",
      NULLIF(concat_ws(' ',preferred.first_name,preferred.last_name),'') AS "preferredCoachName",r.sent_at IS NOT NULL AS sent,r.slot_day::text AS "slotDay",
      to_char(r.slot_time,'HH24:MI') AS "slotTime",r.slot_space AS "slotSpace",
      CASE WHEN NOT ${parent} THEN coalesce((SELECT jsonb_agg(jsonb_build_object('id',u.id,'name',concat_ws(' ',u.first_name,u.last_name),
        'declined',EXISTS (SELECT 1 FROM extra_time_coach_declines d WHERE d.request_id=r.id AND d.coach_id=u.id))
        ORDER BY u.last_name,u.first_name) FROM extra_time_coach_teams a JOIN users u ON u.id=a.coach_id
        WHERE a.club_id=r.club_id AND a.team_id=p.team_id AND ${activeExtraTimeCoach(club, sql`u.id`)}), '[]'::jsonb) END AS coaches
    FROM extra_time_requests r JOIN players p ON p.id=r.player_id AND p.club_id=r.club_id
    LEFT JOIN teams t ON t.id=p.team_id AND t.club_id=p.club_id
    LEFT JOIN users m ON m.id=r.coach_id
    LEFT JOIN users preferred ON preferred.id=r.preferred_coach_id
    WHERE r.club_id=${club} AND r.cancelled_at IS NULL
      ${parent ? sql`` : sql`AND (r.package_id IS NULL OR r.slot_day IS NOT NULL)`}
      ${scope ? sql`AND p.id IN (${sql.join(scope.map(id => sql`${id}`), sql`,`)})` : sql``}
    ORDER BY r.created_at,r.id
  `);
  res.json(result.rows);
});

router.patch("/extra-time/requests/:id/schedule", requireAuth, async (req, res) => {
  const club = req.session.clubId;
  if (!club || normalizeSessionRole(req.session.role) !== "secretary") { res.sendStatus(403); return; }
  const id = Number(req.params.id);
  const { targetCoachId, day, time, space } = req.body ?? {};
  const slot = Boolean(day || time || space);
  if (!validKitId(id) || (targetCoachId != null && !validKitId(targetCoachId)) ||
      (slot && (!isPaymentPlanDate(day) || typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
        || typeof space !== "string" || !space.trim() || space.trim().length > 100))) {
    res.status(400).json({ error: "Controlla data, orario, spazio e mister." }); return;
  }
  const scope = await getScopedPlayerIds(req,club);
  await Promise.all([ensureExtraTimeStorage(),ensureSocietyStorage()]);
  const outcome = await db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${"extra-time-schedule:" + club}))`);
    const { rows:[row] } = await tx.execute<{ player_id:number; team_id:number|null; coach_id:number|null; target_coach_id:number|null; slot_day:string|null; slot_time:string|null; slot_space:string|null }>(sql`
      SELECT r.player_id,p.team_id,r.coach_id,r.target_coach_id,r.slot_day::text,to_char(r.slot_time,'HH24:MI') AS slot_time,r.slot_space
      FROM extra_time_requests r JOIN players p ON p.id=r.player_id AND p.club_id=r.club_id
      WHERE r.id=${id} AND r.club_id=${club} AND r.package_id IS NULL AND r.cancelled_at IS NULL FOR UPDATE OF r`);
    if (!row || (scope && !scope.includes(row.player_id))) return 404;
    if (targetCoachId != null) {
      const match = await tx.execute(sql`SELECT 1 FROM extra_time_coach_teams a
        WHERE a.club_id=${club} AND a.coach_id=${targetCoachId} AND a.team_id=${row.team_id}
          AND ${activeExtraTimeCoach(club,targetCoachId)}
          AND NOT EXISTS (SELECT 1 FROM extra_time_coach_declines d WHERE d.request_id=${id} AND d.coach_id=a.coach_id)`);
      if (!match.rows.length) return 409;
    }
    const changedSlot = row.slot_day !== (slot ? day : null) || row.slot_time !== (slot ? time : null) || row.slot_space !== (slot ? space.trim() : null);
    const keepCoach = !changedSlot && (targetCoachId == null || targetCoachId === row.coach_id);
    if (slot) {
      const conflict = await tx.execute(sql`SELECT 1 FROM extra_time_requests r
        WHERE r.club_id=${club} AND r.id<>${id} AND r.cancelled_at IS NULL AND r.slot_day=${day}::date
          AND abs(extract(epoch FROM (r.slot_time - ${time}::time))) < 3600
          AND (lower(r.slot_space)=lower(${space.trim()}) OR
            coalesce(r.coach_id,r.target_coach_id)=${targetCoachId ?? (keepCoach ? row.coach_id : null)}) LIMIT 1`);
      if (conflict.rows.length) return 409;
    }
    await tx.execute(sql`UPDATE extra_time_requests SET target_coach_id=${targetCoachId ?? null},sent_at=now(),
      coach_id=${keepCoach ? row.coach_id : null},slot_day=${slot ? day : null}::date,
      slot_time=${slot ? time : null}::time,slot_space=${slot ? space.trim() : null} WHERE id=${id}`);
    return 204;
  });
  if (outcome === 409) { res.status(outcome).json({ error: "Mister non disponibile o spazio già occupato." }); return; }
  res.sendStatus(outcome);
});

router.get("/parent/extra-time-coaches", requireAuth, async (req, res) => {
  const club = req.session.clubId;
  const player = Number(req.session.parentPlayerId);
  if (!club || normalizeSessionRole(req.session.role) !== "parent" || !validKitId(player)) { res.sendStatus(403); return; }
  await Promise.all([ensureExtraTimeStorage(),ensureSocietyStorage()]);
  const { rows } = await db.execute(sql`SELECT u.id,concat_ws(' ',u.first_name,u.last_name) AS name
    FROM players p JOIN extra_time_coach_teams a ON a.club_id=p.club_id AND a.team_id=p.team_id
    JOIN users u ON u.id=a.coach_id WHERE p.club_id=${club} AND p.id=${player}
      AND ${activeExtraTimeCoach(club,sql`u.id`)} ORDER BY u.last_name,u.first_name`);
  res.json(rows);
});

async function notifySecretaryOfExtraTime(reader: Pick<typeof db, "execute">, clubId: number, requestId?: number) {
  await reader.execute(sql`
    WITH incoming AS (
      UPDATE extra_time_requests SET secretary_notified=true
      WHERE club_id=${clubId} AND NOT secretary_notified AND package_id IS NULL AND cancelled_at IS NULL
        AND sent_at IS NULL ${requestId === undefined ? sql`` : sql`AND id=${requestId}`}
      RETURNING id
    )
    INSERT INTO club_notifications (club_id,title,message,type,target_audience,target_roles)
    SELECT ${clubId},'Nuova richiesta Extra Time','Apri Extra Time per consultare la richiesta della famiglia.',
      'extra-time','roles','["secretary"]'::jsonb FROM incoming
  `);
}

router.post("/parent/extra-time-requests", requireAuth, async (req, res) => {
  const club = req.session.clubId;
  const player = Number(req.session.parentPlayerId);
  if (!club || normalizeSessionRole(req.session.role) !== "parent" || !validKitId(player)) { res.sendStatus(403); return; }
  const formula = extraTimeCatalog.find(item => item.id === req.body?.formula);
  const availability = typeof req.body?.availability === "string" ? req.body.availability.trim() : "";
  const preferredCoachId = req.body?.preferredCoachId ?? null;
  if (!formula || availability.length > 500 || (preferredCoachId !== null && !validKitId(preferredCoachId))) { res.status(400).json({ error: "Controlla formula e disponibilità." }); return; }
  await Promise.all([ensureExtraTimeStorage(),ensureSocietyStorage(),ensureClubNotificationTargetColumns()]);
  const result = await db.transaction(async tx => {
    const [child] = await tx.select({ id: playersTable.id, teamId: playersTable.teamId }).from(playersTable)
      .where(and(eq(playersTable.clubId,club),eq(playersTable.id,player))).for("update");
    if (!child) return undefined;
    if (preferredCoachId !== null) {
      const eligible = await tx.execute(sql`SELECT 1 FROM extra_time_coach_teams a WHERE a.club_id=${club}
        AND a.team_id=${child.teamId} AND a.coach_id=${preferredCoachId} AND ${activeExtraTimeCoach(club,preferredCoachId)}`);
      if (!eligible.rows.length) return false;
    }
    const saved = await tx.execute<{ id: number }>(sql`
      INSERT INTO extra_time_requests (club_id,player_id,formula,availability,preferred_coach_id)
      VALUES (${club},${player},${formula.id},${availability},${preferredCoachId})
      ON CONFLICT (club_id,player_id,formula) WHERE package_id IS NULL AND cancelled_at IS NULL
      DO UPDATE SET availability=excluded.availability, preferred_coach_id=excluded.preferred_coach_id
      WHERE extra_time_requests.sent_at IS NULL RETURNING id
    `);
    if (saved.rows[0]) await notifySecretaryOfExtraTime(tx,club,saved.rows[0].id);
    return saved;
  });
  if (result === undefined) { res.sendStatus(404); return; }
  if (!result || !result.rows.length) { res.status(409).json({ error: "Mister non disponibile o richiesta già inoltrata." }); return; }
  res.status(201).json(result.rows[0]);
});

router.delete("/parent/extra-time-requests/:id", requireAuth, async (req, res) => {
  const club = req.session.clubId;
  const player = Number(req.session.parentPlayerId);
  const id = Number(req.params.id);
  if (!club || normalizeSessionRole(req.session.role) !== "parent" || !validKitId(player)) { res.sendStatus(403); return; }
  if (!validKitId(id)) { res.sendStatus(400); return; }
  await ensureExtraTimeStorage();
  const result = await db.execute(sql`
    UPDATE extra_time_requests SET cancelled_at=now() WHERE id=${id} AND club_id=${club} AND player_id=${player}
      AND package_id IS NULL AND cancelled_at IS NULL RETURNING id
  `);
  res.sendStatus(result.rows.length ? 204 : 404);
});

router.get("/extra-time", requireAuth, async (req, res): Promise<void> => {
  if (!canViewFinancials(req.session.role)) { res.sendStatus(403); return; }
  const clubId = req.session.clubId!;
  const scope = await getScopedPlayerIds(req, clubId);
  const playerId = req.query.playerId === undefined ? undefined : Number(req.query.playerId);
  if (playerId !== undefined && (!Number.isSafeInteger(playerId) || playerId <= 0)) { res.sendStatus(400); return; }
  if (scope?.length === 0) { res.json([]); return; }
  const scoped = scope ? sql`AND p.id IN (${sql.join(scope.map(id => sql`${id}`), sql`, `)})` : sql``;
  const player = playerId === undefined ? sql`` : sql`AND p.id = ${playerId}`;
  await ensureExtraTimeStorage();
  const result = await db.execute(sql`
    SELECT e.id, e.formula, e.agreement, e.created_at AS "createdAt", a.id AS "participantId",
      p.id AS "playerId", concat_ws(' ', p.first_name, p.last_name) AS "playerName", t.name AS "teamName",
      a.share_cents AS "shareCents",
      coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', m.id, 'amount', m.amount, 'status', m.status, 'paymentDate', m.payment_date,
        'dueDate', m.due_date, 'paymentMethod', m.payment_method
      ) ORDER BY coalesce(m.payment_date, m.due_date), m.id)
      FROM extra_time_receipts r JOIN player_payments m ON m.id = r.payment_id AND m.club_id = e.club_id AND m.player_id = p.id
      WHERE r.participant_id = a.id), '[]'::jsonb) AS movements
    FROM extra_time_packages e JOIN extra_time_participants a ON a.package_id = e.id
    JOIN players p ON p.id = a.player_id AND p.club_id = e.club_id
    LEFT JOIN teams t ON t.id = p.team_id AND t.club_id = e.club_id
    WHERE e.club_id = ${clubId} ${scoped} ${player}
    ORDER BY e.created_at DESC, e.id DESC, a.id
  `);
  res.json(result.rows);
});

router.post("/extra-time", requireAuth, async (req, res): Promise<void> => {
  if (!canEditFinancials(req.session.role)) { res.sendStatus(403); return; }
  const clubId = req.session.clubId!;
  const formula = extraTimeCatalog.find(item => item.id === req.body?.formula);
  const participants: ExtraTimeParticipant[] = req.body?.participants;
  const agreement = typeof req.body?.agreement === "string" ? req.body.agreement.trim() : "";
  if (!formula || !Array.isArray(participants) || participants.length < formula.min || participants.length > formula.max ||
      agreement.length > 1000 || participants.some((participant, index) =>
        !participant || !Number.isSafeInteger(participant.playerId) || participant.playerId <= 0 ||
        !Array.isArray(participant.movements) || participant.movements.length > 120 ||
        !participant.movements.every(validExtraTimeMovement) ||
        participant.movements.reduce((sum, movement) => sum + paymentPlanCents(movement.amount), 0) >
          extraTimeShareCents(formula.cents, participants.length, index)) ||
      new Set(participants.map(participant => participant.playerId)).size !== participants.length) {
    res.status(400).json({ error: "Controlla pacchetto, partecipanti, importi, date e metodi di incasso." });
    return;
  }
  const ids = participants.map(participant => participant.playerId);
  const scope = await getScopedPlayerIds(req, clubId);
  if (scope && ids.some(id => !scope.includes(id))) { res.sendStatus(403); return; }
  await ensureExtraTimeStorage();
  const packageId = await db.transaction(async tx => {
    const players = await tx.select({ id: playersTable.id }).from(playersTable)
      .where(and(eq(playersTable.clubId, clubId), inArray(playersTable.id, ids), sql`${playersTable.status} <> 'training_trial'`))
      .orderBy(asc(playersTable.id)).for("update");
    if (players.length !== ids.length) return null;
    const awaitingCoach = await tx.execute(sql`
      SELECT r.id FROM extra_time_requests r JOIN players p ON p.id=r.player_id AND p.club_id=r.club_id
      WHERE r.club_id=${clubId} AND r.formula=${formula.id} AND r.package_id IS NULL AND r.cancelled_at IS NULL
        AND r.player_id IN (${sql.join(ids.map(playerId => sql`${playerId}`), sql`,`)})
        AND (r.coach_id IS NULL OR NOT EXISTS (SELECT 1 FROM extra_time_coach_teams a
          WHERE a.club_id=r.club_id AND a.team_id=p.team_id AND a.coach_id=r.coach_id))
      LIMIT 1
    `);
    if (awaitingCoach.rows.length) return false;
    const pkg = await tx.execute(sql`
      INSERT INTO extra_time_packages (club_id, formula, agreement) VALUES (${clubId}, ${formula.id}, ${agreement}) RETURNING id
    `);
    const id = Number(pkg.rows[0].id);
    for (const [index, participant] of participants.entries()) {
      const share = extraTimeShareCents(formula.cents, ids.length, index);
      const member = await tx.execute(sql`
        INSERT INTO extra_time_participants (package_id, player_id, share_cents) VALUES (${id}, ${participant.playerId}, ${share}) RETURNING id
      `);
      await insertExtraTimeMovements(tx, clubId, participant.playerId, Number(member.rows[0].id), formula.name, participant.movements);
    }
    await tx.execute(sql`UPDATE extra_time_requests SET package_id=${id}
      WHERE club_id=${clubId} AND formula=${formula.id} AND package_id IS NULL AND cancelled_at IS NULL
        AND player_id IN (${sql.join(ids.map(playerId => sql`${playerId}`), sql`,`)})`);
    return id;
  });
  if (packageId === false) { res.status(409).json({ error: "Attendi la conferma del mister per tutte le richieste del pacchetto." }); return; }
  if (packageId === null) { res.status(404).json({ error: "Uno o più giocatori non appartengono alla società." }); return; }
  for (const id of ids) await reconcilePaymentAvailability(clubId, id);
  res.status(201).json({ id: packageId });
});

router.post("/extra-time/participants/:id/movements", requireAuth, async (req, res): Promise<void> => {
  if (!canEditFinancials(req.session.role)) { res.sendStatus(403); return; }
  const id = Number(req.params.id);
  const clubId = req.session.clubId!;
  const movement: ExtraTimeMovement = req.body;
  const existingPaymentId = req.body?.paymentId;
  const linking = existingPaymentId !== undefined;
  if (!Number.isSafeInteger(id) || id <= 0 || (linking
    ? !Number.isSafeInteger(existingPaymentId) || existingPaymentId <= 0
    : !validExtraTimeMovement(movement))) {
    res.status(400).json({ error: "Controlla importo, data e metodo di incasso." });
    return;
  }
  const scope = await getScopedPlayerIds(req, clubId);
  await ensureExtraTimeStorage();
  const result = await db.transaction(async tx => {
    const { rows: [participant] } = await tx.execute(sql`
      SELECT a.player_id, a.share_cents, e.formula FROM extra_time_participants a
      JOIN extra_time_packages e ON e.id = a.package_id
      WHERE a.id = ${id} AND e.club_id = ${clubId} FOR UPDATE OF a
    `);
    if (!participant || (scope && !scope.includes(Number(participant.player_id)))) return null;
    const { rows: [balance] } = await tx.execute(sql`
      SELECT coalesce(sum(round(m.amount::numeric * 100)), 0) AS booked
      FROM extra_time_receipts r JOIN player_payments m ON m.id = r.payment_id
      WHERE r.participant_id = ${id} AND m.club_id = ${clubId} AND m.player_id = ${Number(participant.player_id)}
    `);
    if (linking) {
      const [existing] = await tx.select().from(playerPaymentsTable).where(and(
        eq(playerPaymentsTable.id, existingPaymentId), eq(playerPaymentsTable.clubId, clubId),
        eq(playerPaymentsTable.playerId, Number(participant.player_id)), eq(playerPaymentsTable.status, "paid"),
      )).for("update");
      const existingCents = paymentPlanCents(existing?.amount);
      if (!existing || !["player_total_deposit", "player_total_installment", "other", "extra_time_fee"].includes(existing.paymentType) ||
          !(existingCents > 0) || Number(balance.booked) + existingCents > Number(participant.share_cents)) return false;
      const attached = await tx.execute(sql`
        INSERT INTO extra_time_receipts (participant_id, payment_id) VALUES (${id}, ${existing.id})
        ON CONFLICT (payment_id) DO NOTHING RETURNING payment_id
      `);
      return attached.rows.length ? Number(participant.player_id) : false;
    }
    if (Number(balance.booked) + paymentPlanCents(movement.amount) > Number(participant.share_cents)) return false;
    const name = extraTimeCatalog.find(item => item.id === participant.formula)?.name ?? "Pacchetto";
    await insertExtraTimeMovements(tx, clubId, Number(participant.player_id), id, name, [movement]);
    return Number(participant.player_id);
  });
  if (result === null) { res.sendStatus(404); return; }
  if (result === false) {
    res.status(409).json({ error: linking ? "Movimento non collegabile o importo superiore al residuo." :
      "L’importo supera il residuo ancora da registrare. Per incassare una rata, selezionala nei movimenti." });
    return;
  }
  await reconcilePaymentAvailability(clubId, result);
  res.sendStatus(204);
});

router.post("/player-payment-plan", requireAuth, async (req, res): Promise<void> => {
  if (!canEditFinancials(req.session.role)) {
    res.status(403).json({ error: "Solo la segreteria può modificare quote e rate." });
    return;
  }
  const playerId = Number(req.body.playerId);
  const clubId = req.session.clubId!;
  const scopedPlayers = await getScopedPlayerIds(req, clubId);
  if (!Number.isSafeInteger(playerId) || playerId <= 0 || playerId > 2147483647 || (scopedPlayers && !scopedPlayers.includes(playerId))) {
    res.status(404).json({ error: "Giocatore non trovato." });
    return;
  }
  const total = paymentPlanCents(req.body.total);
  const alreadyPaid = paymentPlanCents(req.body.alreadyPaid);
  const upfront = paymentPlanCents(req.body.upfront);
  const deposits: { amount: number; purpose: string; paymentMethod: string; paymentDate: string }[] = req.body.deposits === undefined
    ? (upfront > 0 ? [{ amount: upfront / 100, purpose: "Generale", paymentMethod: req.body.paymentMethod, paymentDate: todayDateOnly() }] : [])
    : req.body.deposits;
  if (!Array.isArray(deposits) || deposits.length > 120 ||
      deposits.some(deposit => !deposit || !(paymentPlanCents(deposit.amount) > 0) ||
        !depositPurposes.has(deposit.purpose) || !validReceiptMethod(deposit.paymentMethod) || !isPaymentPlanDate(deposit.paymentDate)) ||
      deposits.reduce((sum, deposit) => sum + paymentPlanCents(deposit.amount), 0) !== upfront) {
    res.status(400).json({ error: "Controlla importi, voci, date e metodi di incasso dei versamenti." });
    return;
  }
  const { replaceTypes, installments, expectedPayments } = req.body;
  if (!(total > 0 && alreadyPaid >= 0 && upfront >= 0 && alreadyPaid + upfront <= total) ||
      !Array.isArray(replaceTypes) || !replaceTypes.includes("player_total_installment") ||
      replaceTypes.some((type) => !paymentPlanTypes.has(type)) ||
      !Array.isArray(installments) || installments.length > 120 ||
      installments.some((draft) => !draft || !(paymentPlanCents(draft.amount) > 0) || !isPaymentPlanDate(draft.dueDate) ||
        (draft.purpose !== undefined && draft.purpose !== "Iscrizione" && draft.purpose !== "Assicurazione")) ||
      installments.reduce((sum, draft) => sum + paymentPlanCents(draft.amount), 0) !== total - alreadyPaid - upfront ||
      !Array.isArray(expectedPayments) || expectedPayments.some((row) => !row || !Number.isSafeInteger(row.id))) {
    res.status(400).json({ error: "Importi o scadenze del piano non validi." });
    return;
  }

  const result = await db.transaction(async (tx) => {
    const [player] = await tx.select({ id: playersTable.id }).from(playersTable)
      .where(and(eq(playersTable.id, playerId), eq(playersTable.clubId, clubId))).for("update");
    if (!player) return "missing";
    const scope = and(eq(playerPaymentsTable.playerId, playerId), eq(playerPaymentsTable.clubId, clubId));
    const current = await tx.select().from(playerPaymentsTable).where(scope).for("update");
    const expected = new Map<number, { status: string; amount: number; dueDate?: string | null }>(expectedPayments.map((row) => [row.id, row]));
    if (expectedPayments.length !== current.length || expected.size !== current.length || current.some((row) => {
      const snapshot = expected.get(row.id);
      return !snapshot || snapshot.status !== row.status ||
        Math.round(Number(snapshot.amount) * 100) !== Math.round(row.amount * 100) ||
        (snapshot.dueDate !== undefined && snapshot.dueDate !== row.dueDate);
    })) return "changed";

    const eligiblePaid = current.reduce((sum, row) =>
      row.status === "paid" && (replaceTypes.includes(row.paymentType) || row.paymentType === "player_total_deposit")
        ? sum + Math.round(row.amount * 100) : sum, 0);
    if (eligiblePaid < alreadyPaid) return "changed";

    const pendingIds = current.filter((row) => row.status !== "paid" && replaceTypes.includes(row.paymentType)).map((row) => row.id);
    if (pendingIds.length) await tx.delete(playerPaymentsTable).where(and(scope, inArray(playerPaymentsTable.id, pendingIds)));
    const shared = { clubId, playerId, annualFeeTotal: total / 100, availabilityBlocking: 1 };
    const rows: (typeof playerPaymentsTable.$inferInsert)[] = installments.map((draft, index) => ({
      ...shared,
      amount: paymentPlanCents(draft.amount) / 100,
      dueDate: draft.dueDate,
      status: "pending",
      description: draft.purpose ? `Piano totale - rata ${index + 1}/${installments.length} - ${draft.purpose}`
        : `Piano totale - rata ${index + 1}/${installments.length}`,
      paymentType: "player_total_installment",
      installmentNumber: index + 1,
      totalInstallments: installments.length,
    }));
    for (const deposit of deposits) {
      rows.push({ ...shared, amount: paymentPlanCents(deposit.amount) / 100, dueDate: deposit.paymentDate, paymentDate: deposit.paymentDate,
        paymentMethod: deposit.paymentMethod, status: "paid", paymentType: "player_total_deposit",
        description: deposit.purpose === "Generale" ? "Piano totale - acconto" : `Piano totale - acconto - ${deposit.purpose}` });
    }
    if (rows.length) await tx.insert(playerPaymentsTable).values(rows);
    return "saved";
  });
  if (result === "missing") { res.status(404).json({ error: "Giocatore non trovato." }); return; }
  if (result === "changed") { res.status(409).json({ error: "I pagamenti sono cambiati. Rivedi il totale e riprova." }); return; }
  await reconcilePaymentAvailability(clubId, playerId, undefined, deposits.length > 0);
  res.sendStatus(204);
});

router.patch("/player-payments/:id/due-date", requireAuth, async (req, res): Promise<void> => {
  if (!["secretary", "presidente"].includes(normalizeSessionRole(req.session.role))) { res.sendStatus(403); return; }
  const id = Number(req.params.id);
  const { dueDate } = req.body ?? {};
  if (!Number.isSafeInteger(id) || id <= 0 || !isPaymentPlanDate(dueDate)) {
    res.status(400).json({ error: "Indica una scadenza valida." }); return;
  }
  const clubId = req.session.clubId!;
  const scope = await getScopedPlayerIds(req, clubId);
  if (scope?.length === 0) { res.sendStatus(404); return; }
  const [record] = await db.update(playerPaymentsTable).set({ dueDate, status: "pending" }).where(and(
    eq(playerPaymentsTable.id, id), eq(playerPaymentsTable.clubId, clubId),
    sql`${playerPaymentsTable.status} <> 'paid'`, scope ? inArray(playerPaymentsTable.playerId, scope) : undefined,
  )).returning();
  if (!record) { res.status(409).json({ error: "La rata non è più modificabile." }); return; }
  await reconcilePaymentAvailability(clubId, record.playerId, undefined, true);
  res.json(record);
});

router.post("/player-payments/settle", requireAuth, async (req, res): Promise<void> => {
  if (!canEditFinancials(req.session.role)) { res.sendStatus(403); return; }
  const { playerId, ids, paymentDate, paymentMethod, paymentTime } = req.body ?? {};
  if (!Number.isSafeInteger(playerId) || playerId <= 0 || !Array.isArray(ids) || ids.length === 0 || ids.length > 120 ||
      new Set(ids).size !== ids.length || ids.some(id => !Number.isSafeInteger(id) || id <= 0) ||
      !isPaymentPlanDate(paymentDate) || !validReceiptMethod(paymentMethod) || !validReceiptTime(paymentTime)) {
    res.status(400).json({ error: "Controlla rate, data e metodo d’incasso." }); return;
  }
  const clubId = req.session.clubId!;
  const scope = await getScopedPlayerIds(req, clubId);
  if (scope && !scope.includes(playerId)) { res.sendStatus(403); return; }
  if (paymentTime) await ensureReceiptTimeSchema();
  const count = await db.transaction(async tx => {
    const condition = and(eq(playerPaymentsTable.clubId, clubId), eq(playerPaymentsTable.playerId, playerId),
      inArray(playerPaymentsTable.id, ids), sql`${playerPaymentsTable.status} <> 'paid' AND ${playerPaymentsTable.amount} > 0`);
    const rows = await tx.select({ id: playerPaymentsTable.id }).from(playerPaymentsTable).where(condition)
      .orderBy(asc(playerPaymentsTable.id)).for("update");
    if (rows.length !== ids.length) return 0;
    const updated = await tx.update(playerPaymentsTable).set({ status: "paid", paymentDate, paymentMethod })
      .where(condition).returning({ id: playerPaymentsTable.id });
    if (paymentTime) for (const row of updated) await writeReceiptTime(tx, row.id, paymentDate, paymentTime);
    return updated.length;
  });
  if (!count) { res.status(409).json({ error: "Le rate sono cambiate. Aggiorna il riepilogo e riprova." }); return; }
  await reconcilePaymentAvailability(clubId, playerId, undefined, true);
  res.sendStatus(204);
});

router.patch("/player-payments/:id", requireAuth, async (req, res): Promise<void> => {
  if (!canEditFinancials(req.session.role)) {
    res.status(403).json({ error: "Solo la segreteria puo modificare quote e rate" });
    return;
  }
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const { status, paymentDate, amount, description, dueDate, paymentType, installmentNumber, totalInstallments, annualFeeTotal, availabilityBlocking, paymentMethod, paymentTime } = req.body;
  if (!validReceiptTime(paymentTime) || (paymentTime && status !== "paid")) { res.status(400).json({ error: "Orario di incasso non valido." }); return; }
  if (status === "paid" && (!validReceiptMethod(paymentMethod) || !isPaymentPlanDate(paymentDate))) {
    res.status(400).json({ error: "Indica data e metodo di incasso validi." });
    return;
  }
  const updates: Record<string, unknown> = {};
  if (status !== undefined) updates.status = status;
  if (status !== undefined) updates.paymentDate = status === "paid" ? paymentDate : null;
  else if (paymentDate !== undefined) updates.paymentDate = paymentDate;
  if (amount !== undefined) updates.amount = Number(amount);
  if (description !== undefined) updates.description = description;
  if (dueDate !== undefined) updates.dueDate = dueDate;
  if (paymentType === "kit_article") { res.status(400).json({ error: "Usa il collegamento articolo Kit." }); return; }
  if (paymentType !== undefined) updates.paymentType = paymentType;
  if (installmentNumber !== undefined) updates.installmentNumber = installmentNumber != null ? Number(installmentNumber) : null;
  if (totalInstallments !== undefined) updates.totalInstallments = totalInstallments != null ? Number(totalInstallments) : null;
  if (annualFeeTotal !== undefined) updates.annualFeeTotal = annualFeeTotal != null ? Number(annualFeeTotal) : null;
  if (availabilityBlocking !== undefined) updates.availabilityBlocking = availabilityBlocking === 0 || availabilityBlocking === false ? 0 : 1;
  if (status !== undefined) updates.paymentMethod = status === "paid" ? paymentMethod : null;
  const updateTime = status !== undefined || paymentDate !== undefined || paymentTime !== undefined;
  if (updateTime) await ensureReceiptTimeSchema();
  const [owner] = await db.select().from(playerPaymentsTable).where(and(eq(playerPaymentsTable.id, id), eq(playerPaymentsTable.clubId, req.session.clubId!)));
  if (!owner) { res.sendStatus(404); return; }
  const paymentScope = await getScopedPlayerIds(req, req.session.clubId!);
  if (paymentScope && !paymentScope.includes(owner.playerId)) { res.sendStatus(404); return; }
  const kitArticlePayment = owner?.paymentType === "kit_article";
  if (kitArticlePayment) {
    const scope = await getScopedPlayerIds(req, req.session.clubId!);
    if (scope && !scope.includes(owner.playerId)) { res.sendStatus(404); return; }
    if (amount !== undefined && !(paymentPlanCents(amount) > 0)) { res.status(400).json({ error: "Importo kit non valido." }); return; }
    await Promise.all([ensurePaymentKitSchema(), ensureWarehouseKitSchema()]);
  }
  try {
  const record = await db.transaction(async tx => {
    await lockKitPlayer(tx, req.session.clubId!, owner.playerId);
    const [payment] = await tx.update(playerPaymentsTable).set(updates)
      .where(and(eq(playerPaymentsTable.id, id), eq(playerPaymentsTable.clubId, req.session.clubId!),
        paymentType === undefined ? undefined : sql`${playerPaymentsTable.paymentType} <> 'kit_article'`)).returning();
    if (payment && updateTime) await writeReceiptTime(tx, payment.id, payment.status === "paid" ? payment.paymentDate : null, paymentTime);
    if (payment?.paymentType === "kit_article") {
      const [link] = await tx.select().from(playerPaymentKitItemsTable).where(eq(playerPaymentKitItemsTable.paymentId, payment.id));
      if (link) await syncPaymentKitRow(tx, req.session.clubId!, payment, link.article);
    }
    return payment;
  });
  if (!record) { res.status(404).json({ error: "Not found" }); return; }
  await reconcilePaymentAvailability(req.session.clubId!, record.playerId, undefined, status === "paid");
  res.json(record);
  } catch (error) { if (!sendKitError(res, error)) throw error; }
});

router.delete("/player-payments/:id", requireAuth, async (req, res): Promise<void> => {
  if (!canEditFinancials(req.session.role)) {
    res.status(403).json({ error: "Solo la segreteria puo modificare quote e rate" });
    return;
  }
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const clubId = req.session.clubId!;
  const [existing] = await db.select().from(playerPaymentsTable).where(and(eq(playerPaymentsTable.id, id), eq(playerPaymentsTable.clubId, clubId)));
  if (!existing) { res.sendStatus(204); return; }
  const paymentScope = await getScopedPlayerIds(req, clubId);
  if (paymentScope && !paymentScope.includes(existing.playerId)) { res.sendStatus(404); return; }
  if (existing.paymentType === "kit_article") {
    const scope = await getScopedPlayerIds(req, clubId);
    if (scope && !scope.includes(existing.playerId)) { res.sendStatus(404); return; }
    await ensureWarehouseKitSchema();
  }
  try {
  const deleted = await db.transaction(async tx => {
    await lockKitPlayer(tx, clubId, existing.playerId);
    const [current] = await tx.select().from(playerPaymentsTable).where(and(eq(playerPaymentsTable.id, id), eq(playerPaymentsTable.clubId, clubId))).for("update");
    if (current?.paymentType === "kit_article") {
      await removePaymentKitRow(tx, clubId, current);
    }
    const [row] = await tx.delete(playerPaymentsTable).where(and(eq(playerPaymentsTable.id, id), eq(playerPaymentsTable.clubId, clubId)))
      .returning({ playerId: playerPaymentsTable.playerId });
    return row;
  });
  if (deleted) await reconcilePaymentAvailability(clubId, deleted.playerId);
  res.sendStatus(204);
  } catch (error) { if (!sendKitError(res, error)) throw error; }
});

const playerDocumentEditors = ["admin", "presidente", "director", "secretary", "sporting_director", "technical_director"];
const requirePlayerDocumentEdit = requireRole(...playerDocumentEditors);
const requirePlayerDocumentRead = requireRole(...playerDocumentEditors, "coach", "fitness_coach", "athletic_director");

router.get("/player-documents", requirePlayerDocumentRead, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  const sectionScope = await getScopedPlayerIds(req, clubId);
  const teamScope = await getPlayerMeasurementTeamScope(req);
  if (sectionScope?.length === 0 || teamScope?.size === 0) { res.json([]); return; }

  let playerIds = sectionScope;
  if (teamScope) {
    const players = await db.select({ id: playersTable.id, teamId: playersTable.teamId, notes: playersTable.notes })
      .from(playersTable).where(and(eq(playersTable.clubId, clubId), sectionScope ? inArray(playersTable.id, sectionScope) : undefined));
    playerIds = players.filter(player => [player.teamId, supplementalTrainingTeam(player.notes)]
      .some(id => id != null && teamScope.has(id))).map(player => player.id);
  }
  if (playerIds?.length === 0) { res.json([]); return; }
  const records = await db.select().from(playerDocumentsTable).where(and(
    eq(playerDocumentsTable.clubId, clubId), playerIds ? inArray(playerDocumentsTable.playerId, playerIds) : undefined,
  )).orderBy(desc(playerDocumentsTable.createdAt));
  res.json(await withPlayerName(records));
});

router.post("/player-documents", requirePlayerDocumentEdit, async (req, res): Promise<void> => {
  const { playerId, type, validFrom, expiryDate, notes, fileName, fileType, fileData } = req.body;
  const id = Number(playerId);
  const clubId = req.session.clubId!;
  if (!Number.isSafeInteger(id) || id <= 0 || typeof type !== "string" || !type.trim()) {
    res.status(400).json({ error: "Seleziona il giocatore e il tipo di documento." }); return;
  }
  const [player] = await db.select({ id: playersTable.id }).from(playersTable)
    .where(and(eq(playersTable.clubId, clubId), eq(playersTable.id, id)));
  const scope = await getScopedPlayerIds(req, clubId);
  if (!player || (scope && !scope.includes(id))) {
    res.status(404).json({ error: "Giocatore non disponibile." }); return;
  }
  const file = fileName || fileData ? parseDocumentUpload({ fileName, fileType, fileData }, 8 * 1024 * 1024) : null;
  if (file?.error) { res.status(file.status).json({ error: file.error }); return; }
  const [record] = await db.insert(playerDocumentsTable).values({
    clubId: req.session.clubId!, playerId: Number(playerId), type,
    validFrom: validFrom ?? null,
    expiryDate: expiryDate ?? null,
    ...file?.attachment,
    notes: notes ?? null,
  } as any).returning();
  res.status(201).json(record);
});

router.delete("/player-documents/:id", requirePlayerDocumentEdit, async (req, res): Promise<void> => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) { res.status(400).json({ error: "Invalid id" }); return; }
  const clubId = req.session.clubId!;
  const scope = await getScopedPlayerIds(req, clubId);
  if (scope?.length === 0) { res.sendStatus(204); return; }
  await db.delete(playerDocumentsTable).where(and(
    eq(playerDocumentsTable.id, id), eq(playerDocumentsTable.clubId, clubId),
    scope ? inArray(playerDocumentsTable.playerId, scope) : undefined,
  ));
  res.sendStatus(204);
});

const feeTypes = ["registration_fee", "insurance_fee", "annual_fee"] as const;
type FeeType = typeof feeTypes[number];
type FeeInput = { id?: number; code: string; name: string; itemType: FeeType; price: number; isActive?: boolean };
const feeFields = {
  id: warehouseItemsTable.id, code: warehouseItemsTable.code, name: warehouseItemsTable.name,
  itemType: warehouseItemsTable.itemType, price: warehouseItemsTable.price, isActive: warehouseItemsTable.isActive,
};
const feeScope = (clubId: number) => and(eq(warehouseItemsTable.clubId, clubId), inArray(warehouseItemsTable.itemType, feeTypes));
const feeKey = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase("it");
class FeeListError extends Error {}

function parseFeeInput(value: unknown): FeeInput {
  if (!value || typeof value !== "object") throw new FeeListError("Riga non valida.");
  const { id, code, name, itemType, price, isActive } = value as Record<string, unknown>;
  if (id !== undefined && (typeof id !== "number" || !Number.isInteger(id) || id < 1)) throw new FeeListError("Identificativo non valido.");
  if (typeof name !== "string" || !name.trim() || name.trim().length > 150) throw new FeeListError("Indica un nome tra 1 e 150 caratteri.");
  if (code !== undefined && (typeof code !== "string" || code.trim().length > 80)) throw new FeeListError("Il codice può avere fino a 80 caratteri.");
  if (itemType !== "registration_fee" && itemType !== "insurance_fee" && itemType !== "annual_fee") {
    throw new FeeListError("Indica Iscrizione, Assicurazione o Quota annuale come tipo di quota.");
  }
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0 || price > 20000 || Math.abs(price * 100 - Math.round(price * 100)) > 1e-6) {
    throw new FeeListError("Indica un importo tra 0,01 e 20.000 euro, con al massimo due decimali.");
  }
  if (isActive !== undefined && typeof isActive !== "boolean") throw new FeeListError("Lo stato deve essere attivo o inattivo.");
  return { id, name: name.trim(), code: typeof code === "string" ? code.trim() : "", itemType, price, isActive };
}

router.get("/fee-list", requireAuth, async (req, res): Promise<void> => {
  const { clubId, role } = req.session;
  if (!clubId || !canViewWarehouse(role)) { res.sendStatus(403); return; }
  const items = await db.select(feeFields).from(warehouseItemsTable).where(feeScope(clubId))
    .orderBy(asc(warehouseItemsTable.itemType), asc(warehouseItemsTable.name), asc(warehouseItemsTable.id));
  res.json({
    items: items.map(item => ({ ...item, price: item.price == null ? null : Number(item.price.toFixed(2)) })),
    canEdit: canEditWarehouse(role),
  });
});

router.post("/fee-list", requireAuth, async (req, res): Promise<void> => {
  const { clubId, role } = req.session;
  if (!clubId || !canEditWarehouse(role)) { res.sendStatus(403); return; }
  const createOnly = req.body?.createOnly === true;
  const rawRows: unknown = req.body?.rows;
  if (!Array.isArray(rawRows) || !rawRows.length || rawRows.length > 500) {
    res.status(400).json({ error: "Il listino deve contenere da 1 a 500 righe." }); return;
  }
  try {
    const rows = rawRows.map((row, index) => {
      try { return parseFeeInput(row); }
      catch (error) { if (error instanceof FeeListError) throw new FeeListError("Voce " + (index + 1) + ": " + error.message); throw error; }
    });
    if (createOnly && (rows.length !== 1 || rows[0].id !== undefined)) throw new FeeListError("Inserisci una nuova quota alla volta.");
    const result = await db.transaction(async tx => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('fee-list'), ${clubId})`);
      const existing = await tx.select(feeFields).from(warehouseItemsTable).where(feeScope(clubId)).for("update");
      const processed = new Set<number>();
      let created = 0;
      let updated = 0;
      for (const row of rows) {
        const matches = existing.filter(item => row.id !== undefined ? item.id === row.id : item.itemType === row.itemType &&
          (row.code ? feeKey(item.code) === feeKey(row.code) : feeKey(item.name) === feeKey(row.name)));
        const match = matches[0];
        if (row.id !== undefined && !match) throw new FeeListError("La voce selezionata non è disponibile.");
        if (matches.length > 1) throw new FeeListError("Più voci corrispondono a «" + row.name + "». Modifica le voci singolarmente e assegna codici distinti.");
        if (createOnly && match) throw new FeeListError("Questa quota esiste già. Aprila dal listino per modificarla.");
        const generatedCode = "QUOTA-" + feeKey(row.name).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "").slice(0, 72);
        const code = row.code || match?.code || generatedCode;
        const codeConflict = existing.some(item => item.id !== match?.id && item.itemType === row.itemType && feeKey(item.code) === feeKey(code));
        if (codeConflict) throw new FeeListError("Il codice «" + code + "» è già usato per questo tipo di quota.");
        const changes = { code, name: row.name, itemType: row.itemType, price: row.price,
          isActive: row.isActive === undefined ? match?.isActive ?? 1 : Number(row.isActive) };
        if (match) {
          if (processed.has(match.id)) throw new FeeListError("La voce «" + row.name + "» è ripetuta nel file.");
          await tx.update(warehouseItemsTable).set(changes).where(and(feeScope(clubId), eq(warehouseItemsTable.id, match.id)));
          Object.assign(match, changes);
          processed.add(match.id);
          updated++;
        } else {
          const [item] = await tx.insert(warehouseItemsTable).values({ ...changes, clubId, section: "fees" }).returning(feeFields);
          existing.push(item);
          processed.add(item.id);
          created++;
        }
      }
      return { created, updated };
    });
    res.json(result);
  } catch (error) {
    if (error instanceof FeeListError) { res.status(400).json({ error: error.message }); return; }
    throw error;
  }
});

router.get("/warehouse-items", requireAuth, async (req, res): Promise<void> => {
  if (!canViewWarehouse(req.session.role)) {
    res.status(403).json({ error: "Non autorizzato" });
    return;
  }
  await Promise.all([ensureWarehouseKitSchema(), ensureWarehouseCatalog()]);
  const section = String(req.query.section ?? "");
  const clubId = req.session.clubId!;
  const where = section && section !== "all"
    ? and(eq(warehouseItemsTable.clubId, clubId), eq(warehouseItemsTable.section, section))
    : eq(warehouseItemsTable.clubId, clubId);
  const records = await db.select({ ...getTableColumns(warehouseItemsTable), photo: sql<string | null>`d.photo`, audience: sql`d.audience` }).from(warehouseItemsTable)
    .leftJoin(sql`warehouse_catalog_details d`, sql`d.item_id=${warehouseItemsTable.id}`).where(where).orderBy(asc(warehouseItemsTable.name), asc(warehouseItemsTable.size));
  res.json(records);
});

router.get("/warehouse-kit-audience", requireAuth, async (req, res) => {
  const club = req.session.clubId;
  if (!club || !canEditWarehouse(req.session.role)) { res.sendStatus(403); return; }
  const [teams, players, members] = await Promise.all([
    db.execute(sql`SELECT id, name FROM teams WHERE club_id=${club} ORDER BY name`),
    db.execute(sql`SELECT id, concat_ws(' ', last_name, first_name) AS name FROM players WHERE club_id=${club} ORDER BY last_name, first_name`),
    db.execute(sql`SELECT m.id, concat_ws(' ', u.last_name, u.first_name) || ' · ' || m.role AS name
      FROM club_memberships m JOIN users u ON u.id=m.user_id WHERE m.club_id=${club} AND m.role<>'parent'
      ORDER BY u.last_name,u.first_name,m.role`),
  ]);
  res.json({ teamIds: teams.rows, playerIds: players.rows, memberIds: members.rows });
});

router.patch("/warehouse-kit-photos", requireAuth, async (req, res) => {
  const club = req.session.clubId;
  if (!club || !canEditWarehouse(req.session.role)) { res.sendStatus(403); return; }
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || !rows.length || rows.length > 50) { res.sendStatus(400); return; }
  const photos = new Map<number, string>();
  try {
    for (const row of rows) {
      const photo = warehousePhoto(row?.photo);
      if (!photo || !Array.isArray(row?.ids) || !row.ids.length) throw new Error("Seleziona un articolo.");
      for (const id of row.ids) {
        if (!Number.isSafeInteger(id) || id < 1 || photos.has(id) || photos.size >= 1000) throw new Error("Controlla gli abbinamenti duplicati.");
        photos.set(id, photo);
      }
    }
  } catch (error) { res.status(400).json({ error: (error as Error).message }); return; }
  await ensureWarehouseCatalog();
  const saved = await db.transaction(async tx => {
    const ids = [...photos.keys()];
    const items = await tx.select({ id: warehouseItemsTable.id }).from(warehouseItemsTable)
      .where(and(eq(warehouseItemsTable.clubId, club), eq(warehouseItemsTable.section, "apparel"), inArray(warehouseItemsTable.id, ids)))
      .orderBy(asc(warehouseItemsTable.id)).for("update");
    if (items.length !== ids.length) return false;
    for (const item of items) await saveWarehouseDetails(tx, item.id, photos.get(item.id), undefined);
    return true;
  });
  res.sendStatus(saved ? 204 : 409);
});

router.post("/warehouse-items", requireAuth, async (req, res): Promise<void> => {
  if (!canEditWarehouse(req.session.role)) {
    res.status(403).json({ error: "Solo la segreteria puo modificare il magazzino" });
    return;
  }
  await Promise.all([ensureWarehouseKitSchema(), ensureWarehouseCatalog()]);
  const { section, code, name, itemType, price, isActive, category, size, quantityAvailable, quantityReserved, reorderThreshold, supplier, notes } = req.body;
  const cleanSection = section === "field" ? "field" : "apparel";
  const cleanCategory = category ? String(category).trim() : null;
  const cleanSize = size ? String(size).trim() : null;
  const cleanName = String(name ?? cleanCategory ?? "").trim();
  if (!cleanName) { res.status(400).json({ error: "Nome articolo richiesto" }); return; }
  const cleanCode = String(code ?? "").trim() || makeWarehouseCode(cleanSection, cleanName, cleanCategory, cleanSize);
  let kitSlots: string[] | null = null;
  if (cleanSection === "apparel" && req.body.kitSlots !== undefined) {
    try { kitSlots = cleanKitSlots(req.body.kitSlots); }
    catch (error) { if (sendKitError(res, error)) return; throw error; }
  }
  let photo: ReturnType<typeof warehousePhoto> | undefined;
  let audience: Awaited<ReturnType<typeof warehouseAudience>> | undefined;
  try {
    if (req.body.photo !== undefined) photo = warehousePhoto(req.body.photo);
    if (req.body.audience !== undefined) audience = await warehouseAudience(req.session.clubId!, req.body.audience);
  } catch (error) {
    res.status(400).json({ error: (error as Error).message }); return;
  }
  const record = await db.transaction(async tx => {
    const [row] = await tx.insert(warehouseItemsTable).values({
      clubId: req.session.clubId!,
      section: cleanSection,
      kitSlots,
      code: cleanCode,
      name: cleanName,
      itemType: makeWarehouseItemType(cleanSection, itemType, cleanName, cleanCategory),
      price: cleanPrice(price),
      isActive: isActive === 0 || isActive === false ? 0 : 1,
      category: cleanCategory,
      size: cleanSize,
      quantityAvailable: cleanNumber(quantityAvailable),
      quantityReserved: cleanNumber(quantityReserved),
      reorderThreshold: cleanNumber(reorderThreshold),
      supplier: supplier ? String(supplier).trim() : null,
      notes: notes ? String(notes).trim() : null,
    }).returning();
    await saveWarehouseDetails(tx, row.id, photo, audience);
    return row;
  });
  res.status(201).json({ ...record, photo, audience });
});

router.patch("/warehouse-items/:id", requireAuth, async (req, res): Promise<void> => {
  if (!canEditWarehouse(req.session.role)) {
    res.status(403).json({ error: "Solo la segreteria puo modificare il magazzino" });
    return;
  }
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  await Promise.all([ensureWarehouseKitSchema(), ensureWarehouseCatalog()]);
  const updates: Record<string, unknown> = {};
  if (req.body.kitSlots !== undefined) {
    try { updates.kitSlots = cleanKitSlots(req.body.kitSlots); }
    catch (error) { if (sendKitError(res, error)) return; throw error; }
  }
  for (const key of ["section", "itemType", "category", "size", "supplier", "notes"] as const) {
    if (req.body[key] !== undefined) updates[key] = req.body[key] ? String(req.body[key]).trim() : null;
  }
  if (updates.section !== undefined && updates.section !== "field") updates.section = "apparel";
  const nextSection = String(updates.section ?? req.body.section ?? "apparel") === "field" ? "field" : "apparel";
  const nextCategory = req.body.category !== undefined ? (req.body.category ? String(req.body.category).trim() : null) : undefined;
  const nextSize = req.body.size !== undefined ? (req.body.size ? String(req.body.size).trim() : null) : undefined;
  if (req.body.name !== undefined) {
    const cleanName = String(req.body.name ?? nextCategory ?? "").trim();
    if (!cleanName) { res.status(400).json({ error: "Nome articolo richiesto" }); return; }
    updates.name = cleanName;
  }
  if (req.body.code !== undefined) {
    const fallbackName = String(updates.name ?? req.body.name ?? req.body.category ?? "articolo").trim();
    updates.code = String(req.body.code ?? "").trim() || makeWarehouseCode(nextSection, fallbackName, nextCategory, nextSize);
  }
  if (req.body.itemType !== undefined || req.body.name !== undefined || req.body.category !== undefined || req.body.section !== undefined) {
    const typeName = String(updates.name ?? req.body.name ?? req.body.category ?? "articolo").trim();
    updates.itemType = makeWarehouseItemType(nextSection, req.body.itemType, typeName, nextCategory);
  }
  if (req.body.price !== undefined) updates.price = cleanPrice(req.body.price);
  if (req.body.isActive !== undefined) updates.isActive = req.body.isActive === 0 || req.body.isActive === false ? 0 : 1;
  if (req.body.quantityAvailable !== undefined) updates.quantityAvailable = cleanNumber(req.body.quantityAvailable);
  if (req.body.quantityReserved !== undefined) updates.quantityReserved = cleanNumber(req.body.quantityReserved);
  if (req.body.reorderThreshold !== undefined) updates.reorderThreshold = cleanNumber(req.body.reorderThreshold);
  let photo: ReturnType<typeof warehousePhoto> | undefined;
  let audience: Awaited<ReturnType<typeof warehouseAudience>> | undefined;
  try {
    if (req.body.photo !== undefined) photo = warehousePhoto(req.body.photo);
    if (req.body.audience !== undefined) audience = await warehouseAudience(req.session.clubId!, req.body.audience);
  } catch (error) {
    res.status(400).json({ error: (error as Error).message }); return;
  }
  const record = await db.transaction(async tx => {
    const variants = req.body.applyToVariants === true && (photo !== undefined || audience !== undefined)
      ? await tx.execute<{ id: number }>(sql`
        SELECT variant.id FROM warehouse_items item JOIN warehouse_items variant
          ON variant.club_id=item.club_id AND variant.section=item.section AND variant.name=item.name
            AND coalesce(variant.category, '')=coalesce(item.category, '')
        WHERE item.club_id=${req.session.clubId!} AND item.id=${id} AND item.section='apparel'
        ORDER BY variant.id FOR UPDATE OF variant
      `) : undefined;
    const [row] = await tx.update(warehouseItemsTable).set(updates)
      .where(and(eq(warehouseItemsTable.id, id), eq(warehouseItemsTable.clubId, req.session.clubId!))).returning();
    if (row) {
      for (const variant of variants?.rows.length ? variants.rows : [row]) {
        await saveWarehouseDetails(tx, variant.id, photo, audience);
      }
    }
    return row;
  });
  if (!record) { res.status(404).json({ error: "Not found" }); return; }
  res.json(record);
});

router.patch("/warehouse-items/:id/reserve", requireAuth, async (req, res): Promise<void> => {
  if (!canEditWarehouse(req.session.role)) {
    res.status(403).json({ error: "Solo la segreteria puo modificare il magazzino" });
    return;
  }
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  const delta = Number(req.body.delta ?? 0);
  if (!Number.isFinite(delta) || delta === 0) { res.status(400).json({ error: "delta required" }); return; }
  await ensureWarehouseKitSchema();
  const [existing] = await db.select().from(warehouseItemsTable)
    .where(and(eq(warehouseItemsTable.id, id), eq(warehouseItemsTable.clubId, req.session.clubId!)))
    .limit(1);
  if (!existing) { res.status(404).json({ error: "Not found" }); return; }
  const nextReserved = Math.max(0, Number(existing.quantityReserved ?? 0) + delta);
  const [record] = await db.update(warehouseItemsTable)
    .set({ quantityReserved: nextReserved })
    .where(and(eq(warehouseItemsTable.id, id), eq(warehouseItemsTable.clubId, req.session.clubId!)))
    .returning();
  res.json(record);
});

router.delete("/warehouse-items/:id", requireAuth, async (req, res): Promise<void> => {
  if (!canEditWarehouse(req.session.role)) {
    res.status(403).json({ error: "Solo la segreteria puo modificare il magazzino" });
    return;
  }
  const id = parseInt(String(req.params.id));
  if (isNaN(id)) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    await db.delete(warehouseItemsTable).where(and(eq(warehouseItemsTable.id, id), eq(warehouseItemsTable.clubId, req.session.clubId!)));
  } catch (error) {
    const cause = (error as { code?: string; cause?: { code?: string } }).cause ?? error;
    if ((cause as { code?: string }).code !== "23503") throw error;
    res.status(409).json({ error: "Articolo presente nello storico kit. Puoi disattivarlo nel listino." });
    return;
  }
  res.sendStatus(204);
});

router.get("/equipment", requireAuth, async (req, res): Promise<void> => {
  const clubId = req.session.clubId!;
  let where: any = eq(equipmentAssignmentsTable.clubId, clubId);
  const scopedPlayerIds = await getScopedPlayerIds(req, clubId);
  if (scopedPlayerIds) {
    const ids = scopedPlayerIds;
    where = ids.length > 0
      ? and(eq(equipmentAssignmentsTable.clubId, clubId), inArray(equipmentAssignmentsTable.playerId, ids))
      : and(eq(equipmentAssignmentsTable.clubId, clubId), sql`false`);
  }
  const records = await db.select().from(equipmentAssignmentsTable).where(where);
  res.json(await withPlayerName(records));
});

function sendKitError(res: Response, error: unknown) {
  if (!(error instanceof KitRequestError)) return false;
  res.status(error.status).json({ error: error.message });
  return true;
}

function validKitId(value: number) {
  return Number.isInteger(value) && value > 0 && value <= 2147483647;
}

router.patch("/warehouse-kit-catalog", requireAuth, async (req, res): Promise<void> => {
  if (!canEditWarehouse(req.session.role)) { res.status(403).json({ error: "Non autorizzato" }); return; }
  const ids: unknown = req.body.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 2000 || ids.some((id) => !validKitId(id))) {
    res.status(400).json({ error: "Varianti non valide" }); return;
  }
  try {
    const kitSlots = cleanKitSlots(req.body.kitSlots);
    await ensureWarehouseKitSchema();
    const changed = await db.update(warehouseItemsTable).set({ kitSlots })
      .where(and(eq(warehouseItemsTable.clubId, req.session.clubId!), eq(warehouseItemsTable.section, "apparel"),
        inArray(warehouseItemsTable.id, ids))).returning({ id: warehouseItemsTable.id });
    res.json({ updated: changed.length });
  } catch (error) { if (!sendKitError(res, error)) throw error; }
});

router.get("/warehouse-kit-requests", requireAuth, async (req, res): Promise<void> => {
  if (!canViewWarehouse(req.session.role)) { res.status(403).json({ error: "Non autorizzato" }); return; }
  const clubId = req.session.clubId!;
  const playerId = req.query.playerId === undefined ? undefined : Number(req.query.playerId);
  if (playerId !== undefined && !validKitId(playerId)) { res.status(400).json({ error: "Giocatore non valido" }); return; }
  res.json(await listKitRequests(clubId, playerId, await getScopedPlayerIds(req, clubId)));
});

router.post("/warehouse-kit-requests", requireAuth, async (req, res): Promise<void> => {
  if (!canEditWarehouse(req.session.role)) { res.status(403).json({ error: "Non autorizzato" }); return; }
  const clubId = req.session.clubId!;
  const playerId = Number(req.body.playerId);
  const scope = await getScopedPlayerIds(req, clubId);
  if (!validKitId(playerId) || (scope && !scope.includes(playerId))) {
    res.status(404).json({ error: "Giocatore non trovato" }); return;
  }
  try {
    await requestKitRow(clubId, playerId, String(req.body.rowKey ?? ""), req.body.itemIds, req.body.quantity);
    res.sendStatus(204);
  } catch (error) { if (!sendKitError(res, error)) throw error; }
});

router.patch("/warehouse-kit-requests/:id", requireAuth, async (req, res): Promise<void> => {
  if (!canEditWarehouse(req.session.role)) { res.status(403).json({ error: "Non autorizzato" }); return; }
  const id = Number(req.params.id);
  if (!validKitId(id)) { res.status(400).json({ error: "Richiesta non valida" }); return; }
  try {
    const clubId = req.session.clubId!;
    await advanceKitRequest(clubId, id, String(req.body.status ?? ""), await getScopedPlayerIds(req, clubId));
    res.sendStatus(204);
  } catch (error) { if (!sendKitError(res, error)) throw error; }
});

router.post("/equipment", requireAuth, async (req, res): Promise<void> => {
  if (!canEditWarehouse(req.session.role)) { res.status(403).json({ error: "Non autorizzato" }); return; }
  const { kitAssigned, trainingKit, matchKit, notes } = req.body;
  const playerId = Number(req.body.playerId);
  const clubId = req.session.clubId!;
  const scope = await getScopedPlayerIds(req, clubId);
  if (!validKitId(playerId) || (scope && !scope.includes(playerId))) {
    res.status(404).json({ error: "Giocatore non trovato" }); return;
  }
  try {
    await ensureWarehouseKitSchema();
    const result = await db.transaction(async (tx) => {
      await lockKitPlayer(tx, clubId, playerId);
      const [existing] = await tx.select().from(equipmentAssignmentsTable)
        .where(and(eq(equipmentAssignmentsTable.playerId, playerId), eq(equipmentAssignmentsTable.clubId, clubId)))
        .orderBy(asc(equipmentAssignmentsTable.id)).limit(1);
      const mergedKit = preservePaymentKitRows(existing?.trainingKit, trainingKit);
      await validateKitLinks(tx, clubId, playerId, existing?.trainingKit, mergedKit);
      const changes = { kitAssigned: kitAssigned ?? null, trainingKit: mergedKit ?? null, matchKit: matchKit ?? null, notes: notes ?? null };
      if (existing) {
        const [record] = await tx.update(equipmentAssignmentsTable).set(changes)
          .where(eq(equipmentAssignmentsTable.id, existing.id)).returning();
        return { record, status: 200 };
      }
      const [record] = await tx.insert(equipmentAssignmentsTable).values({ ...changes, clubId, playerId }).returning();
      return { record, status: 201 };
    });
    res.status(result.status).json(result.record);
  } catch (error) { if (!sendKitError(res, error)) throw error; }
});

const secretaryOrAdmin = ["admin", "presidente", "secretary", "sporting_director", "director", "technical_director"];

const MAX_SECRETARY_FILE_BYTES = 8 * 1024 * 1024;

function isMissingRelationError(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  if (e?.code === "42P01") return true;
  return /relation .* does not exist/i.test(String(e?.message ?? err));
}

function parseBase64Payload(raw: string): { base64: string; mimeFromDataUrl?: string } {
  const s = String(raw ?? "").trim();
  if (s.startsWith("data:")) {
    const comma = s.indexOf(",");
    if (comma === -1) return { base64: "" };
    const meta = s.slice(5, comma);
    const mimeMatch = /^([^;]+)/.exec(meta);
    const mimeFromDataUrl = mimeMatch?.[1]?.trim() || undefined;
    return { base64: s.slice(comma + 1), mimeFromDataUrl };
  }
  return { base64: s };
}

// --- File segreteria (cloud, per club) ---

router.get("/secretary/club-files", requireAuth, async (req, res): Promise<void> => {
  if (!secretaryOrAdmin.includes(req.session.role ?? "")) {
    res.status(403).json({ error: "Non autorizzato" });
    return;
  }
  const clubId = req.session.clubId!;
  try {
    const rows = await db
      .select({
        id: clubSecretarySharedFilesTable.id,
        originalFilename: clubSecretarySharedFilesTable.originalFilename,
        mimeType: clubSecretarySharedFilesTable.mimeType,
        sizeBytes: clubSecretarySharedFilesTable.sizeBytes,
        createdAt: clubSecretarySharedFilesTable.createdAt,
      })
      .from(clubSecretarySharedFilesTable)
      .where(eq(clubSecretarySharedFilesTable.clubId, clubId))
      .orderBy(desc(clubSecretarySharedFilesTable.createdAt));
    res.json(rows);
  } catch (err) {
    if (isMissingRelationError(err)) {
      console.error("[secretary/club-files] tabella assente:", err);
      res.status(503).json({
        error:
          "Database non aggiornato: esegui sul PostgreSQL lo script lib/db/sql/club_secretary_shared_files.sql (crea la tabella club_secretary_shared_files).",
      });
      return;
    }
    console.error("[secretary/club-files] GET:", err);
    res.status(500).json({ error: "Errore nel caricamento elenco file." });
  }
});

router.post("/secretary/club-files", requireAuth, async (req, res): Promise<void> => {
  if (!secretaryOrAdmin.includes(req.session.role ?? "")) {
    res.status(403).json({ error: "Non autorizzato" });
    return;
  }
  const { fileName, mimeType, dataBase64 } = req.body as {
    fileName?: string;
    mimeType?: string;
    dataBase64?: string;
  };
  if (!fileName || !dataBase64) {
    res.status(400).json({ error: "fileName e dataBase64 sono obbligatori" });
    return;
  }
  const { base64, mimeFromDataUrl } = parseBase64Payload(dataBase64);
  if (!base64) {
    res.status(400).json({ error: "Contenuto file non valido" });
    return;
  }
  let buf: Buffer;
  try {
    buf = Buffer.from(base64, "base64");
  } catch {
    res.status(400).json({ error: "Base64 non valido" });
    return;
  }
  if (buf.length === 0) {
    res.status(400).json({ error: "File vuoto" });
    return;
  }
  if (buf.length > MAX_SECRETARY_FILE_BYTES) {
    res.status(413).json({ error: `File troppo grande (max ${MAX_SECRETARY_FILE_BYTES / (1024 * 1024)} MB)` });
    return;
  }
  const safeName = String(fileName).replace(/[/\\]/g, "_").slice(0, 255);
  const mime = String(mimeType || mimeFromDataUrl || "application/octet-stream").slice(0, 200);
  const contentBase64 = buf.toString("base64");
  const [row] = await db
    .insert(clubSecretarySharedFilesTable)
    .values({
      clubId: req.session.clubId!,
      uploadedByUserId: req.session.userId ?? null,
      originalFilename: safeName,
      mimeType: mime,
      contentBase64,
      sizeBytes: buf.length,
    })
    .returning({
      id: clubSecretarySharedFilesTable.id,
      originalFilename: clubSecretarySharedFilesTable.originalFilename,
      mimeType: clubSecretarySharedFilesTable.mimeType,
      sizeBytes: clubSecretarySharedFilesTable.sizeBytes,
      createdAt: clubSecretarySharedFilesTable.createdAt,
    });
  res.status(201).json(row);
});

router.get("/secretary/club-files/export-bundle", requireAuth, async (req, res): Promise<void> => {
  if (!secretaryOrAdmin.includes(req.session.role ?? "")) {
    res.status(403).json({ error: "Non autorizzato" });
    return;
  }
  const clubId = req.session.clubId!;
  const rows = await db
    .select()
    .from(clubSecretarySharedFilesTable)
    .where(eq(clubSecretarySharedFilesTable.clubId, clubId))
    .orderBy(desc(clubSecretarySharedFilesTable.createdAt));
  const bundle = rows.map((r) => ({
    id: r.id,
    name: r.originalFilename,
    mimeType: r.mimeType,
    createdAt: r.createdAt?.toISOString?.() ?? String(r.createdAt),
    dataUrl: `data:${r.mimeType};base64,${r.contentBase64}`,
  }));
  res.json(bundle);
});

router.get("/secretary/club-files/:id/file", requireAuth, async (req, res): Promise<void> => {
  if (!secretaryOrAdmin.includes(req.session.role ?? "")) {
    res.status(403).json({ error: "Non autorizzato" });
    return;
  }
  const id = parseInt(String(req.params.id), 10);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: "ID non valido" });
    return;
  }
  const clubId = req.session.clubId!;
  const [row] = await db
    .select()
    .from(clubSecretarySharedFilesTable)
    .where(and(eq(clubSecretarySharedFilesTable.id, id), eq(clubSecretarySharedFilesTable.clubId, clubId)));
  if (!row) {
    res.status(404).json({ error: "Non trovato" });
    return;
  }
  let buf: Buffer;
  try {
    buf = Buffer.from(row.contentBase64, "base64");
  } catch {
    res.status(500).json({ error: "Errore lettura file" });
    return;
  }
  const filename = row.originalFilename.replace(/[\r\n"]/g, "_");
  res.setHeader("Content-Type", row.mimeType || "application/octet-stream");
  res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.setHeader("Content-Length", String(buf.length));
  res.send(buf);
});

router.delete("/secretary/club-files/:id", requireAuth, async (req, res): Promise<void> => {
  if (!secretaryOrAdmin.includes(req.session.role ?? "")) {
    res.status(403).json({ error: "Non autorizzato" });
    return;
  }
  const id = parseInt(String(req.params.id), 10);
  if (Number.isNaN(id)) {
    res.status(400).json({ error: "ID non valido" });
    return;
  }
  const deleted = await db
    .delete(clubSecretarySharedFilesTable)
    .where(and(eq(clubSecretarySharedFilesTable.id, id), eq(clubSecretarySharedFilesTable.clubId, req.session.clubId!)))
    .returning({ id: clubSecretarySharedFilesTable.id });
  if (deleted.length === 0) {
    res.status(404).json({ error: "Non trovato" });
    return;
  }
  res.sendStatus(204);
});

router.get("/secretary/parent-comms", requireAuth, async (req, res): Promise<void> => {
  if (!secretaryOrAdmin.includes(req.session.role ?? "")) { res.status(403).json({ error: "Non autorizzato" }); return; }
  const records = await db.select().from(platformAnnouncementsTable)
    .where(eq(platformAnnouncementsTable.targetClubId, req.session.clubId!))
    .orderBy(desc(platformAnnouncementsTable.sentAt));
  res.json(records.map(record => record.type === "calendar" && record.source === "secretary"
    ? { ...record, message: calendarStaffMessage(record.message) } : record));
});

router.post("/secretary/parent-comms", requireAuth, async (req, res): Promise<void> => {
  if (!secretaryOrAdmin.includes(req.session.role ?? "")) { res.status(403).json({ error: "Non autorizzato" }); return; }
  const { title, message, type, calendarAudience } = req.body as { title?: string; message?: string; type?: string; calendarAudience?: unknown };
  if (!title || !message) { res.status(400).json({ error: "Titolo e messaggio obbligatori" }); return; }
  const audience = type === "calendar" ? readCalendarAudience(calendarAudience) : null;
  if (type === "calendar" && !audience) {
    res.status(400).json({ error: "Ricarica il calendario prima di inviarlo alle famiglie." });
    return;
  }
  if (audience) {
    const teamIds = [...new Set(audience.entries.flatMap(entry => entry.teamIds))];
    if (teamIds.length) {
      const teams = await db.select({ id: teamsTable.id }).from(teamsTable)
        .where(and(eq(teamsTable.clubId, req.session.clubId!), inArray(teamsTable.id, teamIds)));
      if (teams.length !== teamIds.length) {
        res.status(400).json({ error: "Il calendario contiene squadre non valide." });
        return;
      }
    }
  }
  const [record] = await db.insert(platformAnnouncementsTable).values({
    title, message: audience ? encodeCalendarCommunication(message, audience) : message,
    type: type ?? "info", source: "secretary", targetClubId: req.session.clubId!,
  }).returning();
  res.status(201).json({ ...record, message });
});

router.delete("/secretary/parent-comms/:id", requireAuth, async (req, res): Promise<void> => {
  if (!secretaryOrAdmin.includes(req.session.role ?? "")) { res.status(403).json({ error: "Non autorizzato" }); return; }
  const id = parseInt(String(req.params.id));
  await db.delete(platformAnnouncementsTable)
    .where(and(eq(platformAnnouncementsTable.id, id), eq(platformAnnouncementsTable.targetClubId!, req.session.clubId!)));
  res.json({ success: true });
});

router.get("/secretary/weekly-schedule", requireAuth, async (req, res): Promise<void> => {
  if (!secretaryOrAdmin.includes(req.session.role ?? "")) { res.status(403).json({ error: "Non autorizzato" }); return; }
  const { from, to } = req.query as { from?: string; to?: string };
  const clubId = req.session.clubId!;
  const fromDate = from ? new Date(from) : (() => { const d = new Date(); d.setDate(d.getDate() - d.getDay() + 1); d.setHours(0,0,0,0); return d; })();
  const toDate = to ? new Date(to) : (() => { const d = new Date(fromDate); d.setDate(d.getDate() + 6); d.setHours(23,59,59,999); return d; })();

  const sessions = await db.select().from(trainingSessionsTable)
    .where(and(eq(trainingSessionsTable.clubId, clubId), gte(trainingSessionsTable.scheduledAt, fromDate), lte(trainingSessionsTable.scheduledAt, toDate)))
    .orderBy(asc(trainingSessionsTable.scheduledAt));

  const matches = await db.select().from(matchesTable)
    .where(and(eq(matchesTable.clubId, clubId), gte(matchesTable.date, fromDate), lte(matchesTable.date, toDate)))
    .orderBy(asc(matchesTable.date));

  const sessionsEnriched = await Promise.all(sessions.map(async (s) => {
    let teamName = null;
    if (s.teamId) { const [t] = await db.select({ name: teamsTable.name }).from(teamsTable).where(and(eq(teamsTable.id, s.teamId), eq(teamsTable.clubId, clubId))); teamName = t?.name ?? null; }
    return { ...s, teamName, kind: "training" };
  }));

  const matchesEnriched = await Promise.all(matches.map(async (m) => {
    let teamName = null;
    if (m.teamId) { const [t] = await db.select({ name: teamsTable.name }).from(teamsTable).where(and(eq(teamsTable.id, m.teamId), eq(teamsTable.clubId, clubId))); teamName = t?.name ?? null; }
    return { ...m, teamName, kind: "match" };
  }));

  res.json({ sessions: sessionsEnriched, matches: matchesEnriched, from: fromDate, to: toDate });
});

const clubRoles = ["admin", "secretary", "sporting_director", "director", "technical_director", "coach", "fitness_coach", "athletic_director"];

router.get("/club/platform-announcements", requireAuth, async (req, res): Promise<void> => {
  if (!clubRoles.includes(req.session.role ?? "")) { res.status(403).json({ error: "Non autorizzato" }); return; }
  const records = await db
    .select()
    .from(platformAnnouncementsTable)
    .where(and(
      eq(platformAnnouncementsTable.targetClubId, req.session.clubId!),
      eq(platformAnnouncementsTable.source, "platform"),
      req.query.unread === "1" ? eq(platformAnnouncementsTable.isRead, false) : undefined,
    ))
    .orderBy(desc(platformAnnouncementsTable.sentAt));
  res.json(records);
});

router.patch("/club/platform-announcements/:id/read", requireAuth, async (req, res): Promise<void> => {
  if (!clubRoles.includes(req.session.role ?? "")) { res.status(403).json({ error: "Non autorizzato" }); return; }
  const id = parseInt(String(req.params.id));
  await db
    .update(platformAnnouncementsTable)
    .set({ isRead: true })
    .where(and(
      eq(platformAnnouncementsTable.id, id),
      eq(platformAnnouncementsTable.targetClubId, req.session.clubId!),
    ));
  res.json({ success: true });
});

// --- Club Internal Notifications ---

// Legacy requests created before notifications were introduced need one backfill per club.
const extraTimeNotificationBackfills = new Map<number, Promise<void>>();

async function backfillExtraTimeNotifications(clubId: number) {
  let pending = extraTimeNotificationBackfills.get(clubId);
  if (!pending) {
    pending = (async () => {
      await ensureExtraTimeStorage();
      await notifySecretaryOfExtraTime(db, clubId);
    })();
    extraTimeNotificationBackfills.set(clubId, pending);
  }
  try {
    await pending;
  } catch (error) {
    extraTimeNotificationBackfills.delete(clubId);
    throw error;
  }
}

// GET /club/notifications — list notifications for current club with read status
router.get("/club/notifications", requireAuth, async (req, res) => {
  await ensureClubNotificationTargetColumns();
  if (req.session.clubId && normalizeSessionRole(req.session.role) === "secretary") {
    await backfillExtraTimeNotifications(req.session.clubId);
  }
  const clubId = req.session.clubId!;
  const userId = req.session.userId!;
  const unreadOnly = req.query.unread === "1";
  const rows = await db.select({
    notification: clubNotificationsTable,
    state: clubNotificationReadsTable,
  }).from(clubNotificationsTable)
    .leftJoin(clubNotificationReadsTable, and(
      eq(clubNotificationReadsTable.notificationId, clubNotificationsTable.id),
      eq(clubNotificationReadsTable.userId, userId),
    ))
    .where(and(eq(clubNotificationsTable.clubId, clubId),
      unreadOnly ? sql`${clubNotificationReadsTable.id} IS NULL` : undefined))
    .orderBy(desc(clubNotificationsTable.createdAt));

  const uniqueRows = [...new Map(rows.map(row => [row.notification.id, row])).values()];
  const result = uniqueRows
    .filter(({ notification }) => notificationVisibleToUser(notification, userId, req.session.role))
    .map(({ notification: n, state }) => ({
      ...n,
      isRead: state !== null,
      isTrashed: state?.isTrashed ?? false,
      isSent: n.createdByUserId === userId && !isPlayerRequestNotification(n.type, n.title),
    }));
  res.json(result);
});

// POST /club/notifications — create a notification (ruoli direzionali)
router.post("/club/notifications", requireAuth, async (req, res) => {
  await ensureClubNotificationTargetColumns();
  const role = req.session.role;
  if (!["admin", "presidente", "director", "technical_director"].includes(role ?? "")) {
    res.status(403).json({ error: "Forbidden" });
    return;
  }
  const { title, message, type } = req.body;
  const targetAudience = String(req.body?.targetAudience ?? "all");
  const targetRoles = Array.isArray(req.body?.targetRoles) ? req.body.targetRoles.map((item: unknown) => String(item)) : [];
  const targetUserIds = Array.isArray(req.body?.targetUserIds)
    ? req.body.targetUserIds.map((id: unknown) => Number(id)).filter((id: number) => Number.isInteger(id) && id > 0)
    : [];
  if (!title || !message) {
    res.status(400).json({ error: "title and message are required" });
    return;
  }
  const [notification] = await db
    .insert(clubNotificationsTable)
    .values({
      clubId: req.session.clubId!,
      title: String(title),
      message: String(message),
      type: String(type || "info"),
      targetAudience,
      targetRoles,
      targetUserIds,
      createdByUserId: req.session.userId!,
    } as any)
    .returning();
  res.status(201).json(notification);
});

// PATCH /club/notifications/:id/read — mark a notification as read for the current user
router.patch("/club/notifications/:id/read", requireAuth, async (req, res) => {
  const id = parseInt(String(req.params.id));
  const userId = req.session.userId!;
  const existing = await db
    .select()
    .from(clubNotificationReadsTable)
    .where(
      and(
        eq(clubNotificationReadsTable.notificationId, id),
        eq(clubNotificationReadsTable.userId, userId)
      )
    );
  if (existing.length === 0) {
    await db
      .insert(clubNotificationReadsTable)
      .values({ notificationId: id, userId });
  }
  res.json({ success: true });
});

router.patch("/club/notifications/:id/trash", requireAuth, async (req, res) => {
  const id = parseInt(String(req.params.id));
  const userId = req.session.userId!;
  const clubId = req.session.clubId!;
  const [notification] = await db
    .select({ id: clubNotificationsTable.id })
    .from(clubNotificationsTable)
    .where(and(eq(clubNotificationsTable.id, id), eq(clubNotificationsTable.clubId, clubId)))
    .limit(1);
  if (!notification) {
    res.status(404).json({ error: "Notification not found" });
    return;
  }
  await ensureClubNotificationUserState(id, userId, true);
  res.json({ success: true });
});

router.patch("/club/notifications/:id/restore", requireAuth, async (req, res) => {
  const id = parseInt(String(req.params.id));
  const userId = req.session.userId!;
  const clubId = req.session.clubId!;
  const [notification] = await db
    .select({ id: clubNotificationsTable.id })
    .from(clubNotificationsTable)
    .where(and(eq(clubNotificationsTable.id, id), eq(clubNotificationsTable.clubId, clubId)))
    .limit(1);
  if (!notification) {
    res.status(404).json({ error: "Notification not found" });
    return;
  }
  await ensureClubNotificationUserState(id, userId, false);
  res.json({ success: true });
});

export default router;
