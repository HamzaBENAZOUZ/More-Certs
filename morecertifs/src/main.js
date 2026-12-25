import './styles.css';
import {
  state, supabase, loadCatalog, initAuth, onChange, fileUrls, toggleDone, setManyDone, toggleFavorite,
  saveNote, certProgress, trackable, signIn, signUp, signOut, resetPassword,
} from './store.js';
import {
  openExternal, setupNative, libreTubeMode, libreTubePlay, libreTubeDownload, libreTubeSettings, captionStyleSettings,
  LIBRETUBE_FORK, LIBRETUBE_RELEASES,
} from './native.js';

const app = document.getElementById('app');
const ui = { query: '', provider: 'Tous', kind: 'all', sort: 'default' };

const KIND_LABEL = { certification: 'Certification', course: 'Cours', 'hands-on': 'Hands-on' };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtSize = (b) => (b == null ? '' : b > 1e6 ? `${(b / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo` : `${Math.max(1, Math.round(b / 1e3))} Ko`);
const fmtNum = (n) => (n ?? 0).toLocaleString('fr-FR');
const daysUntil = (d) => Math.ceil((new Date(d + 'T00:00:00') - new Date(new Date().toDateString())) / 86400000);
const FILE_ICON = { pdf: '📕', py: '🐍', sql: '🗄️', zip: '🗜️', md: '📝', html: '🌐', xlsx: '📊', js: '📜', json: '🧾', tf: '🏗️', yml: '⚙️', yaml: '⚙️', txt: '📄', ipynb: '📓' };

function progressBar(p, small = false) {
  return `<div class="bar${small ? ' small' : ''}" role="progressbar" aria-valuenow="${p.pct}" aria-valuemin="0" aria-valuemax="100"><span style="width:${p.pct}%"></span></div>`;
}

// ---------------- Catalogue ----------------
function filteredCerts() {
  const q = ui.query.trim().toLowerCase();
  let list = state.certs.filter((c) =>
    (ui.provider === 'Tous' || c.provider === ui.provider) &&
    (ui.kind === 'all' || c.kind === ui.kind) &&
    (!q || [c.title, c.code, c.provider, c.summary].join(' ').toLowerCase().includes(q) ||
      c.resources.some((r) => r.title.toLowerCase().includes(q))));
  if (ui.sort === 'hours') list = [...list].sort((a, b) => (a.hours ?? 99) - (b.hours ?? 99));
  if (ui.sort === 'progress') list = [...list].sort((a, b) => certProgress(b).pct - certProgress(a).pct);
  if (ui.sort === 'az') list = [...list].sort((a, b) => a.title.localeCompare(b.title));
  return list;
}

function certCard(c) {
  const p = certProgress(c);
  const fav = state.favorites.has(c.id);
  return `<article class="card" data-provider="${esc(c.provider)}">
    <a class="card-link" href="#/c/${esc(c.id)}" aria-label="${esc(c.title)}"></a>
    <div class="card-top">
      <span class="pill">${esc(c.provider)}</span>
      ${c.code ? `<span class="code">${esc(c.code)}</span>` : `<span class="code muted">${KIND_LABEL[c.kind]}</span>`}
      <button class="star${fav ? ' on' : ''}" data-fav="${esc(c.id)}" title="${fav ? 'Retirer des favoris' : 'Ajouter aux favoris'}" aria-pressed="${fav}">${fav ? '★' : '☆'}</button>
    </div>
    <h3>${esc(c.title)}</h3>
    <p class="meta">${c.hours ? `${String(c.hours).replace('.', ',')} h · ` : ''}${p.total} ${c.kind === 'hands-on' ? 'fichiers' : 'modules'}${c.slide_count ? ` · ${fmtNum(c.slide_count)} slides` : ''}</p>
    ${p.done ? `${progressBar(p, true)}<p class="meta">${p.pct}% terminé</p>` : ''}
  </article>`;
}

