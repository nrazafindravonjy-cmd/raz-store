'use strict';
const view = $('#view');
const BETA = new URLSearchParams(location.search).get('beta');
let catalog = null;

// En-tête traduit + choix de la langue
function chrome() {
  document.querySelectorAll('[data-t]').forEach(el => el.textContent = T[el.dataset.t]);
  const sel = $('#lang');
  sel.innerHTML = Object.entries(I18N).filter(([k]) => langOk(k)).map(([k, v]) => `<option value="${k}" ${k === LANG ? 'selected' : ''}>${v._name}</option>`).join('');
  sel.onchange = () => { localStorage.setItem('lang', sel.value); const u = new URL(location.href); if (sel.value === 'fr') u.searchParams.delete('lang'); else u.searchParams.set('lang', sel.value); location.href = u; };
}
const fresh = a => Date.now() - new Date(a.updatedAt) < 7 * 864e5 && new Date(a.updatedAt) - new Date(a.createdAt) > 3600e3;
const card = a => `<a class="item" href="${appPath(a)}">${iconHtml(a)}
  <div><h3>${esc(a.name)}${fresh(a) ? ` <span class="pill">${T.updatedBadge}</span>` : ''}</h3><p>${esc(a.tagline || a.category)}</p></div>
  <div class="mini">${a.rating ? `<span class="star">★ ${fmtRating(a.rating)}</span>` : ''}<span>${esc(a.builds.map(b => b.platform).join(' · '))}</span></div></a>`;
// Vitrine : une app en grand format (icône, accroche, capture, téléchargement), pour les catalogues courts
const showcase = a => { const b = a.builds.length ? bestBuild(a.builds) : null;
  return `<article class="show"><a class="show-main" href="${appPath(a)}">${iconHtml(a)}<div><h2>${esc(a.name)}</h2><p>${esc(a.tagline || a.category)}</p>
    <div class="mini">${a.rating ? `<span class="star">★ ${fmtRating(a.rating)}</span>` : ''}<span>${esc(a.category)}</span><span>${esc(a.builds.map(x => x.platform).join(' · '))}</span></div></div></a>
    ${a.shots?.length ? `<a class="show-shot" href="${appPath(a)}" tabindex="-1" aria-hidden="true"><img src="/shot/${a.shots[0]}" alt="" loading="lazy"></a>` : ''}
    <div class="cta">${b ? dlButton(b, a.id) : ''}<a class="btn ghost" href="${appPath(a)}">${T.seeApp}</a></div></article>`; };
