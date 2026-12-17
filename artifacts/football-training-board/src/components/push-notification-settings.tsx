import { useEffect, useState } from "react";
import { androidNotificationPath, androidPush, registerAndroidPush } from "@/lib/android-push";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { applicationServerKey, deviceId, disableDevicePush, pushApi, pushContextIssue, pushPermission } from "@/lib/web-push";

const compatibilityMessages = {
  embedded: "Questa copia di FTB si apre in una vista Android integrata. Le push Web si attivano nella versione aperta dal browser.",
  insecure: "Per attivare le notifiche push, apri FTB dal suo indirizzo HTTPS.",
  "service-worker": "Questa modalità di apertura non consente al browser di ricevere avvisi con FTB chiusa.",
  "push-manager": "In questa modalità Android non espone il servizio per ricevere le notifiche push.",
};

type PushState = { enabled: boolean; publicKey: string; registration: ServiceWorkerRegistration | null; subscription: PushSubscription | null };

async function preparePushWorker() {
  const registration = await navigator.serviceWorker.register("/ftb-push-worker.js", { updateViaCache: "none" });
  if (typeof registration.pushManager?.subscribe !== "function") return null;
  const deadline = Date.now() + 8000;
  while (registration.active?.state !== "activated") {
    if (Date.now() >= deadline) throw new Error("Il servizio notifiche non si è avviato.");
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return registration;
}

export function PushNotificationSettings({ scope, settings, dashboard }: { scope: string; settings: boolean; dashboard: boolean }) {
  const [config, setConfig] = useState<PushState>();
  const [dismissed, setDismissed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [missingPushManager, setMissingPushManager] = useState(false);
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const [attempt, setAttempt] = useState(0);
  const promptKey = `ftb-web-push-later:${scope}`;
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone;
  const contextIssue = pushContextIssue();
  const compatibilityIssue = contextIssue ?? (missingPushManager ? "push-manager" : null);

  useEffect(() => {
    let current = true;
    setConfig(undefined);
    setError("");
    setMissingPushManager(false);
    if (contextIssue || (appleMobile && !standalone)) return;
    setDismissed(localStorage.getItem(promptKey) === "1");
    setPermission(pushPermission());
    async function configure() {
      if (androidPush) {
        const [result, { receive }] = await Promise.all([pushApi(deviceId(), "GET"), androidPush.checkPermissions()]);
        if (!result?.androidEnabled) throw new Error("Notifiche Android in configurazione.");
        if (current) {
          setPermission(receive === "granted" || receive === "denied" ? receive : "default");
          setConfig({ ...result, registration: null, subscription: null });
        }
        return;
      }
      const registration = await preparePushWorker();
      if (!current) return;
      if (!registration) {
        setMissingPushManager(true);
        return;
      }
      const [result, subscription] = await Promise.all([pushApi(deviceId(), "GET"), registration.pushManager.getSubscription()]);
      if (!result) return;
      if (current) setConfig({ ...result, enabled: result.enabled && !!subscription, registration, subscription });
    }
    void configure().catch(error => {
      if (current) setError(error instanceof Error ? error.message : "Impostazioni notifiche momentaneamente non disponibili.");
    });
    return () => { current = false; };
  }, [appleMobile, attempt, contextIssue, promptKey, standalone]);

  useEffect(() => {
    if (!androidPush) return;
    const listener = androidPush.addListener("pushNotificationActionPerformed", ({ notification }) => {
      window.location.assign(androidNotificationPath(notification.data.source, notification.data.eventId));
    });
    return () => { void listener.then(handle => handle.remove()); };
  }, []);

  async function activate() {
    if (!config || busy) return;
    setBusy(true);
    setError("");
    try {
      if (androidPush) {
        await pushApi(deviceId(), "PUT", { androidToken: await registerAndroidPush() });
        setPermission("granted");
        setConfig({ ...config, enabled: true });
        return;
      }
      if (!config.registration) return;
      const subscription = config.subscription
        ?? await config.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey(config.publicKey),
        });
      await pushApi(deviceId(), "PUT", subscription);
      setConfig({ ...config, enabled: true, subscription });
    } catch (error) { setError(androidPush && error instanceof Error ? error.message : "Attivazione non riuscita. Riprova tra poco."); }
    finally { if (!androidPush) setPermission(pushPermission()); setBusy(false); }
  }

  async function disable() {
    if (!config || busy) return;
    setBusy(true);
    setError("");
    try {
      await disableDevicePush();
      localStorage.setItem(promptKey, "1");
      setDismissed(true);
      setConfig({ ...config, enabled: false, subscription: null });
    } catch { setError("Disattivazione non riuscita. Riprova tra poco."); }
    finally { if (!androidPush) setPermission(pushPermission()); setBusy(false); }
  }

  const active = Boolean(config?.enabled && permission !== "denied");
  if (!settings && !dashboard && (!config || active || dismissed || permission === "denied")) return null;

  return (
    <section className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Bell className="size-4" /> Notifiche push</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {appleMobile && !standalone ? "Aggiungi FTB alla schermata Home e riaprila dalla sua icona."
            : compatibilityIssue ? compatibilityMessages[compatibilityIssue]
            : permission === "denied" ? "Consenti le notifiche per FTB nelle impostazioni del dispositivo o del browser."
            : config?.enabled ? "Attive su questo dispositivo."
            : config ? "Ricevi gli avvisi di FTB anche quando l’app è chiusa."
            : error ? "Impossibile verificare lo stato delle notifiche push."
            : "Verifica delle notifiche push…"}
        </p>
        {error && <p role="status" className="mt-1 text-sm text-destructive">{error}</p>}
      </div>
      {config && permission !== "denied" && (
        <div className="flex flex-wrap gap-2">
          {config.enabled
            ? <Button size="sm" variant="outline" disabled={busy} onClick={disable}>Disattiva</Button>
            : <Button size="sm" disabled={busy} onClick={activate}>Attiva notifiche</Button>}
          {!settings && !active && !dismissed && <Button size="sm" variant="ghost" disabled={busy} onClick={() => {
            localStorage.setItem(promptKey, "1");
            setDismissed(true);
          }}>Non ora</Button>}
        </div>
      )}
      {!config && error && <Button size="sm" variant="outline" onClick={() => setAttempt(value => value + 1)}>Riprova</Button>}
    </section>
  );
}
