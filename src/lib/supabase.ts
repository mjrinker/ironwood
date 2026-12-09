import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** null when the build has no Supabase config: the app then runs fully local. */
export const supabase: SupabaseClient | null =
  __SUPABASE_URL__ && __SUPABASE_KEY__
    ? createClient(__SUPABASE_URL__, __SUPABASE_KEY__, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          // Google sign-in redirects back with ?code=…, which is exchanged for a session
          // using the PKCE verifier this tab stored before it left.
          flowType: 'pkce',
          detectSessionInUrl: true,
          storageKey: 'ironwood-auth',
        },
      })
    : null;
