'use strict';
const view = $('#view');

// En-tête traduit + choix de la langue
function chrome() {
  document.querySelectorAll('[data-t]').forEach(el => el.textContent = T[el.dataset.t]);
  const sel = $('#lang');
  sel.innerHTML = Object.entries(I18N).map(([k, v]) => `<option value="${k}" ${k === LANG ? 'selected' : ''}>${v._name}</option>`).join('');
  sel.onchange = () => { localStorage.setItem('lang', sel.value); location.reload(); };
}

async function home() {
  document.title = 'RAZ Store';
  const apps = await api('/api/apps');
  const cats = [...new Set(apps.map(a => a.category))];
  const dl = apps.reduce((n, a) => n + a.downloads, 0);
  view.innerHTML = `
    <section class="intro">
      <h1>${T.heroA}<br><span>${T.heroB}</span></h1>
      <ul class="facts"><li>${T.factApps(apps.length)}</li><li>${T.factDl(dl)}</li><li>${T.factSigned}</li><li>${T.factScan}</li><li>${T.factTracker}</li></ul>
    </section>
    <div class="tools">
      <div class="chips" role="group" aria-label="${T.categories}"><button class="chip" aria-pressed="true" data-c="">${T.all}</button>${cats.map(c => `<button class="chip" aria-pressed="false" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>
      <input class="search" type="search" placeholder="${T.search}" aria-label="${T.searchLabel}">
    </div>
    <section class="gallery" id="gallery" aria-live="polite"></section>
    <section id="securite" class="cols sec">
      <div><h2>${T.secTitle}</h2><p class="desc">${T.secText}</p></div>
      <div class="panel">${T.sec.map(([t, d]) => `<div class="check">${CHECK}<div>${t}<small>${d}</small></div></div>`).join('')}</div>
    </section>`;
  let cat = '', q = '';
  const render = () => {
    const list = apps.filter(a => (!cat || a.category === cat) && `${a.name} ${a.tagline} ${a.category}`.toLowerCase().includes(q));
    $('#gallery').innerHTML = list.map(a => `
      <a class="item" href="/app/${a.id}">${iconHtml(a)}
        <div><h3>${esc(a.name)}</h3><p>${esc(a.tagline || a.category)}</p></div>
        <div class="mini">${a.rating ? `<span class="star">★ ${fmtRating(a.rating)}</span>` : ''}<span>${esc(a.builds.map(b => b.platform).join(' · '))}</span><span>${fmtNum(a.downloads)} ↓</span></div>
      </a>`).join('') || `<p class="empty">${apps.length ? T.noResult : T.soon}</p>`;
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
  if (s.status === 'pending') return [WAIT, T.scanPend, T.scanPendD];
  return [WAIT, T.scanNone, T.scanNoneD];
}
const linkFor = (b, appId) => b.platform === 'Web' ? `href="/play/${appId}/" target="_blank" rel="noopener"` : `href="/download/${b.id}" download`;
const dlButton = (b, appId) => b.scan.status === 'flagged' ? `<span class="blocked">${T.blocked}</span>`
  : `<a class="btn primary" ${linkFor(b, appId)}>${b.platform === 'Web' ? T.openWeb + ' <span aria-hidden="true">↗</span>'
    : (b.platform === 'Autre' ? T.download : T.downloadFor(esc(b.platform))) + ' <span aria-hidden="true">↓</span>'}</a>`;

async function sha256Hex(file) {
  const buf = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function detail(id) {
  let a;
  try { a = await api('/api/apps/' + id); } catch { view.innerHTML = `<a class="back" href="/">${T.back}</a><p class="empty">${T.notFound}</p>`; return; }
  document.title = a.name + ' — RAZ Store';
  const best = bestBuild(a.builds), others = a.builds.filter(b => b !== best);
  const [scanIcon, scanTitle, scanText] = scanLine(best?.scan);
  const android = a.builds.find(b => b.platform === 'Android' && b.scan.status !== 'flagged');
  const url = location.origin + '/app/' + a.id;
  view.innerHTML = `
    <a class="back" href="/">${T.back}</a>
    <section class="head">${iconHtml(a)}
      <div><h1>${esc(a.name)}</h1><p class="tag">${esc(a.tagline || a.category)}</p>
        <div class="cta">${best ? dlButton(best, a.id) : `<span class="muted">${T.soonAvail}</span>`}
          <button class="btn ghost" id="share">${T.share}</button><button class="btn ghost" id="report">${T.report}</button></div>
        ${others.length ? `<p class="also">${T.alsoIn} ${others.map(b => `<a ${linkFor(b, a.id)}>${b.platform === 'Web' ? T.inBrowser : T.forP(esc(b.platform))}</a>`).join(', ')}</p>` : ''}
        ${best && myPlatform && !['Autre', 'Web', myPlatform].includes(best.platform) && !(android && !isMobile) ? `<p class="also">${T.notFor(esc(myPlatform))}</p>` : ''}</div>
      ${android && !isMobile ? `<aside class="qr"><div class="qr-code">${QR.svg(url)}</div><div><b>${T.phoneTitle}</b><small>${T.phoneText}</small></div></aside>` : ''}
    </section>
    ${android && (myPlatform === 'Android' || !isMobile) ? `<details class="guide"><summary>${T.guideTitle}</summary><ol>${T.guide.map(([t, d]) => `<li><b>${t}</b>${d}</li>`).join('')}</ol></details>` : ''}
    ${a.shots.length ? `<div class="shots" aria-label="${T.shots}">${a.shots.map((s, i) => `<button class="shot" data-i="${i}" aria-label="${T.shotN(i + 1)}"><img src="/shot/${s}" alt="" loading="lazy"></button>`).join('')}</div>` : ''}
    <section class="stats">
      <div><b>${a.rating ? fmtRating(a.rating) + ' ★' : '—'}</b><span>${T.reviewsN(a.votes)}</span></div>
      <div><b>${fmtNum(a.downloads)}</b><span>${best?.platform === 'Web' ? T.opens : T.downloads}</span></div>
      <div><b>${esc(best?.version || '—')}</b><span>${best ? (best.platform === 'Web' ? T.webNoInstall : esc(best.platform) + ' · ' + fmtSize(best.size)) : ''}</span></div>
      <div><b>${esc(a.category)}</b><span>${T.updated(fmtDate(a.updatedAt))}</span></div>
    </section>
    <section class="cols">
      <div>
        <div class="block"><h2>${T.about}</h2><p class="desc">${esc(a.description) || T.noDesc}</p></div>
        ${a.versions.length ? `<div class="block"><h2>${T.whatsNew}</h2>${a.versions.slice(0, 6).map(v => `
          <div class="ver"><header><b>${T.versionN(esc(v.version))} <small>· ${esc(v.platform)}</small></b><time>${fmtDate(v.createdAt)}</time></header>
            ${v.notes ? `<p>${esc(v.notes)}</p>` : ''}${v.scan.status !== 'flagged' && v.platform !== 'Web' && !a.builds.some(b => b.id === v.id) ? `<a href="/download/${v.id}" download>${T.dlThis}</a>` : ''}</div>`).join('')}</div>` : ''}
        <div class="block"><h2>${T.reviews}</h2>
          <form id="rf"><div class="rate" role="radiogroup" aria-label="${T.yourRating}">${[1, 2, 3, 4, 5].map(n => `<button type="button" role="radio" aria-label="${T.outOf5(n)}" data-n="${n}">★</button>`).join('')}</div>
            <textarea class="field" name="comment" maxlength="500" placeholder="${T.commentPh}">${esc(a.mine?.comment || '')}</textarea>
            ${a.mine && !a.mine.approved ? `<p class="note">${T.pending}</p>` : ''}
            <p class="mt"><button class="btn primary">${a.mine ? T.editReview : T.postReview}</button></p></form>
          <div>${a.reviews.map(r => `<div class="review"><span class="s" aria-label="${T.outOf5(r.stars)}">${'★'.repeat(r.stars)}${'☆'.repeat(5 - r.stars)}</span><time>${fmtDate(r.createdAt)}</time><p>${esc(r.comment)}</p></div>`).join('')}</div>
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
        ${best.platform !== 'Web' ? `<div class="panel"><h2>${T.verify}</h2>
          <label class="drop" id="drop"><input type="file" hidden><b>${T.drop}</b><small>${T.dropHint}</small></label>
          <p class="verdict" id="verdict" role="status"></p>
          <small class="muted">${T.sha}</small><div class="hash">${best.sha256}</div>
          <p class="note">${T.orCmd}</p><div class="hash">${myPlatform === 'Windows' ? 'certutil -hashfile ' : 'shasum -a 256 '}${esc(best.filename)}</div>
          <button class="btn ghost" id="copyHash">${T.copyHash}</button>
        </div>` : ''}
      </aside>` : ''}
    </section>`;

  // Notes et avis
  let stars = a.mine?.stars || 0;
  const paint = () => view.querySelectorAll('.rate button').forEach(b => { b.classList.toggle('on', +b.dataset.n <= stars); b.setAttribute('aria-checked', +b.dataset.n === stars); });
  paint();
  view.querySelector('.rate').onclick = e => { const n = +e.target.dataset.n; if (n) { stars = n; paint(); } };
  $('#rf').onsubmit = async e => {
    e.preventDefault();
    if (!stars) return toast(T.pickRating);
    try { const r = await api(`/api/apps/${id}/reviews`, { method: 'POST', json: { stars, comment: e.target.comment.value } }); toast(r.moderated ? T.thanksMod : T.thanks); detail(id); }
    catch (err) { toast(err.message); }
  };
  // Partage et signalement
  $('#share').onclick = async () => {
    if (navigator.share) return navigator.share({ title: a.name, text: a.tagline || T.discover(a.name), url }).catch(() => {});
    await navigator.clipboard.writeText(url); toast(T.linkCopied);
  };
  $('#report').onclick = () => reportDialog(a);
  // Captures en plein écran
  view.querySelector('.shots')?.addEventListener('click', e => { const b = e.target.closest('.shot'); if (b) lightbox(a.shots, +b.dataset.i); });
  // Vérification par glisser-déposer (calcul local, rien n'est envoyé)
  const drop = $('#drop');
  if (drop) {
    const check = async file => {
      const v = $('#verdict'); v.className = 'verdict'; v.textContent = T.checking;
      const h = await sha256Hex(file), hit = a.versions.find(x => x.sha256 === h);
      v.className = 'verdict ' + (hit ? 'good' : 'bad'); v.innerHTML = (hit ? CHECK : WARN) + ' ' + esc(hit ? T.match(hit.version) : T.mismatch);
    };
    drop.querySelector('input').onchange = e => e.target.files[0] && check(e.target.files[0]);
    drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); e.dataTransfer.files[0] && check(e.dataTransfer.files[0]); };
    $('#copyHash').onclick = () => navigator.clipboard.writeText(best.sha256).then(() => toast(T.copied));
  }
}

