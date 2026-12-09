// @ts-check
// Server-side Supabase client with the secret key. Never import this from the app:
// the key bypasses row-level security, so it lives only in Vercel functions.
import { createClient } from '@supabase/supabase-js';

/** @type {import('@supabase/supabase-js').SupabaseClient | null} */
let client = null;

export function admin() {
  if (client) return client;
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL and SUPABASE_SECRET_KEY must be set');
  client = createClient(new URL(url.trim()).origin, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  return client;
}

/** Calls a database function; throws Postgres errors with their code. @type {import('./graphql.js').Rpc} */
export async function rpc(fn, args) {
  const { data, error } = await admin().rpc(fn, args);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data;
}
