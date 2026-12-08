import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_ANON_KEY, REPO, BRANCH, supabaseConfigured } from './config.js';

export const supabase = supabaseConfigured()
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } })
  : null;

const LS = {
  progress: 'mc.progress',
  favorites: 'mc.favorites',
  notes: 'mc.notes',
  catalog: 'mc.catalog',
};

const readLS = (k, fallback) => {
  try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch { return fallback; }
};
const writeLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* quota */ } };

const listeners = new Set();
export const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const emit = () => listeners.forEach((fn) => fn());

export const state = {
  certs: [],            // [{...cert, resources: [...]}]
  byId: new Map(),
  resourceToCert: new Map(),
  user: null,
  progress: new Set(readLS(LS.progress, [])),
  favorites: new Set(readLS(LS.favorites, [])),
  notes: readLS(LS.notes, {}), // certId -> {content, exam_date}
  source: 'local',
};

export const fileUrls = (path) => {
  const q = path.split('/').map(encodeURIComponent).join('/');
  return {
    view: `https://github.com/${REPO}/blob/${BRANCH}/${q}`,
    download: `https://raw.githubusercontent.com/${REPO}/${BRANCH}/${q}`,
  };
};

function indexCatalog(certs) {
  state.certs = certs;
  state.byId = new Map(certs.map((c) => [c.id, c]));
  state.resourceToCert = new Map();
  for (const c of certs) for (const r of c.resources) state.resourceToCert.set(r.id, c.id);
}

async function fetchAll(table, columns, order) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from(table).select(columns).range(from, from + 999);
    for (const o of order) q = q.order(o);
    const { data, error } = await q;
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) break;
  }
  return rows;
}

async function loadFromSupabase() {
  const [certs, resources] = await Promise.all([
    fetchAll('mc_certifications', '*', ['sort_order']),
    fetchAll('mc_resources', '*', ['certification_id', 'position']),
  ]);
  if (!certs.length) throw new Error('catalogue vide');
  const byCert = new Map(certs.map((c) => [c.id, { ...c, resources: [] }]));
  for (const r of resources) byCert.get(r.certification_id)?.resources.push(r);
  return [...byCert.values()];
}

export async function loadCatalog() {
  const cached = readLS(LS.catalog, null);
  if (cached?.length) indexCatalog(cached);
  if (supabase) {
    try {
      const certs = await withTimeout(loadFromSupabase(), 8000);
      indexCatalog(certs);
      state.source = 'supabase';
      writeLS(LS.catalog, certs);
      return;
    } catch (e) {
      console.warn('[MoreCertifs] Supabase indisponible, catalogue embarqué utilisé', e);
    }
  }
  if (!cached?.length) {
    const res = await fetch('./catalog.json');
    const json = await res.json();
    indexCatalog(json.certifications);
  }
}

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

// ---------- Auth ----------
export async function initAuth() {
  if (!supabase) return;
  const { data } = await supabase.auth.getSession();
  await setUser(data.session?.user ?? null);
  supabase.auth.onAuthStateChange((_event, session) => {
    const u = session?.user ?? null;
    if ((u?.id ?? null) !== (state.user?.id ?? null)) setUser(u);
  });
}

async function setUser(user) {
  state.user = user;
  if (user) await syncUserData();
  emit();
}

export async function signIn(email, password) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw error;
}
export async function signUp(email, password) {
  const { data, error } = await supabase.auth.signUp({ email, password });
  if (error) throw error;
  return { needsConfirmation: !data.session };
}
export async function resetPassword(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
  if (error) throw error;
}
export async function signOut() {
  await supabase.auth.signOut();
  state.user = null;
  emit();
}

