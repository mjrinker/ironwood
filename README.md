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

Any static host works. Run `npm run build` and serve `dist/`. `vercel.json` and `public/_redirects` (Netlify) send deep links to `index.html`.

On iPhone, open the site in Safari, then Share → **Add to Home Screen**. Health sync and keeping the screen awake need the installed version.

## Stack

Vite, React 19, TypeScript, Dexie (IndexedDB), Zustand, vite-plugin-pwa. The charts are hand-written SVG.
