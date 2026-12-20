// RAZ STORE — serveur Node >= 22.13, sans dépendance externe (SQLite intégré).
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');
const { DatabaseSync } = require('node:sqlite');
const zip = require('./lib/zip');
const totp = require('./lib/totp');
const backup = require('./lib/backup');

// ---------- Configuration ----------
const env = process.env;
const PORT = +env.PORT || 3000;
const DATA = path.resolve(env.DATA_DIR || path.join(__dirname, 'data'));
const PUBLIC = path.join(__dirname, 'public');
const VT_KEY = env.VIRUSTOTAL_API_KEY || '';
const PUBLIC_URL = (env.PUBLIC_URL || '').replace(/\/$/, '');
const WEBAPP_HOST = (env.WEBAPP_HOST || '').toLowerCase();          // ex. play.mondomaine.com : apps web sur une origine séparée
const S3 = env.BACKUP_S3_ENDPOINT ? { endpoint: env.BACKUP_S3_ENDPOINT, bucket: env.BACKUP_S3_BUCKET, region: env.BACKUP_S3_REGION || 'auto',
  accessKey: env.BACKUP_S3_ACCESS_KEY, secretKey: env.BACKUP_S3_SECRET_KEY } : null;
const MAX_APP = 300 * 1024 * 1024, MAX_ICON = 1024 * 1024, MAX_SHOT = 3 * 1024 * 1024, MAX_SHOTS = 8;
const SECURE_COOKIE = env.NODE_ENV === 'production';
if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 12) { console.error('ADMIN_PASSWORD manquant ou trop court (12 caractères minimum).'); process.exit(1); }
for (const d of ['files', 'icons', 'shots', 'web', 'tmp', 'backups']) fs.mkdirSync(path.join(DATA, d), { recursive: true });

// ---------- Base de données ----------
const db = new DatabaseSync(path.join(DATA, 'store.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;
CREATE TABLE IF NOT EXISTS apps(id TEXT PRIMARY KEY, name TEXT NOT NULL, tagline TEXT, description TEXT, category TEXT,
  icon TEXT, downloads INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS versions(id TEXT PRIMARY KEY, app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, version TEXT, platform TEXT,
  filename TEXT, ext TEXT, size INTEGER, sha256 TEXT, signature TEXT, cert_sha256 TEXT, notes TEXT,
  scan_status TEXT, scan_detail TEXT, scanned_at TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS shots(id TEXT PRIMARY KEY, app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, file TEXT, pos INTEGER);
CREATE TABLE IF NOT EXISTS reviews(app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, voter TEXT, stars INTEGER CHECK(stars BETWEEN 1 AND 5),
  comment TEXT, approved INTEGER DEFAULT 0, created_at TEXT, PRIMARY KEY(app_id, voter));
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY, app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, reason TEXT, message TEXT, handled INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS daily(app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, day TEXT, n INTEGER DEFAULT 0, PRIMARY KEY(app_id, day));
CREATE TABLE IF NOT EXISTS sessions(sid TEXT PRIMARY KEY, expires INTEGER);
CREATE TABLE IF NOT EXISTS hits(k TEXT, t INTEGER); CREATE INDEX IF NOT EXISTS hits_k ON hits(k, t);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, t TEXT, action TEXT, detail TEXT, ip TEXT);
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);`);
const q = sql => db.prepare(sql);
const setting = k => q('SELECT v FROM settings WHERE k=?').get(k)?.v;
const setSetting = (k, v) => v == null ? q('DELETE FROM settings WHERE k=?').run(k) : q('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v));

// ---------- Secrets persistants ----------
const keyFile = path.join(DATA, 'signing-key.pem'), saltFile = path.join(DATA, 'salt');
if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
if (!fs.existsSync(saltFile)) fs.writeFileSync(saltFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const signKey = crypto.createPrivateKey(fs.readFileSync(keyFile));
const publicKeyPem = crypto.createPublicKey(signKey).export({ type: 'spki', format: 'pem' });
const SALT = fs.readFileSync(saltFile, 'utf8');
const ADMIN_HASH = crypto.scryptSync(env.ADMIN_PASSWORD, SALT, 64);

// ---------- Utilitaires ----------
const PLATFORM = { '.apk': 'Android', '.aab': 'Android', '.exe': 'Windows', '.msi': 'Windows', '.dmg': 'macOS', '.pkg': 'macOS', '.deb': 'Linux', '.appimage': 'Linux', '.zip': 'Autre' };
const IMAGES = { '.png': b => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])), '.jpg': b => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  '.webp': b => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' };
const IMAGE_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const bad = (msg, code = 400) => Object.assign(new Error(msg), { code });
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, n);
const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const newId = () => crypto.randomBytes(6).toString('hex');
const isId = id => /^[a-f0-9]{12}$/.test(id);
const now = () => new Date().toISOString();
const today = () => now().slice(0, 10);
const hashSid = sid => crypto.createHash('sha256').update(String(sid)).digest('hex');
const ipOf = req => (env.TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || req.socket.remoteAddress || '';
const protoOf = req => env.TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https' ? 'https' : SECURE_COOKIE ? 'https' : 'http';
const originOf = req => PUBLIC_URL || `${protoOf(req)}://${req.headers.host}`;
const voterId = req => crypto.createHmac('sha256', SALT).update(ipOf(req)).digest('hex').slice(0, 32);
const audit = (req, action, detail = '') => q('INSERT INTO audit(t,action,detail,ip) VALUES(?,?,?,?)').run(now(), action, clean(detail, 300), ipOf(req));
async function checkImage(blob, max) {
  const buf = Buffer.from(await blob.arrayBuffer()), ext = path.extname(String(blob.name)).toLowerCase().replace('.jpeg', '.jpg');
  if (!IMAGES[ext] || !IMAGES[ext](buf) || buf.length > max) throw bad(`Image refusée : PNG, JPG ou WebP de ${max / 1048576} Mo maximum`);
  return { buf, ext };
}

// ---------- Limites de débit : en mémoire pour le trafic, en base pour ce qui protège (connexion, avis, signalements) ----------
const buckets = new Map();
function limited(req, name, max, ms, persist = false) {
  const k = name + ':' + ipOf(req), t = Date.now();
  if (persist) {
    q('DELETE FROM hits WHERE k=? AND t<?').run(k, t - ms);
    q('INSERT INTO hits(k,t) VALUES(?,?)').run(k, t);
    return q('SELECT COUNT(*) n FROM hits WHERE k=?').get(k).n > max;
  }
  const list = (buckets.get(k) || []).filter(x => t - x < ms); list.push(t); buckets.set(k, list); return list.length > max;
}

// ---------- Sessions (en base : survivent aux redémarrages) ----------
const cookie = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(p => p[1]));
const isAdmin = req => { const sid = cookie(req).sid; return !!sid && !!q('SELECT 1 FROM sessions WHERE sid=? AND expires>?').get(hashSid(sid), Date.now()); };

// ---------- VirusTotal ----------
async function scan(sha256, file) {
  if (!VT_KEY) return { status: 'unconfigured' };
  const h = { 'x-apikey': VT_KEY };
  try {
    const r = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, { headers: h });
    if (r.status === 404) {
      if (file && fs.existsSync(file)) { // fichier inconnu : on l'envoie (> 32 Mo via une adresse d'envoi dédiée, jusqu'à 650 Mo)
        const big = fs.statSync(file).size > 32 * 1024 * 1024;
        const url = big ? (await (await fetch('https://www.virustotal.com/api/v3/files/upload_url', { headers: h })).json()).data : 'https://www.virustotal.com/api/v3/files';
        const fd = new FormData(); fd.append('file', await fs.openAsBlob(file), 'upload');
        const up = await fetch(url, { method: 'POST', headers: h, body: fd });
        if (!up.ok) return { status: 'error' };
      }
      return { status: 'pending' };
    }
    if (!r.ok) return { status: 'error' };
    const s = (await r.json()).data.attributes.last_analysis_stats;
    return { status: s.malicious + s.suspicious ? 'flagged' : 'clean', malicious: s.malicious, suspicious: s.suspicious, total: s.harmless + s.undetected + s.malicious + s.suspicious };
  } catch { return { status: 'error' }; }
}
const saveScan = (vid, s) => q('UPDATE versions SET scan_status=?, scan_detail=?, scanned_at=? WHERE id=?').run(s.status, JSON.stringify(s), now(), vid);
const versionFile = v => path.join(DATA, 'files', v.id + v.ext);

