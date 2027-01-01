'use strict';
const view = $('#view');
let tab = 'apps', CLOUD = false;

async function start() { const me = await api('/api/me'); CLOUD = !!me.cloud; me.admin ? shell() : login(); }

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
  const tabs = [['apps', 'Apps'], ['new', 'Publier'], ['reviews', 'Avis'], ['reports', 'Signalements'], ['stats', 'Statistiques'], ['ideas', 'Idées'], ['profile', 'Profil'], ['security', 'Sécurité'], ['audit', 'Journal']];
  const badges = { reviews: stats.pending, reports: stats.reports, ideas: stats.ideas };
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
    const apps = await api('/api/admin/apps');
    $('#pane').innerHTML = `<div class="list">${apps.map(a => `<div class="line">${iconHtml(a)}<div><b>${esc(a.name)}</b>${a.draft ? ' <span class="pill">brouillon</span>' : ''}${a.featured ? ' <span class="pill">à la une</span>' : ''}<br>
      <small>${a.downloads} téléchargements · ${a.votes} avis · ${a.builds.map(b => `${esc(b.platform)} ${esc(b.version)}`).join(', ') || 'aucun fichier'}</small></div>
      <button class="btn ghost small" data-edit="${a.id}">Gérer</button><a class="btn ghost small" href="/app/${a.id}">Voir</a></div>`).join('') || '<p class="muted">Aucune app. Utilisez l’onglet « Publier ».</p>'}</div>`;
    $('#pane').onclick = e => { const id = e.target.dataset.edit; if (id) edit(id); };
  },
  new() { form(); },
  async reviews() {
    const list = await api('/api/admin/reviews');
    $('#pane').innerHTML = `<div class="list">${list.map(r => `<div class="line"><div><b>${esc(r.app)}</b> <small>${'★'.repeat(r.stars)} · ${fmtDate(r.createdAt)}</small><p>${esc(r.comment)}</p>${r.reply ? `<p class="reply"><b>Votre réponse</b> ${esc(r.reply)}</p>` : ''}</div>
      ${r.approved ? '' : `<button class="btn primary small" data-ok="${r.id}">Publier</button>`}<button class="btn ghost small" data-re="${r.id}">${r.reply ? 'Modifier la réponse' : 'Répondre'}</button><button class="btn danger small" data-del="${r.id}">Supprimer</button></div>`).join('') || '<p class="muted">Aucun commentaire.</p>'}</div>`;
    $('#pane').onclick = e => {
      const { ok, del, re } = e.target.dataset;
      if (re) { const text = prompt('Votre réponse publique (vide pour la retirer) :', list.find(r => r.id == re)?.reply || ''); if (text !== null) act(() => api(`/api/admin/reviews/${re}/reply`, { method: 'POST', json: { text } }), 'Réponse publiée'); }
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
    const V = s.visits, vmax = Math.max(1, ...V.days.map(d => d.pv)), vu = V.days.reduce((n, d) => n + d.uv, 0), vp = V.days.reduce((n, d) => n + d.pv, 0);
    const LN = { fr: 'Français', en: 'Anglais', mg: 'Malgache' }, region = k => k === '??' ? 'Inconnu' : (new Intl.DisplayNames(['fr'], { type: 'region' }).of(k) || k);
    const block = (t, l, f = k => k) => { const m = Math.max(1, ...l.map(x => x.n)); return `<div><h2>${t}</h2><div class="bars small">${l.map(x => `<div><span>${esc(f(x.key))}</span><i data-w="${x.n / m * 100}"></i><span>${x.n}</span></div>`).join('') || '<p class="muted">Rien encore.</p>'}</div></div>`; };
    const visitsHtml = `<h2>${vu} visiteur${vu > 1 ? 's' : ''} · ${vp} page${vp > 1 ? 's' : ''} vue${vp > 1 ? 's' : ''} sur 30 jours</h2>
      <div class="chart" role="img" aria-label="Pages vues par jour">${V.days.map(d => `<div data-h="${d.pv / vmax * 100}" data-tip="${day(d.day)} : ${d.uv} visiteur(s), ${d.pv} page(s)"></div>`).join('')}</div>
      <div class="axis"><span>${day(V.days[0].day)}</span><span>Aujourd'hui</span></div>
      <div class="row mt">${block('Pages les plus vues', V.pages)}${block('Provenance', V.refs, k => k === '(direct)' ? 'Accès direct' : k)}</div>
      <div class="row mt">${block('Pays', V.countries, region)}${block('Langue', V.langs, k => LN[k] || k)}${block('Appareil', V.devices)}</div><hr class="mt">`;
    $('#pane').innerHTML = visitsHtml + `<h2>${total} téléchargement${total > 1 ? 's' : ''} sur 30 jours</h2>
      <div class="chart" role="img" aria-label="Téléchargements par jour sur 30 jours">${s.days.map(d => `<div data-h="${d.n / max * 100}" data-tip="${day(d.day)} : ${d.n}"></div>`).join('')}</div>
      <div class="axis"><span>${day(s.days[0].day)}</span><span>Aujourd'hui</span></div>
      <h2>Par app</h2><div class="bars">${s.apps.map(a => `<div><span>${esc(a.name)}</span><i data-w="${a.n / amax * 100}"></i><span>${a.n}</span></div>`).join('')}</div>
      <div class="row mt">${[['Par pays (langue du navigateur)', s.countries, k => k === '??' ? 'Inconnu' : (new Intl.DisplayNames(['fr'], { type: 'region' }).of(k) || k)], ['Par appareil', s.devices, k => k]].map(([t, l, f]) => {
        const m = Math.max(1, ...l.map(x => x.n)); return `<div><h2>${t}</h2><div class="bars small">${l.map(x => `<div><span>${esc(f(x.key))}</span><i data-w="${x.n / m * 100}"></i><span>${x.n}</span></div>`).join('') || '<p class="muted">Pas encore de données.</p>'}</div></div>`; }).join('')}</div>
      <p class="muted mt">${s.subscribers} abonné${s.subscribers > 1 ? 's' : ''} aux notifications. Statistiques anonymes, sans cookie : aucune adresse IP n'est conservée.</p>`;
    // tailles appliquées via le DOM : la CSP interdit les attributs style
    $('#pane').querySelectorAll('[data-h]').forEach(el => el.style.height = el.dataset.h + '%');
    $('#pane').querySelectorAll('[data-w]').forEach(el => el.style.width = el.dataset.w + '%');
  },
  async ideas() {
    const [list, apps] = await Promise.all([api('/api/admin/ideas'), api('/api/admin/apps')]);
    const STAGES = { pending: 'À valider', open: 'En lice', building: 'En construction', released: 'Sortie', rejected: 'Refusée' };
    const row = i => `<div class="line idea-row" data-id="${i.id}"><div><b>${esc(i.title)}</b> <small>${i.author ? 'par ' + esc(i.author) + ' · ' : ''}${i.score} jeton(s) cette saison</small><br><small>${esc(i.pitch)}</small></div>
      <div class="row-actions">${i.stage === 'pending' ? `<button class="btn primary small" data-go="open">Valider</button><button class="btn ghost small" data-go="rejected">Refuser</button>`
        : `<select data-stage>${Object.entries(STAGES).map(([k, l]) => `<option value="${k}" ${k === i.stage ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <select data-app ${i.stage === 'released' ? '' : 'hidden'}><option value="">App sortie…</option>${apps.map(x => `<option value="${x.id}" ${x.id === i.app_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`}
        <button class="btn danger small" data-del>Supprimer</button></div></div>`;
    $('#pane').innerHTML = `<p class="muted">Les idées proposées attendent votre validation avant d'apparaître sur <a href="/idees">/idees</a>. Passez la gagnante en « En construction », puis en « Sortie » en choisissant l'app : son auteur est crédité sur la fiche.</p>
      <div class="list">${list.map(row).join('') || '<p class="muted">Aucune idée pour l’instant.</p>'}</div>
      <form class="form" id="if"><h2>Ajouter un de mes projets</h2><label>Nom<input name="title" maxlength="60" required></label><label>Description courte<input name="pitch" maxlength="400"></label>
      <label>Étape<select name="stage"><option value="building">En construction</option><option value="open">En lice</option></select></label><p><button class="btn primary">Ajouter</button></p></form>`;
    const save = (id, stage, appId) => act(() => api('/api/admin/ideas', { method: 'POST', json: { id, stage, appId } }), 'Idée mise à jour');
    $('#pane').querySelector('.list').onclick = e => { const r = e.target.closest('.idea-row'); if (!r) return;
      if (e.target.dataset.go) save(r.dataset.id, e.target.dataset.go);
      if (e.target.hasAttribute('data-del') && confirm('Supprimer cette idée et ses jetons ?')) act(() => api('/api/admin/ideas/' + r.dataset.id, { method: 'DELETE' }), 'Idée supprimée'); };
    $('#pane').querySelector('.list').onchange = e => { const r = e.target.closest('.idea-row'), st = r.querySelector('[data-stage]').value, ap = r.querySelector('[data-app]');
      ap.hidden = st !== 'released'; if (st === 'released' && !ap.value) return toast('Choisissez l’app sortie'); save(r.dataset.id, st, ap.value || null); };
    $('#if').onsubmit = e => { e.preventDefault(); const f = e.target; act(() => api('/api/admin/ideas', { method: 'POST', json: { title: f.title.value, pitch: f.pitch.value, stage: f.stage.value } }), 'Projet ajouté'); };
  },
  async profile() {
    const d = await api('/api/developer');
    $('#pane').innerHTML = `<form class="form" id="df"><p class="muted">Affiché sur la page publique <a href="/dev">/dev</a>, avec l'empreinte de votre clé de signature.</p>
      <label>Nom affiché<input name="name" maxlength="60" value="${esc(d.name || '')}"></label><div class="row"><label>Rôle<input name="role" maxlength="80" value="${esc(d.role || '')}"></label><label>Lieu<input name="location" maxlength="60" value="${esc(d.location || '')}"></label></div>
      <label>Présentation<textarea name="bio" rows="6" maxlength="2000">${esc(d.bio || '')}</textarea></label>
      <input type="hidden" name="i18n" value="1"><details class="tr" open><summary>Traductions (le texte ci-dessus sert de repli)</summary>
      <input type="hidden" name="role_mg" value="${esc(d.i18n?.mg?.role || '')}"><input type="hidden" name="bio_mg" value="${esc(d.i18n?.mg?.bio || '')}">
      ${[['fr', 'Français'], ['en', 'Anglais']].map(([l, n]) => `<div class="row"><label>Rôle · ${n}<input name="role_${l}" maxlength="80" value="${esc(d.i18n?.[l]?.role || '')}"></label></div>
        <label>Présentation · ${n}<textarea name="bio_${l}" rows="4" maxlength="2000">${esc(d.i18n?.[l]?.bio || '')}</textarea></label>`).join('')}</details>
      <label>Liens (un par ligne : Nom | https://…)<textarea name="links" rows="4">${esc((d.links || []).map(l => l.label + ' | ' + l.url).join('\n'))}</textarea></label>
      <p><button class="btn primary">Enregistrer</button></p></form>
      <form class="form mt" id="pf2"><h2>Photo</h2>${d.photo ? `<img class="dev-photo" src="/dev-photo?v=${esc(d.photo)}" alt="">` : '<p class="muted">Aucune photo.</p>'}
      <label>Photo (PNG, JPG ou WebP, n'importe quelle taille : elle est réduite automatiquement)<input type="file" name="photo" accept=".png,.jpg,.jpeg,.webp"></label>
      <p><button class="btn primary">Mettre à jour la photo</button> ${d.photo ? '<button type="button" class="btn danger" id="noPhoto">Retirer</button>' : ''}</p></form>`;
    // Photo réduite dans le navigateur (800 px, WebP) : toute taille de fichier passe, et la page reste légère
    $('#pf2').onsubmit = e => { e.preventDefault(); act(async () => {
      const file = e.target.photo.files[0]; if (!file) throw new Error('Choisissez une photo');
      const img = await createImageBitmap(file), k = Math.min(1, 800 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const blob = await new Promise(ok => c.toBlob(ok, 'image/webp', .88)); const fd = new FormData(); fd.append('photo', new File([blob], 'photo.webp', { type: 'image/webp' }));
      return api('/api/admin/developer/photo', { method: 'POST', body: fd }); }, 'Photo enregistrée'); };
    $('#noPhoto')?.addEventListener('click', () => act(() => api('/api/admin/developer/photo', { method: 'POST', body: new FormData() }), 'Photo retirée'));
    $('#df').onsubmit = e => { e.preventDefault(); act(() => api('/api/admin/developer', { method: 'POST', json: Object.fromEntries(new FormData(e.target)) }), 'Profil enregistré'); };
  },
  async security(s) {
    const { twofa } = await api('/api/me');
    const I = s.integrations, on = (k, l, hint) => `<div class="check">${I[k] ? CHECK : WAIT}<div>${l}<small>${I[k] ? 'Configuré' : hint}</small></div></div>`;
    $('#pane').innerHTML = `<div class="form"><h2>Intégrations</h2><div class="panel">
      ${on('virustotal', 'Antivirus VirusTotal', 'VIRUSTOTAL_API_KEY')}${on('telegram', 'Alertes Telegram', 'TELEGRAM_BOT_TOKEN et TELEGRAM_CHAT_ID')}${on('adminEmail', 'Alertes par email', 'SMTP_URL, MAIL_FROM et ADMIN_EMAIL')}
      ${on('email', 'Emails aux abonnés', 'SMTP_URL et MAIL_FROM')}${on('github', 'Publication depuis GitHub', 'GITHUB_WEBHOOK_SECRET')}${on('s3', 'Sauvegarde externe', 'BACKUP_S3_*')}</div>
      ${s.githubHook ? `<p class="muted">Webhook GitHub (événement « Releases », type JSON) : <span class="mono">${esc(s.githubHook)}</span></p>` : ''}
      ${I.telegram || I.adminEmail ? '<p><button class="btn ghost" id="alertT">Envoyer une alerte de test</button></p>' : ''}</div>
      <div class="form"><h2>Sauvegarde</h2>
      <p class="muted">Copie automatique de la base chaque jour${s.externalBackup ? ', avec archive complète envoyée vers le stockage externe' : ' (stockage externe non configuré : voir BACKUP_S3_* dans le README)'}.
      Dernière sauvegarde : ${s.lastBackup ? fmtDate(s.lastBackup) : 'aucune pour l’instant'}.</p>
      <p class="muted">Sauvegarde chiffrée chaque semaine vers le dépôt privé <b>${esc(s.githubBackup.repo || 'raz-store-backups')}</b> (8 dernières gardées). Dernière : ${s.githubBackup.last ? fmtDate(s.githubBackup.last) : 'aucune pour l’instant'}.</p>
      <p><a class="btn ghost" href="/api/admin/backup" download>Télécharger une sauvegarde complète</a>${s.githubBackup.push ? ' <button class="btn ghost" id="ghB">Sauvegarder sur GitHub maintenant</button>' : ''}</p></div>
      <div class="form"><h2>Double authentification</h2>
      <p class="muted">${twofa ? 'Active : un code à 6 chiffres est demandé à chaque connexion.' : 'Inactive. Activez-la pour qu’un mot de passe volé ne suffise pas.'}</p>
      <div id="tf">${twofa ? `<label>Code actuel pour désactiver<input name="code" inputmode="numeric" maxlength="6"></label><p><button class="btn danger" id="off">Désactiver</button></p>`
        : '<p><button class="btn primary" id="setup">Activer</button></p>'}</div></div>`;
    $('#ghB')?.addEventListener('click', () => act(() => api('/api/admin/backup/github', { method: 'POST' }), 'Sauvegarde envoyée sur GitHub'));
    $('#alertT')?.addEventListener('click', () => act(() => api('/api/admin/alert-test', { method: 'POST' }), 'Alerte envoyée'));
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

const SHOT_LANGS = [['', 'Toutes les langues'], ['fr', 'Français'], ['en', 'Anglais']];
const FIELDS = cur => `
  <label>Nom<input name="name" maxlength="50" required value="${esc(cur?.name || '')}"></label>
  <label>Phrase d'accroche<input name="tagline" maxlength="90" placeholder="Ce que fait l'app, en une ligne" value="${esc(cur?.tagline || '')}"></label>
  <label>Lien de l’app web <small>(si elle est déjà en ligne ailleurs : le bouton « Ouvrir » y mènera ; aucun fichier n’est alors nécessaire)</small><input name="webUrl" type="url" maxlength="500" placeholder="https://monapp.vercel.app" value="${esc(cur?.webUrl || '')}"><input type="hidden" name="webUrlSet" value="1"></label>
  <label>Catégorie<input name="category" maxlength="30" placeholder="Outil, Jeu, Finance…" value="${esc(cur?.category || '')}"></label>
  <label>Description<textarea name="description" rows="6" maxlength="4000">${esc(cur?.description || '')}</textarea></label>
  <input type="hidden" name="i18n" value="1">
  <details class="tr"${cur?.i18n && Object.keys(cur.i18n).length ? ' open' : ''}><summary>Traductions (anglais, malgache)</summary>
  <input type="hidden" name="tagline_mg" value="${esc(cur?.i18n?.mg?.tagline || '')}"><input type="hidden" name="description_mg" value="${esc(cur?.i18n?.mg?.description || '')}">
  ${[['en', 'Anglais']].map(([l, n]) => `<label>Accroche · ${n}<input name="tagline_${l}" maxlength="90" value="${esc(cur?.i18n?.[l]?.tagline || '')}"></label>
    <label>Description · ${n}<textarea name="description_${l}" rows="5" maxlength="4000">${esc(cur?.i18n?.[l]?.description || '')}</textarea></label>`).join('')}
  <p class="muted">Laissez vide pour afficher le texte français.</p></details>
  <div class="row"><label>Adresse de la fiche (store/app/<b>nom</b>) <small>vide : tirée du nom de l’app</small><input name="slug" maxlength="30" pattern="[a-z0-9-]*" placeholder="meteo" value="${esc(cur?.slug || '')}"></label>
    <label>Dépôt GitHub (publication auto)<input name="github_repo" maxlength="100" placeholder="moi/mon-app" value="${esc(cur?.githubRepo || '')}"></label></div>
  <label class="inline"><input type="checkbox" name="featured" value="1" ${cur?.featured ? 'checked' : ''}> Mettre à la une sur l'accueil</label>
  <label class="inline"><input type="checkbox" name="draft" value="1" ${cur?.draft ? 'checked' : ''}> Brouillon (visible par vous seul, via « Voir »)</label>
  ${CLOUD ? `<label>Vidéo de démonstration (lien .mp4/.webm d’une release GitHub)<input name="videoUrl" type="url" maxlength="500" placeholder="https://github.com/moi/app/releases/download/v1/demo.mp4"></label>` : `<label>Vidéo de démonstration (MP4 ou WebM, 100 Mo max)<input type="file" name="video" accept=".mp4,.webm"></label>`}
  <div class="row"><label>Icône (carrée, 1 Mo max)<input type="file" name="icon" accept=".png,.jpg,.jpeg,.webp"></label>
    <label>Captures d'écran (3 Mo chacune)<input type="file" name="shots" multiple accept=".png,.jpg,.jpeg,.webp"></label></div>
  <label>Langue de ces captures<select name="shotsLang"><option value="">Toutes les langues</option><option value="fr">Français</option><option value="en">Anglais</option></select></label>
  <h2 class="mt">${cur ? 'Nouvelle version (facultatif)' : 'Fichier'}</h2>
  ${CLOUD ? `<label>Lien du fichier dans une release GitHub (dépôt public) <small>(un APK pré-remplit le formulaire)</small><input name="sourceUrl" type="url" maxlength="500" placeholder="https://github.com/moi/app/releases/download/v1.0.0/app.apk" ${cur ? '' : 'required'}></label><p><button type="button" class="btn ghost" id="inspect">Analyser</button></p>` : `<label>Fichier .apk .exe .msi .dmg .pkg .deb .appimage .zip <small>(un APK pré-remplit le formulaire)</small><input type="file" name="file" accept=".apk,.aab,.exe,.msi,.dmg,.pkg,.deb,.appimage,.zip" ${cur ? '' : 'required'}></label>`}
  <label class="inline"><input type="checkbox" name="webapp" value="1" ${cur?.builds?.some(b => b.platform === 'Web') ? 'checked' : ''}> C'est une app web (zip contenant un index.html)</label>
  <div class="row"><label>Numéro de version<input name="version" maxlength="20" placeholder="1.0.0"></label>
    <label>Canal<select name="channel"><option value="stable">Stable (public)</option><option value="beta">Bêta (lien secret)</option></select></label></div>
  <label>Publier plus tard (facultatif)<input type="datetime-local" name="publishAt"></label>
  <label>Quoi de neuf <small>(**gras**, \`code\`, listes avec « - », liens https)</small><textarea name="notes" rows="4" maxlength="4000" placeholder="- Corrections&#10;- Nouveautés"></textarea></label>
  <details class="tr"><summary>Quoi de neuf · traductions</summary><label>Anglais<textarea name="notes_en" rows="3" maxlength="4000"></textarea></label></details>
  <input type="hidden" name="iconData">`;

function form(cur) {
  $('#pane').innerHTML = `<form class="form" id="pf">${FIELDS(cur)}<div class="progress" hidden><i></i></div><p class="cta"><button class="btn primary" id="go">${cur ? 'Enregistrer' : 'Publier'}</button></p></form>`;
  // Dépôt d'un APK : envoi immédiat, puis nom, version et icône détectés pré-remplis
  let pre = null; const f0 = $('#pf');
  const fill = (r, extra) => { const d = r.detected || {};
      if (d.version && !f0.version.value) f0.version.value = d.version;
      if (d.name && !f0.name.value) f0.name.value = d.name;
      if (d.icon && !cur?.hasIcon) f0.iconData.value = d.icon;
      toast((extra || 'Fichier analysé') + (d.package ? ' : ' + d.package : '')); };
  if (CLOUD) { $('#inspect').onclick = async () => { const b = $('#inspect'); b.disabled = true; b.textContent = 'Analyse…';
    try { fill(await api('/api/admin/inspect', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: f0.sourceUrl.value }) })); }
    catch (err) { toast(err.message); } b.disabled = false; b.textContent = 'Analyser'; }; }
  else f0.file.onchange = async () => {
    const file = f0.file.files[0]; pre = null; if (!file || !/\.apk$/i.test(file.name)) return;
    try {
      const r = await upload(file, $('#pf .progress')); pre = { ...r, file };
      const d = r.detected || {};
      if (d.version && !f0.version.value) f0.version.value = d.version;
      if (d.name && !f0.name.value) f0.name.value = d.name;
      if (d.icon && !cur?.hasIcon) f0.iconData.value = d.icon;
      toast('APK analysé' + (d.package ? ' : ' + d.package : ''));
    } catch (err) { toast(err.message); }
  };
  $('#pf').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target); if (cur) fd.append('id', cur.id);
    const file = fd.get('file'); fd.delete('file');
    const video = fd.get('video'); fd.delete('video');
    if (fd.get('publishAt')) fd.set('publishAt', new Date(fd.get('publishAt')).toISOString()); else fd.delete('publishAt');
    if (!fd.get('iconData') || fd.get('icon')?.size) fd.delete('iconData');
    if (!fd.get('icon')?.size) fd.delete('icon');
    const shots = fd.getAll('shots').filter(f => f.size); fd.delete('shots');
    if (!CLOUD) shots.forEach(s => fd.append('shots', s));
    for (const k of ['sourceUrl', 'videoUrl']) if (fd.has(k) && !fd.get(k)) fd.delete(k);
    const go = $('#go'); go.disabled = true;
    try {
      if (file?.size) { // le gros fichier part seul, en flux, avec une barre de progression
        go.textContent = 'Envoi du fichier…';
        const { token } = pre?.file === file ? pre : await upload(file, $('#pf .progress'));
        fd.append('upload', token); fd.append('filename', file.name);
      }
      if (video?.size) { go.textContent = 'Envoi de la vidéo…'; const { token } = await upload(video, $('#pf .progress'), 'video'); fd.append('videoUpload', token); fd.append('videoName', video.name); }
      go.textContent = 'Vérification et signature…';
      const saved = await api('/api/admin/apps', { method: 'POST', body: fd });
      if (CLOUD) for (const [i, s] of shots.entries()) { // 4 Mo max par requête sur Vercel : une capture à la fois
        go.textContent = `Capture ${i + 1}/${shots.length}…`; const one = new FormData(); one.append('id', saved.id); one.append('shotsOnly', '1'); one.append('shotsLang', fd.get('shotsLang') || ''); one.append('shots', s);
        await api('/api/admin/apps', { method: 'POST', body: one }); } toast(cur ? 'App mise à jour' : 'App publiée'); cur ? edit(cur.id) : (tab = 'apps', reload()); }
    catch (err) { toast(err.message); go.disabled = false; go.textContent = cur ? 'Enregistrer' : 'Publier'; }
  };
}

function upload(file, bar, kind) {
  return new Promise((ok, ko) => {
    const x = new XMLHttpRequest(); bar.hidden = false;
    x.open('POST', '/api/admin/uploads?name=' + encodeURIComponent(file.name) + (kind ? '&kind=' + kind : '')); x.responseType = 'json';
    x.upload.onprogress = e => { if (e.lengthComputable) bar.firstElementChild.style.width = (e.loaded / e.total * 100) + '%'; };
    x.onload = () => { bar.hidden = true; x.status < 300 ? ok(x.response) : ko(new Error(x.response?.error || 'Envoi refusé')); };
    x.onerror = () => { bar.hidden = true; ko(new Error('Envoi interrompu')); };
    x.send(file);
  });
}

async function edit(id) {
  const a = await api('/api/admin/apps/' + id);
  const SCAN = { clean: 'sain', minor: 'alerte isolée (non bloquée)', flagged: 'MENACE', pending: 'analyse en cours', unconfigured: 'antivirus non configuré', error: 'erreur d’analyse' };
  $('#pane').innerHTML = `<p><button class="btn ghost small" id="backL">← Toutes les apps</button></p>
    <div class="adm-head"><h1>${esc(a.name)}</h1><span class="cta"><a class="btn ghost" href="/app/${a.id}">${a.draft ? 'Aperçu' : 'Voir'}</a><button class="btn danger" id="delApp">Supprimer l'app</button></span></div>
    <p class="muted">Lien bêta secret : <span class="mono" id="betaL">${location.origin}/app/${a.id}?beta=${esc(a.betaToken || '')}</span> <button class="btn ghost small" id="betaNew">Renouveler</button>
      ${a.hasVideo ? ' · <button class="btn ghost small" id="delVid">Retirer la vidéo</button>' : ''}</p>
    <h2 class="mt">Versions</h2><div class="list">${a.versions.map(v => `<div class="line"><div><b>${esc(v.platform)} ${esc(v.version)}</b>
      ${[...a.builds, ...a.betaBuilds].some(b => b.id === v.id) ? '<span class="badge">en ligne</span>' : ''}${v.channel === 'beta' ? ' <span class="pill">bêta</span>' : ''}${v.scheduled ? ` <span class="pill">programmée ${new Date(v.scheduled).toLocaleString('fr-FR')}</span>` : ''}<br><small>${fmtDate(v.createdAt)} · ${fmtSize(v.size)} · ${SCAN[v.scan.status] || '—'}</small></div>
      <button class="btn ghost small" data-scan="${v.id}">Re-scanner</button><button class="btn danger small" data-dv="${v.id}">Retirer</button></div>`).join('') || '<p class="muted">Aucune version.</p>'}</div>
    <h2 class="mt">Captures par langue</h2><p class="muted">Chaque visiteur voit les captures de sa langue ; s’il n’y en a pas, celles de « Toutes les langues », puis celles en français. Glisse une capture pour changer l’ordre ; la première (★) est celle affichée à l’accueil. Tu peux aussi cliquer sur l’étoile d’une autre pour la mettre en avant.</p>
    <div class="shot-langs">${SHOT_LANGS.map(([l, n]) => { const list = a.shots.filter(s => (a.shotLangs?.[s] || '') === l);
      return `<section class="shot-lang"><h3>${n} <small>${list.length}</small></h3><div class="thumbs" data-order>${list.map((s, k) => `<div class="thumb${k ? '' : ' cover'}" data-sid="${s}"><img src="/shot/${s}" alt="" draggable="false" title="Glisse pour changer l’ordre">
        <button class="star-btn" data-cv="${s}" title="${k ? 'Mettre en avant (accueil)' : 'Capture mise en avant'}" aria-label="Mettre en avant" aria-pressed="${!k}">★</button>
        <select data-mv="${s}" aria-label="Langue de la capture">${SHOT_LANGS.map(([x, m]) => `<option value="${x}" ${x === l ? 'selected' : ''}>${m}</option>`).join('')}</select>
        <button data-ds="${s}" aria-label="Supprimer">×</button></div>`).join('')}
        <label class="thumb add">+<input type="file" data-up="${l}" multiple accept=".png,.jpg,.jpeg,.webp" hidden></label></div></section>`; }).join('')}</div>
    <div id="ef"></div>`;
  const keep = $('#pane').innerHTML; form(a); $('#pane').insertAdjacentHTML('afterbegin', keep); $('#ef').replaceWith($('#pf'));
  $('#backL').onclick = () => { tab = 'apps'; reload(); };
  $('#betaNew').onclick = () => confirm('L’ancien lien bêta ne marchera plus. Continuer ?') && api(`/api/admin/apps/${id}/beta-link`, { method: 'POST' }).then(() => edit(id));
  $('#delVid')?.addEventListener('click', () => api(`/api/admin/apps/${id}/video`, { method: 'DELETE' }).then(() => edit(id)));
  $('#delApp').onclick = () => confirm('Supprimer définitivement cette app, ses versions et ses avis ?') && act(() => api('/api/admin/apps/' + id, { method: 'DELETE' }), 'App supprimée');
  // Glisser-déposer des captures (souris et doigt) dans une même langue
  $('#pane').onpointerdown = e => {
    const img = e.target.closest('.thumbs[data-order] .thumb[data-sid] > img'); if (!img) return;
    const t = img.parentElement, box = t.parentElement; e.preventDefault();
    const before = [...box.querySelectorAll('.thumb[data-sid]')].map(x => x.dataset.sid);
    t.classList.add('dragging');
    const move = ev => {
      const over = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.thumb[data-sid]');
      if (!over || over === t || over.parentElement !== box) return;
      const r = over.getBoundingClientRect(); box.insertBefore(t, ev.clientX < r.left + r.width / 2 ? over : over.nextSibling);
    };
    const up = async () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); t.classList.remove('dragging');
      const ids = [...box.querySelectorAll('.thumb[data-sid]')].map(x => x.dataset.sid);
      if (ids.join() === before.join()) return;
      try { await api(`/api/admin/apps/${id}/shots/order`, { method: 'POST', json: { ids } }); toast('Ordre enregistré'); edit(id); } catch (err) { toast(err.message); edit(id); }
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  };
  $('#pane').onchange = async e => {
    const { mv, up } = e.target.dataset;
    try {
      if (mv) { await api('/api/admin/shots/' + mv, { method: 'POST', json: { lang: e.target.value } }); toast('Capture déplacée'); edit(id); }
      if (up !== undefined) { const files = [...e.target.files]; // une capture par requête : limite de 4 Mo sur Vercel
        for (const [i, f] of files.entries()) { toast(`Capture ${i + 1}/${files.length}…`); const fd = new FormData(); fd.append('id', id); fd.append('shotsOnly', '1'); fd.append('shotsLang', up); fd.append('shots', f);
          await api('/api/admin/apps', { method: 'POST', body: fd }); }
        toast('Captures ajoutées'); edit(id); }
    } catch (err) { toast(err.message); }
  };
  $('#pane').onclick = async e => {
    const { scan, dv, ds, cv } = e.target.dataset;
    try {
      if (cv) { await api(`/api/admin/shots/${cv}/cover`, { method: 'POST' }); toast('Capture mise en avant'); edit(id); }
      if (scan) { const s = await api(`/api/admin/versions/${scan}/rescan`, { method: 'POST' }); toast('Analyse : ' + (SCAN[s.status] || s.status)); edit(id); }
      if (dv && confirm('Retirer cette version ? La version précédente redeviendra disponible.')) { await api('/api/admin/versions/' + dv, { method: 'DELETE' }); toast('Version retirée'); edit(id); }
      if (ds) { await api('/api/admin/shots/' + ds, { method: 'DELETE' }); edit(id); }
    } catch (err) { toast(err.message); }
  };
}
start();
