import { PLAYER_REQUEST_PENDING, PLAYER_REQUEST_APPROVED, PLAYER_REQUEST_REJECTED } from "./player-request-notifications";
import { ensureAvailabilityWorkflow } from "./availability-workflow";
import { scheduleAvailabilityReminders } from "./availability-reminders";
import { ensureParentTrainingAvailabilityTable } from "./training-availability";
import { ensureParentTournamentAvailability } from "./parent-tournament-availability";
import { db, pool } from "@workspace/db";
import { sql } from "drizzle-orm";
import webPush from "web-push";
import { androidEndpointPrefix, androidPushConfigured, sendAndroidPush } from "./android-push";
import { ensureCallupRulesStorage } from "./callup-rule-storage";
import { ensureSocietyStorage } from './society-storage';
import { ensureParentFamilyLinks, ensureParentDelegateSecurityColumns } from "./parent-delegate-access";

let configuration: Promise<{ publicKey: string; privateKey: string }> | undefined;

export function pushKeys() {
  configuration ??= db.transaction(async tx => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('ftb-web-push-schema'))`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS web_push_identity (
      singleton boolean PRIMARY KEY CHECK (singleton), public_key text NOT NULL, private_key text NOT NULL
    )`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS web_push_devices (
      id uuid PRIMARY KEY, endpoint text UNIQUE NOT NULL, keys jsonb NOT NULL,
      club_id integer NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
      user_id integer REFERENCES users(id) ON DELETE CASCADE, role text NOT NULL,
      delegate_id integer REFERENCES player_parent_delegates(id) ON DELETE CASCADE,
      access_version text, enabled_at timestamptz NOT NULL DEFAULT now(),
      retry_at timestamptz NOT NULL DEFAULT now()
    )`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS web_push_deliveries (
      device_id uuid NOT NULL REFERENCES web_push_devices(id) ON DELETE CASCADE,
      source text NOT NULL, notification_id integer NOT NULL,
      sent_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (device_id, source, notification_id)
    )`);
    await tx.execute(sql`CREATE TABLE IF NOT EXISTS web_push_training_targets (
      notification_id integer NOT NULL REFERENCES club_notifications(id) ON DELETE CASCADE,
      team_id integer NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      PRIMARY KEY (notification_id, team_id)
    )`);
    const existing = (await tx.execute<{ publicKey: string; privateKey: string }>(sql`
      SELECT public_key AS "publicKey", private_key AS "privateKey" FROM web_push_identity
    `)).rows[0];
    if (existing) return existing;
    const keys = webPush.generateVAPIDKeys();
    await tx.execute(sql`INSERT INTO web_push_identity VALUES (true, ${keys.publicKey}, ${keys.privateKey})`);
    return keys;
  }).catch(error => { configuration = undefined; throw error; });
  return configuration;
}

type Candidate = {
  id: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  source: string;
  notification_id: number;
};

