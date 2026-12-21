// Mode cloud (Vercel) : base Turso simulée en local (même protocole HTTP /v2/pipeline) et fichiers servis comme des releases GitHub.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const http = require('node:http');
const zlib = require('node:zlib');
const { DatabaseSync } = require('node:sqlite');
const path = require('node:path');

const PW = 'mot-de-passe-de-test', CRON = 'secret-cron';
const PORT = 4300 + Math.floor(Math.random() * 90), U = `http://localhost:${PORT}`;
let srv, turso, gh, cookie = '';
const files = {};

// Faux Turso : exécute les requêtes reçues sur une base SQLite en mémoire
function fakeTurso() {
  const d = new DatabaseSync(':memory:');
  const val = a => a.type === 'null' ? null : a.type === 'integer' ? Number(a.value) : a.type === 'float' ? a.value : a.type === 'blob' ? Buffer.from(a.base64, 'base64') : a.value;
  const enc = v => v == null ? { type: 'null' } : Buffer.isBuffer(v) || v instanceof Uint8Array ? { type: 'blob', base64: Buffer.from(v).toString('base64') }
    : typeof v === 'number' ? (Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v }) : typeof v === 'bigint' ? { type: 'integer', value: String(v) } : { type: 'text', value: String(v) };
  return http.createServer((req, res) => {
    let body = ''; req.on('data', c => body += c); req.on('end', () => {
      if (req.headers.authorization !== 'Bearer jeton-turso') { res.writeHead(401); return res.end(); }
      const results = JSON.parse(body).requests.map(r => {
        if (r.type !== 'execute') return { type: 'ok', response: { type: 'close' } };
        try {
          const st = d.prepare(r.stmt.sql), args = (r.stmt.args || []).map(val);
          if (st.columns().length) { const rows = st.all(...args), cols = st.columns().map(c => ({ name: c.name }));
            return { type: 'ok', response: { type: 'execute', result: { cols, rows: rows.map(x => cols.map(c => enc(x[c.name]))), affected_row_count: 0 } } }; }
          const out = st.run(...args); return { type: 'ok', response: { type: 'execute', result: { cols: [], rows: [], affected_row_count: Number(out.changes) } } };
        } catch (e) { return { type: 'error', error: { message: e.message } }; }
      });
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ results }));
    });
  }).listen(0);
}
function makeZip(list) {
  const locals = [], central = []; let off = 0;
  for (const [name, content] of list) {
    const data = Buffer.from(content), n = Buffer.from(name), crc = zlib.crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, data); central.push(ch, n); off += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(list.length, 8); end.writeUInt16LE(list.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');

async function call(p, opts = {}) {
  const headers = { ...(opts.headers || {}), ...(cookie ? { cookie } : {}) };
  if (opts.json) { headers['content-type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
  const r = await fetch(U + p, { ...opts, headers, redirect: 'manual' });
  const set = r.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
  const type = r.headers.get('content-type') || '';
  return { status: r.status, headers: r.headers, body: type.includes('json') ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
const form = o => { const fd = new FormData(); for (const [k, v] of Object.entries(o)) fd.append(k, v); return fd; };

before(async () => {
  turso = fakeTurso(); gh = http.createServer((req, res) => { const f = files[req.url]; if (!f) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-length': f.length }); res.end(f); }).listen(0);
  await Promise.all([new Promise(ok => turso.on('listening', ok)), new Promise(ok => gh.on('listening', ok))]);
  const key = crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }).replace(/\n/g, '\\n');
  srv = spawn(process.execPath, ['--no-warnings', path.join(__dirname, '..', 'server.js')], { stdio: 'pipe', env: { ...process.env, PORT, ADMIN_PASSWORD: PW, NODE_ENV: 'test',
    TURSO_DATABASE_URL: `http://127.0.0.1:${turso.address().port}`, TURSO_AUTH_TOKEN: 'jeton-turso', SIGNING_KEY: key, STORE_SALT: 'sel-de-test', CRON_SECRET: CRON,
    TEST_RELEASE_ORIGIN: `http://127.0.0.1:${gh.address().port}`, VIRUSTOTAL_API_KEY: '', DATA_DIR: '' } });
  let log = ''; srv.stderr.on('data', d => log += d);
  await new Promise((ok, ko) => { srv.stdout.on('data', d => /mode cloud/.test(d) && ok()); srv.on('exit', c => ko(new Error('serveur arrêté : ' + c + log))); });
  assert.equal((await call('/api/login', { method: 'POST', json: { password: PW }, headers: { 'x-forwarded-proto': 'https' } })).status, 200);
});
after(() => { srv.kill(); turso.close(); gh.close(); });

let app;
test('cloud : publication depuis une release GitHub, téléchargement redirigé', async () => {
  const exe = Buffer.concat([Buffer.from('MZ'), Buffer.alloc(4000, 5)]), sha = crypto.createHash('sha256').update(exe).digest('hex');
  files['/moi/outil/releases/download/v1.0/outil.exe'] = exe;
  const base = `http://127.0.0.1:${gh.address().port}`;
  assert.equal((await call('/api/admin/uploads', { method: 'POST', body: exe })).status, 400, 'envoi direct refusé en cloud');
  const bad = await call('/api/admin/apps', { method: 'POST', body: form({ name: 'X', sourceUrl: 'https://evil.example/x.exe' }) });
  assert.equal(bad.status, 400); assert.match(bad.body.error, /release GitHub/);
  const r = await call('/api/admin/apps', { method: 'POST', body: form({ name: 'Outil', version: '1.0', sourceUrl: base + '/moi/outil/releases/download/v1.0/outil.exe', icon: new File([PNG], 'i.png') }) });
  assert.equal(r.status, 201, JSON.stringify(r.body)); app = r.body;
  const b = app.builds[0]; assert.equal(b.sha256, sha); assert.equal(b.external, true);
  const dl = await call('/download/' + b.id); assert.equal(dl.status, 302); assert.equal(dl.headers.get('location'), base + '/moi/outil/releases/download/v1.0/outil.exe');
  const pub = (await call('/api/public-key')).body.toString();
  assert.ok(crypto.verify(null, Buffer.from(sha), pub, Buffer.from(b.signature, 'base64')));
  const icon = await call('/icon/' + app.id); assert.equal(icon.status, 200); assert.ok(icon.body.equals(PNG), 'icône stockée dans la base');
  assert.equal((await call('/api/apps')).body[0].downloads, 1);
  assert.equal((await call('/bundle?apps=' + app.id)).status, 501);
});

test('cloud : app web stockée dans la base et servie en bac à sable', async () => {
  files['/moi/jeu/releases/download/v1/jeu-web.zip'] = makeZip([['index.html', '<h1>jeu</h1>'], ['js/a.js', 'x=1'], ['../evil', 'x']]);
  const base = `http://127.0.0.1:${gh.address().port}`;
  const evil = await call('/api/admin/apps', { method: 'POST', body: form({ name: 'Jeu', webapp: '1', sourceUrl: base + '/moi/jeu/releases/download/v1/jeu-web.zip' }) });
  assert.equal(evil.status, 400, 'chemin piégé refusé');
  files['/moi/jeu/releases/download/v1/jeu-web.zip'] = makeZip([['index.html', '<h1>jeu</h1>'], ['js/a.js', 'x=1']]);
  const r = await call('/api/admin/apps', { method: 'POST', body: form({ name: 'Jeu', webapp: '1', sourceUrl: base + '/moi/jeu/releases/download/v1/jeu-web.zip' }) });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const page = await call(`/play/${r.body.id}/`); assert.equal(page.status, 200); assert.equal(page.body.toString(), '<h1>jeu</h1>');
  assert.match(page.headers.get('content-security-policy'), /^sandbox /);
  assert.equal((await call(`/play/${r.body.id}/js/a.js`)).body.toString(), 'x=1');
  assert.equal((await call(`/play/${r.body.id}/..%2f..%2fapi%2fme`)).status, 404);
});

test('cloud : journal, cron protégé, sauvegarde JSON', async () => {
  const list = (await call('/api/ledger')).body.reverse(), pem = (await call('/api/public-key')).body.toString();
  assert.ok(list.length >= 2);
  list.forEach((l, i) => { assert.equal(l.prev, i ? list[i - 1].hash : '0'.repeat(64)); assert.ok(crypto.verify(null, Buffer.from(l.hash), pem, Buffer.from(l.sig, 'base64'))); });
  assert.equal((await call('/api/cron')).status, 401);
  assert.equal((await call('/api/cron', { headers: { authorization: 'Bearer ' + CRON } })).status, 200);
  const bk = await call('/api/admin/backup'); assert.equal(bk.status, 200);
  const tar = zlib.gunzipSync(bk.body); assert.equal(tar.subarray(0, 10).toString(), 'store.json');
  const data = JSON.parse(tar.subarray(512, 512 + parseInt(tar.subarray(124, 135).toString(), 8)).toString());
  assert.equal(data.tables.apps.length, 2); assert.ok(data.tables.blobs.some(b => b.k.startsWith('icons/')));
  assert.equal((await call('/api/me')).body.cloud, true);
});
