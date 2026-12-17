import { Capacitor, registerPlugin } from "@capacitor/core";
import type { PushNotificationsPlugin } from "@capacitor/push-notifications";

const push = registerPlugin<PushNotificationsPlugin>("PushNotifications");

export const androidPush = Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("PushNotifications")
  ? push : null;

export async function registerAndroidPush(): Promise<string> {
  if (!androidPush) throw new Error("Aggiorna l’app Android di FTB.");
  await androidPush.createChannel({ id: "ftb-alerts", name: "Avvisi FTB", importance: 4, sound: "default" });
  const permission = await androidPush.requestPermissions();
  if (permission.receive !== "granted") throw new Error("Consenti gli avvisi FTB nelle impostazioni Android.");
  let resolveToken!: (token: string) => void;
  let rejectToken!: (error: Error) => void;
  const token = new Promise<string>((resolve, reject) => {
    resolveToken = resolve;
    rejectToken = reject;
  });
  const [registration, registrationError] = await Promise.all([
    androidPush.addListener("registration", result => resolveToken(result.value)),
    androidPush.addListener("registrationError", () => rejectToken(new Error("Registrazione Firebase non riuscita."))),
  ]);
  const timer = setTimeout(() => rejectToken(new Error("Firebase non ha risposto.")), 12000);
  try {
    const [value] = await Promise.all([token, androidPush.register()]);
    return value;
  } finally {
    clearTimeout(timer);
    await Promise.all([registration.remove(), registrationError.remove()]);
  }
}

export function androidNotificationPath(source: unknown, rawId: unknown) {
  const eventId = Number(rawId);
  switch (source) {
    case "extra-time": return "/secretary/extra-time";
    case "member-availability": return "/disponibilita";
    case "event": return Number.isSafeInteger(eventId) && eventId > 0
      ? `/parent/attendance?event=${eventId}` : "/parent/notifications";
    case "availability-match":
    case "availability-training":
    case "training": return "/parent/attendance";
    case "child": return "/parent/callups";
    case "parent":
    case "availability-family": return "/parent/notifications";
    default: return "/dashboard?openNotifications=1";
  }
}