// ---------- Tâches de fond ----------
async function hourly() {
  q('DELETE FROM sessions WHERE expires<?').run(Date.now());
  q('DELETE FROM hits WHERE t<?').run(Date.now() - 864e5);
  for (const f of fs.readdirSync(path.join(DATA, 'tmp'))) { const fp = path.join(DATA, 'tmp', f); if (Date.now() - fs.statSync(fp).mtimeMs > 864e5) fs.rmSync(fp, { force: true }); }
  for (const [k, v] of buckets) if (Date.now() - v[v.length - 1] > 3600e3) buckets.delete(k);
  if (VT_KEY) { // re-scan : en attente toutes les heures, les autres chaque jour (4 par passage : quota gratuit VirusTotal)
    const due = q(`SELECT * FROM versions WHERE scan_status IN ('pending','error') OR scanned_at < ? ORDER BY scanned_at LIMIT 4`).all(new Date(Date.now() - 864e5).toISOString());
    for (const v of due) saveScan(v.id, await scan(v.sha256, v.scan_status === 'error' ? versionFile(v) : null));
  }
  if (setting('last_backup') !== today()) await dailyBackup().catch(e => console.error('Sauvegarde :', e.message));
}
function snapshotDb() { const fp = path.join(DATA, 'tmp', `snapshot-${newId()}.db`); db.exec(`VACUUM INTO '${fp.replace(/'/g, "''")}'`); return fp; }
const backupFiles = snap => [['store.db', snap], ['signing-key.pem', keyFile], ['salt', saltFile],
  ...['files', 'icons', 'shots'].flatMap(d => backup.walk(path.join(DATA, d), d))];
