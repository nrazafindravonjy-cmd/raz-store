'use strict';
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const LOCALE = typeof T !== 'undefined' ? T._locale : 'fr-FR';
const fmtSize = b => b >= 1e6 ? new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 }).format(b / 1e6) + ' Mo' : Math.round(b / 1e3) + ' Ko';
const fmtNum = n => new Intl.NumberFormat(LOCALE, { notation: 'compact' }).format(n || 0);
const fmtRating = r => new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 1 }).format(r);
const fmtDate = d => new Date(d).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
const fmtCert = h => h ? h.toUpperCase().match(/../g).join(':') : '';
const appPath = a => '/app/' + (a.slug || a.id);
const iconHtml = a => `<div class="icon">${a.hasIcon ? `<img src="/icon/${a.id}?v=${encodeURIComponent(a.updatedAt)}" alt="" loading="lazy">` : esc(a.name.slice(0, 1).toUpperCase())}</div>`;
const CHECK = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="9" fill="var(--ok)"/><path d="M5 9.3l2.6 2.5L13 6.5" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const WAIT = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8" fill="none" stroke="var(--soft)" stroke-width="2" stroke-dasharray="3 3"/></svg>';
const WARN = '<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="9" fill="var(--bad)"/><path d="M9 4.5v5.5M9 12.6v.4" stroke="#fff" stroke-width="2" stroke-linecap="round"/></svg>';
// Plateforme du visiteur, pour proposer directement la bonne version
const myPlatform = (() => { const u = navigator.userAgent; return /Android/i.test(u) ? 'Android' : /iPhone|iPad/i.test(u) ? 'iOS' : /Windows/i.test(u) ? 'Windows' : /Macintosh/i.test(u) ? 'macOS' : /Linux/i.test(u) ? 'Linux' : ''; })();
const isMobile = /Android|iPhone|iPad/i.test(navigator.userAgent);
const bestBuild = builds => builds.find(b => b.platform === myPlatform) || builds.find(b => b.platform === 'Web') || builds[0];
function toast(msg) { const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 2800); }
// Données déjà intégrées à la page par le serveur : servies sans requête, une seule fois
const BOOT = (() => { try { return JSON.parse(document.getElementById('boot')?.textContent || '{}'); } catch { return {}; } })();
// Données publiques gardées en mémoire pendant la visite : une page déjà vue (ou survolée) s'affiche sans attendre le réseau,
// puis se met à jour en arrière-plan si la copie a plus de 30 s.
const MEMO = new Map(), MEMO_OK = /^\/api\/(apps(\/[a-z0-9][a-z0-9-]{0,29}\?pub=1)?|developer|config|ledger|ideas)$/;
const memoGet = url => { const p = fetch(url, { credentials: 'same-origin' }).then(async r => { if (!r.ok) throw 0; return r.json(); });
  MEMO.set(url, { t: Date.now(), p }); p.catch(() => MEMO.delete(url)); return p; };
