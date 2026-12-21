// Accès à la base, toujours asynchrone : SQLite local (node:sqlite) ou Turso via son API HTTP (sans dépendance).
'use strict';

function local(file) {
  const { DatabaseSync } = require('node:sqlite');
  const d = new DatabaseSync(file);
  const norm = a => a.map(v => v === undefined ? null : typeof v === 'boolean' ? +v : v);
  return {
    kind: 'local', raw: d,
    get: async (sql, ...a) => d.prepare(sql).get(...norm(a)),
    all: async (sql, ...a) => d.prepare(sql).all(...norm(a)),
    run: async (sql, ...a) => { const r = d.prepare(sql).run(...norm(a)); return { changes: Number(r.changes) }; },
    exec: async sql => d.exec(sql),
  };
}

// Turso / libSQL : POST /v2/pipeline. Les entiers arrivent en texte, les blobs en base64.
function turso(url, token) {
  const base = url.replace(/^libsql:\/\//, 'https://').replace(/\/$/, '');
  const arg = v => v == null ? { type: 'null' } : Buffer.isBuffer(v) || v instanceof Uint8Array ? { type: 'blob', base64: Buffer.from(v).toString('base64') }
    : typeof v === 'boolean' ? { type: 'integer', value: String(+v) } : typeof v === 'number' ? (Number.isInteger(v) ? { type: 'integer', value: String(v) } : { type: 'float', value: v })
    : typeof v === 'bigint' ? { type: 'integer', value: String(v) } : { type: 'text', value: String(v) };
  const val = c => c.type === 'null' ? null : c.type === 'integer' ? Number(c.value) : c.type === 'float' ? Number(c.value) : c.type === 'blob' ? Buffer.from(c.base64 || '', 'base64') : c.value;
  async function pipeline(stmts) {
    const r = await fetch(base + '/v2/pipeline', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests: [...stmts.map(([sql, a]) => ({ type: 'execute', stmt: { sql, args: (a || []).map(arg) } })), { type: 'close' }] }) });
    if (!r.ok) throw new Error(`Turso : HTTP ${r.status}`);
    const out = (await r.json()).results.slice(0, stmts.length);
    for (const x of out) if (x.type === 'error') throw new Error('Turso : ' + (x.error?.message || 'erreur'));
    return out.map(x => x.response.result);
  }
  const rows = res => res.rows.map(r => Object.fromEntries(res.cols.map((c, i) => [c.name, val(r[i])])));
  return {
    kind: 'turso',
    get: async (sql, ...a) => rows((await pipeline([[sql, a]]))[0])[0],
    all: async (sql, ...a) => rows((await pipeline([[sql, a]]))[0]),
    run: async (sql, ...a) => ({ changes: (await pipeline([[sql, a]]))[0].affected_row_count }),
    // Plusieurs instructions séparées par « ; » (schéma) : envoyées en une seule requête
    exec: async sql => { const list = sql.split(';').map(s => s.trim()).filter(Boolean); if (list.length) await pipeline(list.map(s => [s])); },
  };
}

module.exports = { local, turso };
