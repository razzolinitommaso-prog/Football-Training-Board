import { withApi } from "./api-base";

const DEVICE_KEY = "ftb-web-push-device";

export function supportsPush() {
  return window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window
    && "Notification" in window;
}

export function deviceId() {
  const existing = localStorage.getItem(DEVICE_KEY);
  if (existing) return existing;
  const id = crypto.randomUUID();
  localStorage.setItem(DEVICE_KEY, id);
  return id;
}

export async function pushApi(id: string, method: "GET" | "PUT" | "DELETE", subscription?: PushSubscription) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(withApi(`/api/web-push/${id}`), {
      method,
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: subscription ? JSON.stringify(subscription.toJSON()) : undefined,
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("Impostazioni notifiche non disponibili.");
    return method === "GET" ? await response.json() as { enabled: boolean; publicKey: string } : undefined;
  } finally { clearTimeout(timeout); }
}

export async function disableDevicePush() {
  if (!supportsPush()) return;
  const id = localStorage.getItem(DEVICE_KEY);
  if (!id) return;
  const registration = await navigator.serviceWorker.getRegistration("/ftb-push-worker.js");
  const subscription = await registration?.pushManager.getSubscription();
  await Promise.all([pushApi(id, "DELETE"), subscription?.unsubscribe()]);
}

export function applicationServerKey(key: string) {
  return Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), char => char.charCodeAt(0));
}