function lightbox(shots, start) {
  let i = start;
  const d = document.createElement('dialog'); d.className = 'lightbox';
  d.innerHTML = `<img alt=""><button class="lb-close" aria-label="${T.close}">×</button>
    ${shots.length > 1 ? `<button class="lb-prev" aria-label="${T.prev}">‹</button><button class="lb-next" aria-label="${T.next}">›</button>` : ''}<p class="lb-count"></p>`;
  const show = () => { i = (i + shots.length) % shots.length; d.querySelector('img').src = '/shot/' + shots[i]; d.querySelector('img').alt = T.shotN(i + 1); d.querySelector('.lb-count').textContent = `${i + 1} / ${shots.length}`; };
  d.onclick = e => {
    if (e.target.closest('.lb-prev')) { i--; show(); } else if (e.target.closest('.lb-next')) { i++; show(); }
    else if (e.target === d || e.target.closest('.lb-close')) d.close();
  };
  d.onkeydown = e => { if (e.key === 'ArrowLeft') { i--; show(); } if (e.key === 'ArrowRight') { i++; show(); } };
  let x0 = null; d.ontouchstart = e => { x0 = e.touches[0].clientX; };
  d.ontouchend = e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) { i += dx < 0 ? 1 : -1; show(); } x0 = null; };
  d.onclose = () => d.remove();
  document.body.append(d); show(); d.showModal();
}

