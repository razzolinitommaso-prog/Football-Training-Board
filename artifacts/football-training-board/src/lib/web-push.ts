import { androidPush } from "./android-push";
import { withApi } from "./api-base";

const DEVICE_KEY = "ftb-web-push-device";

export function pushContextIssue() {
  if (androidPush) return null;
  const capacitor = (window as Window & { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor;
  if (capacitor?.isNativePlatform?.() || /Android.*; wv\)/i.test(navigator.userAgent)) return "embedded";
  if (!window.isSecureContext) return "insecure";
  if (!navigator.serviceWorker) return "service-worker";
  return null;
}

export function pushPermission(): NotificationPermission {
  return window.Notification?.permission ?? "default";
}

export function deviceId() {
  const existing = localStorage.getItem(DEVICE_KEY);
  if (existing) return existing;
  const id = crypto.randomUUID();
  localStorage.setItem(DEVICE_KEY, id);
  return id;
}

export async function pushApi(id: string, method: "GET" | "PUT" | "DELETE", subscription?: PushSubscription | { androidToken: string }) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(withApi(`/api/web-push/${id}`), {
      method,
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: subscription ? JSON.stringify("androidToken" in subscription ? subscription : subscription.toJSON()) : undefined,
      signal: controller.signal,
    });
    if (!response.ok) throw new Error("Impostazioni notifiche non disponibili.");
    return method === "GET" ? await response.json() as { enabled: boolean; publicKey: string; androidEnabled: boolean } : undefined;
  } finally { clearTimeout(timeout); }
}

export async function disableDevicePush() {
  if (pushContextIssue()) return;
  const id = localStorage.getItem(DEVICE_KEY);
  if (!id) return;
  if (androidPush) {
    await pushApi(id, "DELETE");
    await androidPush.unregister();
    return;
  }
  const registration = await navigator.serviceWorker.getRegistration("/ftb-push-worker.js");
  const subscription = await registration?.pushManager?.getSubscription();
  await Promise.all([pushApi(id, "DELETE"), subscription?.unsubscribe()]);
}

export function applicationServerKey(key: string) {
  return Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), char => char.charCodeAt(0));
}
