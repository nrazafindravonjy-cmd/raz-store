'use strict';
const view = $('#view');
let tab = 'apps';

async function start() { const me = await api('/api/me'); me.admin ? shell() : login(); }

function login(need2fa) {
  view.innerHTML = `<div class="adm-head"><h1>Connexion</h1></div>
    <form class="form" id="lf"><label>Mot de passe<input type="password" name="pw" autocomplete="current-password" required></label>
    <label ${need2fa ? '' : 'hidden'} id="codeL">Code à 6 chiffres<input name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="\\d{6}"></label>
    <p><button class="btn primary">Se connecter</button></p></form>`;
  $('#lf').pw.focus();
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    try { await api('/api/login', { method: 'POST', json: { password: e.target.pw.value, code: e.target.code.value } }); shell(); }
    catch (err) { toast(err.message); if (err.need2fa) { $('#codeL').hidden = false; e.target.code.focus(); } }
  };
}

async function shell() {
  const stats = await api('/api/admin/stats');
  const tabs = [['apps', 'Apps'], ['new', 'Publier'], ['reviews', 'Avis'], ['reports', 'Signalements'], ['stats', 'Statistiques'], ['security', 'Sécurité'], ['audit', 'Journal']];
  const badges = { reviews: stats.pending, reports: stats.reports };
  view.innerHTML = `<div class="adm-head"><h1>Admin</h1><button class="btn ghost" id="out">Déconnexion</button></div>
    <nav class="tabs">${tabs.map(([k, l]) => `<button class="chip" data-t="${k}" aria-pressed="${k === tab}">${l}${badges[k] ? `<span class="badge">${badges[k]}</span>` : ''}</button>`).join('')}</nav>
    <div id="pane"></div>`;
  $('#out').onclick = async () => { await api('/api/logout', { method: 'POST' }); login(); };
  view.querySelector('.tabs').onclick = e => { const b = e.target.closest('[data-t]'); if (b) { tab = b.dataset.t; shell(); } };
  try { await PANES[tab](stats); } catch (err) { if (/Connexion/.test(err.message)) login(); else toast(err.message); }
}
const reload = () => shell();
const act = async (fn, msg) => { try { await fn(); if (msg) toast(msg); reload(); } catch (err) { toast(err.message); } };

