// Notifications only. No caching of authenticated CRM pages or customer data.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.href || "/inbox", self.location.origin);
  if (target.origin !== self.location.origin || !(target.pathname.startsWith("/inbox") || target.pathname === "/agenda")) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const client = windows.find((item) => new URL(item.url).origin === self.location.origin);
    if (client) { await client.navigate(target.href); await client.focus(); }
    else await self.clients.openWindow(target.href);
  })());
});

self.addEventListener("push", event => {
  let p = {};
  try { p = event.data?.json() || {}; } catch {}
  const href = typeof p.href === "string" && p.href.startsWith("/inbox") ? p.href : "/inbox";
  event.waitUntil(self.registration.showNotification(p.title || "Valle Automotores", {
    body: p.body || "Nuevo mensaje de un cliente", tag: p.tag || "crm-push", icon: "/icon",
    data: {href}, renotify: false
  }));
});