// Pull the user's data, after pushing anything done while signed out.
async function syncUserData() {
  const uid = state.user.id;
  const localProgress = [...state.progress].filter((id) => state.resourceToCert.has(id));
  const localFavs = [...state.favorites].filter((id) => state.byId.has(id));
  try {
    if (localProgress.length) {
      await supabase.from('mc_progress').upsert(localProgress.map((resource_id) => ({ user_id: uid, resource_id })), { ignoreDuplicates: true });
    }
    if (localFavs.length) {
      await supabase.from('mc_favorites').upsert(localFavs.map((certification_id) => ({ user_id: uid, certification_id })), { ignoreDuplicates: true });
    }
    const localNotes = Object.entries(state.notes);
    if (localNotes.length) {
      const { data: remote } = await supabase.from('mc_notes').select('certification_id');
      const have = new Set((remote || []).map((n) => n.certification_id));
      const missing = localNotes.filter(([id]) => !have.has(id) && state.byId.has(id));
      if (missing.length) {
        await supabase.from('mc_notes').insert(missing.map(([certification_id, n]) => ({ user_id: uid, certification_id, content: n.content || '', exam_date: n.exam_date || null })));
      }
    }
    const [p, f, n] = await Promise.all([
      fetchAll('mc_progress', 'resource_id', ['resource_id']),
      supabase.from('mc_favorites').select('certification_id'),
      supabase.from('mc_notes').select('certification_id, content, exam_date'),
    ]);
    state.progress = new Set(p.map((r) => r.resource_id));
    state.favorites = new Set((f.data || []).map((r) => r.certification_id));
    state.notes = Object.fromEntries((n.data || []).map((r) => [r.certification_id, { content: r.content, exam_date: r.exam_date }]));
    persistLocal();
  } catch (e) {
    console.warn('[MoreCertifs] synchronisation impossible', e);
  }
}

function persistLocal() {
  writeLS(LS.progress, [...state.progress]);
  writeLS(LS.favorites, [...state.favorites]);
  writeLS(LS.notes, state.notes);
}

// ---------- Mutations (optimistic, then Supabase) ----------
export async function toggleDone(resourceId) {
  const done = !state.progress.has(resourceId);
  done ? state.progress.add(resourceId) : state.progress.delete(resourceId);
  persistLocal(); emit();
  if (state.user) {
    const q = done
      ? supabase.from('mc_progress').upsert({ user_id: state.user.id, resource_id: resourceId }, { ignoreDuplicates: true })
      : supabase.from('mc_progress').delete().eq('user_id', state.user.id).eq('resource_id', resourceId);
    const { error } = await q;
    if (error) console.warn(error);
  }
}

export async function setManyDone(resourceIds, done) {
  for (const id of resourceIds) done ? state.progress.add(id) : state.progress.delete(id);
  persistLocal(); emit();
  if (state.user && resourceIds.length) {
    const q = done
      ? supabase.from('mc_progress').upsert(resourceIds.map((resource_id) => ({ user_id: state.user.id, resource_id })), { ignoreDuplicates: true })
      : supabase.from('mc_progress').delete().eq('user_id', state.user.id).in('resource_id', resourceIds);
    const { error } = await q;
    if (error) console.warn(error);
  }
}

export async function toggleFavorite(certId) {
  const fav = !state.favorites.has(certId);
  fav ? state.favorites.add(certId) : state.favorites.delete(certId);
  persistLocal(); emit();
  if (state.user) {
    const q = fav
      ? supabase.from('mc_favorites').upsert({ user_id: state.user.id, certification_id: certId }, { ignoreDuplicates: true })
      : supabase.from('mc_favorites').delete().eq('user_id', state.user.id).eq('certification_id', certId);
    const { error } = await q;
    if (error) console.warn(error);
  }
}

export async function saveNote(certId, { content, exam_date }) {
  state.notes[certId] = { content, exam_date: exam_date || null };
  persistLocal();
  if (state.user) {
    const { error } = await supabase.from('mc_notes').upsert({
      user_id: state.user.id, certification_id: certId, content, exam_date: exam_date || null, updated_at: new Date().toISOString(),
    });
    if (error) throw error;
  }
}

// ---------- Derived ----------
export const trackable = (cert) => {
  const pdfs = cert.resources.filter((r) => r.file_type === 'pdf' && !r.is_complete_deck);
  return pdfs.length ? pdfs : cert.resources.filter((r) => r.section !== 'Documentation');
};

export function certProgress(cert) {
  const items = trackable(cert);
  const done = items.filter((r) => state.progress.has(r.id)).length;
  return { done, total: items.length, pct: items.length ? Math.round((done / items.length) * 100) : 0 };
}