function reportDialog(a) {
  const d = document.createElement('dialog'); d.className = 'sheet';
  d.innerHTML = `<form method="dialog" class="form"><h2>${T.reportTitle} · ${esc(a.name)}</h2>
    ${Object.entries(T.reasons).map(([k, v], i) => `<label class="inline"><input type="radio" name="reason" value="${k}" ${i ? '' : 'checked'}> ${v}</label>`).join('')}
    <label>${T.reportMsg}<textarea name="message" rows="4" maxlength="1000"></textarea></label>
    <p class="cta"><button class="btn primary" value="send">${T.send}</button><button class="btn ghost" value="cancel" formnovalidate>${T.cancel}</button></p></form>`;
  d.onclose = async () => {
    const f = d.querySelector('form');
    if (d.returnValue === 'send') {
      try { await api(`/api/apps/${a.id}/report`, { method: 'POST', json: { reason: f.reason.value, message: f.message.value } }); toast(T.reportThanks); }
      catch (err) { toast(err.message); }
    }
    d.remove();
  };
  document.body.append(d); d.showModal();
}

function route() {
  const m = location.pathname.match(/^\/app\/([a-f0-9]{12})$/);
  m ? detail(m[1]) : home();
  if (!location.hash) scrollTo(0, 0);
}
document.addEventListener('click', e => {
  const a = e.target.closest('a[href]');
  if (!a || e.metaKey || e.ctrlKey || a.hasAttribute('download') || a.target) return;
  const u = new URL(a.href);
  if (u.origin === location.origin && (u.pathname === '/' || /^\/app\//.test(u.pathname))) {
    e.preventDefault(); history.pushState(null, '', u.pathname + u.hash); route();
  }
});
addEventListener('popstate', route);
chrome(); route();
// Store installable (PWA)
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
