'use strict';
const view = $('#view');
const FIELDS = `
  <label>Nom<input name="name" maxlength="50" required></label>
  <label>Phrase d'accroche<input name="tagline" maxlength="90" placeholder="Ce que fait l'app, en une ligne"></label>
  <div class="row"><label>Catégorie<input name="category" maxlength="30" list="cats" placeholder="Outil, Jeu, Finance…"></label>
    <label>Version<input name="version" maxlength="20" placeholder="1.0.0"></label></div>
  <label>Description<textarea name="description" rows="6" maxlength="3000"></textarea></label>
  <div class="row"><label>Icône (PNG, JPG, WebP · carré · 1 Mo max)<input type="file" name="icon" accept=".png,.jpg,.jpeg,.webp"></label>
    <label>Fichier de l'app<input type="file" name="file" accept=".apk,.aab,.exe,.msi,.dmg,.pkg,.deb,.appimage,.zip"></label></div>`;

async function start() {
  const { admin } = await api('/api/me');
  admin ? dashboard() : login();
}
function login() {
  view.innerHTML = `<div class="adm-head"><h1>Connexion</h1></div>
    <form class="form" id="lf"><label>Mot de passe<input type="password" name="pw" autocomplete="current-password" required autofocus></label>
    <p><button class="btn primary">Se connecter</button></p></form>`;
  $('#lf').onsubmit = async e => {
    e.preventDefault();
    try { await api('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: e.target.pw.value }) }); dashboard(); }
    catch (err) { toast(err.message); }
  };
}
async function dashboard(editing) {
  const apps = await api('/api/apps');
  const cur = apps.find(a => a.id === editing);
  view.innerHTML = `<div class="adm-head"><h1>${cur ? 'Modifier ' + esc(cur.name) : 'Publier une app'}</h1><button class="btn ghost" id="out">Déconnexion</button></div>
    <form class="form" id="pf">${FIELDS}<datalist id="cats">${[...new Set(apps.map(a => a.category))].map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      <p class="cta"><button class="btn primary" id="go">${cur ? 'Enregistrer' : 'Publier'}</button>${cur ? '<button type="button" class="btn ghost" id="cancel">Annuler</button>' : ''}</p></form>
    <h2 class="sub">Apps en ligne (${apps.length})</h2>
    <div class="list">${apps.map(a => `<div class="line">${iconHtml(a)}<div><b>${esc(a.name)}</b> <small>v${esc(a.version)}</small><br>
      <small>${a.downloads} téléchargements · ${a.votes} avis · antivirus : ${esc({ clean: 'sain', flagged: 'MENACE', pending: 'en cours', unconfigured: 'non configuré', error: 'erreur' }[a.scan.status] || '—')}</small></div>
      <button class="btn ghost" data-edit="${a.id}">Modifier</button><button class="btn ghost" data-scan="${a.id}">Re-scanner</button><button class="btn danger" data-del="${a.id}">Supprimer</button></div>`).join('')}</div>`;
  const f = $('#pf');
  if (cur) for (const k of ['name', 'tagline', 'category', 'version', 'description']) f[k].value = cur[k] || '';
  else f.file.required = true;
  $('#out').onclick = async () => { await api('/api/logout', { method: 'POST' }); login(); };
  $('#cancel')?.addEventListener('click', () => dashboard());
  f.onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(f); if (cur) fd.append('id', cur.id);
    for (const k of ['file', 'icon']) if (!fd.get(k)?.size) fd.delete(k);
    $('#go').disabled = true; $('#go').textContent = 'Vérification…';
    try { await api('/api/admin/apps', { method: 'POST', body: fd }); toast(cur ? 'App mise à jour' : 'App publiée'); dashboard(); }
    catch (err) { toast(err.message); $('#go').disabled = false; $('#go').textContent = cur ? 'Enregistrer' : 'Publier'; }
  };
  view.querySelector('.list').onclick = async e => {
    const { edit, scan, del } = e.target.dataset;
    try {
      if (edit) { dashboard(edit); scrollTo(0, 0); }
      if (scan) { await api(`/api/admin/apps/${scan}/rescan`, { method: 'POST' }); toast('Analyse relancée'); dashboard(); }
      if (del && confirm('Supprimer définitivement cette app ?')) { await api('/api/admin/apps/' + del, { method: 'DELETE' }); toast('App supprimée'); dashboard(); }
    } catch (err) { toast(err.message); }
  };
}
start();
