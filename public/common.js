'use strict';
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const fmtSize = b => b >= 1e6 ? (b / 1e6).toFixed(1).replace('.', ',') + ' Mo' : Math.round(b / 1e3) + ' Ko';
const fmtNum = n => new Intl.NumberFormat('fr-FR', { notation: 'compact' }).format(n || 0);
const fmtDate = d => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const fmtCert = h => h ? h.toUpperCase().match(/../g).join(':') : '';
const iconHtml = a => `<div class="icon">${a.hasIcon ? `<img src="/icon/${a.id}?v=${encodeURIComponent(a.updatedAt)}" alt="" loading="lazy">` : esc(a.name.slice(0, 1).toUpperCase())}</div>`;
const CHECK = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="9" fill="var(--ok)"/><path d="M5 9.3l2.6 2.5L13 6.5" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const WAIT = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8" fill="none" stroke="var(--soft)" stroke-width="2" stroke-dasharray="3 3"/></svg>';
const WARN = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="9" fill="var(--bad)"/><path d="M9 4.5v5.5M9 12.6v.4" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>';
// Plateforme du visiteur, pour proposer directement la bonne version
const myPlatform = (() => { const u = navigator.userAgent; return /Android/i.test(u) ? 'Android' : /Windows/i.test(u) ? 'Windows' : /Macintosh/i.test(u) ? 'macOS' : /Linux/i.test(u) ? 'Linux' : ''; })();
const bestBuild = builds => builds.find(b => b.platform === myPlatform) || builds.find(b => b.platform === 'Web') || builds[0];
const openUrl = (b, appId) => b.platform === 'Web' ? `/play/${appId}/` : `/download/${b.id}`;
const openAttrs = b => b.platform === 'Web' ? 'target="_blank" rel="noopener"' : 'download';
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 2600); }
async function api(url, opts = {}) {
  if (opts.json) { opts.body = JSON.stringify(opts.json); opts.headers = { 'Content-Type': 'application/json' }; delete opts.json; }
  const r = await fetch(url, { credentials: 'same-origin', ...opts });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.error || 'Erreur réseau'), data);
  return data;
}
