// Lecture de zip / APK directement sur le disque, sans charger le fichier en mémoire.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

class DiskReader {
  constructor(file) { this.fd = fs.openSync(file, 'r'); this.size = fs.fstatSync(this.fd).size; }
  read(off, len) { const b = Buffer.alloc(Math.max(0, Math.min(len, this.size - off))); fs.readSync(this.fd, b, 0, b.length, off); return b; }
  close() { fs.closeSync(this.fd); }
}
const withReader = (file, fn) => { const r = new DiskReader(file); try { return fn(r); } finally { r.close(); } };
const fail = msg => Object.assign(new Error(msg), { code: 400 });

function entries(r) {
  const tailLen = Math.min(r.size, 65557), tail = r.read(r.size - tailLen, tailLen);
  let eocd = -1; for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return null;
  const count = tail.readUInt16LE(eocd + 10), cdSize = tail.readUInt32LE(eocd + 12), cdOffset = tail.readUInt32LE(eocd + 16);
  if (cdOffset === 0xffffffff || count === 0xffff) throw fail('Zip64 non pris en charge');
  const cd = r.read(cdOffset, cdSize), list = [];
  for (let i = 0, p = 0; i < count && p + 46 <= cd.length && cd.readUInt32LE(p) === 0x02014b50; i++) {
    const nl = cd.readUInt16LE(p + 28), xl = cd.readUInt16LE(p + 30), cl = cd.readUInt16LE(p + 32);
    list.push({ name: cd.subarray(p + 46, p + 46 + nl).toString(), method: cd.readUInt16LE(p + 10), flags: cd.readUInt16LE(p + 8),
      csize: cd.readUInt32LE(p + 20), usize: cd.readUInt32LE(p + 24), local: cd.readUInt32LE(p + 42) });
    p += 46 + nl + xl + cl;
  }
  return { cdOffset, list };
}
function entryData(r, e, maxOut) {
  if (e.flags & 1) throw fail('Zip chiffré non pris en charge');
  const h = r.read(e.local, 30), raw = r.read(e.local + 30 + h.readUInt16LE(26) + h.readUInt16LE(28), e.csize);
  if (e.method === 0) return raw;
  if (e.method === 8) return zlib.inflateRawSync(raw, { maxOutputLength: maxOut }); // borne contre les « bombes zip »
  throw fail('Compression du zip non prise en charge');
}

// --- Certificat de signature APK : schéma v2/v3 puis v1 ---
function der(buf, pos) {
  let len = buf[pos + 1], hdr = 2;
  if (len & 0x80) { const n = len & 0x7f; len = 0; for (let i = 0; i < n; i++) len = len * 256 + buf[pos + 2 + i]; hdr += n; }
  return { tag: buf[pos], start: pos + hdr, end: pos + hdr + len, total: buf.subarray(pos, pos + hdr + len) };
}
const kids = (buf, el) => { const out = []; for (let p = el.start; p < el.end;) { const c = der(buf, p); out.push(c); p = c.end; } return out; };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
function apkCert(file) {
  try {
    return withReader(file, r => {
      const z = entries(r); if (!z) return null;
      const foot = r.read(z.cdOffset - 24, 24);
      if (foot.subarray(8).toString() === 'APK Sig Block 42') {
        const size = Number(foot.readBigUInt64LE(0)), block = r.read(z.cdOffset - size - 8, size + 8);
        for (let p = 8; p < block.length - 24;) {
          const len = Number(block.readBigUInt64LE(p)), id = block.readUInt32LE(p + 8), val = block.subarray(p + 12, p + 8 + len);
          if (id === 0x7109871a || id === 0xf05368c0) {
            const sdLen = val.readUInt32LE(8), sd = val.subarray(12, 12 + sdLen);
            const r0 = sd.readUInt32LE(0) + 8, certLen = sd.readUInt32LE(r0);
            return sha(sd.subarray(r0 + 4, r0 + 4 + certLen));
          }
          p += 8 + len;
        }
      }
      const e = z.list.find(x => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(x.name)); if (!e) return null;
      const p7 = entryData(r, e, 1 << 20);
      const signedData = kids(p7, kids(p7, der(p7, 0))[1])[0];
      const certs = kids(p7, signedData).find(c => c.tag === 0xa0);
      return sha(kids(p7, certs)[0].total);
    });
  } catch { return null; }
}

