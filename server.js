// RAZ STORE — serveur Node >= 22.13, sans dépendance externe.
// Deux modes : « local » (SQLite et fichiers sur disque) ou « cloud » (Vercel + base Turso + fichiers dans les releases GitHub),
// choisi par la présence de TURSO_DATABASE_URL.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { pipeline } = require('node:stream/promises');
const { Transform, Readable } = require('node:stream');
const zip = require('./lib/zip');
const totp = require('./lib/totp');
const backup = require('./lib/backup');
const push = require('./lib/push');
const mail = require('./lib/mail');
const axml = require('./lib/axml');
const DB = require('./lib/db');

// ---------- Configuration ----------
const env = process.env;
const CLOUD = !!env.TURSO_DATABASE_URL;
const PORT = +env.PORT || 3000;
const DATA = CLOUD ? path.join(os.tmpdir(), 'raz-store') : path.resolve(env.DATA_DIR || path.join(__dirname, 'data'));
const PUBLIC = path.join(__dirname, 'public');
const VT_KEY = env.VIRUSTOTAL_API_KEY || '';
const PUBLIC_URL = (env.PUBLIC_URL || '').replace(/\/$/, '');
const WEBAPP_HOST = (env.WEBAPP_HOST || '').toLowerCase();
const S3 = env.BACKUP_S3_ENDPOINT ? { endpoint: env.BACKUP_S3_ENDPOINT, bucket: env.BACKUP_S3_BUCKET, region: env.BACKUP_S3_REGION || 'auto',
  accessKey: env.BACKUP_S3_ACCESS_KEY, secretKey: env.BACKUP_S3_SECRET_KEY } : null;
const SMTP_URL = env.SMTP_URL || '', MAIL_FROM = env.MAIL_FROM || '', ADMIN_EMAIL = env.ADMIN_EMAIL || '';
const TG = env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID ? { token: env.TELEGRAM_BOT_TOKEN, chat: env.TELEGRAM_CHAT_ID } : null;
const GH_BACKUP = /^[\w.-]+\/[\w.-]+$/.test(env.BACKUP_GITHUB_REPO || '') && env.BACKUP_GITHUB_TOKEN ? { repo: env.BACKUP_GITHUB_REPO, token: env.BACKUP_GITHUB_TOKEN } : null;
const GH_SECRET = env.GITHUB_WEBHOOK_SECRET || '', GH_TOKEN = env.GITHUB_TOKEN || '';
const CRON_SECRET = env.CRON_SECRET || '';
const MAX_APP = 300 * 1024 * 1024, SHOT_LANG = v => ALL_LANGS.includes(v) ? v : null, MAX_VIDEO = 100 * 1024 * 1024, MAX_ICON = 1024 * 1024, MAX_SHOT = 3 * 1024 * 1024, MAX_SHOTS = 24;
const MAX_FORM = CLOUD ? 4 * 1024 * 1024 : MAX_ICON + MAX_SHOTS * MAX_SHOT + 65536; // Vercel limite une requête à 4,5 Mo
const SECURE_COOKIE = env.NODE_ENV === 'production' || CLOUD;
const RESERVED = new Set(['api', 'app', 'admin', 'play', 'download', 'icon', 'shot', 'video', 'dev', 'bientot', 'transparence', 'hors-ligne', 'bundle',
  'confirm', 'unsub', 'dev-photo', 'idees', 'mentions-legales', 'confidentialite', 'conditions', 'hooks', 'sitemap.xml', 'robots.txt', 'sw.js', 'fonts', 'feed']);
// Fichiers autorisés comme source externe : uniquement les releases GitHub (évite qu'on fasse appeler n'importe quelle adresse au serveur)
const GH_ORIGIN = env.NODE_ENV === 'test' && env.TEST_RELEASE_ORIGIN || 'https://github.com'; // remplaçable uniquement pendant les tests
const GH_RELEASE = new RegExp('^' + GH_ORIGIN.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&') + '\\/[\\w.-]+\\/[\\w.-]+\\/releases\\/download\\/[^?#]+$');
const fail = msg => { console.error(msg); if (require.main === module) process.exit(1); throw new Error(msg); };
if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 12) fail('ADMIN_PASSWORD manquant ou trop court (12 caractères minimum).');
if (CLOUD && (!env.SIGNING_KEY || !env.STORE_SALT)) fail('Mode cloud : SIGNING_KEY et STORE_SALT sont obligatoires (générez-les avec « npm run keys »).');
for (const d of CLOUD ? ['tmp'] : ['files', 'videos', 'tmp', 'backups']) fs.mkdirSync(path.join(DATA, d), { recursive: true });

// ---------- Base de données ----------
const db = CLOUD ? DB.turso(env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN) : DB.local(path.join(DATA, 'store.db'));
const q = sql => ({ get: (...a) => db.get(sql, ...a), all: (...a) => db.all(sql, ...a), run: (...a) => db.run(sql, ...a) });
const SCHEMA = `CREATE TABLE IF NOT EXISTS apps(id TEXT PRIMARY KEY, name TEXT NOT NULL, tagline TEXT, description TEXT, category TEXT,
  icon TEXT, downloads INTEGER DEFAULT 0, created_at TEXT, updated_at TEXT, slug TEXT, featured INTEGER DEFAULT 0, draft INTEGER DEFAULT 0,
  github_repo TEXT, beta_token TEXT, video TEXT);
CREATE TABLE IF NOT EXISTS versions(id TEXT PRIMARY KEY, app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, version TEXT, platform TEXT,
  filename TEXT, ext TEXT, size INTEGER, sha256 TEXT, signature TEXT, cert_sha256 TEXT, notes TEXT,
  scan_status TEXT, scan_detail TEXT, scanned_at TEXT, created_at TEXT, channel TEXT DEFAULT 'stable', published_at TEXT, notified INTEGER DEFAULT 0, url TEXT);
CREATE TABLE IF NOT EXISTS shots(id TEXT PRIMARY KEY, app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, file TEXT, pos INTEGER);
CREATE TABLE IF NOT EXISTS blobs(k TEXT PRIMARY KEY, data BLOB);
CREATE TABLE IF NOT EXISTS reviews(app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, voter TEXT, stars INTEGER CHECK(stars BETWEEN 1 AND 5),
  comment TEXT, approved INTEGER DEFAULT 0, created_at TEXT, reply TEXT, reply_at TEXT, PRIMARY KEY(app_id, voter));
CREATE TABLE IF NOT EXISTS reports(id INTEGER PRIMARY KEY, app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, reason TEXT, message TEXT, handled INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE IF NOT EXISTS daily(app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, day TEXT, n INTEGER DEFAULT 0, PRIMARY KEY(app_id, day));
CREATE TABLE IF NOT EXISTS dims(app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, day TEXT, kind TEXT, key TEXT, n INTEGER DEFAULT 0, PRIMARY KEY(app_id, day, kind, key));
CREATE TABLE IF NOT EXISTS sessions(sid TEXT PRIMARY KEY, expires INTEGER);
CREATE TABLE IF NOT EXISTS hits(k TEXT, t INTEGER);
CREATE INDEX IF NOT EXISTS hits_k ON hits(k, t);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, t TEXT, action TEXT, detail TEXT, ip TEXT);
CREATE TABLE IF NOT EXISTS settings(k TEXT PRIMARY KEY, v TEXT);
CREATE TABLE IF NOT EXISTS ideas(id TEXT PRIMARY KEY, title TEXT, pitch TEXT, author TEXT, stage TEXT DEFAULT 'pending', app_id TEXT, proposer TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS idea_votes(idea_id TEXT REFERENCES ideas(id) ON DELETE CASCADE, voter TEXT, week TEXT, season TEXT, n INTEGER DEFAULT 0, PRIMARY KEY(idea_id, voter, week));
CREATE TABLE IF NOT EXISTS visits(day TEXT, kind TEXT, key TEXT, n INTEGER DEFAULT 0, PRIMARY KEY(day, kind, key));
CREATE TABLE IF NOT EXISTS visitors(day TEXT, h TEXT, PRIMARY KEY(day, h));
CREATE TABLE IF NOT EXISTS upcoming(id TEXT PRIMARY KEY, name TEXT, tagline TEXT, eta TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS interest(upcoming_id TEXT REFERENCES upcoming(id) ON DELETE CASCADE, voter TEXT, PRIMARY KEY(upcoming_id, voter));
CREATE TABLE IF NOT EXISTS subs(id TEXT PRIMARY KEY, app_id TEXT REFERENCES apps(id) ON DELETE CASCADE, kind TEXT, target TEXT, keys TEXT,
  confirmed INTEGER DEFAULT 0, lang TEXT, created_at TEXT, UNIQUE(app_id, kind, target));
CREATE TABLE IF NOT EXISTS ledger(seq INTEGER PRIMARY KEY, t TEXT, event TEXT, data TEXT, prev TEXT, hash TEXT, sig TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS apps_slug ON apps(slug) WHERE slug IS NOT NULL`;
const setting = async k => (await q('SELECT v FROM settings WHERE k=?').get(k))?.v;
const setSetting = (k, v) => v == null ? q('DELETE FROM settings WHERE k=?').run(k) : q('INSERT INTO settings(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').run(k, String(v));

// ---------- Secrets ----------
let signKey, SALT;
if (CLOUD) { signKey = crypto.createPrivateKey(env.SIGNING_KEY.replace(/\\n/g, '\n')); SALT = env.STORE_SALT; }
else {
  const keyFile = path.join(DATA, 'signing-key.pem'), saltFile = path.join(DATA, 'salt');
  if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  if (!fs.existsSync(saltFile)) fs.writeFileSync(saltFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  signKey = crypto.createPrivateKey(fs.readFileSync(keyFile)); SALT = fs.readFileSync(saltFile, 'utf8');
}
const publicKey = crypto.createPublicKey(signKey);
const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
const keyFingerprint = crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex');
const ADMIN_HASH = crypto.scryptSync(env.ADMIN_PASSWORD, SALT, 64);
let VAPID;

// Préparation de la base (une fois par démarrage, ou par instance sur Vercel)
let ready;
const init = () => ready ||= (async () => {
  if (db.kind === 'local') db.raw.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000;');
  else await db.exec('PRAGMA foreign_keys=ON');
  // Migration des bases v3/v4 : colonnes ajoutées après coup (avant le schéma, qui crée un index sur slug)
  const cols = async t => (await db.all(`PRAGMA table_info(${t})`)).map(c => c.name);
  const add = async (t, c, def) => { const have = await cols(t); if (have.length && !have.includes(c)) await db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`); };
  for (const [t, c, d] of [['apps', 'slug', 'TEXT'], ['apps', 'featured', 'INTEGER DEFAULT 0'], ['apps', 'draft', 'INTEGER DEFAULT 0'], ['apps', 'github_repo', 'TEXT'],
    ['apps', 'beta_token', 'TEXT'], ['apps', 'video', 'TEXT'], ['versions', 'channel', "TEXT DEFAULT 'stable'"], ['versions', 'published_at', 'TEXT'],
    ['versions', 'notified', 'INTEGER DEFAULT 0'], ['versions', 'url', 'TEXT'], ['reviews', 'reply', 'TEXT'], ['reviews', 'reply_at', 'TEXT'], ['apps', 'i18n', 'TEXT'], ['shots', 'lang', 'TEXT'], ['versions', 'notes_i18n', 'TEXT']]) await add(t, c, d);
  await db.exec(SCHEMA);
  for (const [t, c] of [['apps', 'i18n'], ['shots', 'lang'], ['versions', 'notes_i18n'], ['apps', 'web_url']]) await add(t, c, 'TEXT');
  await db.exec('UPDATE versions SET published_at=created_at WHERE published_at IS NULL; UPDATE versions SET notified=1 WHERE notified IS NULL');
  // Anciennes images (v4 et avant) : copiées du disque vers la base
  if (!CLOUD) for (const [dir, rows] of [['icons', await db.all('SELECT icon f FROM apps WHERE icon IS NOT NULL')], ['shots', await db.all('SELECT file f FROM shots')]])
    for (const { f } of rows) { const fp = path.join(DATA, dir, f); if (fs.existsSync(fp)) { await putBlob(`${dir}/${f}`, fs.readFileSync(fp)); fs.rmSync(fp); } }
  // Ma note personnelle (5 étoiles) sur les apps déjà publiées, une seule fois
  if (!await setting('owner_reviews')) { await db.run("INSERT OR IGNORE INTO reviews(app_id,voter,stars,comment,approved,created_at) SELECT id,'owner',5,'',1,created_at FROM apps"); await setSetting('owner_reviews', '1'); }
  // Descriptions fournies dans seed/descriptions.json : appliquées une fois, seulement si la fiche n'en a pas
  const seedFile = path.join(__dirname, 'seed', 'descriptions.json');
  if (fs.existsSync(seedFile)) for (const [id, text] of Object.entries(JSON.parse(fs.readFileSync(seedFile, 'utf8')))) {
    const k = 'seed_desc_' + id; if (await setting(k)) continue;
    await db.run("UPDATE apps SET description=? WHERE id=? AND (description IS NULL OR description='')", String(text).slice(0, 4000), id); await setSetting(k, '1');
  }
  // Traductions fournies dans seed/i18n.json : appliquées une fois, seulement là où il n'y en a pas encore
  const i18nFile = path.join(__dirname, 'seed', 'i18n.json');
  for (const a of await q('SELECT id, name FROM apps WHERE slug IS NULL').all()) await q('UPDATE apps SET slug=? WHERE id=?').run(await autoSlug(a.name, a.id), a.id);
  // Versions bloquées avec l'ancienne règle (dès 1 alerte) : reclassées selon le seuil actuel
  for (const v of await q("SELECT id, scan_detail FROM versions WHERE scan_status='flagged'").all()) {
    const d = JSON.parse(v.scan_detail || '{}'), st = d.real !== undefined ? scanStatus(d.real, d.malicious || 0) : d.engines ? scanStatus(d.engines.filter(e => !e.endsWith('[ignoré]')).length, d.malicious || 0) : (d.malicious || 0) >= 3 ? 'flagged' : 'minor';
    if (st !== 'flagged') await q('UPDATE versions SET scan_status=?, scan_detail=? WHERE id=?').run(st, JSON.stringify({ ...d, status: st }), v.id);
  }
  if (fs.existsSync(i18nFile) && !await setting('seed_i18n_1')) {
    const seed = JSON.parse(fs.readFileSync(i18nFile, 'utf8'));
    for (const [id, tr] of Object.entries(seed.apps || {})) await db.run("UPDATE apps SET i18n=? WHERE id=? AND (i18n IS NULL OR i18n='' OR i18n='{}')", JSON.stringify(tr), id);
    const dev = JSON.parse(await setting('developer') || '{}'); if (seed.developer && !dev.i18n) await setSetting('developer', JSON.stringify({ ...dev, i18n: seed.developer }));
    await setSetting('seed_i18n_1', '1');
  }
  if (!await setting('ideas_from_upcoming')) { await db.run("INSERT OR IGNORE INTO ideas(id,title,pitch,author,stage,created_at,updated_at) SELECT id,name,COALESCE(tagline,''),'','building',created_at,created_at FROM upcoming"); await setSetting('ideas_from_upcoming', '1'); }
  if (!await setting('vapid')) await setSetting('vapid', JSON.stringify(push.generateVapid()));
  VAPID = JSON.parse(await setting('vapid'));
})();

// ---------- Petits fichiers (icônes, captures, apps web) : dans la base, pour marcher partout ----------
const putBlob = (k, data) => q('INSERT INTO blobs(k,data) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET data=excluded.data').run(k, data);
const getBlob = async k => (await q('SELECT data FROM blobs WHERE k=?').get(k))?.data;
const dropBlobs = prefix => q("DELETE FROM blobs WHERE k=? OR substr(k,1,length(?))=?").run(prefix, prefix + '/', prefix + '/');

// ---------- Utilitaires ----------
const PLATFORM = { '.apk': 'Android', '.aab': 'Android', '.exe': 'Windows', '.msi': 'Windows', '.dmg': 'macOS', '.pkg': 'macOS', '.deb': 'Linux', '.appimage': 'Linux', '.zip': 'Autre' };
const IMAGES = { '.png': b => b.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])), '.jpg': b => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  '.webp': b => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' };
const IMAGE_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const VIDEOS = { '.mp4': b => b.subarray(4, 8).toString() === 'ftyp', '.webm': b => b.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) };
const VIDEO_MIME = { '.mp4': 'video/mp4', '.webm': 'video/webm' };
const bad = (msg, code = 400) => Object.assign(new Error(msg), { code });
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim().slice(0, n);
const escHtml = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const newId = () => crypto.randomBytes(6).toString('hex');
const isId = id => /^[a-f0-9]{12}$/.test(id);
const now = () => new Date().toISOString();
const today = () => now().slice(0, 10);
const hashSid = sid => crypto.createHash('sha256').update(String(sid)).digest('hex');
const trustProxy = !!env.TRUST_PROXY || CLOUD;
const ipOf = req => (trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || req.socket?.remoteAddress || '';
const protoOf = req => trustProxy && req.headers['x-forwarded-proto'] === 'https' ? 'https' : SECURE_COOKIE ? 'https' : 'http';
const originOf = req => PUBLIC_URL || `${protoOf(req)}://${req.headers.host}`;
const ORIGIN = () => PUBLIC_URL || `http://localhost:${PORT}`;
const voterId = req => crypto.createHmac('sha256', SALT).update(ipOf(req)).digest('hex').slice(0, 32);
const audit = (req, action, detail = '') => q('INSERT INTO audit(t,action,detail,ip) VALUES(?,?,?,?)').run(now(), action, clean(detail, 300), req ? ipOf(req) : 'système');
async function checkImage(blob, max) {
  const buf = Buffer.from(await blob.arrayBuffer()), ext = path.extname(String(blob.name)).toLowerCase().replace('.jpeg', '.jpg');
  if (!IMAGES[ext] || !IMAGES[ext](buf) || buf.length > max) throw bad(`Image refusée : PNG, JPG ou WebP de ${max / 1048576} Mo maximum`);
  return { buf, ext };
}
const readHead = (fp, n) => { const fd = fs.openSync(fp, 'r'); try { const b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, 0); return b; } finally { fs.closeSync(fd); } };

// ---------- Limites de débit ----------
const buckets = new Map();
async function limited(req, name, max, ms, persist = false) {
  const k = name + ':' + ipOf(req), t = Date.now();
  if (persist) {
    await q('DELETE FROM hits WHERE k=? AND t<?').run(k, t - ms); await q('INSERT INTO hits(k,t) VALUES(?,?)').run(k, t);
    return (await q('SELECT COUNT(*) n FROM hits WHERE k=?').get(k)).n > max;
  }
  const list = (buckets.get(k) || []).filter(x => t - x < ms); list.push(t); buckets.set(k, list); return list.length > max;
}

// ---------- Sessions ----------
const cookie = req => Object.fromEntries(String(req.headers.cookie || '').split(';').map(c => c.trim().split('=')).filter(p => p[1]));
async function isAdmin(req) {
  if (req._admin === undefined) { const sid = cookie(req).sid; req._admin = !!sid && !!await q('SELECT 1 FROM sessions WHERE sid=? AND expires>?').get(hashSid(sid), Date.now()); }
  return req._admin;
}
async function newSession() {
  const sid = crypto.randomBytes(32).toString('base64url'); await q('INSERT INTO sessions(sid,expires) VALUES(?,?)').run(hashSid(sid), Date.now() + 4 * 3600e3);
  return `sid=${sid}; HttpOnly; SameSite=Strict; Path=/; Max-Age=14400${SECURE_COOKIE ? '; Secure' : ''}`;
}

// ---------- Alertes pour l'admin (Telegram et/ou email) ----------
async function alertAdmin(text) {
  const jobs = [];
  if (TG) jobs.push(fetch(`https://api.telegram.org/bot${TG.token}/sendMessage`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: TG.chat, text: 'RAZ Store · ' + text, disable_web_page_preview: true }) }));
  if (SMTP_URL && ADMIN_EMAIL) jobs.push(mail.sendMail(SMTP_URL, { from: MAIL_FROM, to: ADMIN_EMAIL, subject: 'RAZ Store · alerte', text }));
  for (const r of await Promise.allSettled(jobs)) if (r.status === 'rejected') console.error('Alerte :', r.reason?.message);
}

// ---------- Journal public de transparence (chaîné et signé) ----------
let ledgerLock = Promise.resolve();
function ledgerAdd(event, data) {
  return ledgerLock = ledgerLock.then(async () => {
    const last = await q('SELECT hash FROM ledger ORDER BY seq DESC LIMIT 1').get(), prev = last?.hash || '0'.repeat(64), t = now();
    const hash = crypto.createHash('sha256').update(JSON.stringify({ t, event, data, prev })).digest('hex');
    await q('INSERT INTO ledger(t,event,data,prev,hash,sig) VALUES(?,?,?,?,?,?)').run(t, event, JSON.stringify(data), prev, hash, crypto.sign(null, Buffer.from(hash), signKey).toString('base64'));
  }).catch(e => console.error('Journal :', e.message));
}

// ---------- VirusTotal ----------
async function scan(sha256, file) {
  if (!VT_KEY) return { status: 'unconfigured' };
  const h = { 'x-apikey': VT_KEY };
  try {
    const r = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, { headers: h });
    if (r.status === 404) {
      if (file && fs.existsSync(file)) {
        const big = fs.statSync(file).size > 32 * 1024 * 1024;
        const url = big ? (await (await fetch('https://www.virustotal.com/api/v3/files/upload_url', { headers: h })).json()).data : 'https://www.virustotal.com/api/v3/files';
        const fd = new FormData(); fd.append('file', await fs.openAsBlob(file), 'upload');
        if (!(await fetch(url, { method: 'POST', headers: h, body: fd })).ok) return { status: 'error' };
      }
      return { status: 'pending' };
    }
    if (!r.ok) return { status: 'error' };
    const at = (await r.json()).data.attributes, s = at.last_analysis_stats;
    const hits = Object.entries(at.last_analysis_results || {}).filter(([, x]) => x.category === 'malicious');
    const real = hits.filter(([k, x]) => realHit(k, x.result));
    return { status: scanStatus(real.length, hits.length), malicious: s.malicious, suspicious: s.suspicious, total: s.harmless + s.undetected + s.malicious + s.suspicious,
      real: real.length, engines: hits.map(([k, x]) => k + (x.result ? ' (' + x.result + ')' : '') + (realHit(k, x.result) ? '' : ' [ignoré]')).slice(0, 10) };
  } catch { return { status: 'error' }; }
}
const { realHit, scanStatus } = require('./lib/scan-rules');
// Version hébergée sur GitHub : si VirusTotal ne connaît pas le fichier, on le télécharge pour le lui envoyer
async function scanVersion(v, upload = true) {
  if (!v.url) return scan(v.sha256, versionFile(v));
  let s = await scan(v.sha256, null); if (s.status !== 'pending' || !upload) return s;
  const t = await fetchRelease(v.url, MAX_APP); try { s = await scan(v.sha256, t.fp); } finally { dropTmp(t.fp); } return s;
}
async function saveScan(vid, s) {
  const before = await q('SELECT scan_status, app_id, version, platform FROM versions WHERE id=?').get(vid);
  await q('UPDATE versions SET scan_status=?, scan_detail=?, scanned_at=? WHERE id=?').run(s.status, JSON.stringify(s), now(), vid);
  if (s.status === 'minor' && before?.scan_status !== 'minor') {
    const a = await getApp(before.app_id);
    alertAdmin(`ℹ️ ${a?.name} ${before.platform} ${before.version} : ${s.malicious} antivirus sur ${s.total} a émis une alerte (${(s.engines || []).join(', ')}). Téléchargement maintenu (faux positif probable).`);
  }
  if (s.status === 'flagged' && before?.scan_status !== 'flagged') {
    const a = await getApp(before.app_id);
    await ledgerAdd('blocage antivirus', { app: a?.name, version: before.version, platform: before.platform, malicious: s.malicious });
    alertAdmin(`⚠️ Menace détectée sur ${a?.name} ${before.platform} ${before.version} (${s.malicious} malveillant). Téléchargement bloqué.`);
  }
}
const versionFile = v => path.join(DATA, 'files', v.id + v.ext);

