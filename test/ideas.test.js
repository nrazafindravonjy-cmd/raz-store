// Jeu des idées : proposition avec preuve de travail, validation, jetons hebdomadaires, crédit sur la fiche.
'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PW = 'mot-de-passe-de-test';
const PORT = 4010 + Math.floor(Math.random() * 9);
const U = `http://localhost:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'raz-i-'));
let srv;

// Un « navigateur » = sa propre boîte à cookies
function browser() {
  const jar = {};
  return async (p, opts = {}) => {
    const headers = { origin: U, ...(opts.headers || {}) };
    const c = Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '); if (c) headers.cookie = c;
    if (opts.json) { headers['content-type'] = 'application/json'; opts.body = JSON.stringify(opts.json); }
    const r = await fetch(U + p, { ...opts, headers, redirect: 'manual' });
    for (const s of r.headers.getSetCookie()) { const [kv] = s.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const type = r.headers.get('content-type') || '';
    return { status: r.status, headers: r.headers, body: type.includes('json') ? await r.json() : await r.text() };
  };
}
const zeros = buf => { let n = 0; for (const b of buf) { if (b === 0) { n += 8; continue; } return n + Math.clz32(b) - 24; } return n; };
const solve = (c, bits) => { for (let i = 0; ; i++) if (zeros(crypto.createHash('sha256').update(c + ':' + i).digest()) >= bits) return i; };
async function propose(b, idea) {
  const { c, bits } = (await b('/api/ideas/challenge')).body;
  return b('/api/ideas', { method: 'POST', json: { accept: true, ...idea, c, nonce: solve(c, bits) } });
}

before(async () => {
  srv = spawn(process.execPath, ['--no-warnings', path.join(__dirname, '..', 'server.js')], { stdio: 'pipe', env: { ...process.env, PORT, DATA_DIR: tmp, ADMIN_PASSWORD: PW, VIRUSTOTAL_API_KEY: '' } });
  await new Promise((ok, ko) => { srv.stdout.on('data', d => /RAZ STORE/.test(d) && ok()); srv.on('exit', c => ko(new Error('serveur arrêté : ' + c))); });
});
after(() => { srv.kill(); fs.rmSync(tmp, { recursive: true, force: true }); });

test('jeu des idées', async () => {
  const admin = browser(), alice = browser(), bob = browser();
  assert.equal((await admin('/api/login', { method: 'POST', json: { password: PW } })).status, 200);

  // Sans preuve de travail valide : refusé
  assert.equal((await alice('/api/ideas', { method: 'POST', json: { title: 'Test', pitch: 'Une idée de test', c: 'x.y.z', nonce: 1 } })).status, 400);
  const r = await propose(alice, { title: 'Colocation zen', pitch: 'Partager les dépenses et les tâches sans dispute.', author: 'Lova' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const id = r.body.id;
  // En attente : visible par son auteur seulement
  assert.ok(r.body.ideas.some(i => i.id === id && i.stage === 'pending'));
  assert.ok(!(await bob('/api/ideas')).body.ideas.some(i => i.id === id));
  assert.equal((await bob(`/api/ideas/${id}/vote`, { method: 'POST', json: { n: 1 } })).status, 404, 'pas de jeton sur une idée non validée');
  assert.equal((await propose(alice, { title: 'Pub', pitch: 'Visitez https://spam.example maintenant' })).status, 400, 'liens refusés');

  // Validation
  assert.equal((await admin('/api/admin/stats')).body.ideas, 1);
  assert.equal((await admin('/api/admin/ideas', { method: 'POST', json: { id, stage: 'open' } })).status, 200);

  // Jetons : 3 par semaine et par appareil, reprise possible
  for (let k = 0; k < 3; k++) assert.equal((await bob(`/api/ideas/${id}/vote`, { method: 'POST', json: { n: 1 } })).status, 200);
  const no = await bob(`/api/ideas/${id}/vote`, { method: 'POST', json: { n: 1 } });
  assert.equal(no.status, 400, 'plus de jetons');
  let st = (await bob(`/api/ideas/${id}/vote`, { method: 'POST', json: { n: -1 } })).body;
  assert.equal(st.tokensLeft, 1); assert.equal(st.ideas.find(i => i.id === id).mine, 2);
  st = (await alice(`/api/ideas/${id}/vote`, { method: 'POST', json: { n: 1 } })).body;
  assert.equal(st.ideas.find(i => i.id === id).score, 3, 'score de la saison : 2 + 1');
  assert.equal(st.tokensLeft, 2, 'chaque appareil a ses propres jetons');

  // Sortie : l'auteur est crédité sur la fiche de l'app
  const fd = new FormData(); fd.append('name', 'Coloc');
  const up = await admin('/api/admin/uploads?name=coloc.exe', { method: 'POST', body: Buffer.concat([Buffer.from('MZ'), Buffer.alloc(2000, 7)]) });
  fd.append('upload', up.body.token); fd.append('filename', 'coloc.exe');
  const app = (await admin('/api/admin/apps', { method: 'POST', body: fd })).body;
  assert.equal((await admin('/api/admin/ideas', { method: 'POST', json: { id, stage: 'released', appId: app.id } })).status, 200);
  assert.equal((await bob('/api/apps/' + app.id)).body.ideaBy, 'Lova');
  assert.equal((await bob(`/api/ideas/${id}/vote`, { method: 'POST', json: { n: 1 } })).status, 404, 'plus de jetons sur une idée sortie');

  // Ancienne adresse et page
  const old = await bob('/bientot'); assert.equal(old.status, 301); assert.equal(old.headers.get('location'), '/idees');
  assert.equal((await bob('/idees')).status, 200);
});
