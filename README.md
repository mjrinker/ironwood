# Ironwood

A workout tracker that installs as a PWA. It logs workouts the way Hevy does, without the social features. Data stays on the device in IndexedDB.

## What's in it

- **Logging:** start an empty workout or a routine. Sets have warm-up, drop and failure types. The PREVIOUS column shows your last session (tap it to copy). Routine targets show as placeholders. Swipe a set left to delete it. Supersets, a rest timer per exercise (with ±15s and a beep), a live PR trophy and a minimized-workout bar.
- **Routines:** create, edit, duplicate, file into folders, or save one from a logged workout. When you finish, you can choose to update the routine.
- **Exercises:** about 230 built-in, plus custom exercises. 8 exercise types: weight & reps, bodyweight, weighted or assisted bodyweight, duration, distance and combinations. Each has charts, personal records, set records (best weight per rep count) and history.
- **Profile:** weekly duration, volume and reps chart, week streak, statistics (sets per muscle group, most-trained exercises), calendar, and body measurements with trend charts.
- **Data:** import Hevy's workout CSV export. Export your workouts in the same CSV format. Full JSON backup and restore.
- **Apple Health:** through an iOS Shortcut you build once. See Settings → Apple Health in the app for step-by-step instructions.

## Develop

```bash
npm install
npm run dev
```

## Deploy

Vercel, with three environment variables on the project:

| Variable | Used by |
|---|---|
| `SUPABASE_URL` | app and API |
| `SUPABASE_PUBLISHABLE_KEY` | app (safe in the browser) |
| `SUPABASE_SECRET_KEY` | API functions only, never sent to the browser |

Without them the app still works, storing everything on the device. The database schema lives in `supabase/migrations`; see `supabase/README.md`.

Sign-in is Google only. In Supabase, enable the Google provider (Authentication → Sign In / Providers) with a Google OAuth web client whose redirect URI is `https://<project-ref>.supabase.co/auth/v1/callback`. Under Authentication → URL Configuration, set the Site URL to the app's address and add `https://<your-domain>/**` (and `http://localhost:5173/**` for development) to the Redirect URLs.

On iPhone, open the site in Safari, then Share → **Add to Home Screen**. Health sync and keeping the screen awake need the installed version.

## Public API

A GraphQL API at `/api/graphql`. Opening that URL in a browser shows GraphiQL for exploring the schema and trying queries; `/api/graphql?sdl` returns the schema as text. Create a key in the app under Settings → Account → API Keys and send it in an `api-key` header:

```bash
curl https://<your-domain>/api/graphql \
  -H "api-key: iw_…" -H "content-type: application/json" \
  -d '{"query": "{ workouts(pageSize: 5) { items { title startTime volumeKg exercises { exercise { title } sets { weightKg reps } } } } }"}'
```

Queries cover workouts (plus `workoutCount` and `workoutEvents(since:)` for syncing), routines, routine folders, exercises and body measurements; mutations create, update and delete each. A key can only reach its owner's data plus the shared exercise library. Limits: 120 requests a minute per key, 100 items per page, queries up to 8 levels deep and 1,000 fields.

The function is in `api/` (plain JavaScript, type-checked by `tsc`). All data access goes through `api_*` SQL functions that take the user id explicitly; `npm run test:db` runs the real handler against every migration in an in-memory Postgres.

## Stack

Vite, React 19, TypeScript, Dexie (IndexedDB), Zustand, vite-plugin-pwa. The charts are hand-written SVG.
