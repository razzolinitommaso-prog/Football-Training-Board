self.addEventListener("install", event => event.waitUntil(self.skipWaiting()));

self.addEventListener("push", event => {
  let payload;
  try { payload = event.data?.json(); } catch { return; }
  if (!payload || typeof payload.tag !== "string") return;
  event.waitUntil(self.registration.showNotification("Football Training Board", {
    body: "Hai un nuovo avviso. Apri FTB per consultarlo.",
    icon: "/icons/ftb-192.png",
    tag: payload.tag,
    silent: false,
    data: { source: payload.source, eventId: payload.eventId },
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const source = event.notification.data?.source;
  const eventId = event.notification.data?.eventId;
  const path = source === "extra-time" ? "/secretary/extra-time"
    : source === "member-availability" ? "/disponibilita"
    : source === "event" && Number.isSafeInteger(eventId) && eventId > 0 ? `/parent/attendance?event=${eventId}`
    : source === "availability-match" ? "/parent/attendance"
    : source === "availability-training" || source === "training" ? "/parent/attendance"
    : source === "child" ? "/parent/callups"
    : source === "event" || source === "parent" || source === "availability-family" ? "/parent/notifications"
    : "/dashboard?openNotifications=1";
  const url = new URL(path, self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const window = windows.find(client => client.url.startsWith(self.location.origin + "/"));
    if (!window) return self.clients.openWindow(url);
    await window.navigate(url);
    return window.focus();
  })());
});