function renderHome() {
  const providers = ['Tous', ...new Set(state.certs.map((c) => c.provider))];
  const totals = state.certs.reduce((a, c) => ({ mods: a.mods + trackable(c).length, slides: a.slides + (c.slide_count || 0) }), { mods: 0, slides: 0 });
  const list = filteredCerts();
  const counts = { all: state.certs.length };
  for (const c of state.certs) counts[c.kind] = (counts[c.kind] || 0) + 1;
  app.innerHTML = `
    <section class="hero">
      <h1>Prépare tes certifs,<br><span class="grad">module par module.</span></h1>
      <p>${state.certs.length} parcours, ${fmtNum(totals.mods)} modules et ${fmtNum(totals.slides)} slides gratuites. Suis ta progression sur le web et sur Android.</p>
      <div class="search"><input id="q" type="search" placeholder="Rechercher une certif, un code (SAA-C03), un sujet…" value="${esc(ui.query)}" autocomplete="off" /></div>
    </section>
    <section class="filters">
      <div class="tabs">${[['all', 'Tout'], ['certification', 'Certifications'], ['course', 'Cours'], ['hands-on', 'Hands-on']]
        .map(([k, l]) => `<button class="tab${ui.kind === k ? ' on' : ''}" data-kind="${k}">${l} <small>${counts[k] || 0}</small></button>`).join('')}</div>
      <div class="chips">${providers.map((p) => `<button class="chip${ui.provider === p ? ' on' : ''}" data-provider="${esc(p)}">${esc(p)}</button>`).join('')}</div>
      <label class="sort">Trier <select id="sort">
        ${[['default', 'Par éditeur'], ['az', 'A → Z'], ['hours', 'Durée'], ['progress', 'Progression']].map(([v, l]) => `<option value="${v}"${ui.sort === v ? ' selected' : ''}>${l}</option>`).join('')}
      </select></label>
    </section>
    <section class="grid" id="grid">${list.map(certCard).join('') || '<p class="empty">Aucun parcours ne correspond à ta recherche.</p>'}</section>`;
  const q = document.getElementById('q');
  q.addEventListener('input', () => { ui.query = q.value; document.getElementById('grid').innerHTML = filteredCerts().map(certCard).join('') || '<p class="empty">Aucun parcours ne correspond à ta recherche.</p>'; });
  app.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => { ui.kind = b.dataset.kind; render(); }));
  app.querySelectorAll('[data-provider]').forEach((b) => b.tagName === 'BUTTON' && b.addEventListener('click', () => { ui.provider = b.dataset.provider; render(); }));
  document.getElementById('sort').addEventListener('change', (e) => { ui.sort = e.target.value; render(); });
}

