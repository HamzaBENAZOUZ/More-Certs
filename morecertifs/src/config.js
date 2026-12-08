// Supabase connection. The publishable (anon) key is meant to ship in client
// apps: every table is protected by row level security.
// Override at build time with VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || 'https://dywhikydfvpnxytawoty.supabase.co';
export const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_7ndfC8AsN4nVVEnWiKv5rQ_cis5sS8I';

export const REPO = 'HamzaBENAZOUZ/More-Certs';
export const BRANCH = 'main';

export const supabaseConfigured = () =>
  SUPABASE_URL.startsWith('https://') && !!SUPABASE_ANON_KEY;