// ---------- Visibilité : brouillons, bêta, publication programmée ----------
// Une app se retrouve par son identifiant ou par son nom d'adresse (ex. « myphd-journey »)
const getApp = async id => isId(id) ? q('SELECT * FROM apps WHERE id=?').get(id) : /^[a-z0-9][a-z0-9-]{0,29}$/.test(String(id)) ? q('SELECT * FROM apps WHERE slug=?').get(id) : undefined;
const appPath = a => '/app/' + (a.slug || a.id);
// Nom d'adresse tiré du nom de l'app : minuscules, sans accents, tirets ; unique (suffixe -2, -3… si besoin)
async function autoSlug(name, id) {
  const base = String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 26).replace(/-+$/, '') || 'app';
  for (let i = 1; i < 50; i++) { const c = i === 1 ? base : `${base}-${i}`;
    if (slugOk(c) && !isId(c) && !await q('SELECT 1 FROM apps WHERE slug=? AND id<>?').get(c, id)) return c; }
  return null;
}
const getVersion = async id => isId(id) ? q('SELECT * FROM versions WHERE id=?').get(id) : undefined;
const isLive = v => v.published_at <= now();
async function versionsOf(appId, { beta = false, admin = false } = {}) {
  return (await q('SELECT * FROM versions WHERE app_id=? ORDER BY created_at DESC').all(appId))
    .filter(v => admin || (isLive(v) && (v.channel !== 'beta' || beta)));
}
const latestBuilds = versions => { const out = []; for (const v of versions) if (!out.some(b => b.platform === v.platform && b.channel === v.channel)) out.push(v); return out; };
const canSee = async (a, req) => !!a && (!a.draft || await isAdmin(req));

// ---------- Mise en forme ----------
const pubVersion = v => ({ id: v.id, version: v.version, platform: v.platform, channel: v.channel, filename: v.filename, size: v.size, sha256: v.sha256,
  signature: v.signature, cert: v.cert_sha256, notes: v.notes, notesI18n: JSON.parse(v.notes_i18n || '{}'), scan: { status: v.scan_status, ...JSON.parse(v.scan_detail || '{}') }, external: !!v.url,
  createdAt: v.published_at || v.created_at, scheduled: !isLive(v) ? v.published_at : undefined });
const ratingOf = id => q('SELECT ROUND(AVG(stars),1) avg, COUNT(*) n FROM reviews WHERE app_id=?').get(id);
// Traductions du contenu : { en: { tagline, description }, mg: {…}, fr: {…} } ; le texte de base sert de repli
// Langues proposées aux visiteurs ; ALL_LANGS garde aussi le malgache (désactivé) pour ne pas perdre ses textes enregistrés
const LANGS = ['fr', 'en'], ALL_LANGS = ['fr', 'en', 'mg'];
const i18nOf = (raw, full) => { const o = JSON.parse(raw || '{}'); if (!full) for (const l in o) delete o[l].description; return o; };
const readI18n = (get, keys, max) => Object.fromEntries(ALL_LANGS.map(l => [l, Object.fromEntries(keys.map(k => [k, clean(get(k + '_' + l), max[k])]).filter(([, v]) => v))]).filter(([, v]) => Object.keys(v).length));
async function pubApp(a, { full = false, beta = false, admin = false } = {}) {
  const [r, vs, shots] = await Promise.all([ratingOf(a.id), versionsOf(a.id, { beta, admin }), q('SELECT id, lang FROM shots WHERE app_id=? ORDER BY pos').all(a.id)]);
  const versions = vs.map(pubVersion);
  const builds = latestBuilds(versions.filter(v => !v.scheduled)).sort((x, y) => (x.channel === 'beta') - (y.channel === 'beta'));
  const out = { id: a.id, name: a.name, slug: a.slug, tagline: a.tagline, category: a.category, hasIcon: !!a.icon, hasVideo: !!a.video,
    featured: !!a.featured, draft: !!a.draft, downloads: a.downloads, rating: r.avg, votes: r.n, createdAt: a.created_at, updatedAt: a.updated_at,
    // App web hébergée ailleurs : un bouton « Ouvrir » vers son adresse, en plus des éventuels fichiers
    builds: [...(a.web_url ? [{ id: 'web-' + a.id, platform: 'Web', href: a.web_url, channel: 'stable', scan: { status: 'external' } }] : []), ...builds.filter(b => b.channel !== 'beta' && !(a.web_url && b.platform === 'Web'))], webUrl: a.web_url || null, betaBuilds: beta || admin ? builds.filter(b => b.channel === 'beta') : [], shots: shots.map(s => s.id), shotLangs: Object.fromEntries(shots.filter(s => s.lang).map(s => [s.id, s.lang])), i18n: i18nOf(a.i18n, full) };
  if (full) Object.assign(out, { description: a.description, versions });
  if (admin) Object.assign(out, { betaToken: a.beta_token, githubRepo: a.github_repo });
  return out;
}
const UA_DEVICE = ua => /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Macintosh/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : 'Autre';
const countryOf = req => { const v = req.headers['x-vercel-ip-country']; if (/^[A-Z]{2}$/.test(v || '')) return v;
  const m = String(req.headers['accept-language'] || '').match(/^[a-z]{2,3}-([A-Z]{2})/i); return m ? m[1].toUpperCase() : '??'; };
// Mesure d'audience sans cookie : totaux par jour ; l'empreinte du visiteur (IP + navigateur + jour, avec clé secrète) est effacée chaque jour
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|python|curl|wget/i;
async function countVisit(req, b) {
  const ua = String(req.headers['user-agent'] || ''); if (BOT.test(ua) || b.wd) return;
  const d = today(), p = String(b.p || '/').replace(/\?.*$/, '').slice(0, 80), add = (k, v) => q('INSERT INTO visits(day,kind,key,n) VALUES(?,?,?,1) ON CONFLICT(day,kind,key) DO UPDATE SET n=n+1').run(d, k, String(v).slice(0, 80));
  let ref = '(direct)'; try { const h = new URL(String(b.r || '')).hostname.replace(/^www\./, ''); if (h && h !== new URL(ORIGIN()).hostname) ref = h; } catch {}
  const h = crypto.createHmac('sha256', SALT).update(d + '|' + ipOf(req) + '|' + ua).digest('hex').slice(0, 24);
  const fresh = (await q('INSERT OR IGNORE INTO visitors(day,h) VALUES(?,?)').run(d, h)).changes;
  await Promise.all([add('pv', ''), add('path', p), fresh && add('uv', ''), fresh && add('ref', ref), fresh && add('country', countryOf(req)), fresh && add('device', UA_DEVICE(ua)),
    fresh && LANGS.includes(b.l) && add('lang', b.l)].filter(Boolean));
}
async function countDownload(req, appId) {
  const d = today(), dim = 'INSERT INTO dims(app_id,day,kind,key,n) VALUES(?,?,?,?,1) ON CONFLICT(app_id,day,kind,key) DO UPDATE SET n=n+1';
  await Promise.all([q('UPDATE apps SET downloads=downloads+1 WHERE id=?').run(appId),
    q('INSERT INTO daily(app_id,day,n) VALUES(?,?,1) ON CONFLICT(app_id,day) DO UPDATE SET n=n+1').run(appId, d),
    q(dim).run(appId, d, 'country', countryOf(req)), q(dim).run(appId, d, 'device', UA_DEVICE(req.headers['user-agent']))]);
}