const ico = d => `<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const SEC_ICONS = [
  ico('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="m9 14 2 2 4-4"/>'), // contenu vérifié
  ico('<path d="M4 19c3-1 4-6 7-6s1 5 4 5 3-3 5-3"/><path d="m15 4 5 5-8 8H7v-5z"/>'), // signature
  ico('<circle cx="12" cy="9" r="5"/><path d="m9 13-2 8 5-3 5 3-2-8"/><path d="m10 9 1.5 1.5L14 8"/>'), // certificat
  ico('<path d="M12 3 4 7v10l8 4 8-4V7z"/><path d="m4 7 8 4 8-4M12 11v10"/>'), // app isolée (boîte)
  ico('<path d="M12 3 5 6v6c0 4.5 3 7.5 7 9 4-1.5 7-4.5 7-9V6z"/><path d="m9 12 2 2 4-4"/>'), // antivirus
  ico('<rect x="5" y="10" width="14" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><circle cx="12" cy="15.5" r="1.3"/>'), // site verrouillé
];
const skeleton = n => `<section class="gallery">${'<div class="item sk"><div class="icon"></div><i></i><i></i></div>'.repeat(n)}</section>`;

async function home() {
  document.title = 'RAZ Store';
  if (!catalog) view.innerHTML = `<section class="intro"><h1>${T.heroA}</h1></section>${skeleton(8)}`;
  const apps = catalog = await api('/api/apps');
  const cats = [...new Set(apps.map(a => a.category))];
  const star = apps.find(a => a.featured);
  const row = (title, list) => `<section class="row-h"><h2>${title}</h2><div class="strip">${list.map(card).join('')}</div></section>`;
  view.innerHTML = `
    <section class="intro">
      <h1>${T.heroA}</h1>
    </section>
    ${star ? `<a class="hero" href="${appPath(star)}">${iconHtml(star)}<div><small>${T.featured}</small><h2>${esc(star.name)}</h2><p>${esc(star.tagline || '')}</p><span class="btn primary">${T.see}</span></div></a>` : ''}
    ${apps.length >= 4 ? row(T.newest, [...apps].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 6)) + row(T.popular, [...apps].sort((a, b) => b.downloads - a.downloads).slice(0, 6)) : ''}
    <div class="tools">
      <div class="chips" role="group" aria-label="${T.categories}"><button class="chip" aria-pressed="true" data-c="">${T.all}</button>${cats.map(c => `<button class="chip" aria-pressed="false" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <input class="search" type="search" placeholder="${T.search}  /" aria-label="${T.searchLabel}" aria-keyshortcuts="/">
    </div>
    <section class="gallery${apps.length < 4 ? ' showcase' : ''}" id="gallery" aria-live="polite"></section>
    <section id="securite" class="sec">
      <div class="sec-head"><h2>${T.secTitle}</h2><p class="desc">${T.secText}</p></div>
      <div class="sec-grid">${T.sec.map(([t, d], i) => `<div class="sec-item"><span class="sec-ico" aria-hidden="true">${SEC_ICONS[i] || SEC_ICONS[0]}</span><h3>${t}</h3><p>${d}</p></div>`).join('')}</div>
    </section>`;
  let cat = '', q = '';
  const render = () => {
    const list = apps.filter(a => (!cat || a.category === cat) && `${a.name} ${a.tagline} ${a.category}`.toLowerCase().includes(q));
    $('#gallery').innerHTML = (apps.length < 4 ? list.map(showcase) : list.map(card)).join('') || `<p class="empty">${apps.length ? T.noResult : T.soon}</p>`;
  };
  view.querySelector('.chips').onclick = e => {
    const b = e.target.closest('.chip'); if (!b) return;
    cat = b.dataset.c; view.querySelectorAll('.chip').forEach(x => x.setAttribute('aria-pressed', x === b)); render();
  };
  view.querySelector('.search').oninput = e => { q = e.target.value.trim().toLowerCase(); render(); };
  render();
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView();
}

function scanLine(s = {}) {
  if (s.status === 'clean') return [CHECK, T.scanClean, T.scanCleanD(s.total)];
  if (s.status === 'flagged') return [WARN, T.scanFlag, T.scanFlagD(s.malicious, s.suspicious)];
  if (s.status === 'minor') return [CHECK, T.scanMinor, T.scanMinorD(s.malicious, s.total)];
  if (s.status === 'pending') return [WAIT, T.scanPend, T.scanPendD];
  if (s.status === 'external') return [WAIT, T.scanExt, T.scanExtD];
  return [WAIT, T.scanNone, T.scanNoneD];
}
const linkFor = (b, appId) => b.href ? `href="${esc(b.href)}" target="_blank" rel="noopener"` : b.platform === 'Web' ? `href="/play/${appId}/" target="_blank" rel="noopener"` : `href="/download/${b.id}" download`;
const dlButton = (b, appId, cls = '') => b.scan.status === 'flagged' ? `<span class="blocked">${T.blocked}</span>`
  : `<a class="btn primary ${cls}" ${linkFor(b, appId)}>${b.platform === 'Web' ? T.openWeb
    : (b.platform === 'Autre' ? T.download : T.downloadFor(esc(b.platform)))}</a>`;

async function sha256Hex(file) {
  const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
// Notes de version : un markdown minimal et sûr (tout est échappé d'abord)
function md(text) {
  const inline = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" rel="noopener nofollow" target="_blank">$1</a>');
  let out = '', list = false;
  for (const line of String(text || '').split('\n')) {
    const li = line.match(/^\s*[-*•]\s+(.*)/);
    if (li) { if (!list) { out += '<ul>'; list = true; } out += `<li>${inline(li[1])}</li>`; continue; }
    if (list) { out += '</ul>'; list = false; }
    const h = line.match(/^#{1,3}\s+(.*)/) || (/^[^a-zà-ÿ]{3,60}$/.test(line.trim()) && /[A-ZÀ-Ý]{3}/.test(line) ? [, line.trim()] : null); // titre : « # Titre » ou ligne en MAJUSCULES
    if (h) out += `<b class="mdh">${inline(h[1])}</b>`; else if (line.trim()) out += `<p>${inline(line)}</p>`;
  }
  return out + (list ? '</ul>' : '');
}
async function detail(id) {
  let a;
  view.innerHTML = `<a class="back" href="/">${T.back}</a><section class="head sk"><div class="icon"></div><div><i></i><i></i></div></section>`;
  try { a = BETA ? await api('/api/apps/' + id + '?beta=' + encodeURIComponent(BETA))
    // mon avis n'est demandé que si cet appareil en a déjà laissé un sur cette app (sinon rien à attendre)
    : await Promise.all([api(`/api/apps/${id}?pub=1`), localStorage.getItem('rev_' + id) ? api(`/api/apps/${id}/mine`).catch(() => ({ mine: null })) : { mine: null }]).then(([d, m]) => ({ ...d, mine: m.mine })); }
  catch { view.innerHTML = `<a class="back" href="/">${T.back}</a><p class="empty">${T.notFound}</p>`; return; }
  id = a.id; // adresse par nom : la suite (avis, signalement, suivi) utilise l'identifiant
  if (a.slug && location.pathname !== appPath(a)) history.replaceState(null, '', appPath(a) + location.search + location.hash);
  document.title = a.name + ' — RAZ Store';
  const best = bestBuild(a.builds), others = a.builds.filter(b => b !== best);
  const [scanIcon, scanTitle, scanText] = scanLine(best?.scan);
  const android = a.builds.find(b => b.platform === 'Android' && b.scan.status !== 'flagged');
  const url = location.origin + appPath(a);
  const pushOk = 'PushManager' in window && 'serviceWorker' in navigator;
  view.innerHTML = `
    ${a.preview ? `<p class="banner">${T.preview}</p>` : ''}
    <a class="back" href="/">${T.back}</a>
    <section class="head">${iconHtml(a)}
      <div><h1>${esc(a.name)}</h1><p class="tag">${esc(a.tagline || a.category)}</p>${a.ideaBy ? `<p class="idea-credit">${T.ideaBy(esc(a.ideaBy))}</p>` : ''}
        <div class="cta" id="cta">${best ? dlButton(best, a.id) : `<span class="muted">${T.soonAvail}</span>`}
          <button class="btn ghost" id="share">${T.share}</button>
          <details class="more"><summary class="btn ghost">${T.more}</summary><div class="menu">${pushOk || CONFIG.email ? `<button type="button" id="follow">${T.follow}</button>` : ''}<button type="button" id="report">${T.report}</button></div></details></div>
        ${others.length ? `<p class="also">${T.alsoIn} ${others.map(b => `<a ${linkFor(b, a.id)}>${b.platform === 'Web' ? T.inBrowser : T.forP(esc(b.platform))}</a>`).join(', ')}</p>` : ''}
        ${best && myPlatform && !['Autre', 'Web', myPlatform].includes(best.platform) && !(android && !isMobile) ? `<p class="also">${T.notFor(esc(myPlatform))}</p>` : ''}</div>
      ${android && !isMobile ? `<aside class="qr"><div class="qr-code">${QR.svg(url)}</div><div><b>${T.phoneTitle}</b><small>${T.phoneText}</small></div></aside>` : ''}
    </section>
    ${a.betaBuilds.length ? `<section class="beta"><b>${T.betaTitle}</b><p>${T.betaText}</p><div class="cta">${a.betaBuilds.map(b => dlButton(b, a.id) .replace(/<\/a>$/, ` · ${esc(b.version)}</a>`)).join('')}</div></section>` : ''}
    ${a.hasVideo || a.shots.length ? `<div class="shots" aria-label="${T.shots}">${a.hasVideo ? `<video class="demo" src="/video/${a.id}" controls preload="metadata" playsinline aria-label="${T.video}"></video>` : ''}${a.shots.map((s, i) => `<button class="shot" data-i="${i}" aria-label="${T.shotN(i + 1)}"><img src="/shot/${s}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
    ${android && (myPlatform === 'Android' || !isMobile) ? `<details class="guide"><summary>${T.guideTitle}</summary><ol>${T.guide.map(([t, d]) => `<li><b>${t}</b>${d}</li>`).join('')}</ol></details>` : ''}
    <section class="stats">
      <div><b>${a.rating ? fmtRating(a.rating) + ' ★' : '—'}</b><span>${T.reviews}</span></div>
      <div><b>${esc(best?.version || '—')}</b><span>${best ? (best.platform === 'Web' ? T.webNoInstall : esc(best.platform) + ' · ' + fmtSize(best.size)) : ''}</span></div>
      <div><b>${esc(a.category)}</b><span>${T.updated(fmtDate(a.updatedAt))}</span></div>
    </section>
    <section class="cols">
      <div>
        <div class="block"><h2>${T.about}</h2>${a.description ? `<div class="desc md${a.description.length > 600 ? ' clamp' : ''}" id="about">${md(a.description)}</div>${a.description.length > 600 ? `<button class="link-btn" id="readMore" aria-controls="about" aria-expanded="false">${T.readMore}</button>` : ''}` : `<p class="desc">${T.noDesc}</p>`}</div>
        ${a.versions.length ? `<div class="block"><h2>${T.whatsNew}</h2>${a.versions.slice(0, 6).map(v => `
          <div class="ver"><header><b>${T.versionN(esc(v.version))} <small>· ${esc(v.platform)}${v.channel === 'beta' ? ' · ' + T.betaBadge : ''}</small></b><time>${v.scheduled ? T.scheduled(fmtDate(v.scheduled)) : fmtDate(v.createdAt)}</time></header>
            ${v.notes ? `<div class="md">${md(v.notes)}</div>` : ''}${v.scan.status !== 'flagged' && v.platform !== 'Web' && !v.scheduled && ![...a.builds, ...a.betaBuilds].some(b => b.id === v.id) ? `<a href="/download/${v.id}" download>${T.dlThis}</a>` : ''}</div>`).join('')}</div>` : ''}
        <div class="block"><h2>${T.reviews}</h2>
          <form id="rf"><div class="rate" role="radiogroup" aria-label="${T.yourRating}">${[1, 2, 3, 4, 5].map(n => `<button type="button" role="radio" aria-label="${T.outOf5(n)}" data-n="${n}">★</button>`).join('')}</div>
            <textarea class="field" name="comment" maxlength="500" aria-label="${T.commentPh}" placeholder="${T.commentPh}">${esc(a.mine?.comment || '')}</textarea>
            ${a.mine && !a.mine.approved ? `<p class="note">${T.pending}</p>` : ''}
            <p class="mt"><button class="btn primary">${a.mine ? T.editReview : T.postReview}</button></p></form>
          <div>${a.reviews.map(r => `<div class="review"><span class="s" aria-label="${T.outOf5(r.stars)}">${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}</span><time>${fmtDate(r.createdAt)}</time><p>${esc(r.comment)}</p>
            ${r.reply ? `<div class="reply"><b>${T.devReply} <span class="pill">${T.dev}</span></b><p>${esc(r.reply)}</p></div>` : ''}</div>`).join('')}</div>
        </div>
      </div>
      ${best ? `<aside>
        <div class="panel"><h2>${T.security}</h2>
          <div class="check">${scanIcon}<div>${scanTitle}<small>${scanText}</small></div></div>
          <div class="check">${CHECK}<div>${T.formatOk}<small>${esc(best.filename)}</small></div></div>
          ${best.platform === 'Web' ? `<div class="check">${CHECK}<div>${T.sandbox}<small>${T.sandboxD}</small></div></div>` : ''}
          <div class="check">${CHECK}<div>${T.signed}<small>${T.signedD}</small></div></div>
          ${best.cert ? `<div class="check">${CHECK}<div>${T.cert}<small>SHA-256 ${fmtCert(best.cert)}</small></div></div>` : ''}
        </div>
      </aside>` : ''}
    </section>
    ${best && best.scan.status !== 'flagged' ? `<div class="sticky">${dlButton(best, a.id)}</div>` : ''}`;

  // Bouton de téléchargement collant sur mobile, quand le vrai bouton sort de l'écran
  const sticky = view.querySelector('.sticky');
  if (sticky) new IntersectionObserver(([e]) => sticky.classList.toggle('on', !e.isIntersecting && innerWidth < 820)).observe($('#cta'));
  // Notes et avis
  let stars = a.mine?.stars || 0;
  const paint = () => view.querySelectorAll('.rate button').forEach(b => { b.classList.toggle('on', +b.dataset.n <= stars); b.setAttribute('aria-checked', +b.dataset.n === stars); });
  paint();
  view.querySelector('.rate').onclick = e => { const n = +e.target.dataset.n; if (n) { stars = n; paint(); } };
  $('#rf').onsubmit = async e => {
    e.preventDefault();
    if (!stars) return toast(T.pickRating);
    try { const r = await api(`/api/apps/${id}/reviews`, { method: 'POST', json: { stars, comment: e.target.comment.value } }); localStorage.setItem('rev_' + id, '1'); toast(r.moderated ? T.thanksMod : T.thanks); detail(id); }
    catch (err) { toast(err.message); }
  };
  $('#share').onclick = () => shareDialog(a, url);
  $('#report').onclick = () => { view.querySelector('details.more').open = false; reportDialog(a); };
  $('#readMore')?.addEventListener('click', e => { const open = $('#about').classList.toggle('clamp') === false; e.target.textContent = open ? T.readLess : T.readMore; e.target.setAttribute('aria-expanded', open); });
  document.addEventListener('click', e => { const m = view.querySelector('details.more'); if (m?.open && !m.contains(e.target)) m.open = false; });
  $('#follow')?.addEventListener('click', () => { view.querySelector('details.more').open = false; followDialog(a); });
  view.querySelector('.shots')?.addEventListener('click', e => { const b = e.target.closest('.shot'); if (b) lightbox(a.shots, +b.dataset.i); });
  const drop = $('#drop');
  if (drop) {
    dropZone(drop, async file => {
      const v = $('#verdict'); v.className = 'verdict'; v.textContent = T.checking;
      const h = await sha256Hex(file), hit = a.versions.find(x => x.sha256 === h);
      v.className = 'verdict ' + (hit ? 'good' : 'bad'); v.innerHTML = (hit ? CHECK : WARN) + ' ' + esc(hit ? T.match(hit.version) : T.mismatch);
    });
    $('#copyHash').onclick = () => navigator.clipboard.writeText(best.sha256).then(() => toast(T.copied));
  }
}
function dropZone(drop, check) {
  drop.querySelector('input').onchange = e => e.target.files[0] && check(e.target.files[0]);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); e.dataTransfer.files[0] && check(e.dataTransfer.files[0]); };
}
const dialog = (cls, html) => { const d = document.createElement('dialog'); d.className = cls; d.innerHTML = html; d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal(); return d; };

function lightbox(shots, start) {
  let i = start;
  const d = dialog('lightbox', `<img alt=""><button class="lb-close" aria-label="${T.close}">×</button>
    ${shots.length > 1 ? `<button class="lb-prev" aria-label="${T.prev}">‹</button><button class="lb-next" aria-label="${T.next}">›</button>` : ''}<p class="lb-count"></p>`);
  const show = () => { i = (i + shots.length) % shots.length; d.querySelector('img').src = '/shot/' + shots[i]; d.querySelector('img').alt = T.shotN(i + 1); d.querySelector('.lb-count').textContent = `${i + 1} / ${shots.length}`; };
  d.onclick = e => {
    if (e.target.closest('.lb-prev')) { i--; show(); } else if (e.target.closest('.lb-next')) { i++; show(); }
    else if (e.target === d || e.target.closest('.lb-close')) d.close();
  };
  d.onkeydown = e => { if (e.key === 'ArrowLeft') { i--; show(); } if (e.key === 'ArrowRight') { i++; show(); } };
  let x0 = null; d.ontouchstart = e => { x0 = e.touches[0].clientX; };
  d.ontouchend = e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) { i += dx < 0 ? 1 : -1; show(); } x0 = null; };
  show();
}

function reportDialog(a) {
  const d = dialog('sheet', `<form method="dialog" class="form"><h2>${T.reportTitle} · ${esc(a.name)}</h2>
    ${Object.entries(T.reasons).map(([k, v], i) => `<label class="inline"><input type="radio" name="reason" value="${k}" ${i ? '' : 'checked'}> ${v}</label>`).join('')}
    <label>${T.reportMsg}<textarea name="message" rows="4" maxlength="1000"></textarea></label>
    <p class="cta"><button class="btn primary" value="send">${T.send}</button><button class="btn ghost" value="cancel" formnovalidate>${T.cancel}</button></p></form>`);
  d.addEventListener('close', async () => {
    const f = d.querySelector('form');
    if (d.returnValue !== 'send') return;
    try { await api(`/api/apps/${a.id}/report`, { method: 'POST', json: { reason: f.reason.value, message: f.message.value } }); toast(T.reportThanks); }
    catch (err) { toast(err.message); }
  });
}

// Kit de partage : lien, partage natif et image carrée avec QR code
function shareDialog(a, url) {
  const d = dialog('sheet', `<div class="form"><h2>${T.share} · ${esc(a.name)}</h2>
    <div class="hash">${esc(url)}</div><p class="cta"><button class="btn primary" id="sNative">${T.share}</button><button class="btn ghost" id="sCopy">${T.copyLink}</button></p>
    <h2 class="mt">${T.shareKit}</h2><p class="muted">${T.shareKitText}</p><canvas class="kit" width="1080" height="1080"></canvas>
    <p class="cta"><a class="btn ghost" id="sPng" download="${esc(a.slug || a.id)}-raz-store.png">${T.savePng}</a><button class="btn ghost" id="sClose">${T.close}</button></p></div>`);
  $('#sNative', d).hidden = !navigator.share;
  $('#sNative', d).onclick = () => navigator.share({ title: a.name, text: a.tagline || T.discover(a.name), url }).catch(() => {});
  $('#sCopy', d).onclick = () => navigator.clipboard.writeText(url).then(() => toast(T.linkCopied));
  $('#sClose', d).onclick = () => d.close();
  const c = $('.kit', d), x = c.getContext('2d'), accent = getComputedStyle(view).getPropertyValue('--accent').trim() || '#2f5bff';
  const draw = icon => {
    x.fillStyle = '#fff'; x.fillRect(0, 0, 1080, 1080);
    x.fillStyle = accent; x.fillRect(0, 0, 1080, 14);
    const r = 56, ix = 90, iy = 110, s = 220; x.save(); x.beginPath(); x.roundRect(ix, iy, s, s, r); x.clip();
    if (icon) x.drawImage(icon, ix, iy, s, s); else { x.fillStyle = '#f0f0ee'; x.fillRect(ix, iy, s, s); x.fillStyle = '#111'; x.font = '600 120px system-ui,sans-serif'; x.textAlign = 'center'; x.fillText(a.name[0].toUpperCase(), ix + s / 2, iy + 160); x.textAlign = 'start'; }
    x.restore();
    x.fillStyle = '#111'; x.font = '600 84px system-ui,sans-serif'; x.fillText(a.name.slice(0, 18), 90, 450);
    x.fillStyle = '#6b6b6b'; x.font = '400 38px system-ui,sans-serif'; x.fillText((a.tagline || '').slice(0, 44), 90, 510);
    const G = QR.encode(url), n = G.length, q = Math.floor(380 / (n + 2)), ox = 1080 - 90 - q * (n + 2), oy = 1080 - 90 - q * (n + 2);
    x.fillStyle = '#111'; G.forEach((row, i) => row.forEach((on, j) => on && x.fillRect(ox + (j + 1) * q, oy + (i + 1) * q, q, q)));
    x.font = '600 44px system-ui,sans-serif'; x.fillText('raz', 90, 940); x.fillStyle = '#6b6b6b'; x.font = '400 30px system-ui,sans-serif'; x.fillText(url.replace(/^https?:\/\//, '').slice(0, 34), 90, 990);
    $('#sPng', d).href = c.toDataURL('image/png');
  };
  if (a.hasIcon) { const im = new Image(); im.onload = () => draw(im); im.onerror = () => draw(null); im.src = `/icon/${a.id}`; } else draw(null);
}

// Abonnement : notification push (sans compte) ou email confirmé
const unb64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
function followDialog(a) {
  const pushOk = 'PushManager' in window;
  const d = dialog('sheet', `<form method="dialog" class="form"><h2>${T.followTitle}</h2>
    ${pushOk ? `<p><button class="btn primary" type="button" id="fPush">🔔 ${T.followPush}</button></p>` : ''}
    ${CONFIG.email ? `<label>${T.followEmail}<input type="email" name="email" placeholder="${T.emailPh}" autocomplete="email"></label><p><button class="btn ghost" value="mail">${T.send}</button></p>` : ''}
    <p><button class="btn ghost" value="cancel" formnovalidate>${T.close}</button></p></form>`);
  $('#fPush', d)?.addEventListener('click', async () => {
    try {
      if (await Notification.requestPermission() !== 'granted') return toast(T.pushDenied);
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64(CONFIG.vapidKey) });
      await api(`/api/apps/${a.id}/subscribe`, { method: 'POST', json: { push: sub.toJSON(), lang: LANG } }); toast(T.followOk); d.close();
    } catch (err) { toast(err.message); }
  });
  d.addEventListener('close', async () => {
    if (d.returnValue !== 'mail') return;
    try { const r = await api(`/api/apps/${a.id}/subscribe`, { method: 'POST', json: { email: d.querySelector('[name=email]').value, lang: LANG } }); toast(r.pending ? T.followMail : T.followOk); }
    catch (err) { toast(err.message); }
  });
}

// --- Pages secondaires ---
async function soon() {
  const list = await api('/api/upcoming');
  view.innerHTML = `<section class="intro"><h1>${T.soonTitle}</h1><p class="desc mt">${T.soonText}</p></section>
    <div class="soon-grid">${list.map(u => `<article class="soon-card"><div class="mono" aria-hidden="true"><span class="grad">${esc((u.name || '?').trim()[0].toUpperCase())}</span></div>
      <div><h2>${esc(u.name)}</h2>${u.eta ? `<span class="pill">${esc(u.eta)}</span>` : ''}<p>${esc(u.tagline || '')}</p></div>
      <footer><small class="muted" data-n="${u.id}">${T.votesN(u.votes)}</small><button class="btn ${u.mine ? 'primary' : 'ghost'} small" data-v="${u.id}" aria-pressed="${u.mine}">${u.mine ? T.interestedOn : T.interested}</button></footer></article>`).join('') || `<p class="empty">${T.nothingSoon}</p>`}</div>`;
  view.querySelector('.soon-grid').onclick = async e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    try { const r = await api(`/api/upcoming/${b.dataset.v}/interest`, { method: 'POST' });
      b.className = `btn ${r.mine ? 'primary' : 'ghost'} small`; b.textContent = r.mine ? T.interestedOn : T.interested; b.setAttribute('aria-pressed', r.mine);
      view.querySelector(`[data-n="${b.dataset.v}"]`).textContent = T.votesN(r.votes); } catch (err) { toast(err.message); }
  };
}
// --- Jeu des idées ---
const COIN = on => `<span class="coin${on ? ' on' : ''}" aria-hidden="true"></span>`;
async function powSolve(c, bits) { // cherche un nombre dont l'empreinte SHA-256 commence par « bits » zéros
  const enc = new TextEncoder(), ok = h => { let n = 0; for (const b of h) { if (b === 0) { n += 8; continue; } n += Math.clz32(b) - 24; break; } return n >= bits; };
  for (let start = 0; ; start += 512) {
    const hs = await Promise.all(Array.from({ length: 512 }, (_, i) => crypto.subtle.digest('SHA-256', enc.encode(c + ':' + (start + i)))));
    const i = hs.findIndex(h => ok(new Uint8Array(h))); if (i >= 0) return start + i;
  }
}
async function ideasPage() {
  if (location.pathname === '/bientot') history.replaceState(null, '', '/idees');
  // titre affiché tout de suite, pendant que les jetons du visiteur arrivent
  view.innerHTML = `<section class="ideas-hero"><div><h1>${T.ideasH}</h1><p class="desc">${T.ideasLead}</p></div></section><section class="game-bar sk"></section>`;
  let st = await api('/api/ideas');
  const season = () => { const end = new Date(st.season.endsAt), start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 3, 1));
    return { days: Math.max(1, Math.ceil((end - Date.now()) / 864e5)), pct: Math.min(100, Math.max(2, (Date.now() - start) / (end - start) * 100)) }; };
  const stepper = i => `<div class="stepper" role="group" aria-label="${T.betHint}">
      <button data-n="-1" aria-label="${T.removeToken}" ${i.mine ? '' : 'disabled'}>−</button>
      <span class="stake" aria-live="polite">${Array.from({ length: Math.max(i.mine, 0) }, () => COIN(true)).join('') || '<i>0</i>'}</span>
      <button data-n="1" aria-label="${T.addToken}" ${st.tokensLeft ? '' : 'disabled'} title="${st.tokensLeft ? T.addToken : T.noTokens}">+</button></div>`;
  const card = (i, rank, top) => {
    const pct = top ? Math.round(i.score / top * 100) : 0, tag = { pending: T.pendingTag, building: T.buildingTag, released: T.releasedTag }[i.stage];
    return `<article class="idea st-${i.stage}${rank && rank < 4 && i.score > 0 ? ' rank' + rank : ''}" id="i-${i.id}" data-id="${i.id}">
      ${rank ? `<span class="${rank < 4 && i.score > 0 ? 'medal' : 'pos'}">${rank}</span>` : tag ? `<span class="stage-tag">${tag}</span>` : ''}
      <div class="idea-body"><h3>${esc(i.title)}</h3><p>${esc(i.pitch)}</p>
        <div class="idea-meta">${i.author ? `<span>${T.by(esc(i.author))}</span>` : ''}
        ${i.stage !== 'pending' ? `<button class="linkish" data-share>${T.share}</button>` : ''}</div>
        ${i.stage === 'open' ? `<div class="meter"><span data-w="${pct}"></span></div>` : ''}</div>
      ${i.stage === 'open' ? `<div class="bet"><div class="score"><b>${i.score}</b><small>${T.tokensN(i.score).replace(/^\d+\s*/, '')}</small></div>${stepper(i)}</div>`
        : i.stage === 'released' && i.appId ? `<a class="btn primary small" href="/app/${i.appId}">${T.seeTheApp}</a>` : ''}</article>`;
  };
  const openForm = () => {
    const d = dialog('sheet idea-sheet', `<form method="dialog" class="form" id="pform"><h2>${T.propose}</h2>
      <label>${T.ideaTitle}<input name="title" maxlength="60" required minlength="3" placeholder="${T.ideaTitlePh}"></label>
      <label>${T.ideaPitch}<textarea name="pitch" rows="4" maxlength="400" required minlength="10" placeholder="${T.ideaPitchPh}"></textarea><small class="count">${T.charsLeft(400)}</small></label>
      <label>${T.ideaAuthor}<input name="author" maxlength="30" autocomplete="given-name"></label>
      <label class="inline accept"><input type="checkbox" name="accept" required> <span>${T.acceptRules}</span></label>
      <div class="row-end"><button type="button" class="btn ghost" value="cancel" data-close>${T.close}</button><button class="btn primary" data-send>${T.send}</button></div></form>`);
    const f = d.querySelector('form'), btn = f.querySelector('[data-send]');
    f.pitch.oninput = () => f.querySelector('.count').textContent = T.charsLeft(400 - f.pitch.value.length);
    f.querySelector('[data-close]').onclick = () => d.close();
    f.onsubmit = async e => { e.preventDefault(); btn.disabled = true; btn.textContent = T.checkingBot;
      try { const { c, bits } = await api('/api/ideas/challenge'), nonce = await powSolve(c, bits);
        st = await api('/api/ideas', { method: 'POST', json: { title: f.title.value, pitch: f.pitch.value, author: f.author.value, accept: f.accept.checked, c, nonce } });
        d.close(); toast(T.ideaSent); render(); }
      catch (err) { toast(err.message); btn.disabled = false; btn.textContent = T.send; } };
    f.title.focus();
  };
  const render = () => {
    const open = st.ideas.filter(i => i.stage === 'open'), top = open[0]?.score || 0, podium = open.filter(i => i.score > 0).slice(0, 3), rest = open.slice(podium.length);
    const by = s => st.ideas.filter(i => i.stage === s), won = by('released').some(i => i.proposedByMe), se = season();
    const sec = (title, list, cls = 'ideas-grid', rank) => list.length ? `<section class="ideas-sec"><h2>${title}</h2><div class="${cls}">${list.map((i, k) => card(i, rank ? rank + k : 0, top)).join('')}</div></section>` : '';
    view.innerHTML = `<section class="ideas-hero"><div><h1>${T.ideasH}</h1><p class="desc">${T.ideasLead}</p></div>
        <ol class="how">${[[T.how1, T.how1t], [T.how2, T.how2t], [T.how3, T.how3t]].map(([h, t], k) => `<li><span>${k + 1}</span><div><b>${h}</b><small>${t}</small></div></li>`).join('')}</ol></section>
      ${won ? `<p class="banner win">${T.youWon}</p>` : ''}
      <section class="game-bar">
        <div class="tokens"><div class="coins">${Array.from({ length: st.tokens }, (_, k) => COIN(k < st.tokensLeft)).join('')}</div><div><span>${T.tokensLeft(st.tokensLeft, st.tokens)}</span><small>${T.tokensBack}</small></div></div>
        <div class="season"><b>${T.seasonEnds(se.days)}</b><div class="meter thin"><span data-w="${se.pct}"></span></div>${st.lastWinner ? `<small>${T.lastWinner(esc(st.lastWinner.title), st.lastWinner.author ? esc(st.lastWinner.author) : '')}</small>` : ''}</div>
        <button class="btn primary" data-propose>${T.propose}</button>
      </section>
      ${open.length ? sec(T.podium, podium, 'podium', 1) + sec(podium.length ? T.inRace : T.rankSort, rest, 'ideas-list', podium.length + 1)
        : `<section class="ideas-empty"><p class="big">?</p><p>${T.noIdeas}</p><button class="btn primary" data-propose>${T.emptyCta}</button></section>`}
      ${sec(T.building, by('building'))}${sec(T.released, by('released'))}${sec(T.pendingMine, by('pending'))}`;
    requestAnimationFrame(() => view.querySelectorAll('[data-w]').forEach(m => m.style.width = m.dataset.w + '%'));
    view.querySelectorAll('[data-propose]').forEach(b => b.onclick = openForm);
    view.onclick = async e => {
      const sh = e.target.closest('[data-share]'), step = e.target.closest('.stepper [data-n]');
      if (sh) { const id = sh.closest('.idea').dataset.id, it = st.ideas.find(x => x.id === id), url = location.origin + '/idees#i-' + id;
        if (navigator.share) navigator.share({ title: it.title, text: it.pitch, url }).catch(() => {}); else { await navigator.clipboard.writeText(url); toast(T.copied); } }
      if (step && !step.disabled) { const id = step.closest('.idea').dataset.id; step.disabled = true; navigator.vibrate?.(12);
        try { st = await api(`/api/ideas/${id}/vote`, { method: 'POST', json: { n: +step.dataset.n } }); render();
          const el = document.getElementById('i-' + id); el?.classList.add(+step.dataset.n > 0 ? 'bumped' : 'dropped'); }
        catch (err) { toast(err.message); step.disabled = false; } }
    };
    const h = location.hash && document.getElementById(location.hash.slice(1)); if (h && !render.done) { h.scrollIntoView({ block: 'center' }); h.classList.add('flash'); }
    render.done = true;
  };
  render();
}
async function devPage() {
  const [d, apps] = await Promise.all([api('/api/developer'), catalog || api('/api/apps')]);
  const name = d.name || 'RAZ', bio = String(d.bio || '').trim();
  const email = (bio.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/) || [])[0];
  // Paragraphes de la présentation : le premier en chapeau, les adresses e-mail cliquables
  const paras = bio.split(/\n\s*\n/).map(p => esc(p.trim()).replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, m => `<a href="mailto:${m}">${m}</a>`).replace(/\n/g, '<br>'));
  const cats = [...new Set(apps.map(x => x.category))], plats = [...new Set(apps.flatMap(x => x.builds.map(b => b.platform)))];
  const facts = [[T.factsApps, apps.length], [T.factsCats, cats.join(', ') || '—'], [T.factsPlat, plats.join(', ') || '—'], d.location ? [T.factsBase, d.location] : null].filter(Boolean);
  view.innerHTML = `<section class="dev-hero">
      <div class="dev-avatar">${d.photo ? `<img src="/dev-photo?v=${esc(d.photo)}" alt="${esc(name)}">` : `<span class="grad">${esc(name[0].toUpperCase())}</span>`}</div>
      <div><h1>${esc(name)}</h1>
        <p class="dev-meta">${d.role ? `<span class="pill">${esc(d.role)}</span>` : ''}${d.location ? `<span class="pill">${esc(d.location)}</span>` : ''}</p>
        ${paras[0] ? `<p class="dev-lead">${paras[0]}</p>` : ''}
        <p class="cta">${email ? `<a class="btn primary" href="mailto:${esc(email)}">${T.contactMe}</a>` : ''}${(d.links || []).map(l => `<a class="btn ghost" href="${esc(l.url)}" rel="noopener me" target="_blank">${esc(l.label)}</a>`).join('')}</p></div>
    </section>
    ${paras.length > 1 || facts.length ? `<section class="dev-body"><div class="desc md">${paras.slice(1).map(p => `<p>${p}</p>`).join('')}</div>
      <dl class="dev-facts">${facts.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(String(v))}</dd></div>`).join('')}</dl></section>` : ''}
    <section class="dev-apps"><h2>${T.devApps}</h2><div class="gallery ${apps.length < 4 ? 'showcase' : 'tight'}">${(apps.length < 4 ? apps.map(showcase) : apps.map(card)).join('')}</div></section>`;
}
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
async function ledger() {
  const [list, pem] = await Promise.all([api('/api/ledger'), fetch('/api/public-key').then(r => r.text())]);
  view.innerHTML = `<section class="intro"><h1>${T.ledgerTitle}</h1><p class="desc mt">${T.ledgerText}</p></section>
    <p class="verdict" id="lv" role="status">${T.checking}</p>
    <table class="log"><tbody>${list.map(l => `<tr><td>${new Date(l.t).toLocaleString(LOCALE)}</td><td><b>${esc(T.ev[l.event] || l.event)}</b> · ${esc(l.data.app || '')} ${esc(l.data.version || '')} ${l.data.platform ? '· ' + esc(l.data.platform) : ''}${l.data.channel === 'beta' ? ' · beta' : ''}
      ${l.data.sha256 ? `<br><small class="muted mono">${l.data.sha256}</small>` : ''}</td><td class="muted mono">#${l.seq} ${l.hash.slice(0, 10)}…</td></tr>`).join('')}</tbody></table>
    ${list.length ? '' : `<p class="empty">${T.ledgerEmpty}</p>`}`;
  // Vérification dans le navigateur : chaînage SHA-256 puis signatures Ed25519
  const v = $('#lv'), chron = [...list].reverse();
  let ok = true, sigs = true, key = null;
  try { key = await crypto.subtle.importKey('spki', unb64(pem.replace(/-----[^-]+-----|\s/g, '')), { name: 'Ed25519' }, false, ['verify']); } catch { sigs = false; }
  for (let i = 0; i < chron.length; i++) {
    const l = chron[i], body = JSON.stringify({ t: l.t, event: l.event, data: l.data, prev: l.prev });
    if (hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body))) !== l.hash) ok = false;
    if (i && chron[i - 1].hash !== l.prev) ok = false;
    if (key && !(await crypto.subtle.verify('Ed25519', key, unb64(l.sig), new TextEncoder().encode(l.hash)))) ok = false;
  }
  if (!chron.length) return v.remove();
  v.className = 'verdict ' + (ok ? 'good' : 'bad'); v.innerHTML = (ok ? CHECK : WARN) + ' ' + esc(!ok ? T.ledgerBad : sigs ? T.ledgerOk(chron.length) : T.ledgerChain(chron.length));
}
async function offline() {
  if (CONFIG.cloud) { history.replaceState(null, '', '/'); return home(); }
  let apps = []; try { apps = (catalog || await api('/api/apps')).filter(a => a.builds.some(b => b.platform !== 'Web')); if (CONFIG.cloud) apps = []; } catch { /* hors ligne */ }
  view.innerHTML = `<section class="intro"><h1>${T.offTitle}</h1><p class="desc mt">${T.offText}</p></section>
    <section class="cols"><div>${apps.length ? `<h2>${T.offPick}</h2><form id="pk" class="list">${apps.map(a => `<label class="line pick"><input type="checkbox" value="${a.id}" checked>${iconHtml(a)}<div><b>${esc(a.name)}</b><br><small>${esc(a.builds.filter(b => b.platform !== 'Web').map(b => `${b.platform} ${b.version} · ${fmtSize(b.size)}`).join(', '))}</small></div></label>`).join('')}
      <p><button class="btn primary">${T.offGo}</button></p></form>` : ''}</div></section>`;
  $('#pk')?.addEventListener('submit', e => { e.preventDefault(); const ids = [...e.target.querySelectorAll('input:checked')].map(i => i.value); if (ids.length) location.href = '/bundle?apps=' + ids.join(','); });
}

// --- Navigation ---
const PAGES = { '/bientot': ideasPage, '/idees': ideasPage, '/dev': devPage, '/transparence': ledger, '/hors-ligne': offline, '/mentions-legales': legalPage, '/confidentialite': legalPage, '/conditions': legalPage };
function route() {
  const m = location.pathname.match(/^\/app\/([a-z0-9][a-z0-9-]{0,29})$/), page = PAGES[location.pathname];
  const go = () => (m ? detail(m[1]) : page ? page() : home()).catch(err => toast(err.message));
  document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches ? document.startViewTransition(go) : go();
  document.querySelectorAll('.top nav a').forEach(a => a.toggleAttribute('aria-current', a.getAttribute('href') === location.pathname));
  if (!location.hash) scrollTo(0, 0);
  // mesure d'audience sans cookie (voir /confidentialite)
  fetch('/api/hit', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ p: location.pathname, r: route.n++ ? '' : document.referrer, l: LANG, wd: navigator.webdriver }) }).catch(() => {});
}
route.n = 0;
document.addEventListener('click', e => {
  const a = e.target.closest('a[href]');
  if (!a || e.metaKey || e.ctrlKey || a.hasAttribute('download') || a.target) return;
  const u = new URL(a.href);
  if (u.origin === location.origin && (u.pathname === '/' || /^\/app\//.test(u.pathname) || PAGES[u.pathname])) {
    e.preventDefault(); history.pushState(null, '', u.pathname + u.search + u.hash); route();
  }
});
// Raccourcis clavier : « / » pour chercher, flèches pour parcourir la galerie
document.addEventListener('keydown', e => {
  if (e.target.closest('input,textarea,select,dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '/') { const s = $('.search'); if (s) { e.preventDefault(); s.focus(); } }
  if (['ArrowRight', 'ArrowLeft'].includes(e.key) && $('#gallery')) {
    const items = [...document.querySelectorAll('#gallery .item')], i = items.indexOf(document.activeElement);
    const n = items[Math.max(0, Math.min(items.length - 1, i + (e.key === 'ArrowRight' ? 1 : -1)))]; if (n) { e.preventDefault(); n.focus(); }
  }
});
addEventListener('popstate', route);
let CONFIG = { email: false };
chrome();
api('/api/config').then(c => { CONFIG = c; if (c.cloud) document.querySelectorAll('a[href="/hors-ligne"]').forEach(a => a.remove()); }).catch(() => {}).finally(route);
// Pré-chargement dès que le doigt touche (ou la souris survole) un lien vers une fiche : la donnée est souvent prête avant le clic
const warm = e => { if (e.target.closest?.('a[href="/idees"]')) return prefetch('/api/ideas'); const h = e.target.closest?.('a[href^="/app/"]')?.getAttribute('href'); const m = h && h.match(/^\/app\/([a-z0-9][a-z0-9-]{0,29})$/); if (m && !BETA) prefetch(`/api/apps/${m[1]}?pub=1`); };
document.addEventListener('pointerover', warm, { passive: true }); document.addEventListener('touchstart', warm, { passive: true });
document.addEventListener('focusin', warm);
// Et, une fois la page affichée et le réseau calme, les fiches visibles (12 au plus) et la page développeur
const idle = window.requestIdleCallback || (f => setTimeout(f, 1200));
addEventListener('load', () => idle(() => { if (BETA || navigator.connection?.saveData) return;
  [...new Set([...document.querySelectorAll('a[href^="/app/"]')].map(x => x.getAttribute('href').match(/^\/app\/([a-z0-9][a-z0-9-]{0,29})$/)?.[1]).filter(Boolean))].slice(0, 12).forEach(id => prefetch(`/api/apps/${id}?pub=1`));
  prefetch('/api/developer'); prefetch('/api/apps'); prefetch('/api/ideas'); }));
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  // Nouvelle version installée pendant la visite : rechargement, une seule fois
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !window.__razReload) { window.__razReload = true; location.reload(); } });
}