async function dailyBackup() {
  const dir = path.join(DATA, 'backups'), snap = snapshotDb();
  fs.renameSync(snap, path.join(dir, `store-${today()}.db`));                          // copie locale de la base, 7 jours gardés
  for (const f of fs.readdirSync(dir).sort().reverse().slice(7)) fs.rmSync(path.join(dir, f), { force: true });
  if (S3) {                                                                            // copie externe complète
    const snap2 = snapshotDb(), archive = path.join(DATA, 'tmp', `backup-${newId()}.tar.gz`);
    try {
      await pipeline(backup.tarGz(backupFiles(snap2)), fs.createWriteStream(archive));
      await backup.s3Put(S3, `raz-store-${today()}.tar.gz`, archive);
    } finally { fs.rmSync(snap2, { force: true }); fs.rmSync(archive, { force: true }); }
  }
  setSetting('last_backup', today());
}
setInterval(() => hourly().catch(e => console.error(e)), 3600e3).unref();
setTimeout(() => hourly().catch(e => console.error(e)), 5000).unref();

// ---------- HTTP ----------
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()', 'Cross-Origin-Opener-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
};
const json = (res, code, body, extra = {}) => { res.writeHead(code, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra }); res.end(JSON.stringify(body)); };
const sendFile = (res, fp, type, extra = {}) => { res.writeHead(200, { ...HEADERS, 'Content-Type': type, ...extra }); fs.createReadStream(fp).pipe(res); };
const notFound = res => { res.writeHead(404, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Introuvable'); };
async function readBody(req, limit) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw bad('Envoi trop volumineux', 413); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function readJson(req) { try { return JSON.parse((await readBody(req, 8192)).toString() || '{}'); } catch { return {}; } }

// ---------- Mise en forme ----------
const pubVersion = v => ({ id: v.id, version: v.version, platform: v.platform, filename: v.filename, size: v.size, sha256: v.sha256,
  signature: v.signature, cert: v.cert_sha256, notes: v.notes, scan: { status: v.scan_status, ...JSON.parse(v.scan_detail || '{}') }, createdAt: v.created_at });
const latestBuilds = versions => { const out = []; for (const v of versions) if (!out.some(b => b.platform === v.platform)) out.push(v); return out; };
function pubApp(a, full) {
  const r = q('SELECT ROUND(AVG(stars),1) avg, COUNT(*) n FROM reviews WHERE app_id=?').get(a.id);
  const versions = q('SELECT * FROM versions WHERE app_id=? ORDER BY created_at DESC').all(a.id).map(pubVersion);
  const out = { id: a.id, name: a.name, tagline: a.tagline, category: a.category, hasIcon: !!a.icon, downloads: a.downloads,
    rating: r.avg, votes: r.n, createdAt: a.created_at, updatedAt: a.updated_at, builds: latestBuilds(versions),
    shots: q('SELECT id FROM shots WHERE app_id=? ORDER BY pos').all(a.id).map(s => s.id) };
  if (full) Object.assign(out, { description: a.description, versions });
  return out;
}
const getApp = id => isId(id) ? q('SELECT * FROM apps WHERE id=?').get(id) : undefined;
const getVersion = id => isId(id) ? q('SELECT * FROM versions WHERE id=?').get(id) : undefined;
const countDownload = appId => {
  q('UPDATE apps SET downloads=downloads+1 WHERE id=?').run(appId);
  q('INSERT INTO daily(app_id,day,n) VALUES(?,?,1) ON CONFLICT(app_id,day) DO UPDATE SET n=n+1').run(appId, today());
};

// ---------- Routes ----------
const routes = [];
const on = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:\w+/g, '([^/]+)') + '$'), fn });

