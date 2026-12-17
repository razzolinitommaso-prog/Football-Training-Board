import { Router } from "express";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { requireAuth } from "../lib/auth";
import { androidEndpointPrefix, androidPushConfigured } from "../lib/android-push";
import { pushKeys } from "../lib/web-push";

const router = Router();
const deviceIdPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;

function validSubscription(endpoint: unknown, keys: { p256dh?: unknown; auth?: unknown } | undefined) {
  if (typeof endpoint !== "string" || endpoint.length > 2048) return false;
  try {
    const url = new URL(endpoint);
    const host = url.hostname;
    const validHost = host === "fcm.googleapis.com" || host === "updates.push.services.mozilla.com"
      || host.endsWith(".push.services.mozilla.com") || host.endsWith(".push.apple.com")
      || host.endsWith(".notify.windows.com");
    return validHost && url.protocol === "https:" && !url.port && !url.username && !url.password && !url.hash
      && typeof keys?.p256dh === "string" && /^[\w-]{87}$/.test(keys.p256dh)
      && typeof keys.auth === "string" && /^[\w-]{22}$/.test(keys.auth);
  } catch { return false; }
}

router.use("/web-push", requireAuth, (req, res, next) => {
  if (!req.session.clubId || !req.session.role || (!req.session.userId && !req.session.parentDelegateId)) {
    res.sendStatus(403);
    return;
  }
  next();
});

router.get("/web-push/:id", async (req, res) => {
  if (!deviceIdPattern.test(req.params.id)) { res.sendStatus(400); return; }
  const { publicKey } = await pushKeys();
  const { clubId, role, userId, parentDelegateId } = req.session;
  const device = await db.execute(sql`
    SELECT id FROM web_push_devices WHERE id=${req.params.id} AND club_id=${clubId}
      AND role=${role} AND user_id IS NOT DISTINCT FROM ${userId || null}
      AND delegate_id IS NOT DISTINCT FROM ${parentDelegateId ?? null}
  `);
  res.set("Cache-Control", "no-store").json({ publicKey, androidEnabled: androidPushConfigured, enabled: device.rows.length > 0 });
});

router.put("/web-push/:id", async (req, res) => {
  const { endpoint: webEndpoint, keys, androidToken } = req.body ?? {};
  const android = typeof androidToken === "string" && /^[\w:-]{20,1024}$/.test(androidToken);
  if (!deviceIdPattern.test(req.params.id) || !(android || validSubscription(webEndpoint, keys))) { res.sendStatus(400); return; }
  if (android && !androidPushConfigured) { res.sendStatus(503); return; }
  const endpoint = android ? androidEndpointPrefix + androidToken : webEndpoint;
  const subscriptionKeys = android ? {} : { p256dh: keys.p256dh, auth: keys.auth };
  await pushKeys();
  const { clubId, role, userId, parentDelegateId, parentAccessVersion } = req.session;
  const saved = await db.transaction(async tx => {
    await tx.execute(sql`
      DELETE FROM web_push_devices WHERE id=${req.params.id} AND endpoint<>${endpoint}
        AND club_id=${clubId} AND role=${role}
        AND user_id IS NOT DISTINCT FROM ${userId || null}
        AND delegate_id IS NOT DISTINCT FROM ${parentDelegateId ?? null}
    `);
    return tx.execute(sql`
    INSERT INTO web_push_devices (id, endpoint, keys, club_id, user_id, role, delegate_id, access_version)
    VALUES (${req.params.id}, ${endpoint}, ${JSON.stringify(subscriptionKeys)}::jsonb,
      ${clubId}, ${userId || null}, ${role}, ${parentDelegateId ?? null}, ${parentAccessVersion ?? null})
    ON CONFLICT (endpoint) DO UPDATE SET club_id=excluded.club_id, user_id=excluded.user_id,
      role=excluded.role, delegate_id=excluded.delegate_id, access_version=excluded.access_version,
      enabled_at=now(), retry_at=now()
    WHERE web_push_devices.id=excluded.id AND web_push_devices.keys=excluded.keys
    RETURNING id
    `);
  });
  if (!saved.rows.length) { res.sendStatus(409); return; }
  res.sendStatus(204);
});

router.delete("/web-push/:id", async (req, res) => {
  if (!deviceIdPattern.test(req.params.id)) { res.sendStatus(400); return; }
  await pushKeys();
  const { clubId, role, userId, parentDelegateId } = req.session;
  await db.execute(sql`
    DELETE FROM web_push_devices WHERE id=${req.params.id} AND club_id=${clubId}
      AND role=${role} AND user_id IS NOT DISTINCT FROM ${userId || null}
      AND delegate_id IS NOT DISTINCT FROM ${parentDelegateId ?? null}
  `);
  res.sendStatus(204);
});

export default router;
