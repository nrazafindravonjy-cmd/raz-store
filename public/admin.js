'use strict';
let token = sessionStorage.getItem('t');
const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const auth = () => ({ Authorization: 'Bearer ' + token });
async function list() {
  const apps = await (await fetch('/api/apps')).json();
  $('#list').innerHTML = apps.map(a => `<div class="adm"><span>${esc(a.name)} v${esc(a.version)} · ${a.downloads} DL · scan ${esc(a.scan?.status)}</span>
    <span><button type="button" class="btn" data-scan="${a.id}">Re-scanner</button> <button type="button" class="btn" data-del="${a.id}">Supprimer</button></span></div>`).join('');
}
const show = () => { $('#login').hidden = true; $('#up').hidden = false; list(); };
if (token) show();
$('#login').onsubmit = async e => {
  e.preventDefault();
  const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#pw').value }) });
  const j = await r.json(); if (!r.ok) return alert(j.error);
  token = j.token; sessionStorage.setItem('t', token); show();
};
$('#up').onsubmit = async e => {
  e.preventDefault(); const f = $('#file').files[0]; const enc = encodeURIComponent;
  const r = await fetch('/api/admin/apps', { method: 'POST', body: f, headers: { ...auth(), 'X-Filename': enc(f.name), 'X-Name': enc($('#name').value),
    'X-Version': enc($('#version').value), 'X-Category': enc($('#category').value), 'X-Description': enc($('#description').value) } });
  const j = await r.json(); if (r.status === 401) { sessionStorage.clear(); location.reload(); }
  alert(r.ok ? 'Publié ✓ SHA-256 ' + j.sha256 : j.error); if (r.ok) { e.target.reset(); list(); }
};
$('#list').onclick = async e => {
  const del = e.target.dataset.del, scan = e.target.dataset.scan;
  if (del && confirm('Supprimer ?')) await fetch('/api/admin/apps/' + del, { method: 'DELETE', headers: auth() });
  if (scan) await fetch(`/api/admin/apps/${scan}/rescan`, { method: 'POST', headers: auth() });
  list();
};
