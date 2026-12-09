import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** null when the build has no Supabase config: the app then runs fully local. */
export const supabase: SupabaseClient | null =
  __SUPABASE_URL__ && __SUPABASE_KEY__
    ? createClient(__SUPABASE_URL__, __SUPABASE_KEY__, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          // We sign in with a typed code, not a link, so nothing to read from the URL.
          // (A link would open in Safari, not in the installed app.)
          detectSessionInUrl: false,
          storageKey: 'ironwood-auth',
        },
      })
    : null;
