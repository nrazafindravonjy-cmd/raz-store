'use strict';
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const size = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' Mo' : (b / 1e3).toFixed(0) + ' Ko';
const toast = m => { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.append(t); setTimeout(() => t.remove(), 2200); };
const scanTag = s => s?.status === 'propre' ? '<span class="tag ok">✓ 0 virus</span>' : s?.status === 'alerte' ? '<span class="tag bad">⚠ alerte</span>' : '<span class="tag">✓ signé</span>';
const view = $('#view');

async function home() {
  const apps = await (await fetch('/api/apps')).json();
  view.innerHTML = `
  <section class="hero"><h1>Mes apps.<br><em>Zéro</em> virus.</h1><p>Chaque fichier est signé Ed25519, haché SHA-256 et scanné. Vérifie avant d'installer.</p></section>
  <div class="ticker" aria-hidden="true"><div>${'★ SIGNÉ ED25519 ★ SHA-256 PUBLIC ★ SCAN VIRUSTOTAL ★ HTTPS ONLY ★ AUCUN TRACKER '.repeat(8)}</div></div>
  <div class="bar"><input id="q" placeholder="CHERCHER UNE APP…" aria-label="Chercher"></div>
  <div class="grid" id="grid"></div>
  <section id="securite" class="detail"><section><h2>Comment on te protège.</h2></section><section>${checks()}</section></section>`;
  const render = q => {
    const list = apps.filter(a => (a.name + a.category + a.description).toLowerCase().includes(q.toLowerCase()));
    $('#grid').innerHTML = list.length ? list.map(a => `
      <a class="card" href="/app/${a.id}"><div class="icon">${esc(a.name[0])}</div><h3>${esc(a.name)}</h3>
      <div class="meta"><span>${esc(a.category)}</span><span>v${esc(a.version)}</span><span>${a.rating ? '★ ' + a.rating : 'Pas noté'}</span><span>${a.downloads} DL</span></div>
      <div class="meta">${scanTag(a.scan)}</div></a>`).join('') : '<div class="empty">AUCUNE APP POUR L\'INSTANT.</div>';
  };
  render(''); $('#q').oninput = e => render(e.target.value);
}

const checks = (a = {}) => `<div class="box"><h4>Protections</h4>
  <div class="check"><b>01</b>Fichier signé par la clé privée du store (Ed25519).</div>
  <div class="check"><b>02</b>Empreinte SHA-256 publiée : compare-la après téléchargement.</div>
  <div class="check"><b>03</b>Scan VirusTotal (70+ antivirus) ; téléchargement bloqué si alerte.</div>
  <div class="check"><b>04</b>Seul l'admin peut publier (mot de passe + limite d'essais).</div>
  <div class="check"><b>05</b>Headers stricts (CSP, HSTS, nosniff), aucun script tiers.</div></div>`;

async function detail(id) {
  const r = await fetch('/api/apps/' + id); if (!r.ok) return view.innerHTML = '<div class="empty">APP INTROUVABLE.</div>';
  const a = await r.json(); const mine = +localStorage.getItem('rate:' + id) || 0;
  const s = a.scan || {};
  view.innerHTML = `<div class="detail"><section>
    <div class="icon">${esc(a.name[0])}</div><br><h2>${esc(a.name)}</h2><br>
    <div class="meta"><span class="tag">${esc(a.category)}</span><span class="tag">v${esc(a.version)}</span><span class="tag">${size(a.size)}</span><span class="tag">${a.downloads} DL</span>${scanTag(s)}</div>
    <div class="actions">${s.status === 'alerte' ? '<span class="tag bad">TÉLÉCHARGEMENT BLOQUÉ</span>' : `<a class="btn" href="/download/${a.id}">↓ Télécharger</a>`}
      <button class="btn alt" id="share">↗ Partager</button><button class="btn alt" id="copy">⧉ Lien</button></div>
    <p>${esc(a.description).replace(/\n/g, '<br>')}</p>
    <div class="box"><h4>Ta note — moyenne ${a.rating ?? '—'} (${a.votes} votes)</h4><div class="stars" id="stars">
      ${[1, 2, 3, 4, 5].map(n => `<button data-n="${n}" class="${n <= mine ? 'on' : ''}" aria-label="${n} étoiles">★</button>`).join('')}</div></div>
  </section><section>
    <div class="box"><h4>Empreinte SHA-256</h4><code class="hash">${a.sha256}</code></div>
    <div class="box"><h4>Signature Ed25519</h4><code class="hash">${a.signature}</code></div>
    <div class="box"><h4>Scan antivirus</h4><code>${s.status === 'propre' ? `0 détection / ${s.engines} moteurs` : s.status === 'alerte' ? `${s.malicious} malveillant, ${s.suspicious} suspect` : 'Scan en attente / non configuré'}</code>
      ${s.link ? `<br><a href="${esc(s.link)}" target="_blank" rel="noopener">Voir le rapport ↗</a>` : ''}</div>
    <div class="box"><h4>Vérifier toi-même</h4><code>Windows : certutil -hashfile ${esc(a.filename)} SHA256<br>Mac/Linux : shasum -a 256 ${esc(a.filename)}</code></div>
    ${checks()}
  </section></div>`;
  const link = location.href;
  $('#copy').onclick = () => navigator.clipboard.writeText(link).then(() => toast('LIEN COPIÉ'));
  $('#share').onclick = () => navigator.share ? navigator.share({ title: a.name, text: 'Télécharge ' + a.name + ' sur RAZ STORE', url: link }).catch(() => {})
    : navigator.clipboard.writeText(link).then(() => toast('LIEN COPIÉ'));
  $('#stars').onclick = async e => {
    const n = +e.target.dataset.n; if (!n) return;
    const r = await fetch(`/api/apps/${id}/rate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stars: n }) });
    if (r.ok) { localStorage.setItem('rate:' + id, n); toast('MERCI ★' + n); detail(id); } else toast((await r.json()).error);
  };
}

const route = () => { const m = location.pathname.match(/^\/app\/([a-f0-9]{16})$/); m ? detail(m[1]) : home(); scrollTo(0, 0); };
document.addEventListener('click', e => { const a = e.target.closest('a[href^="/app/"],a[href="/"]'); if (a) { e.preventDefault(); history.pushState(0, '', a.href); route(); } });
addEventListener('popstate', route); route();