const PANES = {
  async apps() {
    const apps = await api('/api/apps');
    $('#pane').innerHTML = `<div class="list">${apps.map(a => `<div class="line">${iconHtml(a)}<div><b>${esc(a.name)}</b><br>
      <small>${a.downloads} téléchargements · ${a.votes} avis · ${a.builds.map(b => `${esc(b.platform)} ${esc(b.version)}`).join(', ') || 'aucun fichier'}</small></div>
      <button class="btn ghost small" data-edit="${a.id}">Gérer</button><a class="btn ghost small" href="/app/${a.id}">Voir</a></div>`).join('') || '<p class="muted">Aucune app. Utilisez l’onglet « Publier ».</p>'}</div>`;
    $('#pane').onclick = e => { const id = e.target.dataset.edit; if (id) edit(id); };
  },
  new() { form(); },
  async reviews() {
    const list = await api('/api/admin/reviews');
    $('#pane').innerHTML = `<div class="list">${list.map(r => `<div class="line"><div><b>${esc(r.app)}</b> <small>${'★'.repeat(r.stars)} · ${fmtDate(r.createdAt)}</small><p>${esc(r.comment)}</p></div>
      <button class="btn primary small" data-ok="${r.id}">Publier</button><button class="btn danger small" data-del="${r.id}">Supprimer</button></div>`).join('') || '<p class="muted">Aucun commentaire en attente.</p>'}</div>`;
    $('#pane').onclick = e => {
      const { ok, del } = e.target.dataset;
      if (ok) act(() => api(`/api/admin/reviews/${ok}/approve`, { method: 'POST' }), 'Commentaire publié');
      if (del) act(() => api('/api/admin/reviews/' + del, { method: 'DELETE' }), 'Commentaire supprimé');
    };
  },
  async reports() {
    const list = await api('/api/admin/reports');
    const R = { malware: 'Logiciel malveillant', bug: 'Bug', content: 'Contenu inapproprié', other: 'Autre' };
    $('#pane').innerHTML = `<div class="list">${list.map(r => `<div class="line"><div><b>${esc(r.app)}</b> · <span class="${r.handled ? 'muted' : 'tag-new'}">${R[r.reason] || esc(r.reason)}</span>
      <small> · ${fmtDate(r.createdAt)}${r.handled ? ' · traité' : ''}</small>${r.message ? `<p>${esc(r.message)}</p>` : ''}</div>
      <a class="btn ghost small" href="/app/${r.appId}">Voir l'app</a>${r.handled ? '' : `<button class="btn primary small" data-done="${r.id}">Marquer traité</button>`}</div>`).join('') || '<p class="muted">Aucun signalement.</p>'}</div>`;
    $('#pane').onclick = e => { const id = e.target.dataset.done; if (id) act(() => api(`/api/admin/reports/${id}/handled`, { method: 'POST' }), 'Signalement traité'); };
  },
  async audit() {
    const list = await api('/api/admin/audit');
    $('#pane').innerHTML = `<table class="log"><tbody>${list.map(l => `<tr><td>${new Date(l.t).toLocaleString('fr-FR')}</td><td><b>${esc(l.action)}</b>${l.detail ? ' · ' + esc(l.detail) : ''}</td><td class="muted">${esc(l.ip)}</td></tr>`).join('')}</tbody></table>`
      || '<p class="muted">Journal vide.</p>';
  },
  stats(s) {
    const max = Math.max(1, ...s.days.map(d => d.n)), total = s.days.reduce((n, d) => n + d.n, 0), amax = Math.max(1, ...s.apps.map(a => a.n));
    const day = d => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
    $('#pane').innerHTML = `<h2>${total} téléchargement${total > 1 ? 's' : ''} sur 30 jours</h2>
      <div class="chart" role="img" aria-label="Téléchargements par jour sur 30 jours">${s.days.map(d => `<div data-h="${d.n / max * 100}" data-tip="${day(d.day)} : ${d.n}"></div>`).join('')}</div>
      <div class="axis"><span>${day(s.days[0].day)}</span><span>Aujourd'hui</span></div>
      <h2>Par app</h2><div class="bars">${s.apps.map(a => `<div><span>${esc(a.name)}</span><i data-w="${a.n / amax * 100}"></i><span>${a.n}</span></div>`).join('')}</div>`;
    // tailles appliquées via le DOM : la CSP interdit les attributs style
    $('#pane').querySelectorAll('[data-h]').forEach(el => el.style.height = el.dataset.h + '%');
    $('#pane').querySelectorAll('[data-w]').forEach(el => el.style.width = el.dataset.w + '%');
  },
  async security(s) {
    const { twofa } = await api('/api/me');
    $('#pane').innerHTML = `<div class="form"><h2>Sauvegarde</h2>
      <p class="muted">Copie automatique de la base chaque jour${s.externalBackup ? ', avec archive complète envoyée vers le stockage externe' : ' (stockage externe non configuré : voir BACKUP_S3_* dans le README)'}.
      Dernière sauvegarde : ${s.lastBackup ? fmtDate(s.lastBackup) : 'aucune pour l’instant'}.</p>
      <p><a class="btn ghost" href="/api/admin/backup" download>Télécharger une sauvegarde complète</a></p></div>
      <div class="form"><h2>Double authentification</h2>
      <p class="muted">${twofa ? 'Active : un code à 6 chiffres est demandé à chaque connexion.' : 'Inactive. Activez-la pour qu’un mot de passe volé ne suffise pas.'}</p>
      <div id="tf">${twofa ? `<label>Code actuel pour désactiver<input name="code" inputmode="numeric" maxlength="6"></label><p><button class="btn danger" id="off">Désactiver</button></p>`
        : '<p><button class="btn primary" id="setup">Activer</button></p>'}</div></div>`;
    $('#off')?.addEventListener('click', () => act(() => api('/api/admin/2fa/disable', { method: 'POST', json: { code: $('#tf input').value } }), 'Double authentification désactivée'));
    $('#setup')?.addEventListener('click', async () => {
      const { secret, uri } = await api('/api/admin/2fa/setup', { method: 'POST' });
      $('#tf').innerHTML = `<p>1. Dans Google Authenticator, Authy ou 1Password, ajoutez un compte avec cette clé (ou <a href="${esc(uri)}">ouvrez ce lien</a> sur votre téléphone) :</p>
        <div class="secret">${secret.match(/.{1,4}/g).join(' ')}</div>
        <label>2. Entrez le code affiché<input name="code" inputmode="numeric" maxlength="6" autocomplete="one-time-code"></label>
        <p><button class="btn primary" id="on">Confirmer</button></p>`;
      $('#on').onclick = () => act(() => api('/api/admin/2fa/enable', { method: 'POST', json: { code: $('#tf input').value } }), 'Double authentification activée');
    });
  },
};

const FIELDS = cur => `
  <label>Nom<input name="name" maxlength="50" required value="${esc(cur?.name || '')}"></label>
  <label>Phrase d'accroche<input name="tagline" maxlength="90" placeholder="Ce que fait l'app, en une ligne" value="${esc(cur?.tagline || '')}"></label>
  <label>Catégorie<input name="category" maxlength="30" placeholder="Outil, Jeu, Finance…" value="${esc(cur?.category || '')}"></label>
  <label>Description<textarea name="description" rows="6" maxlength="3000">${esc(cur?.description || '')}</textarea></label>
  <div class="row"><label>Icône (carrée, 1 Mo max)<input type="file" name="icon" accept=".png,.jpg,.jpeg,.webp"></label>
    <label>Captures d'écran (8 max, 3 Mo chacune)<input type="file" name="shots" multiple accept=".png,.jpg,.jpeg,.webp"></label></div>
  <h2 class="mt">${cur ? 'Nouvelle version (facultatif)' : 'Fichier'}</h2>
  <label>Fichier .apk .exe .msi .dmg .pkg .deb .appimage .zip<input type="file" name="file" accept=".apk,.aab,.exe,.msi,.dmg,.pkg,.deb,.appimage,.zip" ${cur ? '' : 'required'}></label>
  <label class="inline"><input type="checkbox" name="webapp" value="1" ${cur?.builds?.some(b => b.platform === 'Web') ? 'checked' : ''}> C'est une app web (zip contenant un index.html)</label>
  <div class="row"><label>Numéro de version<input name="version" maxlength="20" placeholder="1.0.0"></label><span></span></div>
  <label>Quoi de neuf<textarea name="notes" rows="3" maxlength="2000" placeholder="Corrections, nouveautés…"></textarea></label>`;

