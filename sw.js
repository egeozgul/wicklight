// Keeps a copy of the game in the browser so the page opens (and solo play works) when the server is offline.
// Network first, so a running server or a new upload always wins; the cache is only the fallback.
'use strict';
const CACHE = 'wicklight-v3';
const CORE = [
  './', 'index.html', 'style.css', 'flyer.css', 'life.css', 'light.css', 'mobile.css', 'progress.css', 'world.css',
  'wl.js', 'audio.js', 'mobile.js', 'ui.js', 'light.js', 'world.js', 'flyer.js', 'life.js', 'progress.js',
  'strata.js', 'strata.wasm', 'solo.js', 'strata-server.js', 'strata-server.wasm', 'net.js', 'stats.js',
  'firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-database-compat.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE.map((u) => new Request(u, { cache: 'reload' })))).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 6000);
      const res = await fetch(req, { signal: ctl.signal });
      clearTimeout(timer);
      if (res.ok) { cache.put(req, res.clone()); return res; }
      throw new Error('HTTP ' + res.status);   // e.g. a tunnel answering 502 while the PC is off
    } catch (err) {
      const hit = await cache.match(req, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});