// ---------- Abonnés : notification d'une nouvelle version ----------
// Textes produits par le serveur (pages, e-mails, balises pour les moteurs de recherche), en trois langues
const STR = {
  fr: { avail: t => `${t} est disponible`, availLong: t => `${t} est disponible sur RAZ Store.`, newVer: 'Nouvelle version disponible', unsub: 'Se désabonner',
    confirmSubj: n => `Confirmez votre abonnement à ${n}`, confirmText: (n, u) => `Pour recevoir un email à chaque nouvelle version de ${n}, confirmez ici :\n${u}\n\nSi vous n'avez rien demandé, ignorez ce message.`,
    confirmed: 'Abonnement confirmé', confirmedT: 'Vous recevrez un email à chaque nouvelle version.', badLink: 'Lien invalide', badLinkT: 'Ce lien a expiré.',
    unsubbed: 'Désabonné', unsubbedT: 'Vous ne recevrez plus d’emails pour cette app.', back: 'Retour au store', notFound: 'Introuvable', appNotFound: 'App introuvable',
    homeD: 'Apps That Matter : mes applications Android et web, vérifiées, signées et analysées par antivirus avant d’arriver chez vous.', dl: n => `Téléchargez ${n}, vérifiée et signée.`, browser: 'Navigateur web',
    spa: { '/mentions-legales': ['Mentions légales', 'Éditeur, contact et hébergement de RAZ Store.'], '/confidentialite': ['Confidentialité', 'Les données collectées par RAZ Store, pourquoi, et comment exercer vos droits.'], '/conditions': ['Conditions d’utilisation', 'Règles d’utilisation de RAZ Store, des avis et du jeu des idées.'], '/idees': ['Idées', 'Proposez l’app dont vous avez besoin et misez vos jetons sur les idées des autres : la gagnante de la saison sera construite.'], '/dev': ['Le développeur', 'Qui publie ces applications, et comment vérifier que ce sont bien les miennes.'],
      '/transparence': ['Journal public', 'Chaque publication et chaque retrait, horodatés, chaînés et signés.'], '/hors-ligne': ['Pack hors-ligne', 'Téléchargez plusieurs apps en un fichier et vérifiez un fichier reçu, même sans internet.'] } },
  en: { avail: t => `${t} is available`, availLong: t => `${t} is available on RAZ Store.`, newVer: 'New version available', unsub: 'Unsubscribe',
    confirmSubj: n => `Confirm your subscription to ${n}`, confirmText: (n, u) => `To get an email for every new version of ${n}, confirm here:\n${u}\n\nIf you didn't ask for this, ignore this message.`,
    confirmed: 'Subscription confirmed', confirmedT: 'You will get an email for every new version.', badLink: 'Invalid link', badLinkT: 'This link has expired.',
    unsubbed: 'Unsubscribed', unsubbedT: 'You will no longer get emails for this app.', back: 'Back to the store', notFound: 'Not found', appNotFound: 'App not found',
    homeD: 'Apps That Matter: my Android and web apps, verified, signed and scanned by antivirus before they reach you.', dl: n => `Download ${n}, verified and signed.`, browser: 'Web browser',
    spa: { '/mentions-legales': ['Legal notice', 'Publisher, contact and hosting of RAZ Store.'], '/confidentialite': ['Privacy', 'The data RAZ Store collects, why, and how to exercise your rights.'], '/conditions': ['Terms of use', 'Rules for using RAZ Store, reviews and the ideas game.'], '/idees': ['Ideas', 'Suggest the app you need and bet your tokens on other people’s ideas: the season’s winner gets built.'], '/dev': ['The developer', 'Who publishes these apps, and how to check they really are mine.'],
      '/transparence': ['Public log', 'Every release and every removal, timestamped, chained and signed.'], '/hors-ligne': ['Offline pack', 'Download several apps in one file and check a file you received, even without internet.'] } },
  mg: { avail: t => `Efa misy i ${t}`, availLong: t => `Efa misy ao amin'ny RAZ Store i ${t}.`, newVer: 'Misy dikan-teny vaovao', unsub: 'Hiala amin’ny famandrihana',
    confirmSubj: n => `Hamafiso ny famandrihanao an'i ${n}`, confirmText: (n, u) => `Mba handraisana mailaka isaky ny misy dikan-teny vaovaon'i ${n}, hamafiso eto:\n${u}\n\nRaha tsy nangataka ianao dia aza raharahiana ity hafatra ity.`,
    confirmed: 'Voamafy ny famandrihana', confirmedT: 'Handray mailaka ianao isaky ny misy dikan-teny vaovao.', badLink: 'Rohy tsy mety', badLinkT: 'Lany daty ity rohy ity.',
    unsubbed: 'Nialanao ny famandrihana', unsubbedT: 'Tsy handray mailaka momba ity fampiharana ity intsony ianao.', back: 'Hiverina amin’ny store', notFound: 'Tsy hita', appNotFound: 'Tsy hita ny fampiharana',
    homeD: 'Apps That Matter: ireo fampiharana Android sy web noforoniko, voamarina, voasonia ary nojerena antivirus alohan’ny hahatongavany aminao.', dl: n => `Ampidino i ${n}, voamarina sy voasonia.`, browser: 'Navigateur web',
    spa: { '/mentions-legales': ['Fampahafantarana ara-dalàna', 'Mpamoaka, fifandraisana ary fampiantranoana ny RAZ Store.'], '/confidentialite': ['Fiarovana ny angona', 'Ny angona angonin’ny RAZ Store, ny antony, ary ny fomba hampiharana ny zonao.'], '/conditions': ['Fepetra fampiasana', 'Fitsipika amin’ny fampiasana ny RAZ Store, ny hevitra ary ny lalao hevitra.'], '/idees': ['Hevitra', 'Atolory ny fampiharana ilainao ary apetraho amin’ny hevitry ny hafa ny jetonao: ny mpandresy amin’ny vanim-potoana no hamboarina.'], '/dev': ['Ny mpamorona', 'Iza no mamoaka ireo fampiharana ireo, ary ahoana no hanamarinana fa ahy tokoa izy ireo.'],
      '/transparence': ['Diary ho an’ny daholobe', 'Ny famoahana sy fanesorana rehetra, misy daty, mifamatotra ary voasonia.'], '/hors-ligne': ['Pack tsy misy internet', 'Ampidino rakitra iray misy fampiharana maromaro ary hamarino ny rakitra azonao, na tsy misy internet aza.'] } } };
const S = l => STR[LANGS.includes(l) ? l : 'fr'];
const loc = (a, l) => { const t = JSON.parse(a.i18n || '{}')[l] || {}; return { ...a, tagline: t.tagline || a.tagline, description: t.description || a.description }; };
const notesIn = (v, l) => JSON.parse(v.notes_i18n || '{}')[l] || v.notes || '';
async function notifySubscribers(v) {
  const a = await getApp(v.app_id); if (!a || a.draft) return;
  const title = `${a.name} ${v.version}`;
  for (const s of await q('SELECT * FROM subs WHERE app_id=? AND confirmed=1').all(a.id)) {
    const L = S(s.lang), lq = LANGS.includes(s.lang) && s.lang !== 'fr' ? '?lang=' + s.lang : '', url = `${ORIGIN()}${appPath(a)}${lq}`, notes = notesIn(v, s.lang), body = notes.split('\n')[0].slice(0, 120) || L.newVer;
    try {
      if (s.kind === 'push') {
        const st = await push.send({ endpoint: s.target, keys: JSON.parse(s.keys) }, { title, body, url, icon: a.icon ? `/icon/${a.id}` : '/icon-192.png' }, VAPID, MAIL_FROM ? 'mailto:' + MAIL_FROM : ORIGIN());
        if (st === 404 || st === 410) await q('DELETE FROM subs WHERE id=?').run(s.id);
      } else if (SMTP_URL) {
        await mail.sendMail(SMTP_URL, { from: MAIL_FROM, to: s.target, subject: L.avail(title),
          text: `${L.availLong(title)}\n\n${notes}\n\n${url}\n\n${L.unsub} : ${ORIGIN()}/unsub/${s.id}` });
      }
    } catch (e) { console.error('Notification :', e.message); }
  }
}
// Mise en ligne : immédiate, ou à l'heure programmée (vérifiée au plus une fois par minute, à l'occasion d'une visite)
let lastLive = 0;
async function goLive(force = false) {
  if (!force && Date.now() - lastLive < 60e3) return; lastLive = Date.now();
  for (const v of await q('SELECT * FROM versions WHERE notified=0 AND published_at<=? ORDER BY published_at').all(now())) {
    if (!(await q('UPDATE versions SET notified=1 WHERE id=? AND notified=0').run(v.id)).changes) continue; // déjà traitée par une autre instance
    const a = await getApp(v.app_id);
    await ledgerAdd('publication', { app: a?.name, appId: v.app_id, version: v.version, platform: v.platform, channel: v.channel, sha256: v.sha256, cert: v.cert_sha256 || undefined });
    await q('UPDATE apps SET updated_at=? WHERE id=?').run(now(), v.app_id);
    if (v.channel === 'stable') await notifySubscribers(v);
  }
}

// ---------- Tâches de fond (toutes les heures en local, chaque jour via Vercel Cron) ----------
async function maintenance() {
  await q('DELETE FROM sessions WHERE expires<?').run(Date.now());
  await q('DELETE FROM hits WHERE t<?').run(Date.now() - 864e5);
  await q('DELETE FROM visitors WHERE day<?').run(today());
  await q('DELETE FROM subs WHERE confirmed=0 AND created_at<?').run(new Date(Date.now() - 3 * 864e5).toISOString());
  for (const f of fs.readdirSync(path.join(DATA, 'tmp'))) { const fp = path.join(DATA, 'tmp', f); try { if (Date.now() - fs.statSync(fp).mtimeMs > 864e5) fs.rmSync(fp, { recursive: true, force: true }); } catch {} }
  for (const [k, v] of buckets) if (Date.now() - v[v.length - 1] > 3600e3) buckets.delete(k);
  await goLive(true);
  if (VT_KEY) {
    const due = await q(`SELECT * FROM versions WHERE scan_status IN ('pending','error','unconfigured') OR scanned_at < ? ORDER BY scanned_at LIMIT 4`).all(new Date(Date.now() - 864e5).toISOString());
    for (const v of due) await saveScan(v.id, v.url ? await scanVersion(v, v.scan_status !== 'pending').catch(() => ({ status: 'error' })) : await scan(v.sha256, v.scan_status === 'error' ? versionFile(v) : null));
  }
  const lastGh = await setting('last_gh_backup');
  if (GH_BACKUP && (!lastGh || Date.now() - Date.parse(lastGh) >= 6.5 * 864e5)) await githubBackup().catch(e => console.error('Sauvegarde GitHub :', e.message));
  if (!CLOUD && await setting('last_backup') !== today()) await dailyBackup().catch(e => { console.error('Sauvegarde :', e.message); alertAdmin('Échec de la sauvegarde : ' + e.message); });
}
// Sauvegarde hebdomadaire chiffrée vers un dépôt GitHub privé (AES-256-GCM, clé dérivée de STORE_SALT ; à relire avec scripts/decrypt-backup.js)
async function encryptedBackup() {
  const snap = await snapshotDb();
  try { const key = crypto.createHash('sha256').update('raz-backup:' + SALT).digest(), iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key, iv);
    return Buffer.concat([Buffer.from('RAZB1'), iv, c.update(zlib.gzipSync(fs.readFileSync(snap))), c.final(), c.getAuthTag()]); }
  finally { fs.rmSync(snap, { force: true }); }
}
async function githubBackup() {
  {
    const body = await encryptedBackup();
    const gh = (p, o = {}) => fetch(`https://api.github.com/repos/${GH_BACKUP.repo}/contents/${p}`, { ...o, headers: { Authorization: 'Bearer ' + GH_BACKUP.token, Accept: 'application/vnd.github+json', 'User-Agent': 'raz-store', ...(o.body ? { 'Content-Type': 'application/json' } : {}) } });
    const name = `backups/store-${today()}.json.gz.enc`, put = await gh(name, { method: 'PUT', body: JSON.stringify({ message: 'Sauvegarde ' + today(), content: body.toString('base64') }) });
    if (!put.ok && put.status !== 422) throw new Error(`GitHub ${put.status} : ${(await put.text()).slice(0, 200)}`);
    const list = await gh('backups'); if (list.ok) for (const f of (await list.json()).filter(f => /^store-.*\.enc$/.test(f.name)).sort((a, b) => b.name.localeCompare(a.name)).slice(8))
      await gh(f.path, { method: 'DELETE', body: JSON.stringify({ message: 'Ancienne sauvegarde retirée', sha: f.sha }) });
    await setSetting('last_gh_backup', today());
  }
}
// Copie de la base en local (VACUUM INTO) ; en cloud, export JSON de toutes les tables
async function snapshotDb() {
  const fp = path.join(DATA, 'tmp', `snapshot-${newId()}.${CLOUD ? 'json' : 'db'}`);
  if (!CLOUD) { await db.exec(`VACUUM INTO '${fp.replace(/'/g, "''")}'`); return fp; }
  const out = {};
  for (const { name } of await db.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT IN ('hits','sessions')"))
    out[name] = (await db.all(`SELECT * FROM "${name}"`)).map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Buffer.isBuffer(v) ? { base64: v.toString('base64') } : v])));
  fs.writeFileSync(fp, JSON.stringify({ format: 'raz-store-export-1', created: now(), tables: out })); return fp;
}
const backupFiles = snap => CLOUD ? [['store.json', snap]] : [['store.db', snap], ['signing-key.pem', path.join(DATA, 'signing-key.pem')], ['salt', path.join(DATA, 'salt')],
  ...['files', 'videos'].flatMap(d => backup.walk(path.join(DATA, d), d))];
async function dailyBackup() {
  const dir = path.join(DATA, 'backups'), snap = await snapshotDb();
  fs.renameSync(snap, path.join(dir, `store-${today()}.db`));
  for (const f of fs.readdirSync(dir).sort().reverse().slice(7)) fs.rmSync(path.join(dir, f), { force: true });
  if (S3) {
    const snap2 = await snapshotDb(), archive = path.join(DATA, 'tmp', `backup-${newId()}.tar.gz`);
    try { await pipeline(backup.tarGz(backupFiles(snap2)), fs.createWriteStream(archive)); await backup.s3Put(S3, `raz-store-${today()}.tar.gz`, archive); }
    finally { fs.rmSync(snap2, { force: true }); fs.rmSync(archive, { force: true }); }
  }
  await setSetting('last_backup', today());
}

