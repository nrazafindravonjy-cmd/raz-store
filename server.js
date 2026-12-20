// RAZ STORE — serveur sans dépendance (Node >= 20)
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const PORT = process.env.PORT || 3000;
const DATA = path.join(__dirname, 'data');
const FILES = path.join(DATA, 'files');
const DB = path.join(DATA, 'db.json');
const KEYS = path.join(DATA, 'signing-key.pem');
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD; // obligatoire pour publier
const VT_KEY = process.env.VIRUSTOTAL_API_KEY;     // optionnel : scan antivirus
const MAX_SIZE = 500 * 1024 * 1024;
const ALLOWED_EXT = ['.apk', '.aab', '.exe', '.msi', '.dmg', '.pkg', '.zip', '.appimage', '.deb'];
const SALT = process.env.IP_SALT || crypto.randomBytes(16).toString('hex');

fs.mkdirSync(FILES, { recursive: true });

// --- Base JSON (écriture atomique) ---
let db = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB, 'utf8')) : { apps: [], ratings: {} };
const save = () => { fs.writeFileSync(DB + '.tmp', JSON.stringify(db, null, 2)); fs.renameSync(DB + '.tmp', DB); };

// --- Clé de signature Ed25519 : chaque fichier publié est signé ---
if (!fs.existsSync(KEYS)) {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(KEYS, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
}
const privateKey = crypto.createPrivateKey(fs.readFileSync(KEYS));
const publicKeyPem = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' });

// --- Sessions admin + limitation de débit ---
const sessions = new Map(); // token -> expiration
const hits = new Map();
function rateLimit(ip, key, max, windowMs) {
  const k = key + ip, now = Date.now(), h = (hits.get(k) || []).filter(t => now - t < windowMs);
  h.push(now); hits.set(k, h); return h.length > max;
}
const ipHash = ip => crypto.createHmac('sha256', SALT).update(ip).digest('hex');
const isAdmin = req => { const t = (req.headers.authorization || '').replace('Bearer ', ''); const e = sessions.get(t); return e && e > Date.now(); };
const safeEq = (a, b) => { const x = crypto.createHash('sha256').update(a).digest(), y = crypto.createHash('sha256').update(b).digest(); return crypto.timingSafeEqual(x, y); };

const SEC_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self'; style-src-attr 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
  'Cross-Origin-Opener-Policy': 'same-origin',
};
function send(res, code, body, type = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(code, { ...SEC_HEADERS, 'Content-Type': type, ...extra });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}
function readBody(req, limit) {
  return new Promise((ok, ko) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { ko(new Error('too_large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks))); req.on('error', ko);
  });
}
const clean = (s, n) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, n);
const publicApp = a => {
  const r = db.ratings[a.id] || {}; const v = Object.values(r);
  return { ...a, file: undefined, rating: v.length ? +(v.reduce((x, y) => x + y, 0) / v.length).toFixed(1) : null, votes: v.length };
};

// --- Scan VirusTotal (si clé fournie) ---
async function vtLookup(sha256) {
  if (!VT_KEY) return { status: 'non_configuré' };
  try {
    const r = await fetch(`https://www.virustotal.com/api/v3/files/${sha256}`, { headers: { 'x-apikey': VT_KEY } });
    if (r.status === 404) return { status: 'inconnu', note: 'Fichier jamais soumis à VirusTotal' };
    const s = (await r.json()).data.attributes.last_analysis_stats;
    return { status: s.malicious + s.suspicious === 0 ? 'propre' : 'alerte', malicious: s.malicious, suspicious: s.suspicious, engines: s.harmless + s.undetected + s.malicious + s.suspicious, link: `https://www.virustotal.com/gui/file/${sha256}` };
  } catch { return { status: 'erreur' }; }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

http.createServer(async (req, res) => {
  const ip = req.socket.remoteAddress || '';
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  try {
    if (rateLimit(ip, 'all', 300, 60e3)) return send(res, 429, { error: 'Trop de requêtes' });

    if (p === '/api/apps' && req.method === 'GET') return send(res, 200, db.apps.map(publicApp));
    if (p === '/api/public-key') return send(res, 200, publicKeyPem, 'text/plain; charset=utf-8');

    let m;
    if ((m = p.match(/^\/api\/apps\/([a-f0-9]{16})$/)) && req.method === 'GET') {
      const a = db.apps.find(x => x.id === m[1]); return a ? send(res, 200, publicApp(a)) : send(res, 404, { error: 'Introuvable' });
    }
    if ((m = p.match(/^\/api\/apps\/([a-f0-9]{16})\/rate$/)) && req.method === 'POST') {
      if (rateLimit(ip, 'rate', 10, 60e3)) return send(res, 429, { error: 'Trop de votes' });
      const a = db.apps.find(x => x.id === m[1]); if (!a) return send(res, 404, { error: 'Introuvable' });
      const { stars } = JSON.parse((await readBody(req, 1024)).toString() || '{}');
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) return send(res, 400, { error: 'Note 1 à 5' });
      (db.ratings[a.id] ||= {})[ipHash(ip)] = stars; save();   // 1 vote par visiteur (modifiable)
      return send(res, 200, publicApp(a));
    }
    if ((m = p.match(/^\/download\/([a-f0-9]{16})$/))) {
      const a = db.apps.find(x => x.id === m[1]); if (!a) return send(res, 404, { error: 'Introuvable' });
      if (a.scan?.status === 'alerte') return send(res, 451, { error: 'Téléchargement bloqué : alerte antivirus' });
      a.downloads = (a.downloads || 0) + 1; save();
      const fp = path.join(FILES, a.file);
      res.writeHead(200, { ...SEC_HEADERS, 'Content-Type': 'application/octet-stream', 'Content-Length': a.size,
        'Content-Disposition': `attachment; filename="${a.filename}"`, 'X-Checksum-SHA256': a.sha256, 'Cache-Control': 'no-store' });
      return fs.createReadStream(fp).pipe(res);
    }

    // --- Admin ---
    if (p === '/api/login' && req.method === 'POST') {
      if (rateLimit(ip, 'login', 5, 15 * 60e3)) return send(res, 429, { error: 'Trop de tentatives, réessaie dans 15 min' });
      if (!ADMIN_PASSWORD) return send(res, 503, { error: 'ADMIN_PASSWORD non défini sur le serveur' });
      const { password } = JSON.parse((await readBody(req, 1024)).toString() || '{}');
      if (!password || !safeEq(String(password), ADMIN_PASSWORD)) return send(res, 401, { error: 'Mot de passe incorrect' });
      const t = crypto.randomBytes(32).toString('hex'); sessions.set(t, Date.now() + 2 * 3600e3);
      return send(res, 200, { token: t });
    }
    if (p === '/api/admin/apps' && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 401, { error: 'Non autorisé' });
      const h = k => decodeURIComponent(req.headers['x-' + k] || '');
      const filename = path.basename(clean(h('filename'), 120)).replace(/[^\w.\-]/g, '_');
      const ext = path.extname(filename).toLowerCase();
      if (!ALLOWED_EXT.includes(ext)) return send(res, 400, { error: 'Extension non autorisée : ' + ALLOWED_EXT.join(' ') });
      const buf = await readBody(req, MAX_SIZE);
      if (!buf.length) return send(res, 400, { error: 'Fichier vide' });
      const sha256 = crypto.createHash('sha256').update(buf).digest('hex');
      const signature = crypto.sign(null, Buffer.from(sha256), privateKey).toString('base64');
      const id = crypto.randomBytes(8).toString('hex');
      fs.writeFileSync(path.join(FILES, id + ext), buf, { mode: 0o444 });
      const app = { id, name: clean(h('name'), 60) || filename, version: clean(h('version'), 20) || '1.0', category: clean(h('category'), 30) || 'App',
        description: clean(h('description'), 1000), filename, file: id + ext, size: buf.length, sha256, signature,
        scan: await vtLookup(sha256), downloads: 0, createdAt: new Date().toISOString() };
      db.apps.unshift(app); save();
      return send(res, 201, publicApp(app));
    }
    if ((m = p.match(/^\/api\/admin\/apps\/([a-f0-9]{16})$/)) && req.method === 'DELETE') {
      if (!isAdmin(req)) return send(res, 401, { error: 'Non autorisé' });
      const a = db.apps.find(x => x.id === m[1]); if (!a) return send(res, 404, { error: 'Introuvable' });
      fs.rmSync(path.join(FILES, a.file), { force: true });
      db.apps = db.apps.filter(x => x.id !== a.id); delete db.ratings[a.id]; save();
      return send(res, 200, { ok: true });
    }
    if ((m = p.match(/^\/api\/admin\/apps\/([a-f0-9]{16})\/rescan$/)) && req.method === 'POST') {
      if (!isAdmin(req)) return send(res, 401, { error: 'Non autorisé' });
      const a = db.apps.find(x => x.id === m[1]); if (!a) return send(res, 404, { error: 'Introuvable' });
      a.scan = await vtLookup(a.sha256); save(); return send(res, 200, publicApp(a));
    }

    // --- Fichiers statiques ---
    const rel = p === '/' ? 'index.html' : p.startsWith('/app/') ? 'index.html' : p === '/admin' ? 'admin.html' : p.slice(1);
    const fp = path.join(__dirname, 'public', path.normalize(rel));
    if (!fp.startsWith(path.join(__dirname, 'public')) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, fs.readFileSync(fp), MIME[path.extname(fp)] || 'application/octet-stream');
  } catch (e) {
    send(res, e.message === 'too_large' ? 413 : 500, { error: e.message === 'too_large' ? 'Fichier trop gros' : 'Erreur serveur' });
  }
}).listen(PORT, () => console.log(`RAZ STORE → http://localhost:${PORT}`));