function form(cur) {
  $('#pane').innerHTML = `<form class="form" id="pf">${FIELDS(cur)}<div class="progress" hidden><i></i></div><p class="cta"><button class="btn primary" id="go">${cur ? 'Enregistrer' : 'Publier'}</button></p></form>`;
  $('#pf').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target); if (cur) fd.append('id', cur.id);
    const file = fd.get('file'); fd.delete('file');
    if (!fd.get('icon')?.size) fd.delete('icon');
    if (!fd.getAll('shots').some(f => f.size)) fd.delete('shots');
    const go = $('#go'); go.disabled = true;
    try {
      if (file?.size) { // le gros fichier part seul, en flux, avec une barre de progression
        go.textContent = 'Envoi du fichier…';
        const { token } = await upload(file, $('#pf .progress'));
        fd.append('upload', token); fd.append('filename', file.name);
      }
      go.textContent = 'Vérification et signature…';
      await api('/api/admin/apps', { method: 'POST', body: fd }); toast(cur ? 'App mise à jour' : 'App publiée'); cur ? edit(cur.id) : (tab = 'apps', reload()); }
    catch (err) { toast(err.message); go.disabled = false; go.textContent = cur ? 'Enregistrer' : 'Publier'; }
  };
}

function upload(file, bar) {
  return new Promise((ok, ko) => {
    const x = new XMLHttpRequest(); bar.hidden = false;
    x.open('POST', '/api/admin/uploads'); x.responseType = 'json';
    x.upload.onprogress = e => { if (e.lengthComputable) bar.firstElementChild.style.width = (e.loaded / e.total * 100) + '%'; };
    x.onload = () => { bar.hidden = true; x.status < 300 ? ok(x.response) : ko(new Error(x.response?.error || 'Envoi refusé')); };
    x.onerror = () => { bar.hidden = true; ko(new Error('Envoi interrompu')); };
    x.send(file);
  });
}

async function edit(id) {
  const a = await api('/api/admin/apps/' + id);
  const SCAN = { clean: 'sain', flagged: 'MENACE', pending: 'analyse en cours', unconfigured: 'antivirus non configuré', error: 'erreur d’analyse' };
  $('#pane').innerHTML = `<p><button class="btn ghost small" id="backL">← Toutes les apps</button></p>
    <div class="adm-head"><h1>${esc(a.name)}</h1><button class="btn danger" id="delApp">Supprimer l'app</button></div>
    <h2 class="mt">Versions</h2><div class="list">${a.versions.map(v => `<div class="line"><div><b>${esc(v.platform)} ${esc(v.version)}</b>
      ${a.builds.some(b => b.id === v.id) ? '<span class="badge">en ligne</span>' : ''}<br><small>${fmtDate(v.createdAt)} · ${fmtSize(v.size)} · ${SCAN[v.scan.status] || '—'}</small></div>
      <button class="btn ghost small" data-scan="${v.id}">Re-scanner</button><button class="btn danger small" data-dv="${v.id}">Retirer</button></div>`).join('') || '<p class="muted">Aucune version.</p>'}</div>
    ${a.shots.length ? `<h2>Captures</h2><div class="thumbs">${a.shots.map(s => `<div class="thumb"><img src="/shot/${s}" alt=""><button data-ds="${s}" aria-label="Supprimer">×</button></div>`).join('')}</div>` : ''}
    <div id="ef"></div>`;
  const keep = $('#pane').innerHTML; form(a); $('#pane').insertAdjacentHTML('afterbegin', keep); $('#ef').replaceWith($('#pf'));
  $('#backL').onclick = () => { tab = 'apps'; reload(); };
  $('#delApp').onclick = () => confirm('Supprimer définitivement cette app, ses versions et ses avis ?') && act(() => api('/api/admin/apps/' + id, { method: 'DELETE' }), 'App supprimée');
  $('#pane').onclick = async e => {
    const { scan, dv, ds } = e.target.dataset;
    try {
      if (scan) { const s = await api(`/api/admin/versions/${scan}/rescan`, { method: 'POST' }); toast('Analyse : ' + (SCAN[s.status] || s.status)); edit(id); }
      if (dv && confirm('Retirer cette version ? La version précédente redeviendra disponible.')) { await api('/api/admin/versions/' + dv, { method: 'DELETE' }); toast('Version retirée'); edit(id); }
      if (ds) { await api('/api/admin/shots/' + ds, { method: 'DELETE' }); edit(id); }
    } catch (err) { toast(err.message); }
  };
}
start();
