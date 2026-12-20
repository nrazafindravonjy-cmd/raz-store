// RAZ STORE — serveur Node >= 22.13, sans dépendance externe (SQLite intégré).
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { DatabaseSync } = require('node:sqlite');

const PORT = +process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC = path.join(__dirname, 'public');
const VT_KEY = process.env.VIRUSTOTAL_API_KEY || '';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
const MAX_APP = 300 * 1024 * 1024, MAX_ICON = 1024 * 1024, MAX_SHOT = 3 * 1024 * 1024, MAX_SHOTS = 8;
const SECURE_COOKIE = process.env.NODE_ENV === 'production';
if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 12) {
  console.error('ADMIN_PASSWORD manquant ou trop court (12 caractères minimum).'); process.exit(1);
}
for (const d of ['files', 'icons', 'shots', 'web']) fs.mkdirSync(path.join(DATA, d), { recursive: true });

// ---------- Base de données ----------
const db = new DatabaseSync(path.join(DATA, 'store.db'));
db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS apps(id TEXT PRIMARY KEY, name TEXT NOT NULL, tagline TEXT, description TEXT, category TEXT,
  icon TEXT, downloads INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS versions(id TEXT PRIMARY KEY, app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, version TEXT, platform TEXT,
  filename TEXT, ext TEXT, size INTEGER, sha256 TEXT, signature TEXT, cert_sha256 TEXT, notes TEXT,
  scan_status TEXT, scan_detail TEXT, scanned_at TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS shots(id TEXT PRIMARY KEY, app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, file TEXT, pos INTEGER);
CREATE TABLE IF NOT EXISTS reviews(app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, voter TEXT, stars INTEGER CHECK(stars BETWEEN 1 AND 5),
  comment TEXT, approved INTEGER DEFAULT 0, created_at TEXT, PRIMARY KEY(app_id, voter));
CREATE TABLE IF NOT EXISTS daily(app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, day TEXT, n INTEGER DEFAULT 0, PRIMARY KEY(app_id, day));
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);`);
const setting = k => db.prepare('SELECT v FROM settings WHERE k=?').get(k)?.v;
const setSetting = (k, v) => v == null ? db.prepare('DELETE FROM settings WHERE k=?').run(k)
  : db.prepare('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v));

// ---------- Secrets persistants ----------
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

// ---------- Vérification du vrai type de fichier ----------
const startsWith = (b, sig) => b.subarray(0, sig.length).equals(Buffer.from(sig));
const ZIP = b => startsWith(b, [0x50, 0x4b, 3, 4]);
const FORMATS = {
  '.apk': ZIP, '.aab': ZIP, '.zip': ZIP, '.exe': b => startsWith(b, [0x4d, 0x5a]),
  '.msi': b => startsWith(b, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  '.dmg': b => b.length > 512 && b.subarray(b.length - 512, b.length - 508).toString() === 'koly',
  '.pkg': b => startsWith(b, [0x78, 0x61, 0x72, 0x21]), '.deb': b => b.subarray(0, 7).toString() === '!<arch>',
  '.appimage': b => startsWith(b, [0x7f, 0x45, 0x4c, 0x46]),
};
const PLATFORM = { '.apk': 'Android', '.aab': 'Android', '.exe': 'Windows', '.msi': 'Windows', '.dmg': 'macOS', '.pkg': 'macOS', '.deb': 'Linux', '.appimage': 'Linux', '.zip': 'Autre' };
const IMAGES = { '.png': b => startsWith(b, [0x89, 0x50, 0x4e, 0x47]), '.jpg': b => startsWith(b, [0xff, 0xd8, 0xff]),
  '.webp': b => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' };
const IMAGE_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
function checkImage(blob, max) {
  return blob.arrayBuffer().then(ab => {
    const buf = Buffer.from(ab), ext = path.extname(String(blob.name)).toLowerCase().replace('.jpeg', '.jpg');
    if (!IMAGES[ext] || !IMAGES[ext](buf) || buf.length > max) throw Object.assign(new Error(`Image refusée : PNG, JPG ou WebP de ${max / 1048576} Mo maximum`), { code: 400 });
    return { buf, ext };
  });
}

// ---------- Certificat de signature d'un APK (schéma v2/v3, sinon v1) ----------
function der(buf, pos) { // lit un élément ASN.1 DER
  const tag = buf[pos]; let len = buf[pos + 1], hdr = 2;
  if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = len * 256 + buf[pos + 2 + i]; hdr += n; }
  return { tag, start: pos + hdr, end: pos + hdr + len, total: buf.subarray(pos, pos + hdr + len) };
}
function children(buf, el) { const out = []; for (let p = el.start; p < el.end;) { const c = der(buf, p); out.push(c); p = c.end; } return out; }
function zipEntries(buf) {
  let eocd = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10), cdOffset = buf.readUInt32LE(eocd + 16), entries = [];
  for (let i = 0, p = cdOffset; i < count && buf.readUInt32LE(p) === 0x02014b50; i++) {
    const nameLen = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32);
    entries.push({ name: buf.subarray(p + 46, p + 46 + nameLen).toString(), method: buf.readUInt16LE(p + 10),
      csize: buf.readUInt32LE(p + 20), local: buf.readUInt32LE(p + 42) });
    p += 46 + nameLen + extra + comment;
  }
  return { cdOffset, entries };
}
function apkCertSha256(buf) {
  try {
    const zip = zipEntries(buf); if (!zip) return null;
    const off = zip.cdOffset; // Bloc de signature v2/v3 juste avant le répertoire central
    if (buf.subarray(off - 16, off).toString() === 'APK Sig Block 42') {
      const size = Number(buf.readBigUInt64LE(off - 24)), start = off - size - 8;
      for (let p = start + 8; p < off - 24;) {
        const len = Number(buf.readBigUInt64LE(p)), id = buf.readUInt32LE(p + 8), val = buf.subarray(p + 12, p + 8 + len);
        if (id === 0x7109871a || id === 0xf05368c0) { // v2 ou v3
          let q = 4; q += 4; // longueur de la liste de signataires, puis du premier signataire
          const sdLen = val.readUInt32LE(q); q += 4; const sd = val.subarray(q, q + sdLen);
          let r = sd.readUInt32LE(0) + 4; r += 4; // saute les digests, longueur de la liste de certificats
          const certLen = sd.readUInt32LE(r); r += 4;
          return crypto.createHash('sha256').update(sd.subarray(r, r + certLen)).digest('hex');
        }
        p += 8 + len;
      }
    }
    const e = zip.entries.find(x => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(x.name)); if (!e) return null; // schéma v1
    const nl = buf.readUInt16LE(e.local + 26), xl = buf.readUInt16LE(e.local + 28), raw = buf.subarray(e.local + 30 + nl + xl, e.local + 30 + nl + xl + e.csize);
    const p7 = e.method === 8 ? zlib.inflateRawSync(raw) : raw;
    const signedData = children(p7, children(p7, der(p7, 0))[1])[0];
    const certs = children(p7, signedData).find(c => c.tag === 0xa0);
    return crypto.createHash('sha256').update(children(p7, certs)[0].total).digest('hex');
  } catch { return null; }
}

// ---------- Apps web : extraction sûre d'un zip ----------
const WEB_MIME = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.map': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.xml': 'application/xml' };
const MAX_WEB_FILES = 3000, MAX_WEB_SIZE = 300 * 1024 * 1024;
function extractWebApp(buf, dest) {
  const zip = zipEntries(buf); if (!zip) throw Object.assign(new Error('Zip illisible'), { code: 400 });
  const files = zip.entries.filter(e => !e.name.endsWith('/') && !/(^|\/)(__MACOSX|\.)/.test(e.name));
  if (files.length > MAX_WEB_FILES) throw Object.assign(new Error(`${MAX_WEB_FILES} fichiers maximum dans une app web`), { code: 400 });
  // Si tout est dans un seul dossier racine, on le retire (zip d'un dossier "dist/")
  const first = files[0]?.name.split('/')[0], prefix = files.length && files.every(e => e.name.startsWith(first + '/')) ? first + '/' : '';
  if (!files.some(e => e.name === prefix + 'index.html')) throw Object.assign(new Error('Le zip doit contenir un index.html à la racine'), { code: 400 });
  let total = 0; const out = [];
  for (const e of files) {
    const rel = path.posix.normalize(e.name.slice(prefix.length));
    if (rel.startsWith('..') || path.posix.isAbsolute(rel) || rel.includes('\\')) throw Object.assign(new Error('Chemin interdit dans le zip : ' + e.name), { code: 400 });
    if (!WEB_MIME[path.extname(rel).toLowerCase()]) continue; // types inconnus (exécutables…) ignorés
    if (e.method !== 0 && e.method !== 8) throw Object.assign(new Error('Compression du zip non prise en charge'), { code: 400 });
    const nl = buf.readUInt16LE(e.local + 26), xl = buf.readUInt16LE(e.local + 28), raw = buf.subarray(e.local + 30 + nl + xl, e.local + 30 + nl + xl + e.csize);
    const data = e.method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: MAX_WEB_SIZE - total }) : raw; // anti « bombe zip »
    total += data.length; if (total > MAX_WEB_SIZE) throw Object.assign(new Error('App web trop volumineuse une fois décompressée'), { code: 400 });
    out.push([rel, data]);
  }
  for (const [rel, data] of out) { const fp = path.join(dest, rel); fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, data); }
  return out.length;
}

// ---------- VirusTotal ----------
async function scan(sha256, buf) {
  if (!VT_KEY) return { status: 'unconfigured' };
  const h = { 'x-apikey': VT_KEY };
  try {
    const r = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, { headers: h });
    if (r.status === 404) {
      if (buf && buf.length <= 32 * 1024 * 1024) { const fd = new FormData(); fd.append('file', new Blob([buf]), 'upload'); await fetch('https://www.virustotal.com/api/v3/files', { method: 'POST', headers: h, body: fd }); }
      return { status: 'pending' };
    }
    if (!r.ok) return { status: 'error' };
    const s = (await r.json()).data.attributes.last_analysis_stats;
    return { status: s.malicious + s.suspicious ? 'flagged' : 'clean', malicious: s.malicious, suspicious: s.suspicious, total: s.harmless + s.undetected + s.malicious + s.suspicious };
  } catch { return { status: 'error' }; }
}
const saveScan = (vid, s) => db.prepare('UPDATE versions SET scan_status=?, scan_detail=?, scanned_at=? WHERE id=?').run(s.status, JSON.stringify(s), new Date().toISOString(), vid);
// Re-scan automatique : en attente toutes les heures, les autres chaque jour (4 par passage, quota gratuit VirusTotal).
if (VT_KEY) setInterval(async () => {
  const due = db.prepare(`SELECT id, sha256 FROM versions WHERE scan_status IN ('pending','error') OR scanned_at < ? ORDER BY scanned_at LIMIT 4`)
    .all(new Date(Date.now() - 864e5).toISOString());
  for (const v of due) saveScan(v.id, await scan(v.sha256));
}, 3600e3).unref();

// ---------- Double authentification (TOTP, RFC 6238) ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32enc = buf => { let bits = '', out = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return out; };
const b32dec = s => { let bits = ''; for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, '0'); return Buffer.from(bits.match(/.{8}/g).map(x => parseInt(x, 2))); };
function hotp(secret, counter) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', b32dec(secret)).update(msg).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
function verifyTotp(secret, code, key) {
  code = String(code || '').replace(/\s/g, ''); if (!/^\d{6}$/.test(code)) return false;
  const now = Math.floor(Date.now() / 30e3), last = +(setting(key + '_last') || 0);
  for (const c of [now - 1, now, now + 1]) if (c > last && crypto.timingSafeEqual(Buffer.from(hotp(secret, c)), Buffer.from(code))) { setSetting(key + '_last', c); return true; }
  return false;
}

// ---------- Utilitaires HTTP ----------
const HEADERS = {
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()', 'Cross-Origin-Opener-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
};
const json = (res, code, body, extra = {}) => { res.writeHead(code, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extra }); res.end(JSON.stringify(body)); };
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, n);
const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const ipOf = req => (process.env.TRUST_PROXY ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || req.socket.remoteAddress || '';
const originOf = req => PUBLIC_URL || `${process.env.TRUST_PROXY && req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http'}://${req.headers.host}`;
const voterId = req => crypto.createHmac('sha256', SALT).update(ipOf(req)).digest('hex').slice(0, 32);
const newId = () => crypto.randomBytes(6).toString('hex');
const today = () => new Date().toISOString().slice(0, 10);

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

// ---------- Mise en forme ----------
const pubVersion = v => ({ id: v.id, version: v.version, platform: v.platform, filename: v.filename, size: v.size, sha256: v.sha256,
  signature: v.signature, cert: v.cert_sha256, notes: v.notes, scan: { status: v.scan_status, ...JSON.parse(v.scan_detail || '{}') }, createdAt: v.created_at });
function pubApp(a, full) {
  const r = db.prepare('SELECT ROUND(AVG(stars),1) avg, COUNT(*) n FROM reviews WHERE app_id=?').get(a.id);
  const versions = db.prepare('SELECT * FROM versions WHERE app_id=? ORDER BY created_at DESC').all(a.id).map(pubVersion);
  const builds = []; for (const v of versions) if (!builds.some(b => b.platform === v.platform)) builds.push(v); // dernière version par plateforme
  const out = { id: a.id, name: a.name, tagline: a.tagline, category: a.category, hasIcon: !!a.icon, downloads: a.downloads,
    rating: r.avg, votes: r.n, createdAt: a.created_at, updatedAt: a.updated_at, builds,
    shots: db.prepare('SELECT id FROM shots WHERE app_id=? ORDER BY pos').all(a.id).map(s => s.id) };
  if (full) Object.assign(out, { description: a.description, versions });
  return out;
}
const getApp = id => /^[a-f0-9]{12}$/.test(id) ? db.prepare('SELECT * FROM apps WHERE id=?').get(id) : undefined;
const getVersion = id => /^[a-f0-9]{12}$/.test(id) ? db.prepare('SELECT * FROM versions WHERE id=?').get(id) : undefined;
const sendFile = (res, fp, type, extra = {}) => { res.writeHead(200, { ...HEADERS, 'Content-Type': type, ...extra }); fs.createReadStream(fp).pipe(res); };
const notFound = res => { res.writeHead(404, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Introuvable'); };

// ---------- Routes publiques ----------
const routes = [];
const on = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:\w+/g, '([^/]+)') + '$'), fn });