function prefetch(url) { if (MEMO_OK.test(url) && !MEMO.has(url)) memoGet(url).catch(() => {}); }
async function api(url, opts = {}) {
  const out = d => typeof LANG === 'undefined' || /^\/api\/admin/.test(url) ? d : localize(structuredClone(d));
  if (!opts.method && BOOT[url]) { const d = BOOT[url]; delete BOOT[url]; MEMO.set(url, { t: Date.now(), p: Promise.resolve(d) }); return out(d); }
  if (!opts.method && MEMO_OK.test(url)) {
    const m = MEMO.get(url);
    if (m) { if (Date.now() - m.t > 30e3) memoGet(url).catch(() => {}); try { return out(await m.p); } catch {} }
    try { return out(await memoGet(url)); } catch {} // en cas d'échec : requête normale ci-dessous, avec son message d'erreur
  }
  if (opts.method) MEMO.clear(); // une action (avis, vote…) peut changer les données : on repart du réseau
  if (opts.json) { opts.body = JSON.stringify(opts.json); opts.headers = { 'Content-Type': 'application/json' }; delete opts.json; }
  const r = await fetch(url, { credentials: 'same-origin', ...opts });
  const data = await r.json().catch(() => ({}));
  // Le site a été mis à jour depuis l'ouverture de la page : rechargement unique pour repartir sur la nouvelle version
  const sv = r.headers.get('X-Raz-Version'), mine = document.querySelector('meta[name="raz-version"]')?.content;
  if (sv && mine && sv !== mine && !opts.method && sessionStorage.getItem('raz-reloaded') !== sv) { sessionStorage.setItem('raz-reloaded', sv); location.reload(); return new Promise(() => {}); }
  if (!r.ok) throw Object.assign(new Error(trErr(data.error) || trErr('Erreur réseau')), data);
  return typeof LANG === 'undefined' || /^\/api\/admin/.test(url) ? data : localize(data);
}
// Contenu traduit : le texte de la langue choisie remplace le texte de base ; les captures suivent la langue
function localize(d) {
  const one = o => {
    if (!o || typeof o !== 'object') return o;
    const t = o.i18n?.[LANG]; if (t) for (const [k, v] of Object.entries(t)) if (v) o[k] = v;
    if (Array.isArray(o.versions)) for (const v of o.versions) if (v.notesI18n?.[LANG]) v.notes = v.notesI18n[LANG];
    if (o.category && T.cats?.[o.category]) o.category = T.cats[o.category];
    if (Array.isArray(o.shots) && o.shotLangs) { const L = o.shotLangs, mine = o.shots.filter(s => L[s] === LANG), neutral = o.shots.filter(s => !L[s]);
      o.shots = mine.length ? mine : neutral.length ? neutral : o.shots.filter(s => L[s] === 'fr').length ? o.shots.filter(s => L[s] === 'fr') : o.shots; }
    return o;
  };
  return Array.isArray(d) ? d.map(one) : one(d);
}
// Messages du serveur (écrits en français) traduits pour les visiteurs
const ERR = {
  'Erreur réseau': ['Network error', 'Olana amin’ny tambajotra'],
  'Abonnement invalide': ['Invalid subscription', 'Famandrihana tsy mety'],
  'Adresse email invalide': ['Invalid email address', 'Adiresy mailaka tsy mety'],
  'App introuvable': ['App not found', 'Tsy hita ny fampiharana'],
  'Aucun jeton à reprendre ici': ['No token to take back here', 'Tsy misy jeton azo alaina eto'],
  'Aucune version pour cette plateforme': ['No version for this platform', 'Tsy misy dikan-teny ho an’ity sehatra ity'],
  'Cette idée ne reçoit plus de jetons': ['This idea no longer takes tokens', 'Tsy mandray jeton intsony ity hevitra ity'],
  'Choisissez un motif': ['Choose a reason', 'Safidio ny antony'],
  'Choisissez une note de 1 à 5': ['Choose a rating from 1 to 5', 'Safidio naoty 1 ka hatramin’ny 5'],
  'Choisissez au moins une app': ['Choose at least one app', 'Misafidiana fampiharana iray farafahakeliny'],
  'Code incorrect ou expiré': ['Wrong or expired code', 'Kaody diso na lany daty'],
  'Donnez un nom à l’idée et décrivez-la en une ou deux phrases': ['Give the idea a name and describe it in one or two sentences', 'Omeo anarana ilay hevitra ary hazavao amin’ny fehezanteny iray na roa'],
  'Acceptez les règles du jeu pour envoyer une idée': ['Accept the game rules to send an idea', 'Ekeo ny fitsipiky ny lalao vao mandefa hevitra'],
  'Doucement !': ['Slow down!', 'Moramora !'],
  'Formulaire invalide': ['Invalid form', 'Taratasy tsy mety'],
  'Introuvable': ['Not found', 'Tsy hita'],
  'Les emails ne sont pas activés': ['Emails are not enabled', 'Tsy mandeha ny mailaka'],
  'Les liens ne sont pas acceptés': ['Links are not allowed', 'Tsy ekena ny rohy'],
  'Non autorisé': ['Not allowed', 'Tsy nahazo alalana'],
  'Plus de jetons cette semaine. Ils reviennent lundi !': ['No tokens left this week. They come back on Monday!', 'Lany ny jeton amin’ity herinandro ity. Miverina ny alatsinainy !'],
  'Signature invalide': ['Invalid signature', 'Sonia tsy mety'],
  'Trois idées attendent déjà ma validation. Patience !': ['Three of your ideas are already awaiting approval. Hang on!', 'Hevitra telo efa miandry fanamarinana. Andraso kely !'],
  'Trop de demandes, réessayez plus tard': ['Too many requests, try again later', 'Be loatra ny fangatahana, andramo indray any aoriana'],
  'Trop de packs, réessayez plus tard': ['Too many packs, try again later', 'Be loatra ny pack, andramo indray any aoriana'],
  'Trop de signalements, réessayez plus tard': ['Too many reports, try again later', 'Be loatra ny tatitra, andramo indray any aoriana'],
  'Trop de téléchargements, réessayez plus tard': ['Too many downloads, try again later', 'Be loatra ny fampidinana, andramo indray any aoriana'],
  'Trop de votes': ['Too many votes', 'Be loatra ny vato'],
  'Trop d’avis, réessayez dans une minute': ['Too many reviews, try again in a minute', 'Be loatra ny hevitra, andramo indray afaka iray minitra'],
  'Téléchargement bloqué : un antivirus a signalé ce fichier': ['Download blocked: an antivirus flagged this file', 'Voasakana ny fampidinana: nisy antivirus nanondro ity rakitra ity'],
  'Version introuvable': ['Version not found', 'Tsy hita ny dikan-teny'],
  'Vous avez déjà proposé plusieurs idées aujourd’hui. Revenez demain !': ['You already suggested several ideas today. Come back tomorrow!', 'Efa nanolotra hevitra maromaro ianao androany. Miverena rahampitso !'],
  'Vérification expirée, réessayez': ['Check expired, try again', 'Lany daty ny fanamarinana, andramo indray'],
  'Vérification incomplète, réessayez': ['Check incomplete, try again', 'Tsy feno ny fanamarinana, andramo indray'],
  'Pack indisponible sur cet hébergement : téléchargez les apps une par une, puis vérifiez-les sur /hors-ligne.': ['Pack unavailable on this host: download the apps one by one.', 'Tsy misy pack eto: alaivo tsirairay ny fampiharana.']
};
function trErr(m) { const L = typeof LANG === 'undefined' ? 'fr' : LANG, e = ERR[m]; return e && L !== 'fr' ? e[L === 'en' ? 0 : 1] : m; }
