import { sign } from "node:crypto";

const scope = "https://www.googleapis.com/auth/firebase.messaging";
const tokenUrl = "https://oauth2.googleapis.com/token";
export const androidEndpointPrefix = "android-fcm:";
const credentials = process.env.FTB_FIREBASE_SERVICE_ACCOUNT;

export const androidPushConfigured = Boolean(credentials);

let access: { token: string; expiresAt: number } | undefined;
let refresh: Promise<string> | undefined;

async function getAccessToken(account: { client_email: string; private_key: string }) {
  if (access && access.expiresAt > Date.now() + 60_000) return access.token;
  refresh ??= (async () => {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const now = Math.floor(Date.now() / 1000);
    const assertion = [
      encode({ alg: "RS256", typ: "JWT" }),
      encode({ iss: account.client_email, scope, aud: tokenUrl, iat: now, exp: now + 3600 }),
    ].join(".");
    const signature = sign("RSA-SHA256", Buffer.from(assertion), account.private_key).toString("base64url");
    const result = await fetch(tokenUrl, {
      method: "POST",
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: assertion + "." + signature }),
      signal: AbortSignal.timeout(5000),
    });
    if (!result.ok) throw new Error("Firebase authorization failed");
    const body = await result.json() as { access_token: string; expires_in: number };
    access = { token: body.access_token, expiresAt: Date.now() + body.expires_in * 1000 };
    return access.token;
  })().finally(() => { refresh = undefined; });
  return refresh;
}

export async function sendAndroidPush(endpoint: string, data: { source: string; eventId?: number; tag: string }) {
  if (!credentials) throw new Error("Firebase credentials missing");
  const account = JSON.parse(credentials) as { project_id: string; client_email: string; private_key: string };
  const token = await getAccessToken(account);
  const eventId = data.eventId ? String(data.eventId) : "";
  const result = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ message: {
      token: endpoint.slice(androidEndpointPrefix.length),
      notification: { title: "Football Training Board", body: "Hai un nuovo avviso. Apri FTB per consultarlo." },
      data: { source: data.source, tag: data.tag, eventId },
      android: { ttl: "3600s", priority: "HIGH", notification: { sound: "default", tag: data.tag, channel_id: "ftb-alerts" } },
    }}),
    signal: AbortSignal.timeout(5000),
  });
  if (result.ok) return;
  if (result.status === 401) access = undefined;
  const body = await result.json().catch(() => null) as { error?: { details?: { errorCode?: string }[] } } | null;
  const expired = body?.error?.details?.some(item => item.errorCode === "UNREGISTERED");
  throw Object.assign(new Error("Firebase delivery failed"), { statusCode: expired ? 410 : result.status === 404 ? 503 : result.status });
}