// ---------------- Détail ----------------
function renderCert(id) {
  const c = state.byId.get(id);
  if (!c) { app.innerHTML = '<p class="empty">Parcours introuvable. <a href="#/">Retour au catalogue</a></p>'; return; }
  const p = certProgress(c);
  const fav = state.favorites.has(c.id);
  const note = state.notes[c.id] || { content: '', exam_date: '' };
  const sections = [];
  for (const r of c.resources) {
    let s = sections.find((x) => x.name === r.section);
    if (!s) sections.push((s = { name: r.section || 'Ressources', items: [] }));
    s.items.push(r);
  }
  const tracked = new Set(trackable(c).map((r) => r.id));
  const next = trackable(c).find((r) => !state.progress.has(r.id));
  const countdown = note.exam_date ? daysUntil(note.exam_date) : null;

  app.innerHTML = `
    <a class="back" href="#/">← Catalogue</a>
    <section class="detail-head" data-provider="${esc(c.provider)}">
      <div class="detail-tags"><span class="pill">${esc(c.provider)}</span>${c.code ? `<span class="code">${esc(c.code)}</span>` : ''}<span class="code muted">${KIND_LABEL[c.kind]}</span></div>
      <h1>${esc(c.title)}</h1>
      ${c.summary ? `<p class="lead">${esc(c.summary)}</p>` : ''}
      <div class="stats">
        ${c.hours ? `<div><b>${String(c.hours).replace('.', ',')} h</b><span>de vidéo</span></div>` : ''}
        <div><b>${p.total}</b><span>${c.kind === 'hands-on' ? 'fichiers' : 'modules'}</span></div>
        ${c.slide_count ? `<div><b>${fmtNum(c.slide_count)}</b><span>slides</span></div>` : ''}
        <div><b>${p.pct}%</b><span>terminé</span></div>
        ${countdown != null ? `<div><b>${countdown >= 0 ? `J-${countdown}` : 'Passé'}</b><span>examen</span></div>` : ''}
      </div>
      ${progressBar(p)}
      <div class="actions">
        ${next ? `<button class="btn primary" data-open="${esc(next.id)}">${p.done ? 'Continuer' : 'Commencer'} : ${esc(next.title)}</button>` : p.total ? '<span class="btn ghost">🎉 Parcours terminé</span>' : ''}
        ${c.youtube_urls.map((u, i) => `<button class="btn" data-video="${esc(u)}" data-part="${c.youtube_urls.length > 1 ? i + 1 : ''}">▶ Vidéo${c.youtube_urls.length > 1 ? ` ${i + 1}` : ''}</button>`).join('')}
        <button class="btn" data-ext="${esc(c.folder_url)}">Dossier GitHub</button>
        <button class="btn${fav ? ' on' : ''}" data-fav="${esc(c.id)}">${fav ? '★ Favori' : '☆ Favori'}</button>
      </div>
    </section>

    <div class="detail-body">
      <section class="modules">
        ${sections.map((s) => {
          const ids = s.items.filter((r) => tracked.has(r.id)).map((r) => r.id);
          const allDone = ids.length && ids.every((i) => state.progress.has(i));
          return `<div class="section">
            <div class="section-head"><h2>${esc(s.name)}</h2>
              ${ids.length > 1 ? `<button class="link" data-bulk="${esc(ids.join(','))}" data-done="${allDone ? 0 : 1}">${allDone ? 'Tout décocher' : 'Tout cocher'}</button>` : ''}</div>
            <ul>${s.items.map((r) => {
              const done = state.progress.has(r.id);
              const u = fileUrls(r.file_path);
              return `<li class="res${done ? ' done' : ''}">
                ${tracked.has(r.id) ? `<button class="check" data-done-id="${esc(r.id)}" aria-pressed="${done}" title="${done ? 'Marquer comme non lu' : 'Marquer comme lu'}">${done ? '✓' : ''}</button>` : `<span class="ficon">${FILE_ICON[r.file_type] || '📄'}</span>`}
                <div class="res-main">
                  <span class="res-title">${r.number ? `<b>${esc(r.number)}</b> ` : ''}${esc(r.title)}</span>
                  <span class="res-meta">${esc(r.file_type.toUpperCase())}${r.slides ? ` · ${r.slides} slides` : ''}${r.size_bytes ? ` · ${fmtSize(r.size_bytes)}` : ''}</span>
                </div>
                <div class="res-actions">
                  <button class="btn sm" data-view="${esc(r.id)}" data-url="${esc(u.view)}">Voir</button>
                  <button class="btn sm ghost" data-ext="${esc(u.download)}" title="Télécharger">⬇</button>
                </div>
              </li>`;
            }).join('')}</ul></div>`;
        }).join('')}
      </section>

      <aside class="notes">
        <h2>Mes notes</h2>
        <label>Date d'examen <input type="date" id="exam-date" value="${esc(note.exam_date || '')}" /></label>
        <textarea id="note" rows="8" placeholder="Points à revoir, services à ne pas confondre…">${esc(note.content || '')}</textarea>
        <button class="btn primary" id="save-note">Enregistrer</button>
        <p class="hint" id="note-status">${state.user ? 'Synchronisé avec ton compte.' : 'Stocké sur cet appareil. <a href="#/login">Connecte-toi</a> pour synchroniser.'}</p>
      </aside>
    </div>`;

  app.querySelectorAll('[data-done-id]').forEach((b) => b.addEventListener('click', () => toggleDone(b.dataset.doneId)));
  app.querySelectorAll('[data-bulk]').forEach((b) => b.addEventListener('click', () => setManyDone(b.dataset.bulk.split(','), b.dataset.done === '1')));
  app.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => openExternal(b.dataset.url)));
  app.querySelectorAll('[data-open]').forEach((b) => b.addEventListener('click', () => {
    const r = c.resources.find((x) => x.id === b.dataset.open);
    openExternal(fileUrls(r.file_path).view);
  }));
  document.getElementById('save-note').addEventListener('click', async () => {
    const st = document.getElementById('note-status');
    try {
      await saveNote(c.id, { content: document.getElementById('note').value, exam_date: document.getElementById('exam-date').value });
      st.textContent = state.user ? 'Notes enregistrées et synchronisées ✓' : 'Notes enregistrées sur cet appareil ✓';
      render();
    } catch (e) { st.textContent = `Erreur : ${e.message}`; }
  });
}

