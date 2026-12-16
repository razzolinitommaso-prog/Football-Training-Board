import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
let storage: Promise<void> | undefined;

export function ensureWarehouseCatalog() {
  storage ??= db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('ftb-warehouse-catalog'))`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS warehouse_catalog_details (
      item_id integer PRIMARY KEY REFERENCES warehouse_items(id) ON DELETE CASCADE,
      photo text,
      audience jsonb
    )`);
  }).catch(error => { storage = undefined; throw error; });
  return storage;
}

export function warehousePhoto(value: unknown) {
  if (value === null) return null;
  if (typeof value !== "string" || value.length > 200_000
    || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error("Scegli una foto JPEG, PNG o WebP valida.");
  }
  return value;
}

const scopes = { teamIds: "teams", playerIds: "players", memberIds: "club_memberships" } as const;

export async function warehouseAudience(club: number, value: unknown) {
  if (value === null) return null;
  if (!value || typeof value !== "object") throw new Error("Seleziona i destinatari.");
  const audience = Object.fromEntries(await Promise.all(Object.entries(scopes).map(async ([key, table]) => {
    const ids = (value as Record<string, unknown>)[key];
    if (!Array.isArray(ids) || ids.length > 1000 || ids.some(id => !Number.isSafeInteger(id) || id < 1)) {
      throw new Error("Destinatari non validi.");
    }
    const unique = [...new Set<number>(ids)];
    if (unique.length) {
      const result = await db.execute(sql`SELECT id FROM ${sql.identifier(table)} WHERE club_id=${club} AND id IN
        (${sql.join(unique.map(id => sql`${id}`), sql`,`)})`);
      if (result.rows.length !== unique.length) throw new Error("Alcuni destinatari non appartengono alla società.");
    }
    return [key, unique] as const;
  })));
  if (!Object.values(audience).some(ids => ids.length)) throw new Error("Seleziona almeno un destinatario.");
  return audience;
}

export async function saveWarehouseDetails(tx: Transaction, itemId: number, photo: string | null | undefined, audience: Record<string, number[]> | null | undefined) {
  if (photo === undefined && audience === undefined) return;
  await tx.execute(sql`INSERT INTO warehouse_catalog_details (item_id, photo, audience)
    VALUES (${itemId}, ${photo ?? null}, ${audience ? JSON.stringify(audience) : null}::jsonb)
    ON CONFLICT (item_id) DO UPDATE SET
      photo = CASE WHEN ${photo !== undefined} THEN excluded.photo ELSE warehouse_catalog_details.photo END,
      audience = CASE WHEN ${audience !== undefined} THEN excluded.audience ELSE warehouse_catalog_details.audience END`);
}

export function playerCatalogScope(club: number, player: number) {
  return sql`EXISTS (SELECT 1 FROM players p WHERE p.club_id=${club} AND p.id=${player} AND (
    d.audience IS NULL OR d.audience->'playerIds' @> to_jsonb(ARRAY[p.id])
    OR d.audience->'teamIds' @> to_jsonb(ARRAY[p.team_id])))`;
}

export function memberCatalogScope(club: number, user: number) {
  return sql`(d.audience IS NULL OR EXISTS (SELECT 1 FROM club_memberships m
    WHERE m.club_id=${club} AND m.user_id=${user}
      AND d.audience->'memberIds' @> to_jsonb(ARRAY[m.id])))`;
}
