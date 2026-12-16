import { ensureWarehouseCatalog, playerCatalogScope } from "../lib/warehouse-catalog";
import { Router, type IRouter, type Request, type Response } from "express";
import { and, asc, eq, sql } from "drizzle-orm";
import { db, playerPaymentsTable, playersTable, warehouseItemsTable } from "@workspace/db";
import { trainingLocalDate } from "@workspace/api-zod";
import { normalizeSessionRole, resolveAllowedClubSections } from "../lib/club-scope";
import { requireAuth } from "../lib/auth";
import { removePaymentKitRow, syncPaymentKitRow } from "../lib/payment-kit";
import { advanceKitRequestInTransaction, ensureWarehouseKitSchema, KitRequestError, lockKitPlayer, requestKitRowInTransaction } from "../lib/warehouse-kit";
import { ensurePaymentKitSchema } from "./secretary";

const router: IRouter = Router();
const staffReaders = ["admin", "presidente", "director", "secretary", "sporting_director", "warehouse_keeper"];
const readyRoles = ["secretary", "warehouse_keeper"];
const catalog = warehouseItemsTable;
const fields = { id:catalog.id, name:catalog.name, code:catalog.code, size:catalog.size, price:catalog.price, photo:sql<string | null>`d.photo` };
const validId = (id: number) => Number.isSafeInteger(id) && id > 0;
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const catalogScope = (clubId: number) => and(eq(catalog.clubId, clubId), eq(catalog.section, "apparel"),
  eq(catalog.isActive, 1), sql`${catalog.itemType} NOT IN ('annual_fee','registration_fee','insurance_fee','shuttle_fee')`,
  sql`${catalog.price} > 0`);
