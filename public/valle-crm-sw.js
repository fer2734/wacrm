// Valle CRM: network-only; never cache authenticated data or media.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch {}
  const title = typeof payload.title === 'string' ? payload.title.slice(0,100) : 'Valle CRM';
  const body = typeof payload.body === 'string' ? payload.body.slice(0,250) : 'Tenés una nueva notificación.';
  let url = '/inbox';
  try { const target = new URL(payload.url || '/inbox', self.location.origin); if (target.origin === self.location.origin) url = target.pathname + target.search; } catch {}
  event.waitUntil(self.registration.showNotification(title,{body,icon:'/valle-crm-192.png',data:{url},tag:typeof payload.tag === 'string' ? payload.tag : undefined}));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/inbox', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for (const client of windows) { if (new URL(client.url).origin === url.origin) { await client.navigate(url.href); return client.focus(); } }
    return self.clients.openWindow(url.href);
  })());
});
