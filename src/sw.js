// Service worker: makes the app installable and opens it without a network round trip.
// It caches the app shell only. Live data (/api/*) and everything cross-origin (elevation and
// map tiles, aircraft photos, weather) always go to the network and are never stored here.
// The build (vite.config.js) fills in the version and the shell file list.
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
