// RAZ STORE — serveur Node >= 22.13, sans dépendance externe (SQLite intégré).
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = +process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC = path.join(__dirname, 'public');
const VT_KEY = process.env.VIRUSTOTAL_API_KEY || '';
const MAX_APP = 300 * 1024 * 1024;
const MAX_ICON = 1024 * 1024;
const SECURE_COOKIE = process.env.NODE_ENV === 'production';
if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 12) {
  console.error('ADMIN_PASSWORD manquant ou trop court (12 caractères minimum).'); process.exit(1);
}
for (const d of ['files', 'icons']) fs.mkdirSync(path.join(DATA, d), { recursive: true });

// ---------- Base de données ----------
const db = new DatabaseSync(path.join(DATA, 'store.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS apps(id TEXT PRIMARY KEY, name TEXT NOT NULL, tagline TEXT, description TEXT, category TEXT,
  version TEXT, platform TEXT, filename TEXT, size INTEGER, sha256 TEXT, signature TEXT, icon TEXT,
  scan_status TEXT, scan_detail TEXT, downloads INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS reviews(app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, voter TEXT, stars INTEGER CHECK(stars BETWEEN 1 AND 5),
  comment TEXT, created_at TEXT, PRIMARY KEY(app_id, voter));`);

// ---------- Secrets persistants (clé de signature + sel) ----------
const keyFile = path.join(DATA, 'signing-key.pem');
if (!fs.existsSync(keyFile)) {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
}
const signKey = crypto.createPrivateKey(fs.readFileSync(keyFile));
const publicKeyPem = crypto.createPublicKey(signKey).export({ type: 'spki', format: 'pem' });
const saltFile = path.join(DATA, 'salt');
if (!fs.existsSync(saltFile)) fs.writeFileSync(saltFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const SALT = fs.readFileSync(saltFile, 'utf8');
const ADMIN_HASH = crypto.scryptSync(process.env.ADMIN_PASSWORD, SALT, 64);

// ---------- Vérification du vrai type de fichier (octets magiques) ----------
const startsWith = (b, sig) => b.subarray(0, sig.length).equals(Buffer.from(sig));
const FORMATS = {
  '.apk': b => startsWith(b, [0x50, 0x4b, 3, 4]), '.aab': b => startsWith(b, [0x50, 0x4b, 3, 4]), '.zip': b => startsWith(b, [0x50, 0x4b, 3, 4]),
  '.exe': b => startsWith(b, [0x4d, 0x5a]), '.msi': b => startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  '.dmg': b => b.length > 512 && b.subarray(b.length - 512, b.length - 508).toString() === 'koly',
  '.pkg': b => startsWith(b, [0x78, 0x61, 0x72, 0x21]), '.deb': b => b.subarray(0, 7).toString() === '!<arch>',
  '.appimage': b => startsWith(b, [0x7f, 0x45, 0x4c, 0x46]),
};
const PLATFORM = { '.apk': 'Android', '.aab': 'Android', '.exe': 'Windows', '.msi': 'Windows', '.dmg': 'macOS', '.pkg': 'macOS', '.deb': 'Linux', '.appimage': 'Linux', '.zip': 'Multi' };
const ICONS = { '.png': b => startsWith(b, [0x89, 0x50, 0x4e, 0x47]), '.jpg': b => startsWith(b, [0xff, 0xd8, 0xff]),
  '.webp': b => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' };
const ICON_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };

// ---------- VirusTotal ----------
async function scan(sha256, buf) {
  if (!VT_KEY) return { status: 'unconfigured' };
  const h = { 'x-apikey': VT_KEY };
  try {
    let r = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, { headers: h });
    if (r.status === 404 && buf && buf.length <= 32 * 1024 * 1024) { // fichier inconnu : on le soumet
      const fd = new FormData(); fd.append('file', new Blob([buf]), 'upload');
      await fetch('https://www.virustotal.com/api/v3/files', { method: 'POST', headers: h, body: fd });
      return { status: 'pending' };
    }
    if (r.status === 404) return { status: 'pending' };
    const s = (await r.json()).data.attributes.last_analysis_stats;
    const total = s.harmless + s.undetected + s.malicious + s.suspicious;
    return { status: s.malicious + s.suspicious ? 'flagged' : 'clean', malicious: s.malicious, suspicious: s.suspicious, total };
  } catch { return { status: 'error' }; }
}

// ---------- Utilitaires HTTP ----------
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; manifest-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()', 'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin', 'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
};
const json = (res, code, body, extra = {}) => { res.writeHead(code, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra }); res.end(JSON.stringify(body)); };
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, n);
const ipOf = req => (process.env.TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || req.socket.remoteAddress || '';
const voterId = req => crypto.createHmac('sha256', SALT).update(ipOf(req)).digest('hex').slice(0, 32);

const buckets = new Map();
function limited(req, name, max, ms) {
  const k = name + ipOf(req), now = Date.now(), list = (buckets.get(k) || []).filter(t => now - t < ms);
  list.push(now); buckets.set(k, list); return list.length > max;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of buckets) if (now - v[v.length - 1] > 3600e3) buckets.delete(k); }, 600e3).unref();

const sessions = new Map();
const cookie = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(p => p[1]));
const isAdmin = req => { const s = sessions.get(cookie(req).sid); return !!s && s > Date.now(); };

async function readBody(req, limit) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw Object.assign(new Error('Fichier trop volumineux'), { code: 413 }); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function readJson(req) { try { return JSON.parse((await readBody(req, 4096)).toString() || '{}'); } catch { return {}; } }

const rowToApp = a => {
  const r = db.prepare('SELECT ROUND(AVG(stars),1) avg, COUNT(*) n FROM reviews WHERE app_id=?').get(a.id);
  return { id: a.id, name: a.name, tagline: a.tagline, description: a.description, category: a.category, version: a.version,
    platform: a.platform, filename: a.filename, size: a.size, sha256: a.sha256, signature: a.signature, hasIcon: !!a.icon,
    scan: { status: a.scan_status, ...JSON.parse(a.scan_detail || '{}') }, downloads: a.downloads,
    rating: r.avg, votes: r.n, createdAt: a.created_at, updatedAt: a.updated_at };
};
const getApp = id => /^[a-f0-9]{12}$/.test(id) ? db.prepare('SELECT * FROM apps WHERE id=?').get(id) : undefined;

// ---------- Routes ----------
const routes = [];
const on = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:\w+/g, '([^/]+)') + '$'), fn });

on('GET', '/api/apps', (req, res) => json(res, 200, db.prepare('SELECT * FROM apps ORDER BY updated_at DESC').all().map(rowToApp)));
on('GET', '/api/apps/:id', (req, res, id) => {
  const a = getApp(id); if (!a) return json(res, 404, { error: 'App introuvable' });
  const reviews = db.prepare("SELECT stars, comment, created_at createdAt FROM reviews WHERE app_id=? AND comment<>'' ORDER BY created_at DESC LIMIT 30").all(id);
  const mine = db.prepare('SELECT stars, comment FROM reviews WHERE app_id=? AND voter=?').get(id, voterId(req));
  json(res, 200, { ...rowToApp(a), reviews, mine: mine || null });
});
on('POST', '/api/apps/:id/reviews', async (req, res, id) => {
  if (limited(req, 'review', 6, 60e3)) return json(res, 429, { error: 'Trop d’avis, réessaie dans une minute' });
  if (!getApp(id)) return json(res, 404, { error: 'App introuvable' });
  const { stars, comment } = await readJson(req);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return json(res, 400, { error: 'Choisis une note de 1 à 5' });
  db.prepare(`INSERT INTO reviews(app_id,voter,stars,comment,created_at) VALUES(?,?,?,?,?)
    ON CONFLICT(app_id,voter) DO UPDATE SET stars=excluded.stars, comment=excluded.comment, created_at=excluded.created_at`)
    .run(id, voterId(req), stars, clean(comment, 500), new Date().toISOString());
  json(res, 200, { ok: true });
});
on('GET', '/icon/:id', (req, res, id) => {
  const a = getApp(id); if (!a?.icon) { res.writeHead(404, HEADERS); return res.end(); }
  res.writeHead(200, { ...HEADERS, 'Content-Type': ICON_MIME[path.extname(a.icon)], 'Cache-Control': 'public, max-age=86400' });
  fs.createReadStream(path.join(DATA, 'icons', a.icon)).pipe(res);
});
on('GET', '/download/:id', (req, res, id) => {
  const a = getApp(id); if (!a) return json(res, 404, { error: 'App introuvable' });
  if (a.scan_status === 'flagged') return json(res, 451, { error: 'Téléchargement bloqué : un antivirus a signalé ce fichier' });
  if (limited(req, 'dl', 30, 3600e3)) return json(res, 429, { error: 'Trop de téléchargements' });
  db.prepare('UPDATE apps SET downloads=downloads+1 WHERE id=?').run(id);
  res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Length': a.size, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${a.filename}"`, 'Digest': 'sha-256=' + Buffer.from(a.sha256, 'hex').toString('base64') });
  fs.createReadStream(path.join(DATA, 'files', a.id + path.extname(a.filename))).pipe(res);
});
on('GET', '/api/public-key', (req, res) => { res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' }); res.end(publicKeyPem); });

// --- Admin ---
on('GET', '/api/me', (req, res) => json(res, 200, { admin: isAdmin(req) }));
on('POST', '/api/login', async (req, res) => {
  if (limited(req, 'login', 5, 15 * 60e3)) return json(res, 429, { error: 'Trop de tentatives. Réessaie dans 15 minutes.' });
  const { password } = await readJson(req);
  const ok = typeof password === 'string' && crypto.timingSafeEqual(crypto.scryptSync(password, SALT, 64), ADMIN_HASH);
  if (!ok) return json(res, 401, { error: 'Mot de passe incorrect' });
  const sid = crypto.randomBytes(32).toString('base64url'); sessions.set(sid, Date.now() + 4 * 3600e3);
  json(res, 200, { ok: true }, { 'Set-Cookie': `sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=14400${SECURE_COOKIE ? '; Secure' : ''}` });
});
on('POST', '/api/logout', (req, res) => { sessions.delete(cookie(req).sid); json(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' }); });

on('POST', '/api/admin/apps', async (req, res) => {
  const ctype = String(req.headers['content-type'] || '');
  if (!ctype.startsWith('multipart/form-data')) return json(res, 400, { error: 'Formulaire invalide' });
  const body = await readBody(req, MAX_APP + MAX_ICON + 65536);
  const form = await new Response(body, { headers: { 'content-type': ctype } }).formData();
  const file = form.get('file'), icon = form.get('icon');
  const existing = form.get('id') ? getApp(String(form.get('id'))) : null;   // mise à jour d'une app existante
  if (form.get('id') && !existing) return json(res, 404, { error: 'App introuvable' });
  if (!existing && !(file instanceof Blob && file.size)) return json(res, 400, { error: 'Ajoute le fichier de l’app' });

  const id = existing?.id || crypto.randomBytes(6).toString('hex');
  const now = new Date().toISOString();
  const rec = existing ? { ...existing } : { id, downloads: 0, created_at: now };
  Object.assign(rec, {
    name: clean(form.get('name'), 50) || rec.name, tagline: clean(form.get('tagline'), 90), description: clean(form.get('description'), 3000),
    category: clean(form.get('category'), 30) || 'Outil', version: clean(form.get('version'), 20) || '1.0', updated_at: now,
  });
  if (!rec.name) return json(res, 400, { error: 'Donne un nom à l’app' });

  if (file instanceof Blob && file.size) {
    const filename = clean(path.basename(file.name), 100).replace(/[^\w.\-]/g, '_');
    const ext = path.extname(filename).toLowerCase(), buf = Buffer.from(await file.arrayBuffer());
    if (!FORMATS[ext]) return json(res, 400, { error: 'Format refusé. Acceptés : ' + Object.keys(FORMATS).join(' ') });
    if (!FORMATS[ext](buf)) return json(res, 400, { error: 'Le contenu du fichier ne correspond pas à son extension' });
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    if (existing) fs.rmSync(path.join(DATA, 'files', id + path.extname(existing.filename)), { force: true });
    fs.writeFileSync(path.join(DATA, 'files', id + ext), buf, { mode: 0o440 });
    const s = await scan(sha256, buf);
    Object.assign(rec, { filename, size: buf.length, sha256, platform: PLATFORM[ext],
      signature: crypto.sign(null, Buffer.from(sha256), signKey).toString('base64'),
      scan_status: s.status, scan_detail: JSON.stringify(s) });
  }
  if (icon instanceof Blob && icon.size) {
    const ext = path.extname(String(icon.name)).toLowerCase().replace('.jpeg', '.jpg'), buf = Buffer.from(await icon.arrayBuffer());
    if (!ICONS[ext] || !ICONS[ext](buf) || buf.length > MAX_ICON) return json(res, 400, { error: 'Icône : PNG, JPG ou WebP de 1 Mo maximum' });
    if (rec.icon) fs.rmSync(path.join(DATA, 'icons', rec.icon), { force: true });
    rec.icon = id + ext; fs.writeFileSync(path.join(DATA, 'icons', rec.icon), buf);
  }
  db.prepare(`INSERT OR REPLACE INTO apps(id,name,tagline,description,category,version,platform,filename,size,sha256,signature,icon,scan_status,scan_detail,downloads,created_at,updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(rec.id, rec.name, rec.tagline, rec.description, rec.category, rec.version, rec.platform,
    rec.filename, rec.size, rec.sha256, rec.signature, rec.icon || null, rec.scan_status, rec.scan_detail, rec.downloads, rec.created_at, rec.updated_at);
  json(res, existing ? 200 : 201, rowToApp(getApp(id)));
});
on('DELETE', '/api/admin/apps/:id', (req, res, id) => {
  const a = getApp(id); if (!a) return json(res, 404, { error: 'App introuvable' });
  fs.rmSync(path.join(DATA, 'files', id + path.extname(a.filename)), { force: true });
  if (a.icon) fs.rmSync(path.join(DATA, 'icons', a.icon), { force: true });
  db.prepare('DELETE FROM apps WHERE id=?').run(id); json(res, 200, { ok: true });
});
on('POST', '/api/admin/apps/:id/rescan', async (req, res, id) => {
  const a = getApp(id); if (!a) return json(res, 404, { error: 'App introuvable' });
  const s = await scan(a.sha256);
  db.prepare('UPDATE apps SET scan_status=?, scan_detail=? WHERE id=?').run(s.status, JSON.stringify(s), id);
  json(res, 200, rowToApp(getApp(id)));
});

// ---------- Statique ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
function serveStatic(req, res, p) {
  const rel = p === '/' || /^\/app\/[a-f0-9]{12}$/.test(p) ? 'index.html' : p === '/admin' ? 'admin.html' : p.slice(1);
  const fp = path.join(PUBLIC, path.normalize(rel));
  if (!fp.startsWith(PUBLIC + path.sep) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) {
    res.writeHead(404, { ...HEADERS, 'Content-Type': 'text/plain' }); return res.end('Introuvable');
  }
  res.writeHead(200, { ...HEADERS, 'Content-Type': MIME[path.extname(fp)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(fp).pipe(res);
}

http.createServer(async (req, res) => {
  try {
    if (limited(req, 'all', 400, 60e3)) return json(res, 429, { error: 'Trop de requêtes' });
    const { pathname } = new URL(req.url, 'http://localhost');
    // Anti-CSRF : toute écriture doit venir de ce site.
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const origin = req.headers.origin;
      if (origin && new URL(origin).host !== req.headers.host) return json(res, 403, { error: 'Origine refusée' });
      if (pathname.startsWith('/api/admin/') && !isAdmin(req)) return json(res, 401, { error: 'Connexion requise' });
    }
    for (const r of routes) {
      const m = r.method === req.method && pathname.match(r.re);
      if (m) return await r.fn(req, res, ...m.slice(1).map(decodeURIComponent));
    }
    if (req.method === 'GET') return serveStatic(req, res, pathname);
    json(res, 404, { error: 'Introuvable' });
  } catch (e) {
    if (!res.headersSent) json(res, e.code === 413 ? 413 : 500, { error: e.code === 413 ? e.message : 'Erreur serveur' });
    if (e.code !== 413) console.error(e);
  }
}).listen(PORT, () => console.log(`RAZ STORE → http://localhost:${PORT}`));
