// Sauvegarde : archive .tar.gz en flux, et envoi optionnel vers un stockage compatible S3 (AWS, Cloudflare R2, Backblaze B2…).
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');

function tarHeader(name, size, mtime) {
  const h = Buffer.alloc(512), put = (s, off, len) => h.write(s, off, len, 'utf8');
  put(name, 0, 100); put('0000644\0', 100, 8); put('0000000\0', 108, 8); put('0000000\0', 116, 8);
  put(size.toString(8).padStart(11, '0') + '\0', 124, 12); put(Math.floor(mtime / 1000).toString(8).padStart(11, '0') + '\0', 136, 12);
  put('        ', 148, 8); put('0', 156, 1); put('ustar\0', 257, 6); put('00', 263, 2);
  let sum = 0; for (const b of h) sum += b; put(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return h;
}
// files : [[nomDansArchive, cheminSurDisque]]
function tarGz(files) {
  async function* gen() {
    for (const [name, fp] of files) {
      if (!fs.existsSync(fp)) continue;
      const st = fs.statSync(fp); yield tarHeader(name, st.size, st.mtimeMs);
      for await (const chunk of fs.createReadStream(fp)) yield chunk;
      if (st.size % 512) yield Buffer.alloc(512 - (st.size % 512));
    }
    yield Buffer.alloc(1024);
  }
  return Readable.from(gen()).pipe(zlib.createGzip());
}
function walk(dir, base = '') {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? walk(path.join(dir, d.name), path.posix.join(base, d.name)) : [[path.posix.join(base, d.name), path.join(dir, d.name)]]);
}

// Signature AWS v4 pour un PUT (corps non signé : accepté par S3, R2 et B2)
async function s3Put({ endpoint, bucket, region = 'auto', accessKey, secretKey }, key, file) {
  const url = new URL(`${endpoint.replace(/\/$/, '')}/${bucket}/${key}`);
  const now = new Date(), amzDate = now.toISOString().replace(/[-:]|\.\d{3}/g, ''), day = amzDate.slice(0, 8);
  const headers = { host: url.host, 'x-amz-content-sha256': 'UNSIGNED-PAYLOAD', 'x-amz-date': amzDate };
  const signed = Object.keys(headers).sort().join(';');
  const canonicalHeaders = Object.keys(headers).sort().map(k => `${k}:${headers[k]}\n`).join('');
  const canonical = ['PUT', url.pathname, '', canonicalHeaders, signed, 'UNSIGNED-PAYLOAD'].join('\n');
  const scope = `${day}/${region}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, crypto.createHash('sha256').update(canonical).digest('hex')].join('\n');
  const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
  const kSig = hmac(hmac(hmac(hmac('AWS4' + secretKey, day), region), 's3'), 'aws4_request');
  const auth = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signed}, Signature=${crypto.createHmac('sha256', kSig).update(toSign).digest('hex')}`;
  const r = await fetch(url, { method: 'PUT', headers: { ...headers, authorization: auth, 'content-length': String(fs.statSync(file).size) },
    body: await fs.openAsBlob(file), duplex: 'half' });
  if (!r.ok) throw new Error(`Stockage externe : HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
}

module.exports = { tarGz, walk, s3Put, pipeline };
