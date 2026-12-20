'use strict';
// Générateur de QR code (ISO/IEC 18004) : mode octet, correction M, versions 1 à 10. Rendu SVG.
const QR = (() => {
  // [blocs du groupe 1, octets de données, blocs du groupe 2, octets de données, octets de correction par bloc]
  const RS = [null, [1, 16, 0, 0, 10], [1, 28, 0, 0, 16], [1, 44, 0, 0, 26], [2, 32, 0, 0, 18], [2, 43, 0, 0, 24], [4, 27, 0, 0, 16],
    [4, 31, 0, 0, 18], [2, 38, 2, 39, 22], [3, 36, 2, 37, 22], [4, 43, 1, 44, 26]];
  const ALIGN = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];
  const EXP = new Array(512), LOG = new Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  const mul = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0;
  function ecc(data, n) {
    let gen = [1];
    for (let i = 0; i < n; i++) { const g = new Array(gen.length + 1).fill(0); gen.forEach((c, j) => { g[j] ^= c; g[j + 1] ^= mul(c, EXP[i]); }); gen = g; }
    const res = data.concat(new Array(n).fill(0));
    for (let i = 0; i < data.length; i++) { const f = res[i]; if (f) for (let j = 1; j < gen.length; j++) res[i + j] ^= mul(gen[j], f); }
    return res.slice(data.length);
  }
  const bch = (value, poly, bits) => { let v = value << (bits - 1); const deg = Math.floor(Math.log2(poly)); for (let i = Math.floor(Math.log2(v)); i >= deg; i--) if (v >> i & 1) v ^= poly << (i - deg); return (value << (bits - 1)) | v; };

  function encode(text) {
    const bytes = [...new TextEncoder().encode(text)];
    let ver = 1;
    for (; ver <= 10; ver++) { const r = RS[ver], cap = r[0] * r[1] + r[2] * r[3]; if (4 + (ver < 10 ? 8 : 16) + bytes.length * 8 <= cap * 8) break; }
    if (ver > 10) throw new Error('Texte trop long pour le QR code');
    const [b1, d1, b2, d2, ecn] = RS[ver], cap = b1 * d1 + b2 * d2;
    // Flux de bits : mode octet, longueur, données, terminateur, octets de bourrage
    const bits = []; const put = (v, n) => { for (let i = n - 1; i >= 0; i--) bits.push(v >> i & 1); };
    put(4, 4); put(bytes.length, ver < 10 ? 8 : 16); bytes.forEach(b => put(b, 8));
    put(0, Math.min(4, cap * 8 - bits.length)); while (bits.length % 8) bits.push(0);
    const data = []; for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let p = 0; data.length < cap; p ^= 1) data.push(p ? 0x11 : 0xec);
    // Blocs, correction d'erreurs, entrelacement
    const blocks = []; let off = 0;
    for (let i = 0; i < b1 + b2; i++) { const n = i < b1 ? d1 : d2; const d = data.slice(off, off + n); off += n; blocks.push({ d, e: ecc(d, ecn) }); }
    const out = [];
    for (let i = 0; i < Math.max(d1, d2); i++) blocks.forEach(b => i < b.d.length && out.push(b.d[i]));
    for (let i = 0; i < ecn; i++) blocks.forEach(b => out.push(b.e[i]));

    const size = ver * 4 + 17, M = Array.from({ length: size }, () => new Array(size).fill(0)), F = M.map(r => r.map(() => false));
    const set = (r, c, v) => { M[r][c] = v ? 1 : 0; F[r][c] = true; };
    const finder = (r, c) => { for (let i = -1; i <= 7; i++) for (let j = -1; j <= 7; j++) { const y = r + i, x = c + j; if (y < 0 || x < 0 || y >= size || x >= size) continue;
      set(y, x, i >= 0 && i <= 6 && j >= 0 && j <= 6 && (i === 0 || i === 6 || j === 0 || j === 6 || (i >= 2 && i <= 4 && j >= 2 && j <= 4))); } };
    finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
    for (let i = 8; i < size - 8; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    const al = ALIGN[ver];
    al.forEach((r, i) => al.forEach((c, j) => { const last = al.length - 1; if ((!i && !j) || (!i && j === last) || (i === last && !j)) return; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) set(r + i, c + j, Math.max(Math.abs(i), Math.abs(j)) !== 1); }));
    // Zones réservées : format, version, module sombre
    for (let i = 0; i < 9; i++) { F[8][i] = F[i][8] = true; } for (let i = 0; i < 8; i++) { F[8][size - 1 - i] = F[size - 1 - i][8] = true; }
    set(size - 8, 8, 1);
    if (ver >= 7) { const v = bch(ver, 0x1f25, 13); for (let i = 0; i < 18; i++) { const b = v >> i & 1, a = Math.floor(i / 3), c = size - 11 + i % 3; set(a, c, b); set(c, a, b); } }
    // Placement en zigzag
    const stream = []; out.forEach(b => { for (let i = 7; i >= 0; i--) stream.push(b >> i & 1); });
    let k = 0;
    for (let right = size - 1, up = true; right >= 1; right -= 2, up = !up) {
      if (right === 6) right = 5;
      for (let n = 0; n < size; n++) { const r = up ? size - 1 - n : n;
        for (const c of [right, right - 1]) if (!F[r][c]) M[r][c] = stream[k++] || 0; }
    }
    // Choix du masque par pénalité
    const MASKS = [(r, c) => (r + c) % 2 === 0, r => r % 2 === 0, (r, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0, (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
      (r, c) => r * c % 2 + r * c % 3 === 0, (r, c) => (r * c % 2 + r * c % 3) % 2 === 0, (r, c) => ((r + c) % 2 + r * c % 3) % 2 === 0];
    const withMask = m => {
      const G = M.map((row, r) => row.map((v, c) => F[r][c] ? v : v ^ (MASKS[m](r, c) ? 1 : 0)));
      const fmt = bch((0 << 3) | m, 0x537, 11) ^ 0x5412; // niveau M = 00
      for (let i = 0; i < 15; i++) {
        const b = fmt >> i & 1;
        if (i < 6) G[i][8] = b; else if (i < 8) G[i + 1][8] = b; else G[size - 15 + i][8] = b;
        if (i < 8) G[8][size - 1 - i] = b; else if (i < 9) G[8][7] = b; else G[8][14 - i] = b;
      }
      return G;
    };
    const penalty = G => {
      let p = 0;
      for (let pass = 0; pass < 2; pass++) for (let i = 0; i < size; i++) { let run = 1;
        for (let j = 1; j < size; j++) { const a = pass ? G[j][i] : G[i][j], b = pass ? G[j - 1][i] : G[i][j - 1]; if (a === b) run++; else { if (run >= 5) p += run - 2; run = 1; } }
        if (run >= 5) p += run - 2; }
      for (let i = 0; i < size - 1; i++) for (let j = 0; j < size - 1; j++) { const s = G[i][j] + G[i + 1][j] + G[i][j + 1] + G[i + 1][j + 1]; if (s === 0 || s === 4) p += 3; }
      const dark = G.flat().reduce((a, b) => a + b, 0); p += Math.floor(Math.abs(dark * 20 / (size * size) - 10)) * 10;
      return p;
    };
    let best = null;
    for (let m = 0; m < 8; m++) { const G = withMask(m), p = penalty(G); if (!best || p < best.p) best = { G, p }; }
    return best.G;
  }
  function svg(text, { margin = 4, color = 'currentColor' } = {}) {
    const G = encode(text), n = G.length + margin * 2; let d = '';
    G.forEach((row, r) => row.forEach((v, c) => { if (v) d += `M${c + margin} ${r + margin}h1v1h-1z`; }));
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img"><path fill="${color}" d="${d}"/></svg>`;
  }
  return { encode, svg };
})();
if (typeof module !== 'undefined') module.exports = QR;
