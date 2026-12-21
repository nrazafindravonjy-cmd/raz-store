// Lecture du AndroidManifest.xml binaire d'un APK : nom du paquet, versionName, versionCode. Au mieux : renvoie {} si illisible.
'use strict';
function parseManifest(buf) {
  try {
    if (buf.readUInt16LE(0) !== 0x0003) return {};
    let p = buf.readUInt16LE(2), strings = [];
    const out = {};
    while (p < buf.length) {
      const type = buf.readUInt16LE(p), hsize = buf.readUInt16LE(p + 2), size = buf.readUInt32LE(p + 4);
      if (type === 0x0001) { // pool de chaînes
        const count = buf.readUInt32LE(p + 8), flags = buf.readUInt32LE(p + 16), sStart = buf.readUInt32LE(p + 20), utf8 = !!(flags & 0x100);
        for (let i = 0; i < count; i++) {
          let o = p + sStart + buf.readUInt32LE(p + hsize + i * 4);
          if (utf8) { o += buf[o] & 0x80 ? 2 : 1; let len = buf[o]; if (len & 0x80) { len = ((len & 0x7f) << 8) | buf[o + 1]; o += 2; } else o += 1; strings.push(buf.toString('utf8', o, o + len)); }
          else { let len = buf.readUInt16LE(o); if (len & 0x8000) { len = ((len & 0x7fff) << 16) | buf.readUInt16LE(o + 2); o += 4; } else o += 2; strings.push(buf.toString('utf16le', o, o + len * 2)); }
        }
      } else if (type === 0x0102) { // balise ouvrante
        const name = strings[buf.readUInt32LE(p + 20)], attrStart = buf.readUInt16LE(p + 24), attrSize = buf.readUInt16LE(p + 26), n = buf.readUInt16LE(p + 28);
        if (name === 'manifest') {
          for (let i = 0; i < n; i++) {
            const a = p + 16 + attrStart + i * attrSize, an = strings[buf.readUInt32LE(a + 4)], raw = buf.readInt32LE(a + 8), dtype = buf[a + 15], data = buf.readUInt32LE(a + 16);
            const val = raw >= 0 ? strings[raw] : dtype === 0x10 ? data : dtype === 0x03 ? strings[data] : undefined;
            if (['package', 'versionName', 'versionCode'].includes(an)) out[an] = val;
          }
          return out;
        }
      }
      if (!size) break; p += size;
    }
    return out;
  } catch { return {}; }
}
module.exports = { parseManifest };
