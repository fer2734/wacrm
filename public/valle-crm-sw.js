// Unified Valle CRM worker. Never cache authenticated pages or customer media.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
const allowed = new Set(['conversation_assigned','client_transferred','followup_due','agenda_reminder','internal_message','whatsapp_disconnected','bot_error']);
function destination(raw) {
  try {
    const target = new URL(typeof raw === 'string' ? raw : '/inbox', self.location.origin);
    if (target.origin === self.location.origin && ['/inbox','/agenda','/notifications','/private-whatsapp','/chat-interno','/mi-panel'].includes(target.pathname)) return target.pathname + target.search;
  } catch {}
  return '/notifications';
}
self.addEventListener('push', event => {
  let payload;
  try { payload = event.data?.json(); } catch { return; }
  if (!payload || !allowed.has(payload.type)) return;
  const title = typeof payload.title === 'string' ? payload.title.slice(0,100) : 'Valle CRM';
  const body = typeof payload.body === 'string' ? payload.body.slice(0,250) : 'Tenés una nueva notificación.';
  const url = destination(payload.url);
  event.waitUntil(self.registration.showNotification(title,{body,icon:'/valle-crm-192.png',data:{url},renotify:false,tag:typeof payload.tag === 'string' ? payload.tag.slice(0,120) : undefined}));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(destination(event.notification.data?.url || event.notification.data?.href), self.location.origin);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type:'window',includeUncontrolled:true});
    for (const client of windows) {
      if (new URL(client.url).origin === url.origin) { await client.navigate(url.href); return client.focus(); }
    }
    return self.clients.openWindow(url.href);
  })());
});