async function deliverPending() {
  const keys = await pushKeys();
  await ensureCallupRulesStorage();
  await ensureAvailabilityWorkflow();
  await Promise.all([ensureParentFamilyLinks(), ensureParentDelegateSecurityColumns(), ensureSocietyStorage()]);
  const client = await pool.connect();
  try {
    const lock = await client.query("SELECT pg_try_advisory_lock(hashtext('ftb-web-push-delivery')) AS acquired");
    if (!lock.rows[0].acquired) return;
    try {
      const { rows } = await client.query<Candidate>(`
        SELECT d.id, d.endpoint, d.keys, next.source, next.notification_id
        FROM web_push_devices d
        CROSS JOIN LATERAL (
          SELECT n.id AS notification_id, CASE WHEN n.type='availability' THEN 'member-availability' WHEN n.type='extra-time' THEN 'extra-time' ELSE 'staff' END AS source, n.created_at
          FROM club_notifications n
          WHERE d.role <> 'parent' AND n.club_id = d.club_id AND n.created_at >= d.enabled_at
            AND n.created_at >= now() - interval '24 hours'
            AND (n.created_by_user_id IS DISTINCT FROM d.user_id OR (n.type='calendar' AND n.title = ANY($1::text[])))
            AND EXISTS (SELECT 1 FROM club_memberships m WHERE m.club_id=d.club_id AND m.user_id=d.user_id AND m.role=d.role)
            AND NOT EXISTS (SELECT 1 FROM member_dismissals m WHERE m.club_id=d.club_id AND m.user_id=d.user_id AND m.role=d.role AND m.effective_date<=CURRENT_DATE)
            AND CASE
              WHEN n.type='calendar' AND n.title = ($1::text[])[1] THEN n.target_roles ? d.role
              WHEN n.type='calendar' AND n.title = ANY($1::text[]) THEN
                d.role='coach' AND n.target_user_ids @> to_jsonb(ARRAY[d.user_id])
              WHEN jsonb_array_length(n.target_user_ids)>0 THEN n.target_user_ids @> to_jsonb(ARRAY[d.user_id])
              WHEN jsonb_array_length(n.target_roles)>0 THEN n.target_roles ? d.role
              WHEN n.target_audience='staff' THEN d.role IN ('admin','presidente','director','sporting_director','secretary','technical_director','coach','fitness_coach','athletic_director')
              ELSE n.target_audience='all' AND d.role <> 'team_manager'
            END
            AND NOT EXISTS (SELECT 1 FROM club_notification_reads r WHERE r.notification_id=n.id AND r.user_id=d.user_id)
          UNION ALL
          SELECT n.id, 'parent', n.created_at
          FROM parent_notifications n
          WHERE d.role='parent' AND d.delegate_id IS NULL AND n.club_id=d.club_id AND n.parent_user_id=d.user_id
            AND n.created_at>=d.enabled_at AND n.created_at>=now()-interval '24 hours' AND NOT n.is_read
            AND EXISTS (
              SELECT 1 FROM parent_player_relations r JOIN players p ON p.id=r.player_id AND p.club_id=d.club_id
              LEFT JOIN scoped_parent_notifications s ON s.notification_id=n.id
              WHERE r.parent_user_id=d.user_id AND (s.player_id IS NULL OR s.player_id=r.player_id)
            )
          UNION ALL
          SELECT n.id, CASE WHEN n.dedupe_key LIKE 'training:%' THEN 'availability-training'
            WHEN n.dedupe_key LIKE 'match:%' OR n.dedupe_key LIKE 'tournament:%' THEN 'availability-match' ELSE 'availability-family' END, n.created_at
          FROM availability_family_notices n
          JOIN player_parent_delegates a ON a.id=d.delegate_id AND a.club_id=d.club_id
            AND a.is_active AND a.access_version IS NOT DISTINCT FROM d.access_version
          WHERE d.role='parent' AND n.club_id=d.club_id AND n.created_at>=d.enabled_at AND NOT n.is_read
            AND n.created_at>=now()-interval '24 hours'
            AND (n.player_id=a.player_id OR EXISTS(SELECT 1 FROM parent_delegate_children l WHERE l.delegate_id=a.id AND l.player_id=n.player_id))
          UNION ALL
          SELECT e.id, 'child', e.created_at
          FROM web_push_child_events e
          JOIN player_parent_delegates a ON a.id=d.delegate_id AND a.club_id=d.club_id
            AND a.is_active AND a.access_version IS NOT DISTINCT FROM d.access_version
          WHERE d.role='parent' AND e.club_id=d.club_id AND e.created_at>=d.enabled_at
            AND e.created_at>=now()-interval '24 hours'
            AND (e.player_id=a.player_id OR EXISTS (
              SELECT 1 FROM parent_delegate_children l WHERE l.delegate_id=a.id AND l.player_id=e.player_id
            ))
          UNION ALL
          SELECT n.id, 'training', n.created_at
          FROM club_notifications n
          JOIN player_parent_delegates a ON a.id=d.delegate_id AND a.club_id=d.club_id
            AND a.is_active AND a.access_version IS NOT DISTINCT FROM d.access_version
          WHERE d.role='parent' AND n.club_id=d.club_id
            AND n.created_at>=d.enabled_at AND n.created_at>=now()-interval '24 hours'
            AND EXISTS (
              SELECT 1 FROM web_push_training_targets target
              JOIN players p ON p.team_id=target.team_id AND p.club_id=d.club_id
              WHERE target.notification_id=n.id AND (p.id=a.player_id OR EXISTS (
                SELECT 1 FROM parent_delegate_children l WHERE l.delegate_id=a.id AND l.player_id=p.id
              ))
            )
          UNION ALL
          SELECT e.id, 'event', e.created_at
          FROM calendar_extra_events e
          JOIN player_parent_delegates a ON a.id=d.delegate_id AND a.club_id=d.club_id
            AND a.is_active AND a.access_version IS NOT DISTINCT FROM d.access_version
          WHERE d.role='parent' AND e.club_id=d.club_id AND e.notify_parents=1 AND e.target_audience<>'staff'
            AND e.date_to>=CURRENT_DATE
            AND e.created_at>=d.enabled_at AND e.created_at>=now()-interval '24 hours'
            AND EXISTS (
              SELECT 1 FROM players p WHERE p.club_id=d.club_id
                AND (p.id=a.player_id OR EXISTS (SELECT 1 FROM parent_delegate_children l WHERE l.delegate_id=a.id AND l.player_id=p.id))
                AND (
                  CASE
                    WHEN jsonb_array_length(e.player_ids)>0 THEN e.player_ids @> to_jsonb(ARRAY[p.id])
                    WHEN jsonb_array_length(e.team_ids)>0 THEN e.team_ids @> to_jsonb(ARRAY[p.team_id])
                    ELSE jsonb_array_length(e.member_ids)=0 AND e.target_audience<>'teams'
                      AND e.target_mode='all' AND (e.section=p.club_section OR e.category IN ('evento_generico','riunione','evento_societario'))
                  END
                )
            )
        ) next
        WHERE d.retry_at<=now() AND ($2::boolean OR d.endpoint NOT LIKE 'android-fcm:%') AND NOT EXISTS (
          SELECT 1 FROM web_push_deliveries x WHERE x.device_id=d.id AND x.source=next.source AND x.notification_id=next.notification_id
        )
        ORDER BY next.created_at, d.id
        LIMIT 100
      `, [[PLAYER_REQUEST_PENDING, PLAYER_REQUEST_APPROVED, PLAYER_REQUEST_REJECTED], androidPushConfigured]);
      for (let offset = 0; offset < rows.length; offset += 10) {
        await Promise.all(rows.slice(offset, offset + 10).map(async row => {
          try {
            const payload = {
              source: row.source,
              ...(row.source === "event" ? { eventId: row.notification_id } : {}),
              tag: `ftb-${row.id}-${row.source}-${row.notification_id}`,
            };
            if (row.endpoint.startsWith(androidEndpointPrefix)) await sendAndroidPush(row.endpoint, payload);
            else await webPush.sendNotification(row, JSON.stringify(payload), {
              vapidDetails: { ...keys, subject: process.env.APP_ORIGIN || "https://football-training-board-static.onrender.com" },
              TTL: 3600, timeout: 5000,
            });
            await client.query("INSERT INTO web_push_deliveries (device_id, source, notification_id) SELECT id, $2, $3 FROM web_push_devices WHERE id=$1 ON CONFLICT DO NOTHING", [row.id, row.source, row.notification_id]);
          } catch (error) {
            const status = (error as { statusCode?: number }).statusCode;
            if (status === 404 || status === 410) {
              await client.query("DELETE FROM web_push_devices WHERE id=$1", [row.id]);
            } else {
              await client.query("UPDATE web_push_devices SET retry_at=now()+interval '5 minutes' WHERE id=$1", [row.id]);
              console.warn("Web Push delivery deferred", status ?? "network");
            }
          }
        }));
      }
      await client.query("DELETE FROM web_push_deliveries WHERE sent_at < now() - interval '2 days'");
      await client.query("DELETE FROM web_push_child_events WHERE created_at < now() - interval '2 days'");
    } finally {
      await client.query("SELECT pg_advisory_unlock(hashtext('ftb-web-push-delivery'))");
    }
  } finally {
    client.release();
  }
}

