// Service worker : le store s'ouvre même hors ligne (catalogue de la dernière visite).
const CACHE = 'raz-v1';
const SHELL = ['/', '/style.css', '/i18n.js', '/qr.js', '/common.js', '/app.js', '/icon.svg', '/icon-192.png', '/manifest.webmanifest'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // Jamais de cache pour l'admin, les téléchargements, les apps web et les avis personnels
  if (/^\/(admin|api\/admin|api\/me|download|play)\b/.test(u.pathname)) return;
  const cacheable = u.pathname === '/' || /^\/app\//.test(u.pathname) || /^\/api\/apps/.test(u.pathname) || SHELL.includes(u.pathname) || /^\/(icon|shot)\//.test(u.pathname);
  if (!cacheable) return;
  // Réseau d'abord, cache en secours
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request).then(r => r || (e.request.mode === 'navigate' ? caches.match('/') : Response.error()))));
});