// ---------- HTTP ----------
const GH_MEDIA = CLOUD ? ' https://github.com https://objects.githubusercontent.com https://release-assets.githubusercontent.com' : '';
const HEADERS = {
  'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self'${GH_MEDIA}; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()', 'Cross-Origin-Opener-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
};
const json = (res, code, body, extra = {}) => { res.writeHead(code, { ...HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Raz-Version': SITE_VERSION, ...extra }); res.end(JSON.stringify(body)); };
const sendFile = (res, fp, type, extra = {}) => { res.writeHead(200, { ...HEADERS, 'Content-Type': type, ...extra }); fs.createReadStream(fp).pipe(res); };
const sendBuf = (res, buf, type, extra = {}) => { res.writeHead(200, { ...HEADERS, 'Content-Type': type, 'Content-Length': buf.length, ...extra }); res.end(buf); };
const notFound = res => { res.writeHead(404, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Introuvable'); };
const redirect = (res, to, code = 302) => { res.writeHead(code, { Location: to }); res.end(); };
async function readBody(req, limit) {
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw bad('Envoi trop volumineux', 413); chunks.push(c); }
  return Buffer.concat(chunks);
}
async function readJson(req, limit = 8192) { try { return JSON.parse((await readBody(req, limit)).toString() || '{}'); } catch { return {}; } }
// Écriture en flux vers un fichier temporaire, empreinte calculée au passage
async function streamToTmp(source, max) {
  const token = crypto.randomBytes(16).toString('hex'), fp = path.join(DATA, 'tmp', token), hash = crypto.createHash('sha256'); let size = 0;
  const meter = new Transform({ transform(chunk, _, cb) { size += chunk.length; if (size > max) return cb(bad(`Fichier trop volumineux (${max / 1048576} Mo maximum)`, 413)); hash.update(chunk); cb(null, chunk); } });
  try { await pipeline(source, meter, fs.createWriteStream(fp, { mode: 0o600 })); }
  catch (e) { fs.rmSync(fp, { force: true }); throw e.code === 413 ? e : bad('Envoi interrompu'); }
  if (!size) { fs.rmSync(fp, { force: true }); throw bad('Fichier vide'); }
  const meta = { size, sha256: hash.digest('hex') }; fs.writeFileSync(fp + '.json', JSON.stringify(meta));
  return { token, fp, ...meta };
}
const tmpOf = token => { if (!/^[a-f0-9]{32}$/.test(token) || !fs.existsSync(path.join(DATA, 'tmp', token + '.json'))) throw bad('Envoi expiré, renvoyez le fichier'); const fp = path.join(DATA, 'tmp', token); return { fp, ...JSON.parse(fs.readFileSync(fp + '.json', 'utf8')) }; };
const dropTmp = fp => { fs.rmSync(fp, { force: true }); fs.rmSync(fp + '.json', { force: true }); };
// Récupère un fichier d'une release GitHub pour le vérifier et le signer ; seul son lien public est ensuite conservé
async function fetchRelease(url, max) {
  if (!GH_RELEASE.test(url)) throw bad('Lien refusé : utilisez le lien de téléchargement d’un fichier de release GitHub (https://github.com/…/releases/download/…)');
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw bad(`Fichier introuvable sur GitHub (HTTP ${r.status}). Le dépôt doit être public.`);
  if (+r.headers.get('content-length') > max) throw bad(`Fichier trop volumineux (${max / 1048576} Mo maximum)`, 413);
  return streamToTmp(Readable.fromWeb(r.body), max);
}

// ---------- Publication d'une version (admin et GitHub) ----------
async function publishVersion(appId, tmp, filename, { version, notes, notesI18n, webapp, channel = 'stable', publishAt, url } = {}) {
  filename = clean(path.basename(filename), 100).replace(/[^\w.\-]/g, '_');
  const ext = path.extname(filename).toLowerCase();
  if (!zip.FORMATS[ext]) throw bad('Format refusé. Acceptés : ' + Object.keys(zip.FORMATS).join(' '));
  if (webapp && ext !== '.zip') throw bad('Une app web se publie sous forme de fichier .zip');
  if (!zip.FORMATS[ext](tmp.fp)) throw bad('Le contenu du fichier ne correspond pas à son extension');
  if (webapp) zip.checkWebZip(tmp.fp);
  const platform = webapp ? 'Web' : PLATFORM[ext], cert = ext === '.apk' ? zip.apkCert(tmp.fp) : null;
  if (ext === '.apk' && !cert) throw bad('APK non signé : signez-le avant de le publier');
  const prev = await q('SELECT cert_sha256 FROM versions WHERE app_id=? AND platform=? AND cert_sha256 IS NOT NULL ORDER BY created_at DESC').get(appId, platform);
  if (prev && prev.cert_sha256 !== cert) throw bad('Ce fichier est signé par un autre certificat que les versions précédentes : publication refusée');
  const id = newId(), stamp = now();
  const when = publishAt && !isNaN(Date.parse(publishAt)) && Date.parse(publishAt) > Date.now() ? new Date(publishAt).toISOString() : stamp;
  if (webapp) { // fichiers de l'app web extraits dans un dossier temporaire puis rangés dans la base
    const dir = path.join(DATA, 'tmp', 'web-' + id);
    try { zip.extractWeb(tmp.fp, dir); for (const [rel] of backup.walk(dir, '')) await putBlob(`web/${id}/${rel.replace(/^\//, '')}`, fs.readFileSync(path.join(dir, rel))); }
    catch (e) { await dropBlobs('web/' + id); throw e; } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  const s = await scan(tmp.sha256, tmp.fp);
  if (url) dropTmp(tmp.fp); else { const dest = versionFile({ id, ext }); fs.renameSync(tmp.fp, dest); fs.rmSync(tmp.fp + '.json', { force: true }); fs.chmodSync(dest, 0o440); }
  await q(`INSERT INTO versions(id,app_id,version,platform,filename,ext,size,sha256,signature,cert_sha256,notes,scan_status,created_at,channel,published_at,notified,url)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?)`).run(id, appId, clean(version, 20) || '1.0', platform, filename, ext, tmp.size, tmp.sha256,
    crypto.sign(null, Buffer.from(tmp.sha256), signKey).toString('base64'), cert, clean(notes, 4000), 'pending', stamp, channel === 'beta' ? 'beta' : 'stable', when, url || null);
  if (notesI18n && Object.keys(notesI18n).length) await q('UPDATE versions SET notes_i18n=? WHERE id=?').run(JSON.stringify(notesI18n), id);
  await saveScan(id, s);
  await goLive(true);
  return { id, platform, when };
}

// ---------- Routes ----------
const routes = [];
const on = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:\w+/g, '([^/]+)') + '$'), fn });
const qs = req => new URL(req.url, 'http://x').searchParams;
const betaOk = (a, req) => !!a.beta_token && qs(req).get('beta') === a.beta_token;

const configOf = () => ({ vapidKey: VAPID.publicKey, email: !!(SMTP_URL && MAIL_FROM), cloud: CLOUD });
const publicApps = async () => Promise.all((await q('SELECT * FROM apps WHERE draft=0 ORDER BY updated_at DESC').all()).map(a => pubApp(a)));
on('GET', '/api/config', (req, res) => json(res, 200, configOf()));
on('GET', '/api/apps', async (req, res) => json(res, 200, await publicApps()));
// Fiche publique (identique pour tous : mise en cache par le CDN avec ?pub=1) ; l'avis du visiteur est servi à part (/mine)
async function appDetail(a, req, beta) {
  const [reviews, idea] = await Promise.all([q("SELECT stars, comment, reply, reply_at replyAt, created_at createdAt FROM reviews WHERE app_id=? AND approved=1 AND comment<>'' ORDER BY created_at DESC LIMIT 30").all(a.id),
    q("SELECT author FROM ideas WHERE app_id=? AND stage='released' AND author<>'' LIMIT 1").get(a.id)]);
  return { ...await pubApp(a, { full: true, beta }), reviews, preview: !!a.draft, ideaBy: idea?.author || null };
}
const mineOf = async (id, req) => await q('SELECT stars, comment, approved FROM reviews WHERE app_id=? AND voter=?').get(id, voterId(req)) || null;
on('GET', '/api/apps/:id', async (req, res, id) => {
  const a = await getApp(id); if (!await canSee(a, req)) return json(res, 404, { error: 'App introuvable' });
  const d = await appDetail(a, req, betaOk(a, req) || await isAdmin(req));
  json(res, 200, qs(req).get('pub') === '1' ? d : { ...d, mine: await mineOf(a.id, req) });
});
on('GET', '/api/apps/:id/mine', async (req, res, id) => { const a = await getApp(id); json(res, 200, { mine: a ? await mineOf(a.id, req) : null }); });
on('GET', '/api/hashes', async (req, res) => json(res, 200, await q(`SELECT a.name app, a.id appId, v.version, v.platform, v.sha256, v.filename FROM versions v JOIN apps a ON a.id=v.app_id
  WHERE a.draft=0 AND v.published_at<=? AND v.scan_status<>'flagged'`).all(now()), { 'Cache-Control': 'no-cache' }));
on('GET', '/api/apps/:id/latest', async (req, res, id) => {
  const cors = { 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Cache-Control': 'public, max-age=300' };
  const a = await getApp(id); if (!a || a.draft) return json(res, 404, { error: 'App introuvable' }, cors); id = a.id;
  const platform = qs(req).get('platform'), channel = qs(req).get('channel') === 'beta' && betaOk(a, req) ? 'beta' : 'stable';
  const builds = latestBuilds((await versionsOf(id, { beta: channel === 'beta' })).filter(v => v.channel === channel))
    .filter(v => (!platform || v.platform.toLowerCase() === platform.toLowerCase()) && v.scan_status !== 'flagged')
    .map(v => ({ version: v.version, platform: v.platform, channel: v.channel, url: originOf(req) + (v.platform === 'Web' ? `/play/${id}/` : `/download/${v.id}`),
      size: v.size, sha256: v.sha256, signature: v.signature, certSha256: v.cert_sha256, notes: v.notes, publishedAt: v.published_at }));
  if (platform && !builds.length) return json(res, 404, { error: 'Aucune version pour cette plateforme' }, cors);
  json(res, 200, { id, name: a.name, page: `${originOf(req)}${appPath(a)}`, publicKey: `${originOf(req)}/api/public-key`, builds }, cors);
});
on('OPTIONS', '/api/apps/:id/latest', (req, res) => { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET' }); res.end(); });

on('POST', '/api/apps/:id/reviews', async (req, res, id) => {
  if (await limited(req, 'review', 6, 60e3, true)) return json(res, 429, { error: 'Trop d’avis, réessayez dans une minute' });
  const a = await getApp(id); if (!a || a.draft) return json(res, 404, { error: 'App introuvable' }); id = a.id;
  const { stars, comment } = await readJson(req);
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return json(res, 400, { error: 'Choisissez une note de 1 à 5' });
  const text = clean(comment, 500);
  await q(`INSERT INTO reviews(app_id,voter,stars,comment,approved,created_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(app_id,voter) DO UPDATE SET stars=excluded.stars, comment=excluded.comment, approved=excluded.approved, created_at=excluded.created_at`)
    .run(id, voterId(req), stars, text, text ? 0 : 1, now());
  json(res, 200, { ok: true, moderated: !!text });
});
const REASONS = ['malware', 'bug', 'content', 'other'];
on('POST', '/api/apps/:id/report', async (req, res, id) => {
  if (await limited(req, 'report', 3, 3600e3, true)) return json(res, 429, { error: 'Trop de signalements, réessayez plus tard' });
  const a = await getApp(id); if (!a || a.draft) return json(res, 404, { error: 'App introuvable' }); id = a.id;
  const { reason, message } = await readJson(req);
  if (!REASONS.includes(reason)) return json(res, 400, { error: 'Choisissez un motif' });
  await q('INSERT INTO reports(app_id,reason,message,created_at) VALUES(?,?,?,?)').run(id, reason, clean(message, 1000), now());
  await alertAdmin(`🚩 Signalement « ${reason} » sur ${a.name}${message ? ' : ' + clean(message, 200) : ''}`);
  json(res, 200, { ok: true });
});
// Abonnement aux nouvelles versions : notification du navigateur ou email (double confirmation)
on('POST', '/api/apps/:id/subscribe', async (req, res, id) => {
  if (await limited(req, 'sub', 10, 3600e3, true)) return json(res, 429, { error: 'Trop de demandes, réessayez plus tard' });
  const a = await getApp(id); if (!a || a.draft) return json(res, 404, { error: 'App introuvable' }); id = a.id;
  const body = await readJson(req, 4096), lang = clean(body.lang, 5);
  if (body.push) {
    const { endpoint, keys } = body.push;
    if (!/^https:\/\//.test(endpoint || '') || !keys?.p256dh || !keys?.auth) return json(res, 400, { error: 'Abonnement invalide' });
    await q(`INSERT INTO subs(id,app_id,kind,target,keys,confirmed,lang,created_at) VALUES(?,?,?,?,?,1,?,?) ON CONFLICT(app_id,kind,target) DO UPDATE SET keys=excluded.keys`)
      .run(crypto.randomBytes(16).toString('hex'), id, 'push', clean(endpoint, 1000), JSON.stringify({ p256dh: clean(keys.p256dh, 200), auth: clean(keys.auth, 100) }), lang, now());
    return json(res, 200, { ok: true });
  }
  const email = clean(body.email, 200).toLowerCase();
  if (!SMTP_URL || !MAIL_FROM) return json(res, 400, { error: 'Les emails ne sont pas activés' });
  if (!/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(email)) return json(res, 400, { error: 'Adresse email invalide' });
  const sid = crypto.randomBytes(16).toString('hex');
  const ex = await q("SELECT id, confirmed FROM subs WHERE app_id=? AND kind='email' AND target=?").get(id, email);
  if (ex?.confirmed) return json(res, 200, { ok: true, pending: false });
  if (!ex) await q('INSERT INTO subs(id,app_id,kind,target,confirmed,lang,created_at) VALUES(?,?,?,?,0,?,?)').run(sid, id, 'email', email, lang, now());
  await mail.sendMail(SMTP_URL, { from: MAIL_FROM, to: email, subject: S(lang).confirmSubj(a.name),
    text: S(lang).confirmText(a.name, `${originOf(req)}/confirm/${ex?.id || sid}`) });
  json(res, 200, { ok: true, pending: true });
});
on('POST', '/api/unsubscribe', async (req, res) => { const { endpoint } = await readJson(req, 4096); await q("DELETE FROM subs WHERE kind='push' AND target=?").run(clean(endpoint, 1000)); json(res, 200, { ok: true }); });
const simplePage = (res, title, text, lang = 'fr') => { res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/html; charset=utf-8' });
  res.end(`<!doctype html><html lang="${S(lang) === STR[lang] ? lang : 'fr'}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escHtml(title)}</title><link rel="stylesheet" href="/style.css"><main class="wrap msg"><a class="brand" href="/"><span class="wordmark">raz</span></a><h1>${escHtml(title)}</h1><p>${escHtml(text)}</p><p><a class="btn primary" href="/">${escHtml(S(lang).back)}</a></p></main></html>`); };
on('GET', '/confirm/:id', async (req, res, id) => { const ok = /^[a-f0-9]{32}$/.test(id), sub = ok && await q('SELECT lang FROM subs WHERE id=?').get(id), r = ok && await q('UPDATE subs SET confirmed=1 WHERE id=?').run(id), l = sub?.lang || reqLang(req), L = S(l);
  simplePage(res, r?.changes ? L.confirmed : L.badLink, r?.changes ? L.confirmedT : L.badLinkT, l); });
on('GET', '/unsub/:id', async (req, res, id) => { const ok = /^[a-f0-9]{32}$/.test(id), sub = ok && await q('SELECT lang FROM subs WHERE id=?').get(id), l = sub?.lang || reqLang(req);
  if (ok) await q('DELETE FROM subs WHERE id=?').run(id); simplePage(res, S(l).unsubbed, S(l).unsubbedT, l); });

// Feuille de route : apps à venir
// ---------- Jeu des idées ----------
// Appareil reconnu par un cookie aléatoire (pas l'IP : beaucoup de mobiles partagent la même), sans compte
function deviceOf(req, res) {
  let d = cookie(req).dev; if (!/^[A-Za-z0-9_-]{22}$/.test(d || '')) { d = crypto.randomBytes(16).toString('base64url'); res.setHeader('Set-Cookie', `dev=${d}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${SECURE_COOKIE ? '; Secure' : ''}`); }
  return crypto.createHmac('sha256', SALT).update('dev:' + d).digest('hex').slice(0, 32);
}
const TOKENS = 3, POW_BITS = 16;
const weekOf = (t = new Date()) => { const d = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate())), day = d.getUTCDay() || 7; d.setUTCDate(d.getUTCDate() + 4 - day);
  const y = d.getUTCFullYear(); return `${y}-W${String(Math.ceil(((d - Date.UTC(y, 0, 1)) / 864e5 + 1) / 7)).padStart(2, '0')}`; };
const seasonOf = (t = new Date()) => `${t.getUTCFullYear()}-T${Math.floor(t.getUTCMonth() / 3) + 1}`;
const seasonEnd = (t = new Date()) => new Date(Date.UTC(t.getUTCFullYear(), Math.floor(t.getUTCMonth() / 3) * 3 + 3, 1)).toISOString();
const prevSeason = (t = new Date()) => seasonOf(new Date(Date.UTC(t.getUTCFullYear(), Math.floor(t.getUTCMonth() / 3) * 3 - 1, 15)));
const powSign = c => crypto.createHmac('sha256', SALT).update('pow:' + c).digest('base64url').slice(0, 22);
const leadingZeroBits = buf => { let n = 0; for (const b of buf) { if (b === 0) { n += 8; continue; } return n + Math.clz32(b) - 24; } return n; };
async function ideasState(me) {
  const season = seasonOf(), week = weekOf();
  // Les trois lectures partent en même temps (une seule attente réseau vers la base au lieu de trois)
  const [rows, usedRow, win] = await Promise.all([q(`SELECT i.*, COALESCE((SELECT SUM(n) FROM idea_votes v WHERE v.idea_id=i.id AND v.season=?),0) score,
    COALESCE((SELECT SUM(n) FROM idea_votes v WHERE v.idea_id=i.id AND v.voter=? AND v.week=?),0) mine
    FROM ideas i WHERE i.stage IN ('open','building','released') OR (i.stage='pending' AND i.proposer=?) ORDER BY score DESC, i.created_at`).all(season, me, week, me),
    q('SELECT COALESCE(SUM(n),0) n FROM idea_votes WHERE voter=? AND week=?').get(me, week),
    q(`SELECT i.title, i.author, SUM(v.n) score FROM idea_votes v JOIN ideas i ON i.id=v.idea_id WHERE v.season=? GROUP BY i.id ORDER BY score DESC LIMIT 1`).get(prevSeason())]);
  const used = +usedRow.n;
  return { season: { id: season, endsAt: seasonEnd() }, tokens: TOKENS, tokensLeft: Math.max(0, TOKENS - used), lastWinner: win && +win.score ? { title: win.title, author: win.author, season: prevSeason() } : null,
    ideas: rows.map(i => ({ id: i.id, title: i.title, pitch: i.pitch, author: i.author || '', stage: i.stage, appId: i.app_id || null, score: +i.score, mine: +i.mine, proposedByMe: i.proposer === me })) };
}
on('POST', '/api/hit', async (req, res) => { const b = await readJson(req, 1024).catch(() => ({})); if (!await limited(req, 'hit', 60, 60e3)) await countVisit(req, b || {}); res.writeHead(204, HEADERS); res.end(); });
on('GET', '/api/ideas', async (req, res) => json(res, 200, await ideasState(deviceOf(req, res))));
on('GET', '/api/ideas/challenge', async (req, res) => { const c = Date.now().toString(36) + '.' + crypto.randomBytes(8).toString('hex'); json(res, 200, { c: c + '.' + powSign(c), bits: POW_BITS }); });
on('POST', '/api/ideas', async (req, res) => {
  const me = deviceOf(req, res), b = await readJson(req, 8192);
  // Preuve de travail : le navigateur a cherché un nombre qui donne une empreinte commençant par POW_BITS zéros (bloque les robots, sans service tiers)
  const [ts, rnd, sig] = String(b.c || '').split('.'), base = ts + '.' + rnd;
  if (!sig || sig !== powSign(base) || Date.now() - parseInt(ts, 36) > 15 * 60e3) return json(res, 400, { error: 'Vérification expirée, réessayez' });
  if (leadingZeroBits(crypto.createHash('sha256').update(String(b.c) + ':' + String(b.nonce)).digest()) < POW_BITS) return json(res, 400, { error: 'Vérification incomplète, réessayez' });
  if (await limited(req, 'idea', 5, 24 * 3600e3, true)) return json(res, 429, { error: 'Vous avez déjà proposé plusieurs idées aujourd’hui. Revenez demain !' });
  if (b.accept !== true) return json(res, 400, { error: 'Acceptez les règles du jeu pour envoyer une idée' });
  const title = clean(b.title, 60), pitch = clean(b.pitch, 400), author = clean(b.author, 30);
  if (title.length < 3 || pitch.length < 10) return json(res, 400, { error: 'Donnez un nom à l’idée et décrivez-la en une ou deux phrases' });
  if (/https?:\/\/|www\./i.test(title + pitch)) return json(res, 400, { error: 'Les liens ne sont pas acceptés' });
  if (+(await q("SELECT COUNT(*) n FROM ideas WHERE proposer=? AND stage='pending'").get(me)).n >= 3) return json(res, 429, { error: 'Trois idées attendent déjà ma validation. Patience !' });
  const id = newId(); await q("INSERT INTO ideas(id,title,pitch,author,stage,proposer,created_at,updated_at) VALUES(?,?,?,?,'pending',?,?,?)").run(id, title, pitch, author, me, now(), now());
  alertAdmin(`💡 Nouvelle idée à valider : « ${title} »${author ? ' par ' + author : ''}`);
  json(res, 201, { id, ...(await ideasState(me)) });
});
on('POST', '/api/ideas/:id/vote', async (req, res, id) => {
  const me = deviceOf(req, res), { n } = await readJson(req, 256), step = n === -1 ? -1 : 1, week = weekOf();
  if (await limited(req, 'vote', 120, 60e3)) return json(res, 429, { error: 'Doucement !' });
  if (!isId(id) || !await q("SELECT 1 FROM ideas WHERE id=? AND stage='open'").get(id)) return json(res, 404, { error: 'Cette idée ne reçoit plus de jetons' });
  const cur = +((await q('SELECT n FROM idea_votes WHERE idea_id=? AND voter=? AND week=?').get(id, me, week))?.n || 0);
  const used = +(await q('SELECT COALESCE(SUM(n),0) n FROM idea_votes WHERE voter=? AND week=?').get(me, week)).n;
  if (step > 0 && used >= TOKENS) return json(res, 400, { error: 'Plus de jetons cette semaine. Ils reviennent lundi !' });
  if (step < 0 && cur <= 0) return json(res, 400, { error: 'Aucun jeton à reprendre ici' });
  await q('INSERT INTO idea_votes(idea_id,voter,week,season,n) VALUES(?,?,?,?,?) ON CONFLICT(idea_id,voter,week) DO UPDATE SET n=n+?').run(id, me, week, seasonOf(), step, step);
  json(res, 200, await ideasState(me));
});
on('GET', '/api/admin/ideas', async (req, res) => json(res, 200, await q(`SELECT i.*, COALESCE((SELECT SUM(n) FROM idea_votes v WHERE v.idea_id=i.id AND v.season=?),0) score
  FROM ideas i ORDER BY CASE i.stage WHEN 'pending' THEN 0 WHEN 'open' THEN 1 WHEN 'building' THEN 2 WHEN 'released' THEN 3 ELSE 4 END, score DESC, i.created_at DESC`).all(seasonOf())));
on('POST', '/api/admin/ideas', async (req, res) => {
  const b = await readJson(req, 8192), stage = ['pending', 'open', 'building', 'released', 'rejected'].includes(b.stage) ? b.stage : 'open';
  const appId = b.appId && isId(String(b.appId)) && await getApp(String(b.appId)) ? String(b.appId) : null;
  if (b.id) { if (!isId(String(b.id))) return json(res, 404, { error: 'Idée introuvable' });
    await q('UPDATE ideas SET title=COALESCE(?,title), pitch=COALESCE(?,pitch), author=COALESCE(?,author), stage=?, app_id=?, updated_at=? WHERE id=?')
      .run(b.title != null ? clean(b.title, 60) : null, b.pitch != null ? clean(b.pitch, 400) : null, b.author != null ? clean(b.author, 30) : null, stage, stage === 'released' ? appId : null, now(), String(b.id)); }
  else await q('INSERT INTO ideas(id,title,pitch,author,stage,app_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)').run(newId(), clean(b.title, 60), clean(b.pitch, 400), clean(b.author, 30), stage, appId, now(), now());
  await audit(req, 'idée modifiée', clean(b.title, 60)); json(res, 200, { ok: true });
});
on('DELETE', '/api/admin/ideas/:id', async (req, res, id) => { await q('DELETE FROM idea_votes WHERE idea_id=?').run(id); await q('DELETE FROM ideas WHERE id=?').run(id); await audit(req, 'idée supprimée'); json(res, 200, { ok: true }); });

on('GET', '/api/upcoming', async (req, res) => {
  const me = voterId(req), mine = new Set((await q('SELECT upcoming_id FROM interest WHERE voter=?').all(me)).map(r => r.upcoming_id));
  json(res, 200, (await q('SELECT u.*, (SELECT COUNT(*) FROM interest i WHERE i.upcoming_id=u.id) votes FROM upcoming u ORDER BY votes DESC, created_at').all())
    .map(u => ({ id: u.id, name: u.name, tagline: u.tagline, eta: u.eta, votes: u.votes, mine: mine.has(u.id) })));
});
on('POST', '/api/upcoming/:id/interest', async (req, res, id) => {
  if (await limited(req, 'interest', 30, 3600e3, true)) return json(res, 429, { error: 'Trop de votes' });
  if (!isId(id) || !await q('SELECT 1 FROM upcoming WHERE id=?').get(id)) return json(res, 404, { error: 'Introuvable' });
  const me = voterId(req), had = (await q('DELETE FROM interest WHERE upcoming_id=? AND voter=?').run(id, me)).changes;
  if (!had) await q('INSERT INTO interest(upcoming_id,voter) VALUES(?,?)').run(id, me);
  json(res, 200, { mine: !had, votes: (await q('SELECT COUNT(*) n FROM interest WHERE upcoming_id=?').get(id)).n });
});
// Page développeur et journal public
const devInfo = async () => ({ ...JSON.parse(await setting('developer') || '{}'), keyFingerprint, ledgerHead: await q('SELECT seq, hash FROM ledger ORDER BY seq DESC LIMIT 1').get() || null });
on('GET', '/api/developer', async (req, res) => json(res, 200, await devInfo()));
on('GET', '/api/ledger', async (req, res) => json(res, 200, (await q('SELECT seq, t, event, data, prev, hash, sig FROM ledger ORDER BY seq DESC LIMIT 500').all()).map(l => ({ ...l, data: JSON.parse(l.data) }))));

on('GET', '/dev-photo', async (req, res) => {
  const d = JSON.parse(await setting('developer') || '{}'), ext = d.photo && path.extname(d.photo), buf = ext && await getBlob('dev/photo' + ext); if (!buf) return notFound(res);
  sendBuf(res, buf, IMAGE_MIME[ext], { 'Cache-Control': 'public, max-age=86400' });
});
on('GET', '/icon/:id', async (req, res, id) => {
  const a = await getApp(id), buf = a?.icon && await getBlob('icons/' + a.icon); if (!buf) return notFound(res);
  sendBuf(res, buf, IMAGE_MIME[path.extname(a.icon)], { 'Cache-Control': 'public, max-age=86400', 'Cross-Origin-Resource-Policy': 'cross-origin' });
});
on('GET', '/shot/:id', async (req, res, id) => {
  const s = isId(id) && await q('SELECT file FROM shots WHERE id=?').get(id), buf = s && await getBlob('shots/' + s.file); if (!buf) return notFound(res);
  sendBuf(res, buf, IMAGE_MIME[path.extname(s.file)], { 'Cache-Control': 'public, max-age=604800, immutable' });
});
// Vidéo de démonstration : sur disque avec lecture par plages, ou lien vers la release GitHub
on('GET', '/video/:id', async (req, res, id) => {
  const a = await getApp(id); if (!a?.video) return notFound(res);
  if (/^https:/.test(a.video)) return redirect(res, a.video);
  const fp = path.join(DATA, 'videos', a.video); if (!fs.existsSync(fp)) return notFound(res);
  const size = fs.statSync(fp).size, type = VIDEO_MIME[path.extname(a.video)];
  const m = String(req.headers.range || '').match(/^bytes=(\d*)-(\d*)$/);
  if (!m) return sendFile(res, fp, type, { 'Content-Length': size, 'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400' });
  let start = m[1] ? +m[1] : size - +m[2], end = m[1] && m[2] ? +m[2] : size - 1;
  if (start < 0 || start >= size || end >= size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
  res.writeHead(206, { ...HEADERS, 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes' });
  fs.createReadStream(fp, { start, end }).pipe(res);
});
on('GET', '/download/:vid', async (req, res, vid) => {
  const v = await getVersion(vid); if (!v) return notFound(res);
  const a = await getApp(v.app_id);
  if ((a.draft || !isLive(v)) && !await isAdmin(req)) return notFound(res);
  if (v.scan_status === 'flagged') return json(res, 451, { error: 'Téléchargement bloqué : un antivirus a signalé ce fichier' });
  if (await limited(req, 'dl', 30, 3600e3)) return json(res, 429, { error: 'Trop de téléchargements, réessayez plus tard' });
  await countDownload(req, v.app_id);
  if (v.url) return redirect(res, v.url); // fichier servi par GitHub ; son empreinte signée reste vérifiable sur la page de l'app
  sendFile(res, versionFile(v), 'application/octet-stream', { 'Content-Length': v.size, 'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${v.filename}"`, 'Digest': 'sha-256=' + Buffer.from(v.sha256, 'hex').toString('base64') });
});
// Pack hors-ligne : un zip avec les fichiers choisis, un manifeste signé et un mode d'emploi (mode local uniquement)
on('GET', '/bundle', async (req, res) => {
  if (CLOUD) return json(res, 501, { error: 'Pack indisponible sur cet hébergement : téléchargez les apps une par une, puis vérifiez-les sur /hors-ligne.' });
  const ids = (qs(req).get('apps') || '').split(',').filter(isId).slice(0, 30), items = [];
  for (const id of ids) { const a = await getApp(id); if (a && !a.draft) for (const v of latestBuilds(await versionsOf(a.id))) if (v.channel === 'stable' && v.platform !== 'Web' && v.scan_status !== 'flagged' && !v.url) items.push({ a, v }); }
  if (!items.length) return json(res, 400, { error: 'Choisissez au moins une app' });
  if (await limited(req, 'bundle', 10, 3600e3)) return json(res, 429, { error: 'Trop de packs, réessayez plus tard' });
  const used = new Set(), name = v => { let n = v.filename, i = 1; while (used.has(n)) n = `${i++}-${v.filename}`; used.add(n); return n; };
  const entries = items.map(({ a, v }) => ({ a, v, name: `apps/${name(v)}` }));
  const manifest = Buffer.from(JSON.stringify({ store: originOf(req), created: now(), publicKey: publicKeyPem,
    files: entries.map(({ a, v, name }) => ({ path: name, app: a.name, version: v.version, platform: v.platform, size: v.size, sha256: v.sha256, signature: v.signature, cert: v.cert_sha256 })) }, null, 2));
  const readme = Buffer.from(`RAZ Store — pack hors-ligne\n\nCe pack contient ${entries.length} fichier(s). manifest.json liste l'empreinte SHA-256 de chacun ;\nmanifest.sig est la signature Ed25519 de manifest.json par le store.\n\nPour vérifier un fichier reçu (Bluetooth, clé USB…), ouvrez ${originOf(req)}/hors-ligne\n(cette page fonctionne aussi sans internet si vous l'avez déjà ouverte une fois) et déposez-y le fichier.\n`);
  for (const { v } of entries) await countDownload(req, v.app_id);
  res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/zip', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="raz-store-pack-${today()}.zip"` });
  const files = [['LISEZMOI.txt', readme], ['manifest.json', manifest], ['manifest.sig', Buffer.from(crypto.sign(null, manifest, signKey).toString('base64'))],
    ...entries.map(({ v, name }) => [name, versionFile(v)])];
  await pipeline(Readable.from(zipStream(files)), res);
});
// Zip en flux (méthode « stockée », descripteurs de données) : la mémoire ne dépend pas de la taille des fichiers
async function* zipStream(files) {
  const central = []; let off = 0;
  for (const [name, src] of files) {
    const n = Buffer.from(name), lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0808, 6); lh.writeUInt16LE(n.length, 26);
    yield lh; yield n;
    let crc = 0, size = 0;
    if (Buffer.isBuffer(src)) { crc = zlib.crc32(src); size = src.length; yield src; }
    else for await (const c of fs.createReadStream(src)) { crc = zlib.crc32(c, crc); size += c.length; yield c; }
    const dd = Buffer.alloc(16); dd.writeUInt32LE(0x08074b50, 0); dd.writeUInt32LE(crc, 4); dd.writeUInt32LE(size, 8); dd.writeUInt32LE(size, 12); yield dd;
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0808, 8);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(size, 20); ch.writeUInt32LE(size, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    central.push(ch, n); off += 30 + n.length + size + 16;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  yield cd; yield end;
}
on('GET', '/api/public-key', (req, res) => { res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' }); res.end(publicKeyPem); });
on('GET', '/feed/:id', async (req, res, id) => { // flux Atom des versions d'une app
  const a = await getApp(id); if (!a || a.draft) return notFound(res);
  const o = originOf(req), vs = (await versionsOf(id)).filter(v => v.channel === 'stable').slice(0, 20);
  res.writeHead(200, { 'Content-Type': 'application/atom+xml; charset=utf-8', 'Cache-Control': 'public, max-age=600' });
  res.end(`<?xml version="1.0" encoding="utf-8"?>\n<feed xmlns="http://www.w3.org/2005/Atom"><title>${escHtml(a.name)} — RAZ Store</title><id>${o}/app/${id}</id><link href="${o}/app/${id}"/><updated>${vs[0]?.published_at || a.updated_at}</updated>
${vs.map(v => `<entry><title>${escHtml(a.name)} ${escHtml(v.version)} (${escHtml(v.platform)})</title><id>${o}/download/${v.id}</id><link href="${o}/app/${id}"/><updated>${v.published_at}</updated><content type="text">${escHtml(v.notes || '')}</content></entry>`).join('\n')}</feed>`);
});
// Tâches planifiées : appelées par Vercel Cron avec « Authorization: Bearer CRON_SECRET »
on('GET', '/api/backup/pull', async (req, res) => {
  const expected = `Bearer ${CRON_SECRET}`, got = String(req.headers.authorization || '');
  if (!CRON_SECRET || got.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected))) return json(res, 401, { error: 'Non autorisé' });
  const body = await encryptedBackup(); await setSetting('last_gh_backup', today());
  res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="store-${today()}.json.gz.enc"`, 'Cache-Control': 'no-store' }); res.end(body);
});
on('GET', '/api/cron', async (req, res) => {
  const expected = `Bearer ${CRON_SECRET}`, got = String(req.headers.authorization || '');
  if (!CRON_SECRET || got.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected))) return json(res, 401, { error: 'Non autorisé' });
  await maintenance(); json(res, 200, { ok: true });
});

// --- Apps web ---
const playHeaders = sameOrigin => ({ 'Content-Security-Policy': `sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads allow-pointer-lock allow-orientation-lock${sameOrigin ? ' allow-same-origin' : ''}`,
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Strict-Transport-Security': HEADERS['Strict-Transport-Security'],
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=()' });
async function servePlay(req, res, id, rest) {
  const sep = !!WEBAPP_HOST, a = await getApp(id);
  const v = a && !a.draft && await q("SELECT id, app_id, scan_status FROM versions WHERE app_id=? AND platform='Web' AND channel='stable' AND published_at<=? ORDER BY created_at DESC").get(id, now());
  if (!v) { res.writeHead(404, playHeaders(sep)); return res.end('Introuvable'); }
  if (v.scan_status === 'flagged') { res.writeHead(451, playHeaders(sep)); return res.end('App bloquée : un antivirus a signalé ce fichier'); }
  const rel = path.posix.normalize('/' + (rest || '')).slice(1);
  if (rel.split('/').includes('..')) { res.writeHead(404, playHeaders(sep)); return res.end('Introuvable'); }
  const base = `web/${v.id}/`;
  let file = rel, buf = rel && !rel.endsWith('/') ? await getBlob(base + rel) : undefined;
  if (!buf) { file = (rel ? rel.replace(/\/?$/, '/') : '') + 'index.html'; buf = await getBlob(base + file); }
  if (!buf) { res.writeHead(404, playHeaders(sep)); return res.end('Introuvable'); }
  if (file === 'index.html') await countDownload(req, v.app_id);
  res.writeHead(200, { ...playHeaders(sep), 'Content-Type': zip.WEB_MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  res.end(buf);
}

// --- Publication automatique depuis une release GitHub ---
on('POST', '/hooks/github', async (req, res) => {
  if (!GH_SECRET) return json(res, 404, { error: 'Introuvable' });
  const raw = await readBody(req, 5 * 1024 * 1024);
  const sig = String(req.headers['x-hub-signature-256'] || ''), expected = 'sha256=' + crypto.createHmac('sha256', GH_SECRET).update(raw).digest('hex');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return json(res, 401, { error: 'Signature invalide' });
  if (req.headers['x-github-event'] === 'ping') return json(res, 200, { ok: true });
  const ev = JSON.parse(raw.toString());
  if (req.headers['x-github-event'] !== 'release' || ev.action !== 'published') return json(res, 200, { ignored: true });
  const repo = String(ev.repository?.full_name || '').toLowerCase(), a = await q('SELECT * FROM apps WHERE lower(github_repo)=?').get(repo);
  if (!a) return json(res, 200, { ignored: 'aucune app liée à ' + repo });
  // Traité avant de répondre : sur Vercel, le travail s'arrête dès que la réponse part
  const done = [], errors = [];
  for (const asset of ev.release.assets || []) {
    const ext = path.extname(asset.name).toLowerCase(); if (!zip.FORMATS[ext] || asset.size > MAX_APP) continue;
    try {
      const external = CLOUD || !GH_TOKEN; // dépôt public : on garde le lien GitHub ; dépôt privé (local) : copie sur le disque
      const tmp = external ? await fetchRelease(asset.browser_download_url, MAX_APP) : await (async () => {
        const r = await fetch(asset.url, { headers: { Authorization: `Bearer ${GH_TOKEN}`, Accept: 'application/octet-stream' } });
        if (!r.ok) throw new Error('HTTP ' + r.status); return streamToTmp(Readable.fromWeb(r.body), MAX_APP); })();
      await publishVersion(a.id, tmp, asset.name, { version: String(ev.release.tag_name || '').replace(/^v/i, ''), notes: ev.release.body || '',
        channel: ev.release.prerelease ? 'beta' : 'stable', webapp: ext === '.zip' && /web/i.test(asset.name), url: external ? asset.browser_download_url : null });
      done.push(asset.name);
    } catch (e) { errors.push(asset.name + ' : ' + e.message); alertAdmin(`Échec de publication GitHub de ${asset.name} pour ${a.name} : ${e.message}`); }
  }
  await audit(null, 'release GitHub', `${a.name} ${ev.release.tag_name} · ${done.join(', ') || 'aucun fichier'}`);
  json(res, 200, { published: done, errors });
});

// --- Connexion admin ---
on('GET', '/api/me', async (req, res) => json(res, 200, { admin: await isAdmin(req), twofa: !!await setting('totp'), cloud: CLOUD }));
on('POST', '/api/login', async (req, res) => {
  if (await limited(req, 'login', 5, 15 * 60e3, true)) { await audit(req, 'connexion bloquée', 'trop de tentatives'); alertAdmin(`🔒 Connexions admin bloquées (trop d'essais) depuis ${ipOf(req)}`); return json(res, 429, { error: 'Trop de tentatives. Réessayez dans 15 minutes.' }); }
  const { password, code } = await readJson(req);
  const ok = typeof password === 'string' && crypto.timingSafeEqual(crypto.scryptSync(password, SALT, 64), ADMIN_HASH);
  if (!ok) { await audit(req, 'échec de connexion', 'mot de passe incorrect'); return json(res, 401, { error: 'Mot de passe incorrect' }); }
  const secret = await setting('totp');
  if (secret && !code) return json(res, 401, { error: 'Entrez le code de votre application d’authentification', need2fa: true });
  if (secret) {
    const c = totp.check(secret, code, +(await setting('totp_last') || 0));
    if (!c) { await audit(req, 'échec de connexion', 'code 2FA incorrect'); return json(res, 401, { error: 'Code incorrect ou expiré', need2fa: true }); }
    await setSetting('totp_last', c);
  }
  await audit(req, 'connexion'); await alertAdmin(`🔑 Connexion à l'admin depuis ${ipOf(req)}`);
  json(res, 200, { ok: true }, { 'Set-Cookie': await newSession() });
});
on('POST', '/api/logout', async (req, res) => { await q('DELETE FROM sessions WHERE sid=?').run(hashSid(cookie(req).sid || '')); json(res, 200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; Max-Age=0' }); });
on('POST', '/api/admin/2fa/setup', async (req, res) => {
  if (await setting('totp')) return json(res, 400, { error: 'La double authentification est déjà active' });
  const secret = totp.b32enc(crypto.randomBytes(20)); await setSetting('totp_pending', secret);
  json(res, 200, { secret, uri: `otpauth://totp/RAZ%20Store:admin?secret=${secret}&issuer=RAZ%20Store&algorithm=SHA1&digits=6&period=30` });
});
on('POST', '/api/admin/2fa/enable', async (req, res) => {
  const pending = await setting('totp_pending'), { code } = await readJson(req), c = pending && totp.check(pending, code);
  if (!c) return json(res, 400, { error: 'Code incorrect, réessayez' });
  await setSetting('totp', pending); await setSetting('totp_last', c); await setSetting('totp_pending', null);
  await q('DELETE FROM sessions').run(); await audit(req, '2FA activée');
  json(res, 200, { ok: true }, { 'Set-Cookie': await newSession() });
});
on('POST', '/api/admin/2fa/disable', async (req, res) => {
  const secret = await setting('totp'), { code } = await readJson(req), c = secret && totp.check(secret, code, +(await setting('totp_last') || 0));
  if (!c) return json(res, 400, { error: 'Code incorrect' });
  await setSetting('totp', null); await setSetting('totp_last', null); await audit(req, '2FA désactivée'); json(res, 200, { ok: true });
});

// --- Envoi d'un fichier en flux (mode local), avec détection des infos d'un APK pour pré-remplir le formulaire ---
function detectApk(t, name) {
  const detected = {};
  if (!/\.apk$/i.test(name) || !zip.FORMATS['.apk'](t.fp)) return detected;
  try {
    const info = zip.apkInfo(t.fp), m = axml.parseManifest(info.manifest || Buffer.alloc(0));
    if (m.versionName) detected.version = String(m.versionName);
    if (m.package) detected.package = m.package;
    if (info.icon) detected.icon = `data:image/${info.icon.ext === '.webp' ? 'webp' : 'png'};base64,${info.icon.data.toString('base64')}`;
  } catch { /* détection au mieux */ }
  detected.name = name.replace(/\.apk$/i, '').replace(/[-_]+/g, ' ').replace(/\b(v?\d+(\.\d+)*|release|debug|signed|universal)\b/gi, '').trim();
  return detected;
}
on('POST', '/api/admin/uploads', async (req, res) => {
  if (CLOUD) return json(res, 400, { error: 'Sur cet hébergement, publiez le fichier dans une release GitHub puis collez son lien.' });
  const video = qs(req).get('kind') === 'video', max = video ? MAX_VIDEO : MAX_APP;
  if (+req.headers['content-length'] > max) return json(res, 413, { error: `Fichier trop volumineux (${max / 1048576} Mo maximum)` });
  const t = await streamToTmp(req, max), name = clean(qs(req).get('name'), 100);
  json(res, 201, { token: t.token, size: t.size, detected: video ? {} : detectApk(t, name) });
});
// Analyse d'un fichier de release GitHub (pré-remplissage, sans rien publier)
on('POST', '/api/admin/inspect', async (req, res) => {
  const { url } = await readJson(req, 4096), t = await fetchRelease(String(url || ''), MAX_APP);
  try { json(res, 200, { size: t.size, sha256: t.sha256, detected: detectApk(t, decodeURIComponent(String(url).split('/').pop())) }); } finally { dropTmp(t.fp); }
});

// --- Publication ---
const slugOk = s => /^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(s) && !RESERVED.has(s);
on('POST', '/api/admin/apps', async (req, res) => {
  const ctype = String(req.headers['content-type'] || '');
  if (!ctype.startsWith('multipart/form-data')) return json(res, 400, { error: 'Formulaire invalide' });
  const form = await new Response(await readBody(req, MAX_FORM), { headers: { 'content-type': ctype } }).formData();
  const f = k => form.get(k), icon = f('icon'), shots = form.getAll('shots').filter(s => s instanceof Blob && s.size);
  const existing = f('id') ? await getApp(String(f('id'))) : null;
  if (f('id') && !existing) return json(res, 404, { error: 'App introuvable' });
  const token = String(f('upload') || ''), source = clean(f('sourceUrl'), 500);
  const webUrl = clean(f('webUrl'), 500);
  if (webUrl && !/^https:\/\/[^\s/]+\.[^\s]+$/i.test(webUrl)) return json(res, 400, { error: 'Lien de l’app web : adresse complète en https://' });
  if (!existing && !token && !source && !webUrl) return json(res, 400, { error: 'Ajoutez le fichier de l’app ou le lien de l’app web' });
  const name = clean(f('name'), 50) || existing?.name;
  if (!name) return json(res, 400, { error: 'Donnez un nom à l’app' });
  let slug = clean(f('slug'), 30).toLowerCase() || null;
  if (slug && !slugOk(slug)) return json(res, 400, { error: 'Lien court : lettres minuscules, chiffres et tirets, 30 caractères maximum (mots réservés interdits)' });
  const id = existing?.id || newId();
  if (slug && await q('SELECT 1 FROM apps WHERE slug=? AND id<>?').get(slug, id)) return json(res, 400, { error: 'Ce lien court est déjà pris' });
  if (!slug) slug = await autoSlug(name, id);
  const repo = clean(f('github_repo'), 100);
  if (repo && !/^[\w.-]+\/[\w.-]+$/.test(repo)) return json(res, 400, { error: 'Dépôt GitHub : format propriétaire/nom' });
  const videoUrl = clean(f('videoUrl'), 500);
  if (videoUrl && (!GH_RELEASE.test(videoUrl) || !/\.(mp4|webm)$/i.test(videoUrl))) return json(res, 400, { error: 'Vidéo : lien vers un fichier .mp4 ou .webm d’une release GitHub' });

  // 1. Valider les pièces jointes
  const tmp = token ? tmpOf(token) : source ? await fetchRelease(source, MAX_APP) : null;
  const iconData = String(f('iconData') || ''), iconImg = icon instanceof Blob && icon.size ? await checkImage(icon, MAX_ICON)
    : /^data:image\/(png|webp);base64,/.test(iconData) ? await checkImage(new File([Buffer.from(iconData.split(',')[1], 'base64')], 'i.' + iconData.match(/image\/(\w+)/)[1]), MAX_ICON) : null;
  const count = existing ? (await q('SELECT COUNT(*) n FROM shots WHERE app_id=?').get(id)).n : 0;
  if (count + shots.length > MAX_SHOTS) return json(res, 400, { error: `${MAX_SHOTS} captures maximum par app` });
  const shotImgs = await Promise.all(shots.map(s => checkImage(s, MAX_SHOT)));
  let video = null;
  if (f('videoUpload')) {
    const vt = tmpOf(String(f('videoUpload'))), ext = path.extname(String(f('videoName') || '')).toLowerCase();
    if (!VIDEOS[ext] || !VIDEOS[ext](readHead(vt.fp, 16))) { dropTmp(vt.fp); return json(res, 400, { error: 'Vidéo : MP4 ou WebM uniquement' }); }
    video = { vt, ext };
  }
  // Captures envoyées une par une (mode cloud) : on n'ajoute que l'image, sans toucher au reste de la fiche
  if (existing && f('shotsOnly') === '1') {
    for (const [i, img] of shotImgs.entries()) { const sid = newId(); await putBlob(`shots/${sid}${img.ext}`, img.buf);
      await q('INSERT INTO shots(id,app_id,file,pos,lang) VALUES(?,?,?,?,?)').run(sid, id, sid + img.ext, count + i, SHOT_LANG(f('shotsLang'))); }
    return json(res, 200, await pubApp(await getApp(id), { full: true, admin: true }));
  }
  // 2. Écrire
  const draft = f('draft') === '1' ? 1 : 0, featured = f('featured') === '1' ? 1 : 0, stamp = now();
  const fields = [name, clean(f('tagline'), 90), clean(f('description'), 4000), clean(f('category'), 30) || 'Outil', slug, repo || null, draft, featured];
  if (featured) await q('UPDATE apps SET featured=0').run();
  const tr = f('i18n') === '1' ? JSON.stringify(readI18n(f, ['tagline', 'description'], { tagline: 90, description: 4000 })) : undefined;
  if (existing) await q('UPDATE apps SET name=?, tagline=?, description=?, category=?, slug=?, github_repo=?, draft=?, featured=?, updated_at=? WHERE id=?').run(...fields, stamp, id);
  else await q('INSERT INTO apps(id,name,tagline,description,category,slug,github_repo,draft,featured,beta_token,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
    .run(id, ...fields, crypto.randomBytes(12).toString('base64url'), stamp, stamp);
  if (tr !== undefined) await q('UPDATE apps SET i18n=? WHERE id=?').run(tr, id);
  if (f('webUrlSet') === '1') await q('UPDATE apps SET web_url=? WHERE id=?').run(webUrl || null, id);
  if (!existing) await q("INSERT OR IGNORE INTO reviews(app_id,voter,stars,comment,approved,created_at) VALUES(?,'owner',5,'',1,?)").run(id, stamp); // ma note de départ
  if (iconImg) {
    if (existing?.icon) await q('DELETE FROM blobs WHERE k=?').run('icons/' + existing.icon);
    const file = id + '-' + newId() + iconImg.ext; // nom neuf : l'ancienne icône ne reste pas en cache
    await putBlob('icons/' + file, iconImg.buf); await q('UPDATE apps SET icon=? WHERE id=?').run(file, id);
  }
  for (const [i, img] of shotImgs.entries()) { const sid = newId(); await putBlob(`shots/${sid}${img.ext}`, img.buf);
    await q('INSERT INTO shots(id,app_id,file,pos,lang) VALUES(?,?,?,?,?)').run(sid, id, sid + img.ext, count + i, SHOT_LANG(f('shotsLang'))); }
  if (video || videoUrl) {
    if (existing?.video && !/^https:/.test(existing.video)) fs.rmSync(path.join(DATA, 'videos', existing.video), { force: true });
    if (video) { fs.renameSync(video.vt.fp, path.join(DATA, 'videos', id + video.ext)); fs.rmSync(video.vt.fp + '.json', { force: true }); }
    await q('UPDATE apps SET video=? WHERE id=?').run(video ? id + video.ext : videoUrl, id);
  }
  let pub = null;
  if (tmp) {
    try { pub = await publishVersion(id, tmp, source ? decodeURIComponent(source.split('/').pop()) : String(f('filename') || ''),
      { version: f('version'), notes: f('notes'), notesI18n: Object.fromEntries(['en', 'mg'].map(l => [l, clean(f('notes_' + l), 4000)]).filter(([, v]) => v)), webapp: f('webapp') === '1', channel: f('channel'), publishAt: f('publishAt'), url: source || null }); }
    catch (e) { if (source) dropTmp(tmp.fp); if (!existing) { await q('DELETE FROM apps WHERE id=?').run(id); await q("DELETE FROM blobs WHERE k LIKE ?").run(`icons/${id}-%`); } throw e; }
  }
  await audit(req, existing ? 'app modifiée' : 'app publiée', `${name}${pub ? ` · ${pub.platform} ${clean(f('version'), 20) || '1.0'}${pub.when > stamp ? ' (programmée ' + pub.when + ')' : ''}` : ''}${draft ? ' · brouillon' : ''}`);
  if (existing && existing.draft && !draft) await ledgerAdd('app rendue publique', { app: name, appId: id });
  json(res, existing ? 200 : 201, await pubApp(await getApp(id), { full: true, admin: true }));
});
on('GET', '/api/admin/apps', async (req, res) => json(res, 200, await Promise.all((await q('SELECT * FROM apps ORDER BY updated_at DESC').all()).map(a => pubApp(a, { admin: true })))));
on('GET', '/api/admin/apps/:id', async (req, res, id) => { const a = await getApp(id); a ? json(res, 200, await pubApp(a, { full: true, admin: true })) : json(res, 404, { error: 'App introuvable' }); });
on('POST', '/api/admin/apps/:id/beta-link', async (req, res, id) => { const a = await getApp(id); if (!a) return json(res, 404, { error: 'App introuvable' });
  const t = crypto.randomBytes(12).toString('base64url'); await q('UPDATE apps SET beta_token=? WHERE id=?').run(t, id); await audit(req, 'lien bêta renouvelé', a.name); json(res, 200, { betaToken: t }); });
async function dropVersionFiles(v) { if (!v.url) fs.rmSync(versionFile(v), { force: true }); await dropBlobs('web/' + v.id); }
on('DELETE', '/api/admin/apps/:id', async (req, res, id) => {
  const a = await getApp(id); if (!a) return json(res, 404, { error: 'App introuvable' });
  for (const v of await q('SELECT id, ext, url FROM versions WHERE app_id=?').all(id)) await dropVersionFiles(v);
  for (const s of await q('SELECT file FROM shots WHERE app_id=?').all(id)) await q('DELETE FROM blobs WHERE k=?').run('shots/' + s.file);
  if (a.icon) await q('DELETE FROM blobs WHERE k=?').run('icons/' + a.icon);
  if (a.video && !/^https:/.test(a.video)) fs.rmSync(path.join(DATA, 'videos', a.video), { force: true });
  for (const t of ['versions', 'shots', 'reviews', 'reports', 'daily', 'dims', 'subs']) await q(`DELETE FROM ${t} WHERE app_id=?`).run(id); // sans compter sur ON DELETE CASCADE
  await q('DELETE FROM apps WHERE id=?').run(id); await audit(req, 'app supprimée', a.name);
  if (!a.draft) await ledgerAdd('suppression', { app: a.name, appId: id });
  json(res, 200, { ok: true });
});
on('DELETE', '/api/admin/apps/:id/video', async (req, res, id) => { const a = await getApp(id); if (a?.video) { if (!/^https:/.test(a.video)) fs.rmSync(path.join(DATA, 'videos', a.video), { force: true }); await q('UPDATE apps SET video=NULL WHERE id=?').run(id); } json(res, 200, { ok: true }); });
on('DELETE', '/api/admin/versions/:vid', async (req, res, vid) => {
  const v = await getVersion(vid); if (!v) return json(res, 404, { error: 'Version introuvable' });
  await dropVersionFiles(v); await q('DELETE FROM versions WHERE id=?').run(vid); const a = await getApp(v.app_id);
  await audit(req, 'version retirée', `${a?.name} · ${v.platform} ${v.version}`);
  if (v.notified && !a?.draft) await ledgerAdd('retrait', { app: a?.name, appId: v.app_id, version: v.version, platform: v.platform, sha256: v.sha256 });
  json(res, 200, { ok: true });
});
on('POST', '/api/admin/versions/:vid/rescan', async (req, res, vid) => {
  const v = await getVersion(vid); if (!v) return json(res, 404, { error: 'Version introuvable' });
  const s = await scanVersion(v); await saveScan(vid, s); json(res, 200, s);
});
on('POST', '/api/admin/shots/:sid', async (req, res, sid) => { const { lang } = await readJson(req, 256);
  if (!isId(sid) || !(await q('UPDATE shots SET lang=? WHERE id=?').run(SHOT_LANG(lang), sid)).changes) return json(res, 404, { error: 'Capture introuvable' }); json(res, 200, { ok: true }); });
// Nouvel ordre des captures d'une langue : leurs places dans la liste complète sont gardées, seul leur ordre change
on('POST', '/api/admin/apps/:id/shots/order', async (req, res, id) => {
  const { ids } = await readJson(req, 8192);
  const all = (await q('SELECT id FROM shots WHERE app_id=? ORDER BY pos, rowid').all(id)).map(r => r.id);
  if (!Array.isArray(ids) || !ids.length || ids.some(x => !all.includes(x)) || new Set(ids).size !== ids.length) return json(res, 400, { error: 'Ordre invalide' });
  const set = new Set(ids); let k = 0;
  const next = all.map(x => set.has(x) ? ids[k++] : x);
  for (const [i, x] of next.entries()) await q('UPDATE shots SET pos=? WHERE id=?').run(i, x);
  json(res, 200, { ok: true });
});
// Capture mise en avant (affichée à l'accueil) : elle passe en première position
on('POST', '/api/admin/shots/:sid/cover', async (req, res, sid) => {
  const sh = isId(sid) && await q('SELECT app_id FROM shots WHERE id=?').get(sid); if (!sh) return json(res, 404, { error: 'Capture introuvable' });
  const m = await q('SELECT MIN(pos) p FROM shots WHERE app_id=?').get(sh.app_id);
  await q('UPDATE shots SET pos=? WHERE id=?').run((m?.p ?? 0) - 1, sid);
  await q('UPDATE apps SET updated_at=updated_at WHERE id=?').run(sh.app_id); json(res, 200, { ok: true });
});
on('DELETE', '/api/admin/shots/:sid', async (req, res, sid) => {
  const s = isId(sid) && await q('SELECT file FROM shots WHERE id=?').get(sid); if (!s) return json(res, 404, { error: 'Capture introuvable' });
  await q('DELETE FROM blobs WHERE k=?').run('shots/' + s.file); await q('DELETE FROM shots WHERE id=?').run(sid); json(res, 200, { ok: true });
});

// --- Avis, signalements, feuille de route, profil développeur ---
on('GET', '/api/admin/reviews', async (req, res) => json(res, 200, await q(`SELECT r.rowid id, r.stars, r.comment, r.approved, r.reply, r.created_at createdAt, a.name app
  FROM reviews r JOIN apps a ON a.id=r.app_id WHERE r.comment<>'' ORDER BY r.approved, r.created_at DESC LIMIT 200`).all()));
on('POST', '/api/admin/reviews/:id/approve', async (req, res, id) => { await q('UPDATE reviews SET approved=1 WHERE rowid=?').run(+id); json(res, 200, { ok: true }); });
on('POST', '/api/admin/reviews/:id/reply', async (req, res, id) => { const { text } = await readJson(req); const t = clean(text, 1000);
  await q('UPDATE reviews SET reply=?, reply_at=?, approved=1 WHERE rowid=?').run(t || null, t ? now() : null, +id); json(res, 200, { ok: true }); });
on('DELETE', '/api/admin/reviews/:id', async (req, res, id) => { await q('DELETE FROM reviews WHERE rowid=?').run(+id); await audit(req, 'avis supprimé'); json(res, 200, { ok: true }); });
on('GET', '/api/admin/reports', async (req, res) => json(res, 200, await q(`SELECT r.id, r.reason, r.message, r.handled, r.created_at createdAt, a.name app, a.id appId
  FROM reports r JOIN apps a ON a.id=r.app_id ORDER BY r.handled, r.created_at DESC LIMIT 200`).all()));
on('POST', '/api/admin/reports/:id/handled', async (req, res, id) => { await q('UPDATE reports SET handled=1 WHERE id=?').run(+id); await audit(req, 'signalement traité', '#' + id); json(res, 200, { ok: true }); });
on('POST', '/api/admin/upcoming', async (req, res) => {
  const { id, name, tagline, eta } = await readJson(req); if (!clean(name, 50)) return json(res, 400, { error: 'Donnez un nom' });
  if (id && isId(id)) await q('UPDATE upcoming SET name=?, tagline=?, eta=? WHERE id=?').run(clean(name, 50), clean(tagline, 120), clean(eta, 30), id);
  else await q('INSERT INTO upcoming(id,name,tagline,eta,created_at) VALUES(?,?,?,?,?)').run(newId(), clean(name, 50), clean(tagline, 120), clean(eta, 30), now());
  json(res, 200, { ok: true });
});
on('DELETE', '/api/admin/upcoming/:id', async (req, res, id) => { await q('DELETE FROM interest WHERE upcoming_id=?').run(id); await q('DELETE FROM upcoming WHERE id=?').run(id); json(res, 200, { ok: true }); });
on('POST', '/api/admin/developer', async (req, res) => {
  const b = await readJson(req, 16384);
  const links = String(b.links || '').split('\n').map(l => l.split('|').map(x => x.trim())).filter(([l, u]) => l && /^https:\/\/[^\s"<>]+$/.test(u || '')).slice(0, 8).map(([l, u]) => ({ label: clean(l, 40), url: u }));
  const prev = JSON.parse(await setting('developer') || '{}');
  await setSetting('developer', JSON.stringify({ photo: prev.photo, name: clean(b.name, 60), role: clean(b.role, 80), location: clean(b.location, 60), bio: clean(b.bio, 2000), links,
    i18n: b.i18n ? readI18n(k => b[k], ['role', 'bio'], { role: 80, bio: 2000 }) : prev.i18n }));
  await audit(req, 'profil développeur modifié'); json(res, 200, { ok: true });
});
// Photo du profil développeur (page /dev) : stockée dans la base comme les icônes
on('POST', '/api/admin/developer/photo', async (req, res) => {
  const ctype = String(req.headers['content-type'] || ''); if (!ctype.startsWith('multipart/form-data')) return json(res, 400, { error: 'Formulaire invalide' });
  const form = await new Response(await readBody(req, 4 * 1048576), { headers: { 'content-type': ctype } }).formData(), f = form.get('photo');
  const d = JSON.parse(await setting('developer') || '{}');
  if (!(f instanceof Blob) || !f.size) { await q('DELETE FROM blobs WHERE k LIKE ?').run('dev/photo%'); delete d.photo; }
  else { const img = await checkImage(f, 4 * 1048576); await q('DELETE FROM blobs WHERE k LIKE ?').run('dev/photo%'); await putBlob('dev/photo' + img.ext, img.buf); d.photo = Date.now().toString(36) + img.ext; }
  await setSetting('developer', JSON.stringify(d)); await audit(req, 'photo du profil modifiée'); json(res, 200, { photo: d.photo || null });
});
on('GET', '/api/admin/stats', async (req, res) => {
  const since = new Date(Date.now() - 29 * 864e5).toISOString().slice(0, 10);
  const byDay = Object.fromEntries((await q('SELECT day, SUM(n) n FROM daily WHERE day>=? GROUP BY day').all(since)).map(r => [r.day, r.n]));
  const days = Array.from({ length: 30 }, (_, i) => { const d = new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10); return { day: d, n: byDay[d] || 0 }; });
  const dim = kind => q('SELECT key, SUM(n) n FROM dims WHERE kind=? AND day>=? GROUP BY key ORDER BY n DESC LIMIT 10').all(kind, since);
  json(res, 200, { days, apps: await q('SELECT a.name, COALESCE(SUM(d.n),0) n FROM apps a LEFT JOIN daily d ON d.app_id=a.id AND d.day>=? GROUP BY a.id ORDER BY n DESC').all(since),
    countries: await dim('country'), devices: await dim('device'),
    visits: await (async () => { const v = async k => Object.fromEntries((await q('SELECT day, n FROM visits WHERE kind=? AND day>=?').all(k, since)).map(r => [r.day, r.n]));
      const [pv, uv] = await Promise.all([v('pv'), v('uv')]), top = k => q('SELECT key, SUM(n) n FROM visits WHERE kind=? AND day>=? GROUP BY key ORDER BY n DESC LIMIT 10').all(k, since);
      return { days: days.map(x => ({ day: x.day, pv: pv[x.day] || 0, uv: uv[x.day] || 0 })), pages: await top('path'), refs: await top('ref'), countries: await top('country'), langs: await top('lang'), devices: await top('device') }; })(),
    subscribers: (await q('SELECT COUNT(*) n FROM subs WHERE confirmed=1').get()).n,
    pending: (await q("SELECT COUNT(*) n FROM reviews WHERE approved=0 AND comment<>''").get()).n, reports: (await q('SELECT COUNT(*) n FROM reports WHERE handled=0').get()).n,
    ideas: (await q("SELECT COUNT(*) n FROM ideas WHERE stage='pending'").get()).n,
    lastBackup: await setting('last_backup') || null, githubBackup: { repo: GH_BACKUP?.repo || env.BACKUP_GITHUB_REPO || null, push: !!GH_BACKUP, last: await setting('last_gh_backup') || null }, externalBackup: !!S3, cloud: CLOUD,
    integrations: { virustotal: !!VT_KEY, email: !!(SMTP_URL && MAIL_FROM), telegram: !!TG, adminEmail: !!(SMTP_URL && ADMIN_EMAIL), github: !!GH_SECRET, s3: !!S3 },
    githubHook: GH_SECRET ? `${originOf(req)}/hooks/github` : null });
});
on('GET', '/api/admin/audit', async (req, res) => json(res, 200, await q('SELECT t, action, detail, ip FROM audit ORDER BY id DESC LIMIT 300').all()));
on('POST', '/api/admin/alert-test', async (req, res) => { await alertAdmin('Test des alertes : tout fonctionne ✅'); json(res, 200, { ok: true }); });
on('POST', '/api/admin/backup/github', async (req, res) => { if (!GH_BACKUP) return json(res, 400, { error: 'Sauvegarde GitHub non configurée' }); await githubBackup(); await audit(req, 'sauvegarde GitHub'); json(res, 200, { ok: true, last: today() }); });
on('GET', '/api/admin/backup', async (req, res) => {
  await audit(req, 'sauvegarde téléchargée'); const snap = await snapshotDb();
  res.writeHead(200, { ...HEADERS, 'Content-Type': 'application/gzip', 'Cache-Control': 'no-store', 'Content-Disposition': `attachment; filename="raz-store-${today()}.tar.gz"` });
  try { await pipeline(backup.tarGz(backupFiles(snap)), res); } finally { fs.rmSync(snap, { force: true }); }
});

// ---------- Pages (aperçus de partage, référencement) ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8' };
const ldJson = obj => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;
// Langue d'une page : ?lang=en ou ?lang=mg (une adresse par langue, pour que Google indexe chaque version), sinon français
function reqLang(req) { const l = qs(req).get('lang'); if (LANGS.includes(l)) return l; const c = cookie(req).lang; return LANGS.includes(c) ? c : 'fr'; }
const langUrl = (p, l) => l === 'fr' ? p : p + (p.includes('?') ? '&' : '?') + 'lang=' + l;
// Version du site (une par déploiement) : ajoutée aux adresses des scripts et du style, et envoyée avec chaque réponse de l'API.
// Une page ouverte avant une mise à jour le détecte et se recharge d'elle-même, au lieu de mélanger ancien et nouveau code.
const SITE_VERSION = (env.VERCEL_DEPLOYMENT_ID || env.VERCEL_GIT_COMMIT_SHA || String(Date.now())).replace(/\W/g, '').slice(-12);
function page(req, res, file, meta) {
  const o = originOf(req), l = LANGS.includes(qs(req).get('lang')) ? qs(req).get('lang') : 'fr', self = langUrl(meta.path, l);
  const alt = meta.noindex ? [] : [...LANGS.map(x => `<link rel="alternate" hreflang="${x}" href="${escHtml(o + langUrl(meta.path, x))}">`), `<link rel="alternate" hreflang="x-default" href="${escHtml(o + meta.path)}">`];
  const html = fs.readFileSync(path.join(PUBLIC, file), 'utf8').replace('<html lang="fr">', `<html lang="${l}">`).replace('<!--META-->', [
    `<title>${escHtml(meta.title)}</title>`, `<meta name="description" content="${escHtml(meta.description)}">`, `<link rel="canonical" href="${escHtml(o + self)}">`, ...alt,
    `<meta property="og:locale" content="${{ fr: 'fr_FR', en: 'en_US', mg: 'mg_MG' }[l]}">`,
    `<meta property="og:type" content="website">`, `<meta property="og:site_name" content="RAZ Store">`,
    `<meta property="og:title" content="${escHtml(meta.title)}">`, `<meta property="og:description" content="${escHtml(meta.description)}">`,
    `<meta property="og:url" content="${escHtml(o + self)}">`, `<meta property="og:image" content="${escHtml(o + (meta.image || '/icon-512.png'))}">`,
    meta.noindex ? '<meta name="robots" content="noindex">' : '', meta.feed ? `<link rel="alternate" type="application/atom+xml" href="${meta.feed}">` : '',
    `<meta name="twitter:card" content="summary">`, meta.ld ? ldJson(meta.ld) : ''].join('\n'))
    .replace('</head>', meta.boot ? `<script type="application/json" id="boot">${JSON.stringify(meta.boot).replace(/</g, '\\u003c')}</script>\n</head>` : '</head>')
    .replace(/(src|href)="\/([\w-]+\.(?:js|css))"/g, `$1="/$2?v=${SITE_VERSION}"`).replace('</head>', `<meta name="raz-version" content="${SITE_VERSION}">\n</head>`)
    .replace('<main class="wrap" id="view"></main>', `<main class="wrap" id="view">${meta.body || ''}</main>`); // lisible sans JavaScript (moteurs de recherche), remplacé par l'app au chargement
  res.writeHead(meta.status || 200, { ...HEADERS, 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' }); res.end(html);
}
// Résumé pour la balise description : l'accroche, sinon le début de la description (155 caractères, coupé sur un mot)
const summary = a => { const t = (a.tagline || String(a.description || '').split(/\n\s*\n/)[0] || '').replace(/\s+/g, ' ').trim();
  return t.length > 155 ? t.slice(0, 154).replace(/\s+\S*$/, '') + '…' : t; };
const SCHEMA_CAT = { finance: 'FinanceApplication', budget: 'FinanceApplication', jeu: 'GameApplication', jeux: 'GameApplication', game: 'GameApplication', santé: 'HealthApplication',
  sport: 'HealthApplication', éducation: 'EducationalApplication', education: 'EducationalApplication', photo: 'MultimediaApplication', musique: 'MultimediaApplication',
  vidéo: 'MultimediaApplication', social: 'SocialNetworkingApplication', voyage: 'TravelApplication', productivité: 'BusinessApplication', 'réseau social': 'SocialNetworkingApplication' };
const paras = t => String(t || '').split(/\n\s*\n/).map(b => `<p>${escHtml(b).replace(/\n/g, '<br>')}</p>`).join('');
async function appPage(req, res, a0, p) {
  const lg = LANGS.includes(qs(req).get('lang')) ? qs(req).get('lang') : 'fr', L = S(lg), a = loc(a0, lg);
  const o = originOf(req), builds = latestBuilds(await versionsOf(a.id)).filter(v => v.channel === 'stable');
  // Note publique pour Google : avis des visiteurs seulement (ma propre note n'y figure pas, les avis « auto-attribués » sont proscrits)
  const r = await q("SELECT ROUND(AVG(stars),1) avg, COUNT(*) n FROM reviews WHERE app_id=? AND voter<>'owner'").get(a.id);
  const ld = { '@context': 'https://schema.org', '@type': builds.some(b => b.platform === 'Web') ? 'WebApplication' : 'SoftwareApplication',
    name: a.name, description: a.description || a.tagline || undefined, applicationCategory: SCHEMA_CAT[String(a.category || '').toLowerCase()] || 'UtilitiesApplication', url: o + p,
    inLanguage: lg, operatingSystem: builds.map(b => b.platform === 'Web' ? L.browser : b.platform).join(', ') || undefined,
    softwareVersion: builds[0]?.version, image: a.icon ? `${o}/icon/${a.id}` : undefined, offers: { '@type': 'Offer', price: '0', priceCurrency: 'EUR' },
    aggregateRating: +r.n ? { '@type': 'AggregateRating', ratingValue: r.avg, ratingCount: r.n } : undefined };
  const boot = a0.draft ? null : { [`/api/apps/${a0.slug || a.id}?pub=1`]: await appDetail(a0, req, false), '/api/config': configOf() };
  page(req, res, 'index.html', { boot, title: `${a.name} — RAZ Store`, description: summary(a) || L.dl(a.name), path: appPath(a0),
    body: `<h1>${escHtml(a.name)}</h1>${a.tagline ? `<p>${escHtml(a.tagline)}</p>` : ''}${paras(a.description)}<p><a href="${langUrl('/', lg)}">RAZ Store</a></p>`,
    image: a.icon ? '/icon/' + a.id : null, ld, noindex: !!a.draft || qs(req).has('beta'), feed: `/feed/${a.id}` });
}
const SPA = { '/idees': ['Idées — RAZ Store', 'Proposez l’app dont vous avez besoin et misez vos jetons sur les idées des autres : la gagnante de la saison sera construite.'],
  '/dev': ['Le développeur — RAZ Store', 'Qui publie ces applications, et comment vérifier que ce sont bien les miennes.'],
  '/transparence': ['Journal public — RAZ Store', 'Chaque publication et chaque retrait, horodatés, chaînés et signés.'],
  '/mentions-legales': ['', ''], '/confidentialite': ['', ''], '/conditions': ['', ''],
  '/hors-ligne': ['Pack hors-ligne — RAZ Store', 'Téléchargez plusieurs apps en un fichier et vérifiez un fichier reçu, même sans internet.'] };
async function serveStatic(req, res, p) {
  const meta0 = {};
  const m = p.match(/^\/app\/([a-z0-9][a-z0-9-]{0,29})$/);
  const lg = LANGS.includes(qs(req).get('lang')) ? qs(req).get('lang') : 'fr', L = S(lg);
  if (m) { const a = await getApp(m[1]);
    if (a && a.slug && m[1] !== a.slug) { const q0 = new URL(req.url, 'http://x').search; return redirect(res, appPath(a) + q0, 301); }
    return await canSee(a, req) ? appPage(req, res, a, p) : page(req, res, 'index.html', { title: L.appNotFound + ' — RAZ Store', description: '', path: p, status: 404, noindex: true }); }
  if (p === '/') { meta0.boot = { '/api/config': configOf(), '/api/apps': await publicApps() }; const list = (await q('SELECT id, slug, name, tagline, description, i18n FROM apps WHERE draft=0 ORDER BY updated_at DESC').all()).map(a => loc(a, lg));
    return page(req, res, 'index.html', { boot: meta0.boot, title: 'RAZ Store — Apps That Matter', description: L.homeD, path: '/',
    body: `<h1>Apps That <em class="grad">Matter</em></h1><ul>${list.map(a => `<li><a href="${langUrl(appPath(a), lg)}">${escHtml(a.name)}</a> — ${escHtml(summary(a))}</li>`).join('')}</ul>`,
    ld: { '@context': 'https://schema.org', '@type': 'WebSite', name: 'RAZ Store', alternateName: 'Apps That Matter', url: originOf(req) + '/' } }); }
  if (p === '/bientot') { res.writeHead(301, { Location: '/idees' }); return res.end(); }
  if (SPA[p]) return page(req, res, 'index.html', { boot: p === '/dev' ? { '/api/config': configOf(), '/api/developer': await devInfo(), '/api/apps': await publicApps() } : { '/api/config': configOf() }, title: L.spa[p][0] + ' — RAZ Store', description: L.spa[p][1], path: p, noindex: CLOUD && p === '/hors-ligne' });
  if (p === '/admin') return page(req, res, 'admin.html', { title: 'Admin — RAZ Store', description: '', path: p, noindex: true });
  if (p === '/robots.txt') { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(`User-agent: *\nDisallow: /admin\nDisallow: /api/\nDisallow: /download/\nDisallow: /play/\nDisallow: /bundle\nSitemap: ${originOf(req)}/sitemap.xml\n`); }
  if (p === '/sitemap.xml') {
    const urls = [['/', today()], ...Object.keys(SPA).filter(u => !(CLOUD && u === '/hors-ligne')).map(u => [u, today()]), ...(await q('SELECT id, slug, updated_at FROM apps WHERE draft=0 ORDER BY updated_at DESC').all()).map(a => [appPath(a), a.updated_at.slice(0, 10)])];
    res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8' });
    const O = originOf(req), alts = u => LANGS.map(x => `<xhtml:link rel="alternate" hreflang="${x}" href="${escHtml(O + langUrl(u, x))}"/>`).join('') + `<xhtml:link rel="alternate" hreflang="x-default" href="${escHtml(O + u)}"/>`;
    return res.end(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.flatMap(([u, d]) => LANGS.map(x => `<url><loc>${escHtml(O + langUrl(u, x))}</loc><lastmod>${d}</lastmod>${alts(u)}</url>`)).join('\n')}\n</urlset>\n`);
  }
  // Lien court : /meteo → /app/<id>
  const short = p.match(/^\/([a-z0-9-]{1,30})$/);
  if (short && !RESERVED.has(short[1])) { const a = await q('SELECT id, slug FROM apps WHERE slug=? AND draft=0').get(short[1]); if (a) return redirect(res, appPath(a), 301); }
  const fp = path.join(PUBLIC, path.normalize(p.slice(1)));
  if (!fp.startsWith(PUBLIC + path.sep) || /\.html$/.test(fp) || !fs.existsSync(fp) || !fs.statSync(fp).isFile()) return notFound(res);
  const cache = /\.(woff2?|ttf)$/.test(fp) ? { 'Cache-Control': 'public, max-age=31536000, immutable' } : { 'Cache-Control': 'no-cache' };
  sendFile(res, fp, MIME[path.extname(fp)] || 'application/octet-stream', cache);
}

// Réponses publiques mises en cache par le CDN de Vercel (au plus près du visiteur), jamais pour l'admin connecté.
// Le navigateur revalide toujours (no-cache) ; le CDN garde la page 60 s et la ressert pendant qu'il la rafraîchit.
const EDGE_PAGES = /^\/(?:|app\/[a-z0-9][a-z0-9-]{0,29}|idees|dev|transparence|mentions-legales|confidentialite|conditions|sitemap\.xml|robots\.txt|api\/(?:apps|config|developer|ledger|public-key))$/;
const EDGE_FOREVER = /^\/(?:shot\/[a-f0-9]{12}|icon\/[a-f0-9]{12})$/;
function edgeCache(req, res, pathname) {
  if (!CLOUD || !['GET', 'HEAD'].includes(req.method) || cookie(req).sid || qs(req).has('beta')) return;
  const forever = EDGE_FOREVER.test(pathname) && (pathname.startsWith('/shot/') || qs(req).has('v'));
  const pubApp = /^\/api\/apps\/[a-z0-9][a-z0-9-]{0,29}$/.test(pathname) && qs(req).get('pub') === '1';
  if (!forever && !pubApp && !EDGE_PAGES.test(pathname)) return;
  const write = res.writeHead.bind(res);
  res.writeHead = (code, ...rest) => {
    const h = rest.find(x => x && typeof x === 'object') || {};
    if (code === 200 && !h['Set-Cookie'] && !res.getHeader('Set-Cookie'))
      res.setHeader('Vercel-CDN-Cache-Control', forever ? 'max-age=31536000, immutable' : 'max-age=60, stale-while-revalidate=86400');
    if (code === 200 && forever) h['Cache-Control'] = 'public, max-age=31536000, immutable';
    return write(code, ...rest);
  };
}
async function handler(req, res) {
  // Adresse *.vercel.app : redirection permanente vers le domaine public (sauf la tâche planifiée)
  const h0 = String(req.headers.host || '').toLowerCase();
  if (PUBLIC_URL && h0.endsWith('.vercel.app') && !req.url.startsWith('/api/cron') && h0 !== new URL(PUBLIC_URL).host) {
    res.writeHead(308, { Location: PUBLIC_URL + req.url }); return res.end();
  }
  try {
    await init();
    if (await limited(req, 'all', 600, 60e3)) return json(res, 429, { error: 'Trop de requêtes' });
    goLive().catch(e => console.error(e)); // publications programmées arrivées à échéance
    const { pathname } = new URL(req.url, 'http://localhost');
    edgeCache(req, res, pathname);
    const host = String(req.headers.host || '').toLowerCase().replace(/:\d+$/, '');
    if (WEBAPP_HOST && host === WEBAPP_HOST) {
      const m = pathname.match(/^\/play\/([^/]+)(?:\/(.*))?$/);
      if (!m || req.method !== 'GET') { res.writeHead(404, playHeaders(true)); return res.end('Introuvable'); }
      if (m[2] === undefined) return redirect(res, `/play/${m[1]}/`, 301);
      return await servePlay(req, res, m[1], decodeURIComponent(m[2]));
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && pathname !== '/hooks/github') { // anti-CSRF
      const origin = req.headers.origin;
      if (origin && (origin === 'null' || new URL(origin).host !== req.headers.host)) return json(res, 403, { error: 'Origine refusée' });
    }
    if (pathname.startsWith('/api/admin/') && !await isAdmin(req)) return json(res, 401, { error: 'Connexion requise' });
    const play = pathname.match(/^\/play\/([^/]+)(?:\/(.*))?$/);
    if (play && req.method === 'GET') {
      if (WEBAPP_HOST) return redirect(res, `${protoOf(req)}://${WEBAPP_HOST}${req.url}`);
      if (play[2] === undefined) return redirect(res, `/play/${play[1]}/`, 301);
      return await servePlay(req, res, play[1], decodeURIComponent(play[2]));
    }
    for (const r of routes) {
      const m = r.method === req.method && pathname.match(r.re);
      if (m) return await r.fn(req, res, ...m.slice(1).map(decodeURIComponent));
    }
    if (req.method === 'GET' || req.method === 'HEAD') return await serveStatic(req, res, pathname);
    json(res, 404, { error: 'Introuvable' });
  } catch (e) {
    const code = e.code === 413 || e.code === 400 ? e.code : 500;
    if (!res.headersSent) json(res, code, { error: code === 500 ? 'Erreur serveur' : e.message });
    if (code === 500) console.error(e);
  }
}

module.exports = handler;
if (require.main === module) {
  const server = http.createServer(handler);
  server.requestTimeout = 30 * 60e3;
  init().then(() => {
    server.listen(PORT, () => console.log(`RAZ STORE → http://localhost:${PORT}${CLOUD ? ' (mode cloud)' : ''}`));
    const tick = () => maintenance().catch(e => console.error(e));
    setInterval(tick, 3600e3).unref(); setTimeout(tick, 5000).unref();
    setInterval(() => goLive(true).catch(e => console.error(e)), 60e3).unref();
  }).catch(e => { console.error(e); process.exit(1); });
}
