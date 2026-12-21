// Tests des fonctions récentes : brouillons, bêta, programmation, liens courts, journal, pack, GitHub, abonnements, vidéo, stats.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const push = require('../lib/push');
const axml = require('../lib/axml');

const PW = 'mot-de-passe-de-test', HOOK = 'secret-webhook';
const PORT = 3990 + Math.floor(Math.random() * 9);
const U = `http://localhost:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'raz-f-'));
const mails = [];
let srv, smtp, cookie = '';

async function call(p, opts = {}) {
  const headers = { ...(opts.headers || {}), ...(cookie && opts.anon !== true ? { cookie } : {}) };
  if (opts.json) { headers['content-type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
  const r = await fetch(U + p, { ...opts, headers, redirect: 'manual' });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  const type = r.headers.get('content-type') || '';
  return { status: r.status, headers: r.headers, body: type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
const anon = (p, o = {}) => call(p, { ...o, anon: true });
async function publish(fields, file, filename) {
  const fd = new FormData();
  if (file) { const up = await call('/api/admin/uploads', { method: 'POST', body: file }); fd.append('upload', up.body.token); fd.append('filename', filename); }
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return call('/api/admin/apps', { method: 'POST', body: fd });
}
const exe = n => Buffer.concat([Buffer.from('MZ'), Buffer.alloc(3000, n)]);
const sha = b => crypto.createHash('sha256').update(b).digest('hex');

before(async () => {
  // Faux serveur SMTP qui garde les messages reçus
  smtp = net.createServer(s => {
    let data = false, buf = ''; s.write('220 test\r\n');
    s.on('data', d => {
      buf += d;
      if (data) { if (buf.includes('\r\n.\r\n')) { mails.push(buf); buf = ''; data = false; s.write('250 ok\r\n'); } return; }
      let i; while ((i = buf.indexOf('\r\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        if (/^EHLO/.test(line)) s.write('250-test\r\n250 OK\r\n'); else if (line === 'DATA') { data = true; s.write('354 go\r\n'); }
        else if (line === 'QUIT') s.end('221 bye\r\n'); else s.write('250 ok\r\n');
      }
    });
  }).listen(0);
  await new Promise(ok => smtp.on('listening', ok));
  srv = spawn(process.execPath, ['--no-warnings', path.join(__dirname, '..', 'server.js')], { stdio: 'pipe', env: { ...process.env, PORT, DATA_DIR: tmp, ADMIN_PASSWORD: PW,
    VIRUSTOTAL_API_KEY: '', SMTP_URL: `smtp://127.0.0.1:${smtp.address().port}?insecure=1`, MAIL_FROM: 'store@example.com', ADMIN_EMAIL: 'admin@example.com', GITHUB_WEBHOOK_SECRET: HOOK } });
  await new Promise((ok, ko) => { srv.stdout.on('data', d => /RAZ STORE/.test(d) && ok()); srv.on('exit', c => ko(new Error('serveur arrêté : ' + c))); });
  assert.equal((await call('/api/login', { method: 'POST', json: { password: PW } })).status, 200);
});
after(() => { srv.kill(); smtp.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

let app;
test('brouillon invisible, puis rendu public', async () => {
  const r = await publish({ name: 'Secret', draft: '1', slug: 'secret' }, exe(1), 'secret.exe');
  assert.equal(r.status, 201, JSON.stringify(r.body)); app = r.body;
  assert.equal((await anon('/api/apps')).body.length, 0);
  assert.equal((await anon('/api/apps/' + app.id)).status, 404);
  assert.equal((await anon('/download/' + app.versions[0].id)).status, 404);
  assert.equal((await anon('/secret')).status, 404, 'lien court masqué pour un brouillon');
  assert.equal((await call('/api/apps/' + app.id)).body.preview, true, 'aperçu admin');
  const r2 = await publish({ id: app.id, name: 'Secret', slug: 'secret' });
  assert.equal(r2.status, 200);
  assert.equal((await anon('/api/apps')).body.length, 1);
  const s = await anon('/secret'); assert.equal(s.status, 301); assert.equal(s.headers.get('location'), '/app/' + app.id);
  assert.equal((await publish({ id: app.id, name: 'Secret', slug: 'admin' })).status, 400, 'mot réservé');
});

test('canal bêta par lien secret', async () => {
  const r = await publish({ id: app.id, name: 'Secret', version: '2.0-beta', channel: 'beta' }, exe(2), 'secret.exe');
  assert.equal(r.status, 200);
  const pub = (await anon('/api/apps/' + app.id)).body;
  assert.equal(pub.builds[0].version, '1.0'); assert.equal(pub.betaBuilds.length, 0);
  assert.ok(!pub.versions.some(v => v.channel === 'beta'), 'la bêta reste cachée');
  const token = (await call('/api/admin/apps/' + app.id)).body.betaToken;
  const beta = (await anon(`/api/apps/${app.id}?beta=${token}`)).body;
  assert.equal(beta.betaBuilds[0].version, '2.0-beta');
  assert.equal((await anon(`/api/apps/${app.id}/latest?channel=beta&beta=${token}`)).body.builds[0].version, '2.0-beta');
  assert.equal((await anon(`/api/apps/${app.id}/latest?channel=beta&beta=faux`)).body.builds[0].version, '1.0');
});

test('publication programmée', async () => {
  const when = new Date(Date.now() + 3600e3).toISOString();
  const r = await publish({ id: app.id, name: 'Secret', version: '3.0', publishAt: when }, exe(3), 'secret.exe');
  const v = r.body.versions.find(x => x.version === '3.0');
  assert.equal(v.scheduled, when);
  assert.equal((await anon('/api/apps/' + app.id)).body.builds[0].version, '1.0');
  assert.equal((await anon('/download/' + v.id)).status, 404);
});

test('journal public chaîné et signé', async () => {
  const list = (await anon('/api/ledger')).body.reverse(), pem = (await anon('/api/public-key')).body.toString();
  assert.ok(list.length >= 2, 'publication + passage en public');
  assert.ok(!list.some(l => l.data.version === '3.0'), 'rien d’inscrit avant la mise en ligne');
  list.forEach((l, i) => {
    assert.equal(sha(JSON.stringify({ t: l.t, event: l.event, data: l.data, prev: l.prev })), l.hash);
    assert.equal(l.prev, i ? list[i - 1].hash : '0'.repeat(64));
    assert.ok(crypto.verify(null, Buffer.from(l.hash), pem, Buffer.from(l.sig, 'base64')));
  });
  assert.equal((await anon('/api/developer')).body.ledgerHead.hash, list.at(-1).hash);
});

test('pack hors-ligne : zip valide et manifeste signé', async () => {
  const b = await anon('/bundle?apps=' + app.id);
  assert.equal(b.status, 200); assert.equal(b.headers.get('content-type'), 'application/zip');
  const f = path.join(tmp, 'pack.zip'); fs.writeFileSync(f, b.body);
  const { execFileSync } = require('node:child_process');
  const out = execFileSync('python3', ['-I', '-c', `import zipfile,sys,json
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
m=z.read('manifest.json'); print(json.dumps({'names':z.namelist(),'m':m.decode(),'sig':z.read('manifest.sig').decode()}))`, f]).toString();
  const { names, m, sig } = JSON.parse(out), man = JSON.parse(m);
  assert.deepEqual(names.slice(0, 3), ['LISEZMOI.txt', 'manifest.json', 'manifest.sig']);
  assert.ok(crypto.verify(null, Buffer.from(m), man.publicKey, Buffer.from(sig, 'base64')), 'manifeste signé');
  assert.equal(man.files[0].sha256, sha(exe(1)));
  assert.ok((await anon('/api/hashes')).body.some(h => h.sha256 === sha(exe(1))));
});

test('webhook GitHub : signature exigée', async () => {
  const body = JSON.stringify({ zen: 'ok' });
  assert.equal((await anon('/hooks/github', { method: 'POST', body, headers: { 'x-github-event': 'ping', 'x-hub-signature-256': 'sha256=' + '0'.repeat(64) } })).status, 401);
  const sig = 'sha256=' + crypto.createHmac('sha256', HOOK).update(body).digest('hex');
  assert.equal((await anon('/hooks/github', { method: 'POST', body, headers: { 'x-github-event': 'ping', 'x-hub-signature-256': sig } })).status, 200);
});

test('abonnements : email confirmé puis notification de version', async () => {
  const r = await anon(`/api/apps/${app.id}/subscribe`, { method: 'POST', json: { email: 'fan@example.com' } });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.pending, true);
  const confirm = Buffer.from(mails.at(-1).split('\r\n\r\n')[1].replace(/\s/g, '').replace(/\.$/, ''), 'base64').toString().match(/\/confirm\/([a-f0-9]{32})/)[1];
  assert.equal((await anon('/confirm/' + confirm)).status, 200);
  const before = mails.length;
  await publish({ id: app.id, name: 'Secret', version: '1.1', notes: '- **Nouveau** mode' }, exe(4), 'secret.exe');
  for (let i = 0; i < 20 && mails.length === before; i++) await new Promise(ok => setTimeout(ok, 100));
  const text = Buffer.from(mails.at(-1).split('\r\n\r\n')[1].replace(/\s/g, '').replace(/\.$/, ''), 'base64').toString();
  assert.match(text, /Secret 1\.1 est disponible/); assert.match(text, /\/unsub\//);
  const p = push.generateVapid(); // abonnement push : enregistré sans erreur
  const keys = crypto.createECDH('prime256v1'); keys.generateKeys();
  assert.equal((await anon(`/api/apps/${app.id}/subscribe`, { method: 'POST', json: { push: { endpoint: 'https://push.example/abc', keys: { p256dh: keys.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') } } } })).status, 200);
  assert.ok(p.publicKey);
  assert.equal((await anon(`/api/apps/${app.id}/subscribe`, { method: 'POST', json: { push: { endpoint: 'http://non-https', keys: {} } } })).status, 400);
});

test('réponse du développeur, feuille de route, statistiques', async () => {
  await anon(`/api/apps/${app.id}/reviews`, { method: 'POST', json: { stars: 4, comment: 'Bien' }, headers: { 'accept-language': 'fr-MG,fr' } });
  const rid = (await call('/api/admin/reviews')).body[0].id;
  await call(`/api/admin/reviews/${rid}/reply`, { method: 'POST', json: { text: 'Merci !' } });
  assert.equal((await anon('/api/apps/' + app.id)).body.reviews[0].reply, 'Merci !');
  await call('/api/admin/upcoming', { method: 'POST', json: { name: 'Prochaine', eta: '2027' } });
  const u = (await anon('/api/upcoming')).body[0];
  assert.equal((await anon(`/api/upcoming/${u.id}/interest`, { method: 'POST' })).body.votes, 1);
  assert.equal((await anon(`/api/upcoming/${u.id}/interest`, { method: 'POST' })).body.votes, 0, 'second clic = retrait');
  await anon('/download/' + (await anon('/api/apps/' + app.id)).body.builds[0].id, { headers: { 'accept-language': 'fr-MG', 'user-agent': 'Mozilla/5.0 (Linux; Android 14)' } });
  const s = (await call('/api/admin/stats')).body;
  assert.ok(s.countries.some(c => c.key === 'MG')); assert.ok(s.devices.some(d => d.key === 'Android'));
  assert.equal(s.subscribers, 2);
});

test('vidéo de démonstration avec lecture par plages', async () => {
  const mp4 = Buffer.concat([Buffer.from('00000018667479706d703432', 'hex'), Buffer.alloc(5000, 9)]);
  const up = await call('/api/admin/uploads?kind=video', { method: 'POST', body: mp4 });
  const fd = new FormData(); fd.append('id', app.id); fd.append('name', 'Secret'); fd.append('videoUpload', up.body.token); fd.append('videoName', 'demo.mp4');
  assert.equal((await call('/api/admin/apps', { method: 'POST', body: fd })).status, 200);
  const r = await anon('/video/' + app.id, { headers: { range: 'bytes=10-19' } });
  assert.equal(r.status, 206); assert.equal(r.headers.get('content-range'), `bytes 10-19/${mp4.length}`); assert.ok(r.body.equals(mp4.subarray(10, 20)));
  const fake = await call('/api/admin/uploads?kind=video', { method: 'POST', body: Buffer.from('pas une video') });
  const fd2 = new FormData(); fd2.append('id', app.id); fd2.append('name', 'Secret'); fd2.append('videoUpload', fake.body.token); fd2.append('videoName', 'x.mp4');
  assert.equal((await call('/api/admin/apps', { method: 'POST', body: fd2 })).status, 400);
});

test('manifeste Android binaire décodé', () => {
  // Petit AndroidManifest binaire construit à la main : <manifest package="com.raz.demo" versionCode=7 versionName="1.2.3">
  const strings = ['manifest', 'package', 'versionCode', 'versionName', 'com.raz.demo', '1.2.3', 'http://schemas.android.com/apk/res/android'];
  const enc = s => { const b = Buffer.alloc(2 + s.length * 2 + 2); b.writeUInt16LE(s.length, 0); Buffer.from(s, 'utf16le').copy(b, 2); return b; };
  const data = Buffer.concat(strings.map(enc)); let off = 0; const offs = strings.map(s => { const o = off; off += 4 + s.length * 2; return o; });
  const pad = Buffer.alloc((4 - data.length % 4) % 4), hdr = 28, sp = Buffer.alloc(hdr + strings.length * 4);
  sp.writeUInt16LE(1, 0); sp.writeUInt16LE(hdr, 2); sp.writeUInt32LE(sp.length + data.length + pad.length, 4); sp.writeUInt32LE(strings.length, 8); sp.writeUInt32LE(sp.length, 20);
  offs.forEach((o, i) => sp.writeUInt32LE(o, hdr + i * 4));
  const pool = Buffer.concat([sp, data, pad]);
  const attr = (ns, name, raw, type, value) => { const a = Buffer.alloc(20); a.writeInt32LE(ns, 0); a.writeInt32LE(name, 4); a.writeInt32LE(raw, 8); a.writeUInt16LE(8, 12); a.writeUInt8(type, 15); a.writeInt32LE(value, 16); return a; };
  const attrs = [attr(-1, 1, 4, 3, 4), attr(6, 2, -1, 0x10, 7), attr(6, 3, 5, 3, 5)];
  const el = Buffer.alloc(36); el.writeUInt16LE(0x102, 0); el.writeUInt16LE(16, 2); el.writeUInt32LE(36 + 60, 4); el.writeInt32LE(-1, 16); el.writeInt32LE(0, 20);
  el.writeUInt16LE(20, 24); el.writeUInt16LE(20, 26); el.writeUInt16LE(3, 28);
  const body = Buffer.concat([pool, el, ...attrs]), head = Buffer.alloc(8); head.writeUInt16LE(3, 0); head.writeUInt16LE(8, 2); head.writeUInt32LE(8 + body.length, 4);
  assert.deepEqual(axml.parseManifest(Buffer.concat([head, body])), { package: 'com.raz.demo', versionCode: 7, versionName: '1.2.3' });
});
