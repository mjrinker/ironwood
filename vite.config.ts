import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

export default defineConfig(({ mode }) => {
  // Only these two values reach the browser. Never switch this to an env prefix:
  // SUPABASE_SECRET_KEY lives in the same environment and must stay server-side.
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  // Keep only the origin: a URL copied with /rest/v1/ on the end would send sign-in to
  // the REST API instead of Auth ("No API key found in request").
  const rawUrl = (env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  const supabaseUrl = rawUrl ? new URL(rawUrl).origin : '';
  const supabaseKey =
    env.SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

  return {
    define: {
      __APP_VERSION__: JSON.stringify(pkg.version),
      __SUPABASE_URL__: JSON.stringify(supabaseUrl),
      __SUPABASE_KEY__: JSON.stringify(supabaseKey),
    },
    plugins: [
      react(),
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['apple-touch-icon.png', 'favicon.png'],
        manifest: {
          name: 'Ironwood',
          short_name: 'Ironwood',
          description: 'Workout tracker',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          orientation: 'portrait',
          background_color: '#1c1611',
          theme_color: '#17120e',
          icons: [
            { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//],
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          // Exercise drawings (~4 MB) are cached as they are seen, not at install.
          globIgnores: ['exercises/**'],
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/exercises/'),
              handler: 'CacheFirst',
              options: { cacheName: 'exercise-drawings', expiration: { maxEntries: 600 } },
            },
          ],
        },
      }),
    ],
  };
});
