// Double authentification TOTP (RFC 6238), SHA-1, 6 chiffres, 30 s.
'use strict';
const crypto = require('node:crypto');
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const b32enc = buf => { let bits = '', out = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0'); for (let i = 0; i < bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]; return out; };
const b32dec = s => { let bits = ''; for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, '0'); return Buffer.from(bits.match(/.{8}/g).map(x => parseInt(x, 2))); };
function hotp(secret, counter) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', b32dec(secret)).update(msg).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
// Renvoie le compteur accepté (pour interdire sa réutilisation) ou 0.
function check(secret, code, lastUsed = 0, now = Date.now()) {
  code = String(code || '').replace(/\s/g, ''); if (!/^\d{6}$/.test(code)) return 0;
  const c0 = Math.floor(now / 30e3);
  for (const c of [c0 - 1, c0, c0 + 1]) if (c > lastUsed && crypto.timingSafeEqual(Buffer.from(hotp(secret, c)), Buffer.from(code))) return c;
  return 0;
}
module.exports = { b32enc, b32dec, hotp, check };
