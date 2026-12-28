// Service worker: makes the app installable and opens it without a network round trip.
// It caches the app shell only. Live data (/api/*) and everything cross-origin (elevation and
// map tiles, aircraft photos, weather) always go to the network and are never stored here.
// The build (vite.config.js) fills in the version, the shell file list and the app's name.
const VERSION = self.__VERSION__;
const SHELL = self.__SHELL__;
const CACHE = `plane-gazing-${VERSION}`;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('plane-gazing-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (e.request.mode === 'navigate') {
    // Network first, so a new deploy shows up on the next load; the cached page when offline.
    e.respondWith(fetch(e.request).catch((err) => caches.open(CACHE).then((c) => c.match('/')).then((hit) => {
      if (hit) return hit;
      throw err;
    })));
    return;
  }
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request)).then((hit) => hit || fetch(e.request).then((res) => {
    // Hashed build files never change under the same name, so they are safe to keep.
    if (res.ok && url.pathname.startsWith('/assets/')) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
    }
    return res;
  })));
});

// --- alerts (server/web-push.js) ---
// iOS ends a subscription that stays silent, so every push shows something, even one that cannot be read.
self.addEventListener('push', (e) => {
  let m = null;
  try { m = e.data?.json(); } catch {}
  e.waitUntil(self.registration.showNotification(m?.title || self.__NAME__, {
    body: m?.body ?? '', icon: '/icon-192.png',
    ...(m?.alert?.id && { tag: m.alert.id }), // a newer message about the same pass takes the old one's place
    ...(m?.alert?.startAt && { timestamp: m.alert.startAt }),
    data: { alert: m?.alert ?? null },
  }));
});

// A tap brings the open app to the front, or opens it, at that pass (src/home-alert.js). What is known
// of the pass is kept for the app, which may find the server out of reach.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const alert = e.notification.data?.alert;
  e.waitUntil((async () => {
    if (alert) await caches.open('push').then((c) => c.put('/push-alert', new Response(JSON.stringify(alert)))).catch(() => {});
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const app = open.find((c) => c.focused) ?? open.find((c) => c.visibilityState === 'visible') ?? open[0];
    if (app) try {
      await app.focus();
      if (alert) app.postMessage({ type: 'alert', id: alert.id });
      return;
    } catch {} // it may not be brought to the front: a new window instead
    await self.clients.openWindow(alert ? `/?alert=${encodeURIComponent(alert.id)}` : '/');
  })());
});

// The browser replaced the subscription (not on iOS; the app checks at every start, src/push.js).
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open('push'), kept = await (await cache.match('/push-device'))?.json();
    if (!kept?.on) return;
    const sub = e.newSubscription ?? await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: new Uint8Array(kept.key) });
    const { endpoint, keys } = sub.toJSON();
    const res = await fetch(kept.url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ webPush: { endpoint, keys }, alerts: kept.alerts }) });
    if (res.ok) await cache.put('/push-device', new Response(JSON.stringify({ ...kept, endpoint })));
  })());
});