// --- App web : extraction sûre ---
const WEB_MIME = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.map': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.bin': 'application/octet-stream', '.xml': 'application/xml' };
const MAX_WEB_FILES = 3000, MAX_WEB_SIZE = 300 * 1024 * 1024;
function webPlan(r) {
  const z = entries(r); if (!z) throw fail('Zip illisible');
  const evil = z.list.find(e => e.name.split(/[\\/]/).includes('..') || /^([a-z]:)?[\\/]/i.test(e.name));
  if (evil) throw fail('Chemin interdit dans le zip : ' + evil.name);
  const files = z.list.filter(e => !e.name.endsWith('/') && !/(^|\/)(__MACOSX|\.)/.test(e.name));
  if (files.length > MAX_WEB_FILES) throw fail(`${MAX_WEB_FILES} fichiers maximum dans une app web`);
  const first = files[0]?.name.split('/')[0], prefix = files.length && files.every(e => e.name.startsWith(first + '/')) ? first + '/' : '';
  if (!files.some(e => e.name === prefix + 'index.html')) throw fail('Le zip doit contenir un index.html à la racine');
  return files.map(e => {
    const rel = path.posix.normalize(e.name.slice(prefix.length));
    if (rel.startsWith('..') || path.posix.isAbsolute(rel) || rel.includes('\\')) throw fail('Chemin interdit dans le zip : ' + e.name);
    return { e, rel };
  }).filter(x => WEB_MIME[path.extname(x.rel).toLowerCase()]); // exécutables et types inconnus ignorés
}
const checkWebZip = file => withReader(file, r => webPlan(r).length);
function extractWeb(file, dest) {
  withReader(file, r => {
    let total = 0;
    for (const { e, rel } of webPlan(r)) {
      const data = entryData(r, e, MAX_WEB_SIZE - total); total += data.length;
      if (total > MAX_WEB_SIZE) throw fail('App web trop volumineuse une fois décompressée');
      const fp = path.join(dest, rel); fs.mkdirSync(path.dirname(fp), { recursive: true }); fs.writeFileSync(fp, data);
    }
  });
}

// --- Vérification du vrai format ---
const head = (file, n) => withReader(file, r => r.read(0, n));
const tail = (file, n) => withReader(file, r => r.read(Math.max(0, r.size - n), n));
const starts = (b, sig) => b.subarray(0, sig.length).equals(Buffer.from(sig));
const ZIP = f => starts(head(f, 4), [0x50, 0x4b, 3, 4]);
const FORMATS = {
  '.apk': ZIP, '.aab': ZIP, '.zip': ZIP, '.exe': f => starts(head(f, 2), [0x4d, 0x5a]),
  '.msi': f => starts(head(f, 8), [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]),
  '.dmg': f => tail(f, 512).subarray(0, 4).toString() === 'koly', '.pkg': f => starts(head(f, 4), [0x78, 0x61, 0x72, 0x21]),
  '.deb': f => head(f, 7).toString() === '!<arch>', '.appimage': f => starts(head(f, 4), [0x7f, 0x45, 0x4c, 0x46]),
};

// Infos d'un APK pour pré-remplir le formulaire : manifeste binaire et plus grande icône PNG/WebP du lanceur
function apkInfo(file) {
  return withReader(file, r => {
    const z = entries(r); if (!z) return {};
    const m = z.list.find(e => e.name === 'AndroidManifest.xml');
    const icons = z.list.filter(e => /^res\/(mipmap|drawable)[^/]*\/(ic_launcher|icon|app_icon)\.(png|webp)$/i.test(e.name) && e.usize < 1048576 && !/round/i.test(e.name));
    const rank = n => ['xxxhdpi', 'xxhdpi', 'xhdpi', 'hdpi', 'mdpi'].findIndex(d => n.includes(d) ) >>> 0;
    icons.sort((a, b) => rank(a.name) - rank(b.name));
    const ic = icons[0];
    return { manifest: m && m.usize < 4194304 ? entryData(r, m, 4194304) : null,
      icon: ic ? { ext: path.extname(ic.name).toLowerCase(), data: entryData(r, ic, 1048576) } : null };
  });
}
module.exports = { apkInfo, apkCert, extractWeb, checkWebZip, FORMATS, WEB_MIME };