let storage: Promise<unknown> | undefined;
function ensureStorage() {
  return storage ??= db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(73319843)`);
    await tx.execute(sql`
      CREATE TABLE IF NOT EXISTS family_kit_orders (
        id serial PRIMARY KEY,
        club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
        player_id integer NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        request_key text NOT NULL,
        item_id integer NOT NULL,
        item_name text NOT NULL, item_code text NOT NULL, size text,
        quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100),
        original_cents integer NOT NULL CHECK(original_cents > 0),
        proposed_cents integer CHECK(proposed_cents > 0),
        due_date date,
        state text NOT NULL DEFAULT 'processing' CHECK(state IN ('processing','requote','accepted')),
        payment_id integer UNIQUE REFERENCES player_payments(id) DEFERRABLE INITIALLY DEFERRED,
        ready_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE(club_id, player_id, request_key)
      )`);
    await tx.execute(sql`
      ALTER TABLE family_kit_orders
        ADD COLUMN IF NOT EXISTS item_photo text,
        ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
        ADD COLUMN IF NOT EXISTS change_kind text CHECK(change_kind IN ('cancel','return')),
        ADD COLUMN IF NOT EXISTS change_status text CHECK(change_status IN ('pending','approved','rejected')),
        ADD COLUMN IF NOT EXISTS change_reason text,
        ADD COLUMN IF NOT EXISTS change_requested_at timestamptz,
        ADD COLUMN IF NOT EXISTS change_reviewed_at timestamptz,
        ADD COLUMN IF NOT EXISTS change_reviewed_by integer REFERENCES users(id) ON DELETE SET NULL
    `);
  }).catch(error => { storage = undefined; throw error; });
}

type Order = {
  id: number; player_id: number; item_id: number; item_name: string; item_code: string;
  size: string | null; quantity: number; original_cents: number; proposed_cents: number | null;
  due_date: string | null; ready_at: Date | null; state: "processing" | "requote" | "accepted"; payment_id: number | null;
  cancelled_at: Date | null; change_kind: "cancel" | "return" | null; change_status: "pending" | "approved" | "rejected" | null;
};
function childId(req: Request) {
  return normalizeSessionRole(req.session.role) === "parent" ? Number(req.session.parentPlayerId) : 0;
}
async function staffScope(req: Request) {
  const sections = await resolveAllowedClubSections(req, undefined);
  return sections ? sections.length ? sql`p.club_section IN (${sql.join(sections.map(section => sql`${section}`), sql`,`)})` : sql`false` : sql`true`;
}
function sendError(res: Response, error: unknown) {
  if (!(error instanceof KitRequestError)) throw error;
  res.status(error.status).json({ error: error.message });
}

router.get("/parent/kit-catalog", requireAuth, async (req, res) => {
  if (!req.session.clubId || !validId(childId(req))) { res.sendStatus(403); return; }
  await ensureWarehouseCatalog();
  const items = await db.select(fields).from(catalog).leftJoin(sql`warehouse_catalog_details d`, sql`d.item_id=${catalog.id}`)
    .where(and(catalogScope(req.session.clubId), playerCatalogScope(req.session.clubId, childId(req)))).orderBy(asc(catalog.name), asc(catalog.size));
  res.json(items.map(({ price, ...item }) => ({ ...item, unitCents: Math.round(Number(price) * 100) })));
});

router.get(["/parent/kit-orders", "/family-kit-orders"], requireAuth, async (req, res) => {
  const clubId = req.session.clubId;
  const parent = req.path.startsWith("/parent/");
  const playerId = childId(req);
  const role = normalizeSessionRole(req.session.role);
  if (!clubId || (parent ? !validId(playerId) : !staffReaders.includes(role))) { res.sendStatus(403); return; }
  await Promise.all([ensureStorage(), ensureWarehouseKitSchema(), ensureWarehouseCatalog()]);
  const scope = parent ? sql`p.id=${playerId}` : await staffScope(req);
  const result = await db.execute(sql`
    SELECT o.id, o.item_name AS name, o.size, o.quantity, coalesce(o.item_photo,d.photo) AS photo,
      o.original_cents AS "originalCents", o.proposed_cents AS "proposedCents", o.due_date::text AS "dueDate",
      concat(p.last_name,' ',p.first_name) AS player,
      o.change_kind AS "changeKind", o.change_status AS "changeStatus", o.change_reason AS "changeReason",
      CASE WHEN o.cancelled_at IS NOT NULL THEN 'cancelled'
        WHEN o.state='accepted' AND coalesce(lines.delivered,0)=o.quantity THEN 'delivered'
        WHEN o.ready_at IS NOT NULL AND coalesce(lines.covered,0)=o.quantity THEN 'ready'
        ELSE o.state END AS state,
      (o.cancelled_at IS NULL AND (o.change_kind IS DISTINCT FROM 'cancel' OR o.change_status IS DISTINCT FROM 'pending')
        AND o.state='accepted' AND coalesce(lines.covered,0)=o.quantity AND coalesce(lines.delivered,0)<o.quantity) AS "canPrepare",
      (o.state='accepted' AND o.cancelled_at IS NULL AND o.change_status IS NULL
        AND coalesce(lines.delivered,0)=0) AS "canRequestCancel",
      (o.state='accepted' AND o.cancelled_at IS NULL AND o.change_kind IS DISTINCT FROM 'return'
        AND o.change_status IS DISTINCT FROM 'pending' AND coalesce(lines.delivered,0)=o.quantity) AS "canRequestReturn",
      coalesce(lines.pending,0)>0 AS "canOrder", coalesce(lines.ordered,0)>0 AS "canReceive",
      (o.state='accepted' AND o.payment_id IS NOT NULL AND lines.total=0) AS "canRestore",
      o.created_at AS "createdAt"
    FROM family_kit_orders o JOIN players p ON p.id=o.player_id AND p.club_id=o.club_id
    LEFT JOIN warehouse_catalog_details d ON d.item_id=o.item_id
    LEFT JOIN LATERAL (
      SELECT count(*) AS total, sum(quantity) FILTER (WHERE status='delivered') AS delivered,
        sum(quantity) FILTER (WHERE (archived_at IS NULL AND status IN ('reserved','arrived')) OR status='delivered') AS covered,
        sum(quantity) FILTER (WHERE status='pending' AND archived_at IS NULL) AS pending, sum(quantity) FILTER (WHERE status='ordered' AND archived_at IS NULL) AS ordered
      FROM warehouse_kit_requests WHERE club_id=o.club_id AND player_id=o.player_id
        AND row_key=concat('payment:',o.payment_id)
    ) lines ON true
    WHERE o.club_id=${clubId} AND ${scope}
    ORDER BY o.id DESC
  `);
  res.json(result.rows);
});

router.post("/parent/kit-orders", requireAuth, async (req, res) => {
  const clubId = req.session.clubId;
  const playerId = childId(req);
  const { itemId, unitCents, quantity, requestKey } = req.body ?? {};
  if (!clubId || !validId(playerId)) { res.sendStatus(403); return; }
  if (!validId(itemId) || !validId(unitCents) || !validId(quantity) || quantity > 100 ||
    typeof requestKey !== "string" || !/^[0-9a-f-]{36}$/i.test(requestKey)) { res.sendStatus(400); return; }
  const [player] = await db.select({ id:playersTable.id }).from(playersTable).where(and(eq(playersTable.id, playerId),eq(playersTable.clubId, clubId)));
  if (!player) { res.sendStatus(403); return; }
  await Promise.all([ensureStorage(), ensureWarehouseCatalog()]);
  const prior = await db.execute<{id:number}>(sql`SELECT id FROM family_kit_orders
    WHERE club_id=${clubId} AND player_id=${playerId} AND request_key=${requestKey}`);
  if (prior.rows[0]) { res.json(prior.rows[0]); return; }
  const [item] = await db.select(fields).from(catalog).leftJoin(sql`warehouse_catalog_details d`, sql`d.item_id=${catalog.id}`)
    .where(and(catalogScope(clubId),eq(catalog.id,itemId),playerCatalogScope(clubId,playerId)));
  if (!item || Math.round(Number(item.price)*100) !== unitCents || unitCents * quantity > 2147483647) {
    res.status(409).json({ error:"Il prezzo o la disponibilità a catalogo sono cambiati. Aggiorna il listino." }); return;
  }
  const saved = await db.execute<{id:number}>(sql`
    INSERT INTO family_kit_orders(club_id,player_id,request_key,item_id,item_name,item_code,size,quantity,original_cents,item_photo)
    VALUES (${clubId},${playerId},${requestKey},${item.id},${item.name},${item.code},${item.size},${quantity},${unitCents * quantity},${item.photo})
    ON CONFLICT(club_id,player_id,request_key) DO UPDATE SET request_key=excluded.request_key
    RETURNING id`);
  res.status(201).json(saved.rows[0]);
});

router.patch(["/parent/kit-orders/:id", "/family-kit-orders/:id"], requireAuth, async (req, res) => {
  const clubId = req.session.clubId;
  const role = normalizeSessionRole(req.session.role);
  const parent = req.path.startsWith("/parent/");
  const id = Number(req.params.id);
  const { action, amountCents, dueDate, reason, requestKind } = req.body ?? {};
  const requestAction = ["cancel", "request-cancel", "request-return"].includes(action);
  const reviewRequest = ["approve-request", "reject-request"].includes(action);
  const requiresPrice = action === "confirm" || action === "review";
  const warehouseAction = ["ready", "deliver", "ordered", "arrived", "restore"].includes(action);
  if (!clubId || (parent ? !validId(childId(req)) || (action !== "confirm" && !requestAction) : warehouseAction ? !readyRoles.includes(role) : role !== "secretary" || (action !== "review" && !reviewRequest))) {
    res.sendStatus(403); return;
  }
  if (!validId(id) || (requiresPrice && (!validId(amountCents) || amountCents > 100000000)) ||
      (action === "review" && dueDate !== null && (typeof dueDate !== "string" || !validDate(dueDate) || dueDate < trainingLocalDate()))) {
    res.status(400).json({ error:"Controlla importo e scadenza." }); return;
  }
  const changeReason = typeof reason === "string" ? reason.trim() : "";
  if ((action === "request-return" && !changeReason) || changeReason.length > 500) {
    res.status(400).json({ error: "Scrivi il motivo della richiesta (massimo 500 caratteri)." }); return;
  }
  await Promise.all([ensureStorage(),ensureWarehouseKitSchema(),ensurePaymentKitSchema()]);
  const scope = parent ? sql`p.id=${childId(req)}` : await staffScope(req);
  try {
    const result = await db.transaction(async tx => {
      const { rows:[order] } = await tx.execute<Order>(sql`SELECT o.id, o.player_id, o.item_id, o.item_name, o.item_code, o.size, o.quantity,
        o.original_cents, o.proposed_cents, o.due_date::text AS due_date, o.ready_at, o.state, o.payment_id, o.cancelled_at, o.change_kind, o.change_status
        FROM family_kit_orders o JOIN players p ON p.id=o.player_id AND p.club_id=o.club_id
        WHERE o.id=${id} AND o.club_id=${clubId} AND ${scope} FOR UPDATE OF o`);
      if (!order) throw new KitRequestError(404,"Ordine non trovato.");
      if (order.cancelled_at) {
        if (action === "cancel" || action === "approve-request") return { state: "cancelled" };
        throw new KitRequestError(409, "L’ordine è già annullato.");
      }
      if (action === "cancel") {
        if (order.state === "accepted" || order.payment_id) throw new KitRequestError(409, "L’ordine è già accettato. Ricarica e chiedi l’annullamento alla Segreteria.");
        await tx.execute(sql`UPDATE family_kit_orders SET cancelled_at=now() WHERE id=${id}`);
        return { state: "cancelled" };
      }
      if (requestAction || reviewRequest) {
        if (order.state !== "accepted") throw new KitRequestError(409, "L’ordine non è stato accettato.");
        await lockKitPlayer(tx, clubId, order.player_id);
        const rowKey = "payment:" + order.payment_id;
        const lineScope = sql`club_id=${clubId} AND player_id=${order.player_id} AND row_key=${rowKey}`;
        const { rows: lines } = await tx.execute<{ status: string; quantity: number; archived_at: Date | null }>(sql`
          SELECT status, quantity, archived_at FROM warehouse_kit_requests WHERE ${lineScope} FOR UPDATE
        `);
        const delivered = lines.reduce((total, line) => total + (line.status === "delivered" ? line.quantity : 0), 0);
        if (requestAction) {
          const kind = action === "request-return" ? "return" : "cancel";
          if (order.change_kind === kind && order.change_status) {
            return { state: order.change_status };
          }
          if (order.change_status === "pending") throw new KitRequestError(409, "Una richiesta è già in attesa.");
          if (kind === "return" ? delivered !== order.quantity : delivered > 0) {
            throw new KitRequestError(409, "Lo stato della consegna è cambiato. Ricarica l’ordine.");
          }
          await tx.execute(sql`UPDATE family_kit_orders SET change_kind=${kind}, change_status='pending',
            change_reason=${changeReason || null}, change_requested_at=now(), change_reviewed_at=NULL, change_reviewed_by=NULL WHERE id=${id}`);
          return { state: "pending" };
        }
        if (order.change_kind !== requestKind) throw new KitRequestError(409, "La richiesta è cambiata. Ricarica l’ordine.");
        const decision = action === "approve-request" ? "approved" : "rejected";
        if (order.change_status === decision) return { state: decision };
        if (order.change_status !== "pending") throw new KitRequestError(409, "La richiesta è già stata gestita.");
        if (decision === "approved" && order.change_kind === "cancel") {
          const [payment] = await tx.select().from(playerPaymentsTable).where(and(
            eq(playerPaymentsTable.id, order.payment_id ?? 0), eq(playerPaymentsTable.clubId, clubId),
            eq(playerPaymentsTable.playerId, order.player_id),
          )).for("update");
          if (payment?.status !== "pending" || payment.paymentDate || payment.paymentType !== "kit_article"
            || payment.availabilityBlocking !== 0 || lines.some(line => line.archived_at || ["ordered", "delivered"].includes(line.status))) {
            throw new KitRequestError(409, "L’ordine ha un incasso, un riordino aperto o una consegna. Verifica prima il movimento e il Magazzino.");
          }
          await tx.execute(sql`DELETE FROM warehouse_kit_requests WHERE ${lineScope}`);
          await removePaymentKitRow(tx, clubId, payment);
          await tx.execute(sql`UPDATE family_kit_orders SET cancelled_at=now(), payment_id=NULL, ready_at=NULL WHERE id=${id}`);
          await tx.delete(playerPaymentsTable).where(eq(playerPaymentsTable.id, payment.id));
        }
        await tx.execute(sql`UPDATE family_kit_orders SET change_status=${decision},
          change_reviewed_at=now(), change_reviewed_by=${req.session.userId} WHERE id=${id}`);
        return { state: decision };
      }
      if (warehouseAction) {
        if (order.change_kind === "cancel" && order.change_status === "pending") {
          throw new KitRequestError(409, "La Segreteria sta valutando una richiesta di annullamento.");
        }
        if (order.state !== "accepted") throw new KitRequestError(409,"L’ordine deve essere accettato dalla Segreteria.");
        await lockKitPlayer(tx,clubId,order.player_id);
        if (action === "restore") {
          if (!order.payment_id) throw new KitRequestError(409, "Il pagamento collegato non è disponibile.");
          const rowKey = "payment:" + order.payment_id;
          const existing = await tx.execute(sql`SELECT id FROM warehouse_kit_requests
            WHERE club_id=${clubId} AND player_id=${order.player_id} AND row_key=${rowKey} LIMIT 1`);
          if (existing.rows.length) throw new KitRequestError(409, "La richiesta di magazzino esiste già.");
          await requestKitRowInTransaction(tx, clubId, order.player_id, rowKey, [order.item_id], order.quantity);
          return { state: "accepted" };
        }
        if (action === "ordered" || action === "arrived") {
          const previous = action === "ordered" ? "pending" : "ordered";
          const { rows: lines } = await tx.execute<{id:number}>(sql`SELECT id FROM warehouse_kit_requests
            WHERE club_id=${clubId} AND player_id=${order.player_id} AND row_key=${"payment:" + order.payment_id}
              AND archived_at IS NULL AND status=${previous}`);
          for (const line of lines) await advanceKitRequestInTransaction(tx,clubId,line.id,action,[order.player_id]);
          return { state:"accepted" };
        }
        const { rows:[stock] } = await tx.execute<{ quantity:number }>(sql`SELECT coalesce(sum(quantity),0)::integer AS quantity FROM warehouse_kit_requests
          WHERE club_id=${clubId} AND player_id=${order.player_id} AND row_key=${"payment:" + order.payment_id}
          AND status IN ('reserved','arrived','delivered') AND archived_at IS NULL`);
        if (order.state !== "accepted" || stock.quantity !== order.quantity) throw new KitRequestError(409,"L’articolo non è ancora interamente disponibile.");
        if (action === "deliver") {
          if (!order.ready_at) throw new KitRequestError(409,"Segna prima l’ordine come pronto per il ritiro.");
          const { rows: lines } = await tx.execute<{id:number}>(sql`SELECT id FROM warehouse_kit_requests
            WHERE club_id=${clubId} AND player_id=${order.player_id} AND row_key=${"payment:" + order.payment_id}
              AND archived_at IS NULL AND status IN ('reserved','arrived')`);
          for (const line of lines) await advanceKitRequestInTransaction(tx,clubId,line.id,"delivered",[order.player_id]);
          return { state:"delivered" };
        }
        await tx.execute(sql`UPDATE family_kit_orders SET ready_at=now() WHERE id=${id}`);
        return { state:"ready" };
      }
      if (order.state === "accepted") return { state:"accepted" };
      if (parent && (order.state !== "requote" || order.proposed_cents !== amountCents || order.due_date !== dueDate)) {
        throw new KitRequestError(409,"La proposta è cambiata. Ricarica l’ordine.");
      }
      if (!parent && amountCents !== order.original_cents) {
        await tx.execute(sql`UPDATE family_kit_orders SET state='requote', proposed_cents=${amountCents}, due_date=${dueDate} WHERE id=${id}`);
        return { state:"requote" };
      }
      const deadline = parent ? order.due_date : dueDate;
      if (deadline && deadline < trainingLocalDate()) throw new KitRequestError(409,"La scadenza indicata è trascorsa. Contatta la Segreteria.");
      await lockKitPlayer(tx,clubId,order.player_id);
      const [payment] = await tx.insert(playerPaymentsTable).values({
        clubId, playerId:order.player_id, amount:amountCents/100, paymentType:"kit_article", status:"pending",
        dueDate:deadline, availabilityBlocking:0,
        description:["Kit",order.item_name,order.size,deadline ? null : "Pagamento alla consegna"].filter(Boolean).join(" · "),
      }).returning();
      const { row } = await syncPaymentKitRow(tx,clubId,payment,{id:order.item_id,name:order.item_name,code:order.item_code,size:order.size},{quantity:order.quantity});
      await requestKitRowInTransaction(tx,clubId,order.player_id,row.key,[order.item_id],order.quantity);
      await tx.execute(sql`UPDATE family_kit_orders SET state='accepted', proposed_cents=${amountCents},due_date=${deadline},payment_id=${payment.id} WHERE id=${id}`);
      return { state:"accepted" };
    });
    res.json(result);
  } catch (error) { sendError(res,error); }
});

export default router;