// ---------------- Mon parcours ----------------
function renderMe() {
  const started = state.certs.filter((c) => certProgress(c).done > 0);
  const favs = state.certs.filter((c) => state.favorites.has(c.id));
  const exams = state.certs
    .filter((c) => state.notes[c.id]?.exam_date && daysUntil(state.notes[c.id].exam_date) >= 0)
    .sort((a, b) => state.notes[a.id].exam_date.localeCompare(state.notes[b.id].exam_date));
  const totalDone = [...state.progress].filter((id) => state.resourceToCert.has(id)).length;
  const finished = state.certs.filter((c) => { const p = certProgress(c); return p.total && p.done === p.total; }).length;
  app.innerHTML = `
    <section class="hero small"><h1>Mon parcours</h1>
      <p>${state.user ? `Connecté en tant que <b>${esc(state.user.email)}</b>. Ta progression est synchronisée entre le site et l'appli.` : 'Ta progression est gardée sur cet appareil. <a href="#/login">Connecte-toi</a> pour la retrouver partout.'}</p>
      <div class="stats"><div><b>${totalDone}</b><span>modules lus</span></div><div><b>${started.length}</b><span>parcours commencés</span></div><div><b>${finished}</b><span>terminés</span></div><div><b>${favs.length}</b><span>favoris</span></div></div>
    </section>
    ${exams.length ? `<h2 class="h2">Prochains examens</h2><ul class="exams">${exams.map((c) => `<li><a href="#/c/${esc(c.id)}"><b>J-${daysUntil(state.notes[c.id].exam_date)}</b> ${esc(c.title)}</a><span>${new Date(state.notes[c.id].exam_date).toLocaleDateString('fr-FR', { dateStyle: 'long' })}</span></li>`).join('')}</ul>` : ''}
    <h2 class="h2">En cours</h2>
    <section class="grid">${started.map(certCard).join('') || '<p class="empty">Coche un module dans un parcours pour le retrouver ici.</p>'}</section>
    <h2 class="h2">Favoris</h2>
    <section class="grid">${favs.map(certCard).join('') || '<p class="empty">Ajoute un parcours en favori avec ☆.</p>'}</section>`;
}

// ---------------- Compte ----------------
function renderLogin() {
  if (!supabase) { app.innerHTML = '<section class="panel"><h1>Compte</h1><p>La connexion n\'est pas configurée sur cette version.</p></section>'; return; }
  if (state.user) {
    app.innerHTML = `<section class="panel"><h1>Mon compte</h1><p>Connecté en tant que <b>${esc(state.user.email)}</b>.</p>
      <p class="hint">Tes modules lus, favoris, notes et dates d'examen sont enregistrés dans ton compte.</p>
      <div class="actions"><a class="btn primary" href="#/me">Mon parcours</a><button class="btn" id="logout">Se déconnecter</button></div></section>`;
    document.getElementById('logout').addEventListener('click', async () => { await signOut(); location.hash = '#/'; });
    return;
  }
  app.innerHTML = `<section class="panel">
    <h1>Connexion à MoreCertifs</h1>
    <p class="hint">MoreCertifs sert à réviser des certifications et à suivre ta progression. Ton mot de passe sert uniquement à ce compte.</p>
    <form id="auth">
      <label>E-mail <input type="email" name="email" required autocomplete="email" /></label>
      <label>Mot de passe <input type="password" name="password" minlength="6" required autocomplete="current-password" /></label>
      <div class="actions">
        <button class="btn primary" type="submit" name="mode" value="in">Se connecter</button>
        <button class="btn" type="submit" name="mode" value="up">Créer un compte</button>
        <button class="link" type="button" id="forgot">Mot de passe oublié ?</button>
      </div>
      <p class="hint" id="auth-msg" role="status"></p>
    </form></section>`;
  const form = document.getElementById('auth');
  const msg = document.getElementById('auth-msg');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const mode = e.submitter?.value || 'in';
    const { email, password } = Object.fromEntries(new FormData(form));
    msg.textContent = '…';
    try {
      if (mode === 'up') {
        const { needsConfirmation } = await signUp(email, password);
        msg.textContent = needsConfirmation ? 'Compte créé. Confirme ton adresse via le lien reçu par e-mail, puis connecte-toi.' : 'Compte créé, tu es connecté.';
        if (!needsConfirmation) location.hash = '#/me';
      } else {
        await signIn(email, password);
        location.hash = '#/me';
      }
    } catch (err) {
      msg.textContent = err.message === 'Invalid login credentials' ? 'E-mail ou mot de passe incorrect.' : `Erreur : ${err.message}`;
    }
  });
  document.getElementById('forgot').addEventListener('click', async () => {
    const email = form.email.value;
    if (!email) { msg.textContent = 'Saisis ton e-mail d\'abord.'; return; }
    try { await resetPassword(email); msg.textContent = 'E-mail de réinitialisation envoyé.'; } catch (err) { msg.textContent = `Erreur : ${err.message}`; }
  });
}

// ---------------- Router ----------------
const DEFAULT_TITLE = document.title;
function render() {
  const h = location.hash || '#/';
  const route = h.startsWith('#/c/') ? 'cert' : h.startsWith('#/me') ? 'me' : h.startsWith('#/login') ? 'login' : 'home';
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === route));
  document.querySelectorAll('[data-nav="login"]').forEach((a) => { a.lastChild.textContent = state.user ? (a.closest('.tabbar') ? 'Compte' : 'Mon compte') : (a.closest('.tabbar') ? 'Compte' : 'Connexion'); });
  document.title = route !== 'login' ? DEFAULT_TITLE : state.user ? 'Mon compte MoreCertifs' : 'Connexion à MoreCertifs';
  document.body.dataset.route = route;
  const scroll = window.scrollY;
  if (route === 'cert') renderCert(decodeURIComponent(h.slice(4)));
  else if (route === 'me') renderMe();
  else if (route === 'login') renderLogin();
  else renderHome();
  if (render.last === h) window.scrollTo(0, scroll); else window.scrollTo(0, 0);
  render.last = h;
}

// ---------------- Vidéo : LibreTube ----------------
const SUBS_HELP = `Dans LibreTube : <b>Paramètres → Lecteur → Langue des sous-titres par défaut</b>.
  Choisis une langue (ex. Français ou English) : les sous-titres s'activeront tout seuls à chaque lecture.
  Pendant la lecture, l'icône <b>CC</b> permet de les changer ou de les couper.
  Taille : <b>Paramètres → Lecteur → Taille des sous-titres</b>.`;
const SUBS_COLOR_HELP = `LibreTube reprend le style de sous-titres d'Android. Dans l'écran qui s'ouvre, active
  <b>Afficher les sous-titres</b>, puis choisis <b>Style : Blanc sur noir</b> ou <b>Jaune sur noir</b>
  (ou « Personnalisé » pour une couleur de fond opaque). Dans LibreTube, laisse
  <b>Paramètres → Lecteur → Style de légende du système</b> activé.`;

// Ordinateur : lecteur YouTube intégré, sous-titres activés d'office.
const YT_SUBS_HELP = `Sous-titres illisibles (blancs sur fond blanc) ? Dans le lecteur :
  <b>⚙ Paramètres → Sous-titres → Options</b>, puis <b>Couleur de l'arrière-plan : Noir</b>
  et <b>Opacité de l'arrière-plan : 100 %</b> (ou <b>Couleur de la police : Jaune</b>).
  YouTube garde ce réglage pour les vidéos suivantes. La touche <b>C</b> affiche ou masque les sous-titres.`;

function youtubeId(url) {
  try {
    const u = new URL(url);
    if (u.hostname === 'youtu.be') return u.pathname.slice(1);
    return u.searchParams.get('v') || u.pathname.split('/').pop();
  } catch { return null; }
}

function embedUrl(url) {
  const id = youtubeId(url);
  if (!id || !/^[\w-]{11}$/.test(id)) return null;
  const p = new URLSearchParams({ cc_load_policy: '1', cc_lang_pref: 'fr', hl: 'fr', rel: '0', playsinline: '1' });
  return `https://www.youtube.com/embed/${id}?${p}`;
}