on('GET', '/api/apps', (req, res) => json(res, 200, db.prepare('SELECT * FROM apps ORDER BY updated_at DESC').all().map(a => pubApp(a))));
on('GET', '/api/apps/:id', (req, res, id) => {
  const a = getApp(id); if (!a) return json(res, 404, { error: 'App introuvable' });
  const reviews = db.prepare("SELECT stars, comment, created_at createdAt FROM reviews WHERE app_id=? AND approved=1 AND comment<>'' ORDER BY created_at DESC LIMIT 30").all(id);
  const mine = db.prepare('SELECT stars, comment, approved FROM reviews WHERE app_id=? AND voter=?').get(id, voterId(req));
  json(res, 200, { ...pubApp(a, true), reviews, mine: mine || null });
});
on('POST', '/api/apps/:id/reviews', async (req, res, id) => {
  if (limited(req, 'review', 6, 60e3)) return json(res, 429, { error: 'Trop d’avis, réessayez dans une minute' });
  if (!getApp(id)) return json(res, 404, { error: 'App introuvable' });
  const { stars, comment } = await readJson(req);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return json(res, 400, { error: 'Choisissez une note de 1 à 5' });
  const text = clean(comment, 500);
  db.prepare(`INSERT INTO reviews(app_id,voter,stars,comment,approved,created_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(app_id,voter) DO UPDATE SET stars=excluded.stars, comment=excluded.comment, approved=excluded.approved, created_at=excluded.created_at`)
    .run(id, voterId(req), stars, text, text ? 0 : 1, new Date().toISOString()); // un commentaire attend la validation
  json(res, 200, { ok: true, moderated: !!text });
});
on('GET', '/icon/:id', (req, res, id) => {
  const a = getApp(id); if (!a?.icon) return notFound(res);
  sendFile(res, path.join(DATA, 'icons', a.icon), IMAGE_MIME[path.extname(a.icon)], { 'Cache-Control': 'public, max-age=86400', 'Cross-Origin-Resource-Policy': 'cross-origin' });
});
on('GET', '/shot/:id', (req, res, id) => {
  const s = /^[a-f0-9]{12}$/.test(id) && db.prepare('SELECT file FROM shots WHERE id=?').get(id); if (!s) return notFound(res);
  sendFile(res, path.join(DATA, 'shots', s.file), IMAGE_MIME[path.extname(s.file)], { 'Cache-Control': 'public, max-age=604800, immutable' });
});
on('GET', '/download/:vid', (req, res, vid) => {
  const v = getVersion(vid); if (!v) return notFound(res);
  if (v.scan_status === 'flagged') return json(res, 451, { error: 'Téléchargement bloqué : un antivirus a signalé ce fichier' });
  if (limited(req, 'dl', 30, 3600e3)) return json(res, 429, { error: 'Trop de téléchargements, réessayez plus tard' });
  db.prepare('UPDATE apps SET downloads=downloads+1 WHERE id=?').run(v.app_id);
  db.prepare('INSERT INTO daily(app_id,day,n) VALUES(?,?,1) ON CONFLICT(app_id,day) DO UPDATE SET n=n+1').run(v.app_id, today());
  sendFile(res, path.join(DATA, 'files', v.id + v.ext), 'application/octet-stream', { 'Content-Length': v.size, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${v.filename}"`, 'Digest': 'sha-256=' + Buffer.from(v.sha256, 'hex').toString('base64') });
});
// App web : servie dans un bac à sable (origine opaque) : elle ne peut lire ni les cookies ni les données du store.
const PLAY_HEADERS = { 'Content-Security-Policy': "sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock allow-orientation-lock",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Opener-Policy': 'same-origin', 'Strict-Transport-Security': HEADERS['Strict-Transport-Security'],
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=()' };
on('GET', '/play/:id', (req, res, id) => { res.writeHead(301, { Location: `/play/${encodeURIComponent(id)}/` }); res.end(); });
on('GET', '/play/:id/(.*)', (req, res, id, rest) => {
  const v = /^[a-f0-9]{12}$/.test(id) && db.prepare("SELECT id, app_id, scan_status FROM versions WHERE app_id=? AND platform='Web' ORDER BY created_at DESC").get(id);
  if (!v) return notFound(res);
  if (v.scan_status === 'flagged') return json(res, 451, { error: 'App bloquée : un antivirus a signalé ce fichier' });
  const root = path.join(DATA, 'web', v.id), fp = path.join(root, path.normalize(rest || 'index.html'));
  const file = fp.startsWith(root + path.sep) && fs.existsSync(fp) && fs.statSync(fp).isDirectory() ? path.join(fp, 'index.html') : fp;
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, PLAY_HEADERS); return res.end('Introuvable'); }
  if (!rest || rest === 'index.html') { // une ouverture = un « téléchargement » dans les stats
    db.prepare('UPDATE apps SET downloads=downloads+1 WHERE id=?').run(v.app_id);
    db.prepare('INSERT INTO daily(app_id,day,n) VALUES(?,?,1) ON CONFLICT(app_id,day) DO UPDATE SET n=n+1').run(v.app_id, today());
  }
  res.writeHead(200, { ...PLAY_HEADERS, 'Content-Type': WEB_MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
});
on('GET', '/api/public-key', (req, res) => { res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' }); res.end(publicKeyPem); });

// ---------- Connexion admin ----------
on('GET', '/api/me', (req, res) => json(res, 200, { admin: isAdmin(req), twofa: !!setting('totp') }));
on('POST', '/api/login', async (req, res) => {
  if (limited(req, 'login', 5, 15 * 60e3)) return json(res, 429, { error: 'Trop de tentatives. Réessayez dans 15 minutes.' });
  const { password, code } = await readJson(req);
  const ok = typeof password === 'string' && crypto.timingSafeEqual(crypto.scryptSync(password, SALT, 64), ADMIN_HASH);
  if (!ok) return json(res, 401, { error: 'Mot de passe incorrect' });
  const totp = setting('totp');
  if (totp && !code) return json(res, 401, { error: 'Entrez le code de votre application d’authentification', need2fa: true });
  if (totp && !verifyTotp(totp, code, 'totp')) return json(res, 401, { error: 'Code incorrect ou expiré', need2fa: true });
  const sid = crypto.randomBytes(32).toString('base64url'); sessions.set(sid, Date.now() + 4 * 3600e3);
  json(res, 200, { ok: true }, { 'Set-Cookie': `sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=14400${SECURE_COOKIE ? '; Secure' : ''}` });
});
on('POST', '/api/logout', (req, res) => { sessions.delete(cookie(req).sid); json(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' }); });
on('POST', '/api/admin/2fa/setup', (req, res) => {
  if (setting('totp')) return json(res, 400, { error: 'La double authentification est déjà active' });
  const secret = b32enc(crypto.randomBytes(20)); setSetting('totp_pending', secret);
  json(res, 200, { secret, uri: `otpauth://totp/RAZ%20Store:admin?secret=${secret}&issuer=RAZ%20Store&algorithm=SHA1&digits=6&period=30` });
});
on('POST', '/api/admin/2fa/enable', async (req, res) => {
  const pending = setting('totp_pending'), { code } = await readJson(req);
  if (!pending || !verifyTotp(pending, code, 'totp')) return json(res, 400, { error: 'Code incorrect, réessayez' });
  setSetting('totp', pending); setSetting('totp_pending', null); json(res, 200, { ok: true });
});
on('POST', '/api/admin/2fa/disable', async (req, res) => {
  const totp = setting('totp'), { code } = await readJson(req);
  if (!totp || !verifyTotp(totp, code, 'totp')) return json(res, 400, { error: 'Code incorrect' });
  setSetting('totp', null); json(res, 200, { ok: true });
});

// ---------- Publication ----------
on('POST', '/api/admin/apps', async (req, res) => {
  const ctype = String(req.headers['content-type'] || '');
  if (!ctype.startsWith('multipart/form-data')) return json(res, 400, { error: 'Formulaire invalide' });
  const form = await new Response(await readBody(req, MAX_APP + MAX_ICON + MAX_SHOTS * MAX_SHOT + 65536), { headers: { 'content-type': ctype } }).formData();
  const file = form.get('file'), icon = form.get('icon'), shots = form.getAll('shots').filter(s => s instanceof Blob && s.size);
  const existing = form.get('id') ? getApp(String(form.get('id'))) : null;
  if (form.get('id') && !existing) return json(res, 404, { error: 'App introuvable' });
  if (!existing && !(file instanceof Blob && file.size)) return json(res, 400, { error: 'Ajoutez le fichier de l’app' });
  const name = clean(form.get('name'), 50) || existing?.name;
  if (!name) return json(res, 400, { error: 'Donnez un nom à l’app' });
  const id = existing?.id || newId(), now = new Date().toISOString();

  // Validation de toutes les pièces avant d'écrire quoi que ce soit
  let version;
  if (file instanceof Blob && file.size) {
    const filename = clean(path.basename(file.name), 100).replace(/[^\w.\-]/g, '_'), ext = path.extname(filename).toLowerCase();
    const buf = Buffer.from(await file.arrayBuffer());
    if (!FORMATS[ext]) return json(res, 400, { error: 'Format refusé. Acceptés : ' + Object.keys(FORMATS).join(' ') });
    if (!FORMATS[ext](buf)) return json(res, 400, { error: 'Le contenu du fichier ne correspond pas à son extension' });
    const isWeb = form.get('webapp') === '1';
    if (isWeb && ext !== '.zip') return json(res, 400, { error: 'Une app web se publie sous forme de fichier .zip' });
    const platform = isWeb ? 'Web' : PLATFORM[ext], cert = ext === '.apk' ? apkCertSha256(buf) : null;
    if (ext === '.apk' && !cert) return json(res, 400, { error: 'APK non signé : signez-le avant de le publier' });
    const prev = existing && db.prepare('SELECT cert_sha256 FROM versions WHERE app_id=? AND platform=? AND cert_sha256 IS NOT NULL ORDER BY created_at DESC').get(id, platform);
    if (prev && prev.cert_sha256 !== cert) return json(res, 400, { error: 'Ce fichier est signé par un autre certificat que les versions précédentes : publication refusée' });
    if (isWeb) { const z = zipEntries(buf); if (!z || !z.entries.some(e => /(^|\/)index\.html$/.test(e.name) && e.name.split('/').length <= 2)) return json(res, 400, { error: 'Le zip doit contenir un index.html à la racine' }); }
    const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
    version = { id: newId(), buf, filename, ext, platform, cert, sha256, signature: crypto.sign(null, Buffer.from(sha256), signKey).toString('base64') };
  }
  const iconImg = icon instanceof Blob && icon.size ? await checkImage(icon, MAX_ICON) : null;
  const count = existing ? db.prepare('SELECT COUNT(*) n FROM shots WHERE app_id=?').get(id).n : 0;
  if (count + shots.length > MAX_SHOTS) return json(res, 400, { error: `${MAX_SHOTS} captures maximum par app` });
  const shotImgs = await Promise.all(shots.map(s => checkImage(s, MAX_SHOT)));

  const fields = [name, clean(form.get('tagline'), 90), clean(form.get('description'), 3000), clean(form.get('category'), 30) || 'Outil'];
  if (existing) db.prepare('UPDATE apps SET name=?, tagline=?, description=?, category=?, updated_at=? WHERE id=?').run(...fields, now, id);
  else db.prepare('INSERT INTO apps(id,name,tagline,description,category,created_at,updated_at) VALUES(?,?,?,?,?,?,?)').run(id, ...fields, now, now);
  if (iconImg) {
    if (existing?.icon) fs.rmSync(path.join(DATA, 'icons', existing.icon), { force: true });
    fs.writeFileSync(path.join(DATA, 'icons', id + iconImg.ext), iconImg.buf);
    db.prepare('UPDATE apps SET icon=? WHERE id=?').run(id + iconImg.ext, id);
  }
  shotImgs.forEach((img, i) => { const sid = newId(); fs.writeFileSync(path.join(DATA, 'shots', sid + img.ext), img.buf);
    db.prepare('INSERT INTO shots(id,app_id,file,pos) VALUES(?,?,?,?)').run(sid, id, sid + img.ext, count + i); });
  if (version) {
    if (version.platform === 'Web') {
      const dir = path.join(DATA, 'web', version.id);
      try { extractWebApp(version.buf, dir); } catch (e) { fs.rmSync(dir, { recursive: true, force: true }); throw e; }
    }
    fs.writeFileSync(path.join(DATA, 'files', version.id + version.ext), version.buf, { mode: 0o440 });
    db.prepare(`INSERT INTO versions(id,app_id,version,platform,filename,ext,size,sha256,signature,cert_sha256,notes,scan_status,created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(version.id, id, clean(form.get('version'), 20) || '1.0', version.platform, version.filename, version.ext,
      version.buf.length, version.sha256, version.signature, version.cert, clean(form.get('notes'), 2000), 'pending', now);
    saveScan(version.id, await scan(version.sha256, version.buf));
  }
  json(res, existing ? 200 : 201, pubApp(getApp(id), true));
});
on('GET', '/api/admin/apps/:id', (req, res, id) => { const a = getApp(id); a ? json(res, 200, pubApp(a, true)) : json(res, 404, { error: 'App introuvable' }); });
on('DELETE', '/api/admin/apps/:id', (req, res, id) => {
  const a = getApp(id); if (!a) return json(res, 404, { error: 'App introuvable' });
  for (const v of db.prepare('SELECT id, ext FROM versions WHERE app_id=?').all(id)) { fs.rmSync(path.join(DATA, 'files', v.id + v.ext), { force: true }); fs.rmSync(path.join(DATA, 'web', v.id), { recursive: true, force: true }); }
  for (const s of db.prepare('SELECT file FROM shots WHERE app_id=?').all(id)) fs.rmSync(path.join(DATA, 'shots', s.file), { force: true });
  if (a.icon) fs.rmSync(path.join(DATA, 'icons', a.icon), { force: true });
  db.prepare('DELETE FROM apps WHERE id=?').run(id); json(res, 200, { ok: true });
});
on('DELETE', '/api/admin/versions/:vid', (req, res, vid) => { // retirer une version = revenir à la précédente
  const v = getVersion(vid); if (!v) return json(res, 404, { error: 'Version introuvable' });
  fs.rmSync(path.join(DATA, 'files', v.id + v.ext), { force: true });
  fs.rmSync(path.join(DATA, 'web', v.id), { recursive: true, force: true });
  db.prepare('DELETE FROM versions WHERE id=?').run(vid); json(res, 200, { ok: true });
});
on('POST', '/api/admin/versions/:vid/rescan', async (req, res, vid) => {
  const v = getVersion(vid); if (!v) return json(res, 404, { error: 'Version introuvable' });
  const s = await scan(v.sha256); saveScan(vid, s); json(res, 200, s);
});
on('DELETE', '/api/admin/shots/:sid', (req, res, sid) => {
  const s = /^[a-f0-9]{12}$/.test(sid) && db.prepare('SELECT file FROM shots WHERE id=?').get(sid); if (!s) return json(res, 404, { error: 'Capture introuvable' });
  fs.rmSync(path.join(DATA, 'shots', s.file), { force: true }); db.prepare('DELETE FROM shots WHERE id=?').run(sid); json(res, 200, { ok: true });
});

// ---------- Modération et statistiques ----------
on('GET', '/api/admin/reviews', (req, res) => json(res, 200, db.prepare(`SELECT r.rowid id, r.stars, r.comment, r.created_at createdAt, a.name app
  FROM reviews r JOIN apps a ON a.id=r.app_id WHERE r.approved=0 ORDER BY r.created_at`).all()));
on('POST', '/api/admin/reviews/:id/approve', (req, res, id) => { db.prepare('UPDATE reviews SET approved=1 WHERE rowid=?').run(+id); json(res, 200, { ok: true }); });
on('DELETE', '/api/admin/reviews/:id', (req, res, id) => { db.prepare('DELETE FROM reviews WHERE rowid=?').run(+id); json(res, 200, { ok: true }); });
on('GET', '/api/admin/stats', (req, res) => {
  const since = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  const rows = db.prepare('SELECT day, SUM(n) n FROM daily WHERE day>=? GROUP BY day').all(since), byDay = Object.fromEntries(rows.map(r => [r.day, r.n]));
  const days = Array.from({ length: 30 }, (_, i) => { const d = new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10); return { day: d, n: byDay[d] || 0 }; });
  const apps = db.prepare('SELECT a.name, COALESCE(SUM(d.n),0) n FROM apps a LEFT JOIN daily d ON d.app_id=a.id AND d.day>=? GROUP BY a.id ORDER BY n DESC').all(since);
  json(res, 200, { days, apps, pending: db.prepare('SELECT COUNT(*) n FROM reviews WHERE approved=0').get().n });
});

// ---------- Pages (avec aperçus de partage) ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png' };
function page(req, res, file, meta) {
  const html = fs.readFileSync(path.join(PUBLIC, file), 'utf8').replace('<!--META-->', [
    `<title>${escHtml(meta.title)}</title>`, `<meta name="description" content="${escHtml(meta.description)}">`,
    `<meta property="og:type" content="website">`, `<meta property="og:site_name" content="RAZ Store">`,
    `<meta property="og:title" content="${escHtml(meta.title)}">`, `<meta property="og:description" content="${escHtml(meta.description)}">`,
    `<meta property="og:url" content="${escHtml(originOf(req) + meta.path)}">`,
    meta.image ? `<meta property="og:image" content="${escHtml(originOf(req) + meta.image)}">` : '',
    `<meta name="twitter:card" content="summary">`].join('\n'));
  res.writeHead(200, { ...HEADERS, 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' }); res.end(html);
}
function serveStatic(req, res, p) {
  const m = p.match(/^\/app\/([a-f0-9]{12})$/);
  if (m) {
    const a = getApp(m[1]);
    return page(req, res, 'index.html', a ? { title: `${a.name} — RAZ Store`, description: a.tagline || `Téléchargez ${a.name}, vérifiée et signée.`, path: p, image: a.icon ? '/icon/' + a.id : null }
      : { title: 'RAZ Store', description: 'App introuvable', path: p });
  }
  if (p === '/') return page(req, res, 'index.html', { title: 'RAZ Store', description: 'Mes applications, signées et vérifiées avant d’arriver chez vous.', path: '/', image: '/icon.png' });
  if (p === '/admin') return page(req, res, 'admin.html', { title: 'Admin — RAZ Store', description: '', path: p });
  const fp = path.join(PUBLIC, path.normalize(p.slice(1)));
  if (!fp.startsWith(PUBLIC + path.sep) || /\.html$/.test(fp) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) return notFound(res);
  sendFile(res, fp, MIME[path.extname(fp)] || 'application/octet-stream', { 'Cache-Control': 'no-cache' });
}

http.createServer(async (req, res) => {
  try {
    if (limited(req, 'all', 400, 60e3)) return json(res, 429, { error: 'Trop de requêtes' });
    const { pathname } = new URL(req.url, 'http://localhost');
    if (req.method !== 'GET' && req.method !== 'HEAD') { // anti-CSRF
      const origin = req.headers.origin;
      if (origin && (origin === 'null' || new URL(origin).host !== req.headers.host)) return json(res, 403, { error: 'Origine refusée' });
    }
    if (pathname.startsWith('/api/admin/') && !isAdmin(req)) return json(res, 401, { error: 'Connexion requise' });
    for (const r of routes) {
      const m = r.method === req.method && pathname.match(r.re);
      if (m) return await r.fn(req, res, ...m.slice(1).map(decodeURIComponent));
    }
    if (req.method === 'GET') return serveStatic(req, res, pathname);
    json(res, 404, { error: 'Introuvable' });
  } catch (e) {
    const code = e.code === 413 || e.code === 400 ? e.code : 500;
    if (!res.headersSent) json(res, code, { error: code === 500 ? 'Erreur serveur' : e.message });
    if (code === 500) console.error(e);
  }
}).listen(PORT, () => console.log(`RAZ STORE → http://localhost:${PORT}`));
