// Tests de bout en bout : lance un vrai serveur sur un dossier temporaire.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const totp = require('../lib/totp');
const QR = require('../public/qr.js');

const PW = 'mot-de-passe-de-test';
const PORT = 3900 + Math.floor(Math.random() * 90);
const U = `http://localhost:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'raz-'));
let srv, cookie = '';

// Petit fabricant de zip (méthode « stockée » ou « deflate »)
function makeZip(files) {
  const locals = [], central = []; let off = 0;
  for (const [name, content, deflate] of files) {
    const data = Buffer.from(content), comp = deflate ? zlib.deflateRawSync(data) : data, n = Buffer.from(name);
    const crc = zlib.crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(deflate ? 8 : 0, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(deflate ? 8 : 0, 10);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, comp); central.push(ch, n); off += 30 + n.length + comp.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

async function call(p, opts = {}) {
  const headers = { ...(opts.headers || {}), ...(cookie ? { cookie } : {}) };
  if (opts.json) { headers['content-type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
  const r = await fetch(U + p, { ...opts, headers, redirect: 'manual' });
  const set = r.headers.get('set-cookie'); if (set && opts.keepCookie !== false) cookie = set.split(';')[0];
  const type = r.headers.get('content-type') || '';
  return { status: r.status, headers: r.headers, body: type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
async function publish(fields, file, filename) {
  const fd = new FormData();
  if (file) { const up = await call('/api/admin/uploads', { method: 'POST', body: file }); assert.equal(up.status, 201, JSON.stringify(up.body)); fd.append('upload', up.body.token); fd.append('filename', filename); }
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return call('/api/admin/apps', { method: 'POST', body: fd });
}

before(async () => {
  srv = spawn(process.execPath, ['--no-warnings', path.join(__dirname, '..', 'server.js')], { env: { ...process.env, PORT, DATA_DIR: tmp, ADMIN_PASSWORD: PW, VIRUSTOTAL_API_KEY: '' }, stdio: 'pipe' });
  await new Promise((ok, ko) => { srv.stdout.on('data', d => /RAZ STORE/.test(d) && ok()); srv.on('exit', c => ko(new Error('serveur arrêté : ' + c))); });
});
after(() => { srv.kill(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('TOTP conforme aux vecteurs de la RFC 6238', () => {
  const s = totp.b32enc(Buffer.from('12345678901234567890'));
  assert.equal(totp.hotp(s, 1), '287082');
  assert.equal(totp.hotp(s, Math.floor(1111111109 / 30)), '081804');
  assert.equal(totp.check(s, '287082', 0, 59e3), 1);
  assert.equal(totp.check(s, '287082', 1, 59e3), 0, 'un code déjà utilisé est refusé');
});

test('QR code : taille de version correcte', () => {
  assert.equal(QR.encode('A').length, 21);
  assert.equal(QR.encode('https://exemple.com/app/0123456789ab').length, 29);
  assert.throws(() => QR.encode('x'.repeat(400)));
});

test("l'admin est protégé", async () => {
  assert.equal((await call('/api/admin/stats')).status, 401);
  assert.equal((await call('/api/login', { method: 'POST', json: { password: 'faux' }, keepCookie: false })).status, 401);
  assert.equal((await call('/api/login', { method: 'POST', json: { password: PW } })).status, 200);
  assert.equal((await call('/api/admin/stats')).status, 200);
  assert.equal((await call('/api/admin/stats', { headers: { origin: 'null' }, method: 'GET' })).status, 200);
  assert.equal((await call('/api/admin/versions/aaaaaaaaaaaa', { method: 'DELETE', headers: { origin: 'https://evil.example' } })).status, 403, 'CSRF bloqué');
  assert.equal((await call('/api/admin/versions/aaaaaaaaaaaa', { method: 'DELETE', headers: { origin: 'null' } })).status, 403, 'origine opaque bloquée');
});

test('session conservée en base', async () => {
  const sessions = execFileSync(process.execPath, ['--no-warnings', '-e', `const {DatabaseSync}=require('node:sqlite');console.log(new DatabaseSync(process.argv[1]).prepare('SELECT COUNT(*) n FROM sessions').get().n)`, path.join(tmp, 'store.db')]).toString().trim();
  assert.ok(+sessions >= 1);
});

test('formats : un faux fichier est refusé', async () => {
  const r = await publish({ name: 'Faux' }, Buffer.from('MZ ceci n’est pas un zip'), 'faux.apk');
  assert.equal(r.status, 400); assert.match(r.body.error, /ne correspond pas/);
  const r2 = await publish({ name: 'Non signé' }, makeZip([['AndroidManifest.xml', '<m/>']]), 'a.apk');
  assert.equal(r2.status, 400); assert.match(r2.body.error, /non signé/);
});

let winId;
test('publication Windows, empreinte et téléchargement', async () => {
  const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(5000, 7)]);
  const r = await publish({ name: 'Outil', version: '1.0', notes: 'Première', category: 'Outil', tagline: 'Un outil' }, exe, 'outil.exe');
  assert.equal(r.status, 201, JSON.stringify(r.body)); winId = r.body.id;
  const b = r.body.builds[0];
  assert.equal(b.platform, 'Windows');
  assert.equal(b.sha256, require('node:crypto').createHash('sha256').update(exe).digest('hex'));
  const dl = await call('/download/' + b.id);
  assert.equal(dl.status, 200); assert.ok(dl.body.equals(exe));
  const pub = (await call('/api/public-key')).body.toString();
  assert.ok(require('node:crypto').verify(null, Buffer.from(b.sha256), pub, Buffer.from(b.signature, 'base64')), 'signature Ed25519 valide');
});

test('captures, version suivante, retrait de version', async () => {
  const fd = { id: winId, version: '1.1', notes: 'Plus rapide' };
  const r = await publish(fd, Buffer.concat([Buffer.from('MZ'), Buffer.alloc(100, 9)]), 'outil.exe');
  assert.equal(r.status, 200); assert.equal(r.body.versions.length, 2); assert.equal(r.body.builds[0].version, '1.1');
  const form = new FormData(); form.append('id', winId); form.append('shots', new Blob([PNG]), 's.png');
  const s = await call('/api/admin/apps', { method: 'POST', body: form }); assert.equal(s.body.shots.length, 1);
  const bad = new FormData(); bad.append('id', winId); bad.append('shots', new Blob([Buffer.from('<svg/>')]), 's.png');
  assert.equal((await call('/api/admin/apps', { method: 'POST', body: bad })).status, 400, 'fausse image refusée');
  await call('/api/admin/versions/' + r.body.builds[0].id, { method: 'DELETE' });
  assert.equal((await call('/api/apps/' + winId)).body.builds[0].version, '1.0', 'la version précédente redevient disponible');
});

test('API de mise à jour pour les apps', async () => {
  const r = await call(`/api/apps/${winId}/latest?platform=windows`);
  assert.equal(r.status, 200); assert.equal(r.headers.get('access-control-allow-origin'), '*');
  assert.equal(r.body.builds[0].version, '1.0'); assert.match(r.body.builds[0].url, /\/download\//);
  assert.equal((await call(`/api/apps/${winId}/latest?platform=android`)).status, 404);
});

let webId;
test('app web : extraction, bac à sable, chemins piégés', async () => {
  const z = makeZip([['dist/index.html', '<h1>ok</h1>', true], ['dist/js/a.js', 'x=1'], ['dist/../../evil.html', 'pwn'], ['dist/virus.exe', 'MZ']]);
  const bad = await publish({ name: 'Piège', webapp: '1' }, z, 'w.zip');
  assert.equal(bad.status, 400, 'chemin ../ refusé');
  const ok = await publish({ name: 'Web', webapp: '1' }, makeZip([['dist/index.html', '<h1>ok</h1>', true], ['dist/js/a.js', 'x=1'], ['dist/virus.exe', 'MZ']]), 'w.zip');
  assert.equal(ok.status, 201, JSON.stringify(ok.body)); webId = ok.body.id;
  const page = await call(`/play/${webId}/`);
  assert.equal(page.status, 200); assert.equal(page.body.toString(), '<h1>ok</h1>');
  assert.match(page.headers.get('content-security-policy'), /^sandbox allow-scripts/);
  assert.doesNotMatch(page.headers.get('content-security-policy'), /allow-same-origin/);
  assert.equal((await call(`/play/${webId}/js/a.js`)).status, 200);
  assert.equal((await call(`/play/${webId}/virus.exe`)).status, 404, 'exécutable non extrait');
  const sansIndex = await publish({ name: 'X', webapp: '1' }, makeZip([['a.js', '1']]), 'x.zip');
  assert.equal(sansIndex.status, 400);
});

test('avis modérés et signalements', async () => {
  await call(`/api/apps/${winId}/reviews`, { method: 'POST', json: { stars: 4, comment: 'Bien <script>' } });
  assert.equal((await call('/api/apps/' + winId)).body.reviews.length, 0, 'masqué avant validation');
  const pending = (await call('/api/admin/reviews')).body; assert.equal(pending.length, 1);
  await call(`/api/admin/reviews/${pending[0].id}/approve`, { method: 'POST' });
  const app = (await call('/api/apps/' + winId)).body;
  assert.equal(app.reviews[0].comment, 'Bien <script>'); assert.equal(app.rating, 4.5); // ma note de départ (5) + l'avis (4)
  assert.equal((await call(`/api/apps/${winId}/report`, { method: 'POST', json: { reason: 'x' } })).status, 400);
  assert.equal((await call(`/api/apps/${winId}/report`, { method: 'POST', json: { reason: 'bug', message: 'plante' } })).status, 200);
  assert.equal((await call('/api/admin/stats')).body.reports, 1);
});

test('pages : aperçus de partage, référencement', async () => {
  const old = await call('/app/' + winId); assert.equal(old.status, 301, 'ancienne adresse redirigée vers le nom de l’app');
  const path = old.headers.location || old.headers.get?.('location'); assert.match(path, /^\/app\/[a-z0-9-]+$/);
  const html = (await call(path)).body.toString();
  assert.match(html, /<meta property="og:title" content="Outil — RAZ Store">/);
  assert.match(html, /"@type":"SoftwareApplication"/);
  assert.match((await call('/sitemap.xml')).body.toString(), new RegExp(path));
  assert.match((await call('/robots.txt')).body.toString(), /Disallow: \/admin/);
  assert.equal((await call('/../server.js')).status, 404);
});

test('sauvegarde complète téléchargeable', async () => {
  const r = await call('/api/admin/backup');
  assert.equal(r.status, 200);
  const tar = zlib.gunzipSync(r.body), names = [];
  for (let p = 0; p < tar.length && tar[p]; ) { const name = tar.subarray(p, p + 100).toString().replace(/\0.*$/s, ''); const size = parseInt(tar.subarray(p + 124, p + 136).toString(), 8); names.push(name); p += 512 + Math.ceil(size / 512) * 512; }
  for (const n of ['store.db', 'signing-key.pem', 'salt']) assert.ok(names.includes(n), n);
  assert.ok(names.some(n => n.startsWith('files/')));
  assert.ok((await call('/api/admin/audit')).body.some(l => l.action === 'sauvegarde téléchargée'));
});

test('certificat APK (v1) extrait et imposé', { skip: !hasJava() && 'keytool/jarsigner absents' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apk-')), apk = k => path.join(dir, k + '.apk');
  for (const k of ['A', 'B']) {
    execFileSync('keytool', ['-genkeypair', '-keystore', path.join(dir, k), '-storepass', 'secret12', '-keypass', 'secret12', '-alias', 'k', '-keyalg', 'RSA', '-dname', 'CN=' + k, '-validity', '365'], { stdio: 'ignore' });
    fs.writeFileSync(apk(k), makeZip([['AndroidManifest.xml', '<m/>']]));
    execFileSync('jarsigner', ['-keystore', path.join(dir, k), '-storepass', 'secret12', apk(k), 'k'], { stdio: 'ignore' });
  }
  const expected = execFileSync('keytool', ['-list', '-v', '-keystore', path.join(dir, 'A'), '-storepass', 'secret12'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().match(/SHA256: ([0-9A-F:]+)/)[1].replace(/:/g, '').toLowerCase();
  const r = await publish({ name: 'Droid' }, fs.readFileSync(apk('A')), 'droid.apk');
  assert.equal(r.status, 201, JSON.stringify(r.body)); assert.equal(r.body.builds[0].cert, expected);
  const other = await publish({ id: r.body.id, version: '2' }, fs.readFileSync(apk('B')), 'droid.apk');
  assert.equal(other.status, 400); assert.match(other.body.error, /autre certificat/);
  fs.rmSync(dir, { recursive: true, force: true });
});
function hasJava() { try { execFileSync('jarsigner', ['-help'], { stdio: 'ignore' }); return true; } catch { return false; } }