async function runAvailabilityReminders() {
  const client=await pool.connect();
  try {
    const {rows:[lock]}=await client.query("SELECT pg_try_advisory_lock(hashtext('ftb-availability-reminders')) AS acquired");
    if(!lock.acquired)return;
    try {
      await pushKeys();
      await ensureAvailabilityWorkflow();
      await Promise.all([ensureParentTournamentAvailability(),ensureParentTrainingAvailabilityTable(),ensureSocietyStorage(),ensureParentFamilyLinks(),ensureParentDelegateSecurityColumns()]);
      await scheduleAvailabilityReminders();
    } finally { await client.query("SELECT pg_advisory_unlock(hashtext('ftb-availability-reminders'))"); }
  } finally { client.release(); }
}

export function startWebPushDelivery() {
  async function reminders() {
    try { await runAvailabilityReminders(); }
    catch(error) { console.error("Availability reminders failed",(error as {code?:string}).code??"unknown"); }
    setTimeout(reminders,15*60_000).unref();
  }
  setTimeout(reminders,45_000).unref();
  async function tick() {
    try { await deliverPending(); }
    catch (error) { console.error("Web Push dispatch failed", (error as { code?: string }).code ?? "unknown"); }
    setTimeout(tick, 30_000).unref();
  }
  setTimeout(tick, 30_000).unref();
}