function openPlayerSheet(url, title) {
  const src = embedUrl(url);
  if (!src) { openExternal(url); return; }
  closeSheet();
  const sheet = document.createElement('div');
  sheet.className = 'sheet-backdrop';
  sheet.innerHTML = `<div class="sheet sheet-player" role="dialog" aria-modal="true" aria-label="Vidéo">
    <div class="sheet-head"><h2>${esc(title)}</h2><button class="link" data-sheet-close aria-label="Fermer">✕</button></div>
    <div class="player"><iframe src="${esc(src)}" title="${esc(title)}" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
    <details class="subs-tip" open><summary>💬 Rendre les sous-titres lisibles</summary><p class="hint">${YT_SUBS_HELP}</p></details>
    <button class="link" data-sheet-ext="${esc(url)}">Ouvrir sur YouTube</button>
  </div>`;
  document.body.appendChild(sheet);
  sheet.addEventListener('click', (e) => {
    if (e.target === sheet || e.target.closest('[data-sheet-close]')) { closeSheet(); return; }
    const ext = e.target.closest('[data-sheet-ext]');
    if (ext) { e.preventDefault(); openExternal(ext.dataset.sheetExt); }
  });
}

async function openVideoSheet(url, title) {
  const mode = await libreTubeMode();
  if (mode === 'desktop') { openPlayerSheet(url, title); return; }
  closeSheet();
  const sheet = document.createElement('div');
  sheet.className = 'sheet-backdrop';
  sheet.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Vidéo">
    <div class="sheet-grip"></div>
    <h2>${esc(title)}</h2>
    ${mode === 'missing' ? `
      <p class="hint">LibreTube n'est pas installé sur ce téléphone. Installe-le (ou ta version de <a href="#" data-sheet-ext="${LIBRETUBE_FORK}">ton fork</a>), puis reviens ici.</p>
      <button class="btn primary block" data-sheet-ext="${LIBRETUBE_RELEASES}">⬇ Installer LibreTube</button>
      <button class="btn block" data-sheet-ext="${esc(url)}">Ouvrir sur YouTube en attendant</button>`
    : `
      <button class="btn primary block" data-lt="play">▶ Lire dans LibreTube</button>
      ${mode === 'app' ? `
        <button class="btn block" data-lt="download">⬇ Télécharger la vidéo <small>(qualité, audio et sous-titres au choix)</small></button>
        <button class="btn block" data-lt="subs">💬 Configurer et activer les sous-titres</button>
        <p class="hint sheet-help" hidden>${SUBS_HELP}</p>
        <button class="btn block" data-lt="color">🎨 Couleur des sous-titres <small>(texte et fond, pour les vidéos à fond blanc)</small></button>
        <p class="hint sheet-color-help" hidden>${SUBS_COLOR_HELP}</p>`
      : `<button class="btn block" data-sheet-player>▶ Lire ici, dans le navigateur</button>
        <p class="hint">Le téléchargement et les sous-titres se règlent depuis l'appli Android MoreCertifs.</p>`}
      <button class="link" data-sheet-ext="${esc(url)}">Ouvrir plutôt sur YouTube</button>`}
    <p class="hint" data-sheet-msg role="status"></p>
  </div>`;
  document.body.appendChild(sheet);
  const msg = sheet.querySelector('[data-sheet-msg]');
  sheet.addEventListener('click', async (e) => {
    if (e.target === sheet) { closeSheet(); return; }
    const ext = e.target.closest('[data-sheet-ext]');
    if (ext) { e.preventDefault(); openExternal(ext.dataset.sheetExt); return; }
    if (e.target.closest('[data-sheet-player]')) { openPlayerSheet(url, title); return; }
    const b = e.target.closest('[data-lt]');
    if (!b) return;
    try {
      if (b.dataset.lt === 'play') { await libreTubePlay(url); closeSheet(); }
      if (b.dataset.lt === 'download') { await libreTubeDownload(url); msg.textContent = 'Choisis la qualité et la langue des sous-titres dans LibreTube.'; }
      if (b.dataset.lt === 'subs') {
        sheet.querySelector('.sheet-help').hidden = false;
        await libreTubeSettings();
      }
      if (b.dataset.lt === 'color') {
        sheet.querySelector('.sheet-color-help').hidden = false;
        await captionStyleSettings();
      }
    } catch (err) {
      msg.textContent = err?.code === 'NOT_INSTALLED' ? "LibreTube n'est pas installé." : `Erreur : ${err?.message || err}`;
    }
  });
}
function closeSheet() { document.querySelector('.sheet-backdrop')?.remove(); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });
window.addEventListener('hashchange', closeSheet);

