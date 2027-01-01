// Service worker : store consultable hors ligne, page de vérification hors ligne, notifications de mise à jour.
const CACHE = 'raz-v42';
const SHELL = ['/', '/hors-ligne', '/style.css', '/i18n.js', '/i18n2.js', '/qr.js', '/common.js', '/app.js', '/legal.js', '/fonts/BodoniModa.woff2', '/icon-192.png', '/manifest.webmanifest', '/api/hashes'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
// Nouvelle version du service worker : les pages ouvertes passent aussitôt dessus
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // Jamais de cache pour l'admin, les téléchargements, les apps web et les données personnelles
  if (/^\/(admin|api\/admin|api\/me|download|play|bundle|video)\b/.test(u.pathname)) return;
  const cacheable = SHELL.includes(u.pathname) || /^\/(app|fonts|icon|shot)\//.test(u.pathname) || /^\/(api\/(apps|upcoming|developer|ledger|config|public-key)|bientot|idees|mentions-legales|confidentialite|conditions|dev|transparence)/.test(u.pathname);
  if (!cacheable) return;
  // Réseau d'abord, cache en secours
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: u.pathname.startsWith('/app/') || /\.(js|css)$/.test(u.pathname) }).then(r => r || (e.request.mode === 'navigate' ? caches.match('/') : Response.error()))));
});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { d = { title: 'RAZ Store', body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'RAZ Store', { body: d.body, icon: d.icon || '/icon-192.png', badge: '/icon-192.png', data: { url: d.url || '/' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', location.origin);
  if (url.origin !== location.origin) return;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(ws => { const w = ws.find(c => c.url === url.href); return w ? w.focus() : self.clients.openWindow(url.href); }));
});
