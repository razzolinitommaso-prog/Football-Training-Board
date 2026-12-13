import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { Button } from "@/components/ui/button";
import { applicationServerKey, deviceId, disableDevicePush, pushApi, supportsPush } from "@/lib/web-push";

type PushState = { enabled: boolean; publicKey: string; registration: ServiceWorkerRegistration; subscription: PushSubscription | null };

export function PushNotificationSettings({ scope, settings }: { scope: string; settings: boolean }) {
  const [config, setConfig] = useState<PushState>();
  const [dismissed, setDismissed] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [permission, setPermission] = useState<NotificationPermission>("default");
  const promptKey = `ftb-web-push-later:${scope}`;
  const appleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone;

  useEffect(() => {
    let current = true;
    setConfig(undefined);
    setError("");
    if (!supportsPush() || (appleMobile && !standalone)) return;
    setDismissed(localStorage.getItem(promptKey) === "1");
    setPermission(Notification.permission);
    void Promise.all([
      pushApi(deviceId(), "GET"),
      navigator.serviceWorker.register("/ftb-push-worker.js", { updateViaCache: "none" }).then(() => navigator.serviceWorker.ready),
    ]).then(async ([result, registration]) => {
      if (!result) return;
      const subscription = await registration.pushManager.getSubscription();
      if (current) setConfig({ ...result, enabled: result.enabled && !!subscription, registration, subscription });
    }).catch(() => {
      if (current) setError("Impostazioni notifiche momentaneamente non disponibili.");
    });
    return () => { current = false; };
  }, [appleMobile, promptKey, standalone]);

  async function activate() {
    if (!config || busy) return;
    setBusy(true);
    setError("");
    try {
      const subscription = config.subscription
        ?? await config.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey(config.publicKey),
        });
      await pushApi(deviceId(), "PUT", subscription);
      setConfig({ ...config, enabled: true, subscription });
    } catch { setError("Attivazione non riuscita. Riprova tra poco."); }
    finally { setPermission(Notification.permission); setBusy(false); }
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
    finally { setPermission(Notification.permission); setBusy(false); }
  }

  if (!settings && (!config || config.enabled || dismissed || permission === "denied")) return null;

  return (
    <section className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4">
      <div>
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Bell className="size-4" /> Notifiche push</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {appleMobile && !standalone ? "Aggiungi FTB alla schermata Home e riaprila dalla sua icona."
            : !supportsPush() ? "Le notifiche push non sono disponibili in questo browser."
            : permission === "denied" ? "Consenti le notifiche per FTB nelle impostazioni del dispositivo o del browser."
            : config?.enabled ? "Attive su questo dispositivo."
            : "Ricevi gli avvisi di FTB anche quando l’app è chiusa."}
        </p>
        {error && <p role="status" className="mt-1 text-sm text-destructive">{error}</p>}
      </div>
      {config && permission !== "denied" && (
        <div className="flex flex-wrap gap-2">
          {config.enabled
            ? <Button size="sm" variant="outline" disabled={busy} onClick={disable}>Disattiva</Button>
            : <Button size="sm" disabled={busy} onClick={activate}>Attiva notifiche</Button>}
          {!settings && <Button size="sm" variant="ghost" disabled={busy} onClick={() => {
            localStorage.setItem(promptKey, "1");
            setDismissed(true);
          }}>Non ora</Button>}
        </div>
      )}
    </section>
  );
}