// global delegated handlers
app.addEventListener('click', (e) => {
  const fav = e.target.closest('[data-fav]');
  if (fav) { e.preventDefault(); e.stopPropagation(); toggleFavorite(fav.dataset.fav); return; }
  const vid = e.target.closest('[data-video]');
  if (vid) {
    e.preventDefault();
    const c = state.byId.get(decodeURIComponent((location.hash || '').slice(4)));
    openVideoSheet(vid.dataset.video, `${c ? c.code || c.title : 'Vidéo'}${vid.dataset.part ? ` · partie ${vid.dataset.part}` : ''}`);
    return;
  }
  const ext = e.target.closest('[data-ext]');
  if (ext) { e.preventDefault(); openExternal(ext.dataset.ext); }
});

// theme
const savedTheme = localStorage.getItem('mc.theme');
if (savedTheme) document.documentElement.dataset.theme = savedTheme;
document.getElementById('theme-toggle').addEventListener('click', () => {
  const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('mc.theme', next);
});

window.addEventListener('hashchange', render);
onChange(render);

(async () => {
  setupNative();
  try {
    await loadCatalog();
  } catch (e) {
    app.innerHTML = `<p class="empty">Impossible de charger le catalogue : ${esc(e.message)}</p>`;
    return;
  }
  render();
  await initAuth();
  render();
})();