on('GET', '/api/apps', (req, res) => json(res, 200, q('SELECT * FROM apps ORDER BY updated_at DESC').all().map(a => pubApp(a))));
on('GET', '/api/apps/:id', (req, res, id) => {
  const a = getApp(id); if (!a) return json(res, 404, { error: 'App introuvable' });
  const reviews = q("SELECT stars, comment, created_at createdAt FROM reviews WHERE app_id=? AND approved=1 AND comment<>'' ORDER BY created_at DESC LIMIT 30").all(id);
  const mine = q('SELECT stars, comment, approved FROM reviews WHERE app_id=? AND voter=?').get(id, voterId(req));
  json(res, 200, { ...pubApp(a, true), reviews, mine: mine || null });
});
// Pour que tes apps vérifient elles-mêmes les mises à jour (lisible depuis n'importe quelle origine)
on('GET', '/api/apps/:id/latest', (req, res, id) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Cache-Control': 'public, max-age=300' };
  const a = getApp(id); if (!a) return json(res, 404, { error: 'App introuvable' }, cors);
  const platform = new URL(req.url, 'http://x').searchParams.get('platform');
  const builds = latestBuilds(q('SELECT * FROM versions WHERE app_id=? ORDER BY created_at DESC').all(id))
    .filter(v => (!platform || v.platform.toLowerCase() === platform.toLowerCase()) && v.scan_status !== 'flagged')
    .map(v => ({ version: v.version, platform: v.platform, url: originOf(req) + (v.platform === 'Web' ? `/play/${id}/` : `/download/${v.id}`),
      size: v.size, sha256: v.sha256, signature: v.signature, certSha256: v.cert_sha256, notes: v.notes, publishedAt: v.created_at }));
  if (platform && !builds.length) return json(res, 404, { error: 'Aucune version pour cette plateforme' }, cors);
  json(res, 200, { id, name: a.name, page: `${originOf(req)}/app/${id}`, publicKey: `${originOf(req)}/api/public-key`, builds }, cors);
});
on('OPTIONS', '/api/apps/:id/latest', (req, res) => { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET' }); res.end(); });

on('POST', '/api/apps/:id/reviews', async (req, res, id) => {
  if (limited(req, 'review', 6, 60e3, true)) return json(res, 429, { error: 'Trop d’avis, réessayez dans une minute' });
  if (!getApp(id)) return json(res, 404, { error: 'App introuvable' });
  const { stars, comment } = await readJson(req);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return json(res, 400, { error: 'Choisissez une note de 1 à 5' });
  const text = clean(comment, 500);
  q(`INSERT INTO reviews(app_id,voter,stars,comment,approved,created_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(app_id,voter) DO UPDATE SET stars=excluded.stars, comment=excluded.comment, approved=excluded.approved, created_at=excluded.created_at`)
    .run(id, voterId(req), stars, text, text ? 0 : 1, now());
  json(res, 200, { ok: true, moderated: !!text });
});
const REASONS = ['malware', 'bug', 'content', 'other'];
on('POST', '/api/apps/:id/report', async (req, res, id) => {
  if (limited(req, 'report', 3, 3600e3, true)) return json(res, 429, { error: 'Trop de signalements, réessayez plus tard' });
  if (!getApp(id)) return json(res, 404, { error: 'App introuvable' });
  const { reason, message } = await readJson(req);
  if (!REASONS.includes(reason)) return json(res, 400, { error: 'Choisissez un motif' });
  q('INSERT INTO reports(app_id,reason,message,created_at) VALUES(?,?,?,?)').run(id, reason, clean(message, 1000), now());
  json(res, 200, { ok: true });
});

on('GET', '/icon/:id', (req, res, id) => {
  const a = getApp(id); if (!a?.icon) return notFound(res);
  sendFile(res, path.join(DATA, 'icons', a.icon), IMAGE_MIME[path.extname(a.icon)], { 'Cache-Control': 'public, max-age=86400', 'Cross-Origin-Resource-Policy': 'cross-origin' });
});
on('GET', '/shot/:id', (req, res, id) => {
  const s = isId(id) && q('SELECT file FROM shots WHERE id=?').get(id); if (!s) return notFound(res);
  sendFile(res, path.join(DATA, 'shots', s.file), IMAGE_MIME[path.extname(s.file)], { 'Cache-Control': 'public, max-age=604800, immutable' });
});
on('GET', '/download/:vid', (req, res, vid) => {
  const v = getVersion(vid); if (!v) return notFound(res);
  if (v.scan_status === 'flagged') return json(res, 451, { error: 'Téléchargement bloqué : un antivirus a signalé ce fichier' });
  if (limited(req, 'dl', 30, 3600e3)) return json(res, 429, { error: 'Trop de téléchargements, réessayez plus tard' });
  countDownload(v.app_id);
  sendFile(res, versionFile(v), 'application/octet-stream', { 'Content-Length': v.size, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${v.filename}"`, 'Digest': 'sha-256=' + Buffer.from(v.sha256, 'hex').toString('base64') });
});
on('GET', '/api/public-key', (req, res) => { res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' }); res.end(publicKeyPem); });

// --- Apps web ---
// Sans WEBAPP_HOST : même domaine, bac à sable sans « allow-same-origin » (origine opaque, pas de localStorage).
// Avec WEBAPP_HOST : domaine séparé, l'app garde son propre stockage mais ne voit jamais les cookies du store.
const playHeaders = sameOrigin => ({ 'Content-Security-Policy': `sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock allow-orientation-lock${sameOrigin ? ' allow-same-origin' : ''}`,
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Strict-Transport-Security': HEADERS['Strict-Transport-Security'],
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=()' });
function servePlay(req, res, id, rest) {
  const sep = !!WEBAPP_HOST, v = isId(id) && q("SELECT id, app_id, scan_status FROM versions WHERE app_id=? AND platform='Web' ORDER BY created_at DESC").get(id);
  if (!v) { res.writeHead(404, playHeaders(sep)); return res.end('Introuvable'); }
  if (v.scan_status === 'flagged') { res.writeHead(451, playHeaders(sep)); return res.end('App bloquée : un antivirus a signalé ce fichier'); }
  const root = path.join(DATA, 'web', v.id); let fp = path.join(root, path.normalize(rest || 'index.html'));
  if (fp.startsWith(root + path.sep) && fs.existsSync(fp) && fs.statSync(fp).isDirectory()) fp = path.join(fp, 'index.html');
  if (!fp.startsWith(root + path.sep) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) { res.writeHead(404, playHeaders(sep)); return res.end('Introuvable'); }
  if (!rest || rest === 'index.html') countDownload(v.app_id); // une ouverture compte comme un téléchargement
  res.writeHead(200, { ...playHeaders(sep), 'Content-Type': zip.WEB_MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(fp).pipe(res);
}

// --- Connexion admin ---
on('GET', '/api/me', (req, res) => json(res, 200, { admin: isAdmin(req), twofa: !!setting('totp') }));
on('POST', '/api/login', async (req, res) => {
  if (limited(req, 'login', 5, 15 * 60e3, true)) { audit(req, 'connexion bloquée', 'trop de tentatives'); return json(res, 429, { error: 'Trop de tentatives. Réessayez dans 15 minutes.' }); }
  const { password, code } = await readJson(req);
  const ok = typeof password === 'string' && crypto.timingSafeEqual(crypto.scryptSync(password, SALT, 64), ADMIN_HASH);
  if (!ok) { audit(req, 'échec de connexion', 'mot de passe incorrect'); return json(res, 401, { error: 'Mot de passe incorrect' }); }
  const secret = setting('totp');
  if (secret && !code) return json(res, 401, { error: 'Entrez le code de votre application d’authentification', need2fa: true });
  if (secret) {
    const c = totp.check(secret, code, +(setting('totp_last') || 0));
    if (!c) { audit(req, 'échec de connexion', 'code 2FA incorrect'); return json(res, 401, { error: 'Code incorrect ou expiré', need2fa: true }); }
    setSetting('totp_last', c);
  }
  const sid = crypto.randomBytes(32).toString('base64url');
  q('INSERT INTO sessions(sid,expires) VALUES(?,?)').run(hashSid(sid), Date.now() + 4 * 3600e3);
  audit(req, 'connexion');
  json(res, 200, { ok: true }, { 'Set-Cookie': `sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=14400${SECURE_COOKIE ? '; Secure' : ''}` });
});
on('POST', '/api/logout', (req, res) => { q('DELETE FROM sessions WHERE sid=?').run(hashSid(cookie(req).sid || '')); json(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' }); });
on('POST', '/api/admin/2fa/setup', (req, res) => {
  if (setting('totp')) return json(res, 400, { error: 'La double authentification est déjà active' });
  const secret = totp.b32enc(crypto.randomBytes(20)); setSetting('totp_pending', secret);
  json(res, 200, { secret, uri: `otpauth://totp/RAZ%20Store:admin?secret=${secret}&issuer=RAZ%20Store&algorithm=SHA1&digits=6&period=30` });
});
on('POST', '/api/admin/2fa/enable', async (req, res) => {
  const pending = setting('totp_pending'), { code } = await readJson(req), c = pending && totp.check(pending, code);
  if (!c) return json(res, 400, { error: 'Code incorrect, réessayez' });
  setSetting('totp', pending); setSetting('totp_last', c); setSetting('totp_pending', null);
  q('DELETE FROM sessions').run(); // toutes les autres sessions doivent se reconnecter avec le code
  const sid = crypto.randomBytes(32).toString('base64url'); q('INSERT INTO sessions(sid,expires) VALUES(?,?)').run(hashSid(sid), Date.now() + 4 * 3600e3);
  audit(req, '2FA activée');
  json(res, 200, { ok: true }, { 'Set-Cookie': `sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=14400${SECURE_COOKIE ? '; Secure' : ''}` });
});
on('POST', '/api/admin/2fa/disable', async (req, res) => {
  const secret = setting('totp'), { code } = await readJson(req), c = secret && totp.check(secret, code, +(setting('totp_last') || 0));
  if (!c) return json(res, 400, { error: 'Code incorrect' });
  setSetting('totp', null); setSetting('totp_last', null); audit(req, '2FA désactivée'); json(res, 200, { ok: true });
});

// --- Envoi d'un fichier d'app : écrit sur le disque au fil de l'eau, empreinte calculée en même temps ---
on('POST', '/api/admin/uploads', async (req, res) => {
  const declared = +req.headers['content-length'];
  if (declared > MAX_APP) return json(res, 413, { error: 'Fichier trop volumineux (300 Mo maximum)' });
  const token = crypto.randomBytes(16).toString('hex'), fp = path.join(DATA, 'tmp', token);
  const hash = crypto.createHash('sha256'); let size = 0;
  const meter = new Transform({ transform(chunk, _, cb) { size += chunk.length; if (size > MAX_APP) return cb(bad('Fichier trop volumineux (300 Mo maximum)', 413)); hash.update(chunk); cb(null, chunk); } });
  try { await pipeline(req, meter, fs.createWriteStream(fp, { mode: 0o600 })); }
  catch (e) { fs.rmSync(fp, { force: true }); throw e.code === 413 ? e : bad('Envoi interrompu'); }
  if (!size) { fs.rmSync(fp, { force: true }); return json(res, 400, { error: 'Fichier vide' }); }
  fs.writeFileSync(fp + '.json', JSON.stringify({ size, sha256: hash.digest('hex') }));
  json(res, 201, { token, size });
});

// --- Publication ---
on('POST', '/api/admin/apps', async (req, res) => {
  const ctype = String(req.headers['content-type'] || '');
  if (!ctype.startsWith('multipart/form-data')) return json(res, 400, { error: 'Formulaire invalide' });
  const form = await new Response(await readBody(req, MAX_ICON + MAX_SHOTS * MAX_SHOT + 65536), { headers: { 'content-type': ctype } }).formData();
  const icon = form.get('icon'), shots = form.getAll('shots').filter(s => s instanceof Blob && s.size);
  const token = String(form.get('upload') || ''), filename = clean(path.basename(String(form.get('filename') || '')), 100).replace(/[^\w.\-]/g, '_');
  const existing = form.get('id') ? getApp(String(form.get('id'))) : null;
  if (form.get('id') && !existing) return json(res, 404, { error: 'App introuvable' });
  if (!existing && !token) return json(res, 400, { error: 'Ajoutez le fichier de l’app' });
  const name = clean(form.get('name'), 50) || existing?.name;
  if (!name) return json(res, 400, { error: 'Donnez un nom à l’app' });
  const id = existing?.id || newId(), stamp = now();

  // 1. Tout valider avant d'écrire quoi que ce soit
  let version;
  if (token) {
    if (!/^[a-f0-9]{32}$/.test(token) || !fs.existsSync(path.join(DATA, 'tmp', token + '.json'))) return json(res, 400, { error: 'Envoi expiré, renvoyez le fichier' });
    const tmp = path.join(DATA, 'tmp', token), meta = JSON.parse(fs.readFileSync(tmp + '.json', 'utf8')), ext = path.extname(filename).toLowerCase();
    const isWeb = form.get('webapp') === '1';
    if (!zip.FORMATS[ext]) return json(res, 400, { error: 'Format refusé. Acceptés : ' + Object.keys(zip.FORMATS).join(' ') });
    if (isWeb && ext !== '.zip') return json(res, 400, { error: 'Une app web se publie sous forme de fichier .zip' });
    if (!zip.FORMATS[ext](tmp)) return json(res, 400, { error: 'Le contenu du fichier ne correspond pas à son extension' });
    if (isWeb) zip.checkWebZip(tmp);
    const platform = isWeb ? 'Web' : PLATFORM[ext], cert = ext === '.apk' ? zip.apkCert(tmp) : null;
    if (ext === '.apk' && !cert) return json(res, 400, { error: 'APK non signé : signez-le avant de le publier' });
    const prev = existing && q('SELECT cert_sha256 FROM versions WHERE app_id=? AND platform=? AND cert_sha256 IS NOT NULL ORDER BY created_at DESC').get(id, platform);
    if (prev && prev.cert_sha256 !== cert) return json(res, 400, { error: 'Ce fichier est signé par un autre certificat que les versions précédentes : publication refusée' });
    version = { id: newId(), tmp, filename, ext, platform, cert, ...meta, signature: crypto.sign(null, Buffer.from(meta.sha256), signKey).toString('base64') };
  }
  const iconImg = icon instanceof Blob && icon.size ? await checkImage(icon, MAX_ICON) : null;
  const count = existing ? q('SELECT COUNT(*) n FROM shots WHERE app_id=?').get(id).n : 0;
  if (count + shots.length > MAX_SHOTS) return json(res, 400, { error: `${MAX_SHOTS} captures maximum par app` });
  const shotImgs = await Promise.all(shots.map(s => checkImage(s, MAX_SHOT)));

  // 2. Écrire
  if (version?.platform === 'Web') {
    const dir = path.join(DATA, 'web', version.id);
    try { zip.extractWeb(version.tmp, dir); } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
  }
  const fields = [name, clean(form.get('tagline'), 90), clean(form.get('description'), 3000), clean(form.get('category'), 30) || 'Outil'];
  if (existing) q('UPDATE apps SET name=?, tagline=?, description=?, category=?, updated_at=? WHERE id=?').run(...fields, stamp, id);
  else q('INSERT INTO apps(id,name,tagline,description,category,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(id, ...fields, stamp, stamp);
  if (iconImg) {
    if (existing?.icon) fs.rmSync(path.join(DATA, 'icons', existing.icon), { force: true });
    fs.writeFileSync(path.join(DATA, 'icons', id + iconImg.ext), iconImg.buf);
    q('UPDATE apps SET icon=? WHERE id=?').run(id + iconImg.ext, id);
  }
  shotImgs.forEach((img, i) => { const sid = newId(); fs.writeFileSync(path.join(DATA, 'shots', sid + img.ext), img.buf);
    q('INSERT INTO shots(id,app_id,file,pos) VALUES(?,?,?,?)').run(sid, id, sid + img.ext, count + i); });
  if (version) {
    const dest = versionFile(version);
    fs.renameSync(version.tmp, dest); fs.rmSync(version.tmp + '.json', { force: true }); fs.chmodSync(dest, 0o440);
    q(`INSERT INTO versions(id,app_id,version,platform,filename,ext,size,sha256,signature,cert_sha256,notes,scan_status,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(version.id, id, clean(form.get('version'), 20) || '1.0', version.platform, version.filename, version.ext,
      version.size, version.sha256, version.signature, version.cert, clean(form.get('notes'), 2000), 'pending', stamp);
    saveScan(version.id, await scan(version.sha256, dest));
  }
  audit(req, existing ? 'app modifiée' : 'app publiée', `${name}${version ? ` · ${version.platform} ${clean(form.get('version'), 20) || '1.0'}` : ''}`);
  json(res, existing ? 200 : 201, pubApp(getApp(id), true));
});
on('GET', '/api/admin/apps/:id', (req, res, id) => { const a = getApp(id); a ? json(res, 200, pubApp(a, true)) : json(res, 404, { error: 'App introuvable' }); });
on('DELETE', '/api/admin/apps/:id', (req, res, id) => {
  const a = getApp(id); if (!a) return json(res, 404, { error: 'App introuvable' });
  for (const v of q('SELECT id, ext FROM versions WHERE app_id=?').all(id)) { fs.rmSync(versionFile(v), { force: true }); fs.rmSync(path.join(DATA, 'web', v.id), { recursive: true, force: true }); }
  for (const s of q('SELECT file FROM shots WHERE app_id=?').all(id)) fs.rmSync(path.join(DATA, 'shots', s.file), { force: true });
  if (a.icon) fs.rmSync(path.join(DATA, 'icons', a.icon), { force: true });
  q('DELETE FROM apps WHERE id=?').run(id); audit(req, 'app supprimée', a.name); json(res, 200, { ok: true });
});
on('DELETE', '/api/admin/versions/:vid', (req, res, vid) => {
  const v = getVersion(vid); if (!v) return json(res, 404, { error: 'Version introuvable' });
  fs.rmSync(versionFile(v), { force: true }); fs.rmSync(path.join(DATA, 'web', v.id), { recursive: true, force: true });
  q('DELETE FROM versions WHERE id=?').run(vid); audit(req, 'version retirée', `${getApp(v.app_id)?.name} · ${v.platform} ${v.version}`); json(res, 200, { ok: true });
});
on('POST', '/api/admin/versions/:vid/rescan', async (req, res, vid) => {
  const v = getVersion(vid); if (!v) return json(res, 404, { error: 'Version introuvable' });
  const s = await scan(v.sha256, versionFile(v)); saveScan(vid, s); json(res, 200, s);
});
on('DELETE', '/api/admin/shots/:sid', (req, res, sid) => {
  const s = isId(sid) && q('SELECT file FROM shots WHERE id=?').get(sid); if (!s) return json(res, 404, { error: 'Capture introuvable' });
  fs.rmSync(path.join(DATA, 'shots', s.file), { force: true }); q('DELETE FROM shots WHERE id=?').run(sid); json(res, 200, { ok: true });
});

// --- Modération, signalements, statistiques, journal, sauvegarde ---
on('GET', '/api/admin/reviews', (req, res) => json(res, 200, q(`SELECT r.rowid id, r.stars, r.comment, r.created_at createdAt, a.name app
  FROM reviews r JOIN apps a ON a.id=r.app_id WHERE r.approved=0 ORDER BY r.created_at`).all()));
on('POST', '/api/admin/reviews/:id/approve', (req, res, id) => { q('UPDATE reviews SET approved=1 WHERE rowid=?').run(+id); json(res, 200, { ok: true }); });
on('DELETE', '/api/admin/reviews/:id', (req, res, id) => { q('DELETE FROM reviews WHERE rowid=?').run(+id); audit(req, 'avis supprimé'); json(res, 200, { ok: true }); });
on('GET', '/api/admin/reports', (req, res) => json(res, 200, q(`SELECT r.id, r.reason, r.message, r.handled, r.created_at createdAt, a.name app, a.id appId
  FROM reports r JOIN apps a ON a.id=r.app_id ORDER BY r.handled, r.created_at DESC LIMIT 200`).all()));
on('POST', '/api/admin/reports/:id/handled', (req, res, id) => { q('UPDATE reports SET handled=1 WHERE id=?').run(+id); audit(req, 'signalement traité', '#' + id); json(res, 200, { ok: true }); });
on('GET', '/api/admin/stats', (req, res) => {
  const since = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  const byDay = Object.fromEntries(q('SELECT day, SUM(n) n FROM daily WHERE day>=? GROUP BY day').all(since).map(r => [r.day, r.n]));
  const days = Array.from({ length: 30 }, (_, i) => { const d = new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10); return { day: d, n: byDay[d] || 0 }; });
  const apps = q('SELECT a.name, COALESCE(SUM(d.n),0) n FROM apps a LEFT JOIN daily d ON d.app_id=a.id AND d.day>=? GROUP BY a.id ORDER BY n DESC').all(since);
  json(res, 200, { days, apps, pending: q('SELECT COUNT(*) n FROM reviews WHERE approved=0').get().n, reports: q('SELECT COUNT(*) n FROM reports WHERE handled=0').get().n,
    lastBackup: setting('last_backup') || null, externalBackup: !!S3 });
});
on('GET', '/api/admin/audit', (req, res) => json(res, 200, q('SELECT t, action, detail, ip FROM audit ORDER BY id DESC LIMIT 300').all()));
on('GET', '/api/admin/backup', async (req, res) => {
  audit(req, 'sauvegarde téléchargée');
  const snap = snapshotDb();
  res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/gzip', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="raz-store-${today()}.tar.gz"` });
  try { await pipeline(backup.tarGz(backupFiles(snap)), res); } finally { fs.rmSync(snap, { force: true }); }
});

// ---------- Pages (aperçus de partage, référencement) ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const ldJson = obj => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
function page(req, res, file, meta) {
  const o = originOf(req);
  const html = fs.readFileSync(path.join(PUBLIC, file), 'utf8').replace('<!--META-->', [
    `<title>${escHtml(meta.title)}</title>`, `<meta name="description" content="${escHtml(meta.description)}">`,
    `<link rel="canonical" href="${escHtml(o + meta.path)}">`,
    `<meta property="og:type" content="website">`, `<meta property="og:site_name" content="RAZ Store">`,
    `<meta property="og:title" content="${escHtml(meta.title)}">`, `<meta property="og:description" content="${escHtml(meta.description)}">`,
    `<meta property="og:url" content="${escHtml(o + meta.path)}">`, meta.image ? `<meta property="og:image" content="${escHtml(o + meta.image)}">` : '',
    `<meta name="twitter:card" content="summary">`, meta.ld ? ldJson(meta.ld) : ''].join('\n'));
  res.writeHead(meta.status || 200, { ...HEADERS, 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' }); res.end(html);
}
function appPage(req, res, a, p) {
  const o = originOf(req), builds = latestBuilds(q('SELECT * FROM versions WHERE app_id=? ORDER BY created_at DESC').all(a.id));
  const r = q('SELECT ROUND(AVG(stars),1) avg, COUNT(*) n FROM reviews WHERE app_id=?').get(a.id);
  const ld = { '@context': 'https://schema.org', '@type': builds.some(b => b.platform === 'Web') ? 'WebApplication' : 'SoftwareApplication',
    name: a.name, description: a.tagline || a.description || undefined, applicationCategory: a.category, url: o + p,
    operatingSystem: builds.map(b => b.platform === 'Web' ? 'Navigateur web' : b.platform).join(', ') || undefined,
    softwareVersion: builds[0]?.version, image: a.icon ? `${o}/icon/${a.id}` : undefined, offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
    aggregateRating: r.n ? { '@type': 'AggregateRating', ratingValue: r.avg, ratingCount: r.n } : undefined };
  page(req, res, 'index.html', { title: `${a.name} — RAZ Store`, description: a.tagline || `Téléchargez ${a.name}, vérifiée et signée.`, path: p, image: a.icon ? '/icon/' + a.id : '/icon-512.png', ld });
}
function serveStatic(req, res, p) {
  const m = p.match(/^\/app\/([a-f0-9]{12})$/);
  if (m) { const a = getApp(m[1]); return a ? appPage(req, res, a, p) : page(req, res, 'index.html', { title: 'App introuvable — RAZ Store', description: '', path: p, status: 404 }); }
  if (p === '/') return page(req, res, 'index.html', { title: 'RAZ Store', description: 'Mes applications, signées et vérifiées avant d’arriver chez vous.', path: '/', image: '/icon-512.png',
    ld: { '@context': 'https://schema.org', '@type': 'WebSite', name: 'RAZ Store', url: originOf(req) + '/' } });
  if (p === '/admin') return page(req, res, 'admin.html', { title: 'Admin — RAZ Store', description: '', path: p });
  if (p === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(`User-agent: *\nDisallow: /admin\nDisallow: /api/\nDisallow: /download/\nDisallow: /play/\nSitemap: ${originOf(req)}/sitemap.xml\n`); }
  if (p === '/sitemap.xml') {
    const urls = [['/', today()], ...q('SELECT id, updated_at FROM apps ORDER BY updated_at DESC').all().map(a => [`/app/${a.id}`, a.updated_at.slice(0, 10)])];
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
    return res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(([u, d]) => `<url><loc>${escHtml(originOf(req) + u)}</loc><lastmod>${d}</lastmod></url>`).join('\n')}\n</urlset>\n`);
  }
  const fp = path.join(PUBLIC, path.normalize(p.slice(1)));
  if (!fp.startsWith(PUBLIC + path.sep) || /\.html$/.test(fp) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) return notFound(res);
  sendFile(res, fp, MIME[path.extname(fp)] || 'application/octet-stream', { 'Cache-Control': 'no-cache', ...(p === '/sw.js' ? { 'Service-Worker-Allowed': '/' } : {}) });
}

const server = http.createServer(async (req, res) => {
  try {
    if (limited(req, 'all', 600, 60e3)) return json(res, 429, { error: 'Trop de requêtes' });
    const { pathname } = new URL(req.url, 'http://localhost');
    const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
    // Domaine séparé des apps web : il ne sert que /play/
    if (WEBAPP_HOST && host === WEBAPP_HOST) {
      const m = pathname.match(/^\/play\/([^/]+)(?:\/(.*))?$/);
      if (!m || req.method !== 'GET') { res.writeHead(404, playHeaders(true)); return res.end('Introuvable'); }
      if (m[2] === undefined) { res.writeHead(301, { Location: `/play/${m[1]}/` }); return res.end(); }
      return servePlay(req, res, m[1], decodeURIComponent(m[2]));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS') { // anti-CSRF
      const origin = req.headers.origin;
      if (origin && (origin === 'null' || new URL(origin).host !== req.headers.host)) return json(res, 403, { error: 'Origine refusée' });
    }
    if (pathname.startsWith('/api/admin/') && !isAdmin(req)) return json(res, 401, { error: 'Connexion requise' });
    const play = pathname.match(/^\/play\/([^/]+)(?:\/(.*))?$/);
    if (play && req.method === 'GET') {
      if (WEBAPP_HOST) { res.writeHead(302, { Location: `${protoOf(req)}://${WEBAPP_HOST}${req.url}` }); return res.end(); }
      if (play[2] === undefined) { res.writeHead(301, { Location: `/play/${play[1]}/` }); return res.end(); }
      return servePlay(req, res, play[1], decodeURIComponent(play[2]));
    }
    for (const r of routes) {
      const m = r.method === req.method && pathname.match(r.re);
      if (m) return await r.fn(req, res, ...m.slice(1).map(decodeURIComponent));
    }
    if (req.method === 'GET' || req.method === 'HEAD') return serveStatic(req, res, pathname);
    json(res, 404, { error: 'Introuvable' });
  } catch (e) {
    const code = e.code === 413 || e.code === 400 ? e.code : 500;
    if (!res.headersSent) json(res, code, { error: code === 500 ? 'Erreur serveur' : e.message });
    if (code === 500) console.error(e);
  }
});
server.requestTimeout = 30 * 60e3; // envois lents de gros fichiers
server.listen(PORT, () => console.log(`RAZ STORE → http://localhost:${PORT}`));
module.exports = server;
