'use strict';
const view = $('#view');
let cache = null;

async function home() {
  document.title = 'RAZ — Store';
  const apps = cache = await api('/api/apps');
  const cats = ['Tout', ...new Set(apps.map(a => a.category))];
  const dl = apps.reduce((n, a) => n + a.downloads, 0);
  view.innerHTML = `
    <section class="intro">
      <h1>Mes applications.<br><span>Vérifiées avant d'arriver chez vous.</span></h1>
      <ul class="facts"><li><b>${apps.length}</b> app${apps.length > 1 ? 's' : ''}</li><li><b>${fmtNum(dl)}</b> téléchargements</li>
        <li>Signées <b>Ed25519</b></li><li>Scannées par <b>70+ antivirus</b></li><li><b>0</b> tracker</li></ul>
    </section>
    <div class="tools">
      <div class="chips" role="group" aria-label="Catégories">${cats.map((c, i) => `<button class="chip" aria-pressed="${!i}" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <input class="search" type="search" placeholder="Rechercher" aria-label="Rechercher une app">
    </div>
    <section class="gallery" id="gallery" aria-live="polite"></section>
    <section id="securite" class="cols sec">${securityIntro()}</section>`;
  let cat = 'Tout', q = '';
  const render = () => {
    const list = apps.filter(a => (cat === 'Tout' || a.category === cat) && `${a.name} ${a.tagline} ${a.category}`.toLowerCase().includes(q));
    $('#gallery').innerHTML = list.map(a => `
      <a class="item" href="/app/${a.id}">${iconHtml(a)}
        <div><h3>${esc(a.name)}</h3><p>${esc(a.tagline || a.category)}</p></div>
        <div class="mini">${a.rating ? `<span class="star">★ ${String(a.rating).replace('.', ',')}</span>` : ''}<span>${esc(a.platform || '')}</span><span>${fmtNum(a.downloads)} ↓</span></div>
      </a>`).join('') || `<p class="empty">${apps.length ? 'Aucun résultat.' : 'Les premières apps arrivent bientôt.'}</p>`;
  };
  view.querySelector('.chips').onclick = e => {
    const b = e.target.closest('.chip'); if (!b) return;
    cat = b.dataset.c; view.querySelectorAll('.chip').forEach(x => x.setAttribute('aria-pressed', x === b)); render();
  };
  view.querySelector('.search').oninput = e => { q = e.target.value.trim().toLowerCase(); render(); };
  render();
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
}

const securityIntro = () => `
  <div><h2>Comment vos appareils sont protégés</h2>
    <p class="desc">Chaque fichier passe par les mêmes contrôles avant d'être proposé. Vous pouvez vérifier vous-même que ce que vous avez téléchargé est exactement ce que j'ai publié.</p></div>
  <div class="panel">
    ${[['Contenu vérifié', 'Le vrai format du fichier est contrôlé, pas seulement son extension.'],
       ['Signature numérique', 'Chaque fichier est signé avec la clé privée du store (Ed25519).'],
       ['Empreinte publique', 'Le SHA-256 est affiché pour comparer après téléchargement.'],
       ['Analyse antivirus', 'Scan VirusTotal ; un fichier signalé ne peut plus être téléchargé.'],
       ['Site verrouillé', 'HTTPS, aucun script tiers, aucun cookie de suivi.']]
      .map(([t, d]) => `<div class="check">${CHECK}<div>${t}<small>${d}</small></div></div>`).join('')}
  </div>`;

function scanLine(s) {
  if (s.status === 'clean') return [CHECK, 'Aucune menace détectée', `0 détection sur ${s.total} antivirus`];
  if (s.status === 'flagged') return [WARN, 'Menace signalée', `${s.malicious} malveillant, ${s.suspicious} suspect — téléchargement bloqué`];
  if (s.status === 'pending') return [WAIT, 'Analyse antivirus en cours', 'Le résultat apparaîtra ici'];
  return [WAIT, 'Analyse antivirus non disponible', 'Fichier signé et vérifié'];
}

async function detail(id) {
  let a;
  try { a = await api('/api/apps/' + id); } catch { view.innerHTML = '<a class="back" href="/">← Toutes les apps</a><p class="empty">Cette app n’existe pas.</p>'; return; }
  document.title = a.name + ' — RAZ Store';
  const [scanIcon, scanTitle, scanText] = scanLine(a.scan || {});
  const blocked = a.scan?.status === 'flagged';
  view.innerHTML = `
    <a class="back" href="/">← Toutes les apps</a>
    <section class="head">${iconHtml(a)}
      <div><h1>${esc(a.name)}</h1><p class="tag">${esc(a.tagline || a.category)}</p>
        <div class="cta">${blocked ? '<span class="blocked">Téléchargement bloqué par sécurité</span>'
          : `<a class="btn primary" href="/download/${a.id}" download>Télécharger <span aria-hidden="true">↓</span></a>`}
          <button class="btn ghost" id="share">Partager</button></div></div>
    </section>
    <section class="stats">
      <div><b>${a.rating ? String(a.rating).replace('.', ',') + ' ★' : '—'}</b><span>${a.votes} avis</span></div>
      <div><b>${fmtNum(a.downloads)}</b><span>téléchargements</span></div>
      <div><b>${esc(a.version)}</b><span>${esc(a.platform || '')} · ${fmtSize(a.size)}</span></div>
      <div><b>${esc(a.category)}</b><span>mis à jour le ${fmtDate(a.updatedAt)}</span></div>
    </section>
    <section class="cols">
      <div>
        <h2>À propos</h2><p class="desc">${esc(a.description) || 'Pas encore de description.'}</p>
        <div class="reviews"><h2>Avis</h2>
          <form id="rf"><div class="rate" role="radiogroup" aria-label="Votre note">${[1, 2, 3, 4, 5].map(n => `<button type="button" role="radio" aria-label="${n} sur 5" data-n="${n}">★</button>`).join('')}</div>
            <textarea class="field" name="comment" maxlength="500" placeholder="Un mot sur l'app (facultatif)">${esc(a.mine?.comment || '')}</textarea>
            <p class="mt"><button class="btn primary">${a.mine ? 'Modifier mon avis' : 'Publier mon avis'}</button></p></form>
          <div>${a.reviews.map(r => `<div class="review"><span class="s">${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}</span><time>${fmtDate(r.createdAt)}</time><p>${esc(r.comment)}</p></div>`).join('')}</div>
        </div>
      </div>
      <aside>
        <div class="panel"><h2>Sécurité</h2>
          <div class="check">${scanIcon}<div>${scanTitle}<small>${scanText}</small></div></div>
          <div class="check">${CHECK}<div>Format vérifié<small>${esc(a.filename)}</small></div></div>
          <div class="check">${CHECK}<div>Signé par RAZ Store<small>Signature Ed25519 vérifiable avec la <a href="/api/public-key">clé publique</a></small></div></div>
        </div>
        <div class="panel"><h2>Vérifier le fichier</h2>
          <small class="muted">Empreinte SHA-256</small><div class="hash">${a.sha256}</div>
          <p class="note">Après téléchargement, lancez cette commande puis comparez le résultat :</p>
          <div class="hash">${/Windows/.test(navigator.userAgent) ? 'certutil -hashfile ' : 'shasum -a 256 '}${esc(a.filename)}</div>
          <button class="btn ghost" id="copyHash">Copier l'empreinte</button>
        </div>
      </aside>
    </section>`;

  let stars = a.mine?.stars || 0;
  const paint = () => view.querySelectorAll('.rate button').forEach(b => { const on = +b.dataset.n <= stars; b.classList.toggle('on', on); b.setAttribute('aria-checked', +b.dataset.n === stars); });
  paint();
  view.querySelector('.rate').onclick = e => { const n = +e.target.dataset.n; if (n) { stars = n; paint(); } };
  $('#rf').onsubmit = async e => {
    e.preventDefault();
    if (!stars) return toast('Choisissez une note');
    try {
      await api(`/api/apps/${id}/reviews`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ stars, comment: e.target.comment.value }) });
      toast('Merci pour votre avis'); detail(id);
    } catch (err) { toast(err.message); }
  };
  const url = location.origin + '/app/' + a.id;
  $('#share').onclick = async () => {
    if (navigator.share) return navigator.share({ title: a.name, text: a.tagline || 'Découvrez ' + a.name, url }).catch(() => {});
    await navigator.clipboard.writeText(url); toast('Lien copié');
  };
  $('#copyHash').onclick = () => navigator.clipboard.writeText(a.sha256).then(() => toast('Empreinte copiée'));
}

function route() {
  const m = location.pathname.match(/^\/app\/([a-f0-9]{12})$/);
  m ? detail(m[1]) : home();
  if (!location.hash) scrollTo(0, 0);
}
document.addEventListener('click', e => {
  const a = e.target.closest('a[href]');
  if (!a || e.metaKey || e.ctrlKey || a.hasAttribute('download')) return;
  const u = new URL(a.href);
  if (u.origin === location.origin && (u.pathname === '/' || /^\/app\//.test(u.pathname))) {
    e.preventDefault(); history.pushState(null, '', u.pathname + u.hash); route();
  }
});
addEventListener('popstate', route);
route();
