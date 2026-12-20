'use strict';
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const size = b => b > 1e6 ? (b / 1e6).toFixed(1) + ' Mo' : (b / 1e3).toFixed(0) + ' Ko';
const pad = n => String(n).padStart(2, '0');
const toast = m => { const t = document.createElement('div'); t.className = 'toast xs'; t.textContent = m; document.body.append(t); setTimeout(() => t.remove(), 2200); };
// Couleur stable par app, dérivée de son id
const hue = id => parseInt(id.slice(0, 4), 16) % 360;
const bg = a => `background:linear-gradient(160deg,hsl(${hue(a.id)} 55% 55%),hsl(${(hue(a.id) + 30) % 360} 60% 25%))`;
const tile = (a, cls = '') => `<div class="tile ${cls}" style="${bg(a)}">${esc(a.name[0])}</div>`;
const scanTxt = s => s?.status === 'propre' ? '<span class="ok">0 virus</span>' : s?.status === 'alerte' ? '<span class="bad">Alerte</span>' : 'Signé';
const view = $('#view');

async function home() {
  const apps = await (await fetch('/api/apps')).json();
  const deck = apps.slice(0, 3).reverse();
  view.innerHTML = `
  <section class="hero">
    <div class="stack">${deck.map(a => `<i style="${bg(a)}"></i>`).join('') || '<i style="background:#111"></i>'}</div>
    <h1 class="title"><span>Mes apps,</span><span>signées et</span><span>vérifiées</span></h1>
  </section>
  <section class="rail-wrap" id="apps">
    <div class="rail" id="rail"></div>
    <div class="ctrl xs"><input id="q" placeholder="Chercher une app" aria-label="Chercher">
      <div class="arrows"><button id="prev" aria-label="Précédent">←</button><button id="next" aria-label="Suivant">→</button></div></div>
  </section>
  <div class="band"><span id="count">${pad(apps.length)}</span><span>Apps</span></div>
  <section id="securite" class="detail"><div class="xs">Sécurité</div><div>${specs()}</div></section>`;
  const render = q => {
    const list = apps.filter(a => (a.name + a.category + a.description).toLowerCase().includes(q.toLowerCase()));
    $('#count').textContent = pad(list.length);
    $('#rail').innerHTML = list.length ? list.map(a => `<a class="card" href="/app/${a.id}">${tile(a)}
      <div class="xs">${esc(a.name)}</div><div class="xs mute">${esc(a.category)} · ${a.rating ? '★ ' + a.rating : 'v' + esc(a.version)}</div></a>`).join('')
      : '<div class="empty xs">Aucune app pour l\'instant</div>';
  };
  render(''); $('#q').oninput = e => render(e.target.value);
  const step = d => $('#rail').scrollBy({ left: d * $('#rail').clientWidth * .8, behavior: 'smooth' });
  $('#prev').onclick = () => step(-1); $('#next').onclick = () => step(1);
}

const specs = () => `<div class="specs xs">${[
  ['01 Signature', 'Chaque fichier est signé par la clé privée du store (Ed25519).'],
  ['02 Empreinte', 'Le SHA-256 est publié : compare-le après téléchargement.'],
  ['03 Antivirus', 'Scan VirusTotal (70+ moteurs) ; téléchargement bloqué si alerte.'],
  ['04 Publication', 'Seul l\'admin publie, avec mot de passe et limite d\'essais.'],
  ['05 Navigateur', 'CSP stricte, HSTS, aucun script ni tracker tiers.']].map(([h, t]) => `<div class="spec"><h4>${h}</h4>${t}</div>`).join('')}</div>`;

async function detail(id) {
  const r = await fetch('/api/apps/' + id); if (!r.ok) return view.innerHTML = '<div class="empty xs">App introuvable</div>';
  const a = await r.json(), s = a.scan || {}, mine = +localStorage.getItem('rate:' + id) || 0;
  view.innerHTML = `<section class="detail"><div>${tile(a)}</div><div>
    <h2>${esc(a.name)}</h2>
    <div class="facts xs"><span><b>Catégorie</b>${esc(a.category)}</span><span><b>Version</b>${esc(a.version)}</span><span><b>Taille</b>${size(a.size)}</span>
      <span><b>Téléchargements</b>${a.downloads}</span><span><b>Note</b>${a.rating ?? '—'} (${a.votes})</span><span><b>Statut</b>${scanTxt(s)}</span></div>
    <div class="actions">${s.status === 'alerte' ? '<span class="xs bad">Téléchargement bloqué</span>' : `<a class="btn main" href="/download/${a.id}">Télécharger ↓</a>`}
      <button class="btn" id="share">Partager ↗</button><button class="btn" id="copy">Copier le lien</button></div>
    <p class="desc">${esc(a.description).replace(/\n/g, '<br>')}</p>
    <div class="xs">Ta note</div><div class="stars" id="stars">${[1, 2, 3, 4, 5].map(n => `<button data-n="${n}" class="${n <= mine ? 'on' : ''}" aria-label="${n} étoiles">★</button>`).join('')}</div>
    <div class="specs xs">
      <div class="spec"><h4>SHA-256</h4><code>${a.sha256}</code></div>
      <div class="spec"><h4>Signature Ed25519</h4><code>${a.signature}</code></div>
      <div class="spec"><h4>Antivirus</h4>${s.status === 'propre' ? `0 détection / ${s.engines} moteurs` : s.status === 'alerte' ? `${s.malicious} malveillant, ${s.suspicious} suspect` : 'Scan en attente'}${s.link ? ` · <a href="${esc(s.link)}" target="_blank" rel="noopener">Rapport ↗</a>` : ''}</div>
      <div class="spec"><h4>Vérifier toi-même</h4><code>certutil -hashfile ${esc(a.filename)} SHA256<br>shasum -a 256 ${esc(a.filename)}</code></div>
    </div></div></section>`;
  const link = location.href, copy = () => navigator.clipboard.writeText(link).then(() => toast('Lien copié'));
  $('#copy').onclick = copy;
  $('#share').onclick = () => navigator.share ? navigator.share({ title: a.name, text: 'Télécharge ' + a.name + ' sur RAZ Store', url: link }).catch(() => {}) : copy();
  $('#stars').onclick = async e => {
    const n = +e.target.dataset.n; if (!n) return;
    const r = await fetch(`/api/apps/${id}/rate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stars: n }) });
    if (r.ok) { localStorage.setItem('rate:' + id, n); toast('Merci ★' + n); detail(id); } else toast((await r.json()).error);
  };
}

const route = () => { const m = location.pathname.match(/^\/app\/([a-f0-9]{16})$/); m ? detail(m[1]) : home(); if (!location.hash) scrollTo(0, 0); };
document.addEventListener('click', e => { const a = e.target.closest('a[href^="/app/"],a[href="/"]'); if (a) { e.preventDefault(); history.pushState(0, '', a.href); route(); } });
addEventListener('popstate', route); route();
