// Workout search, done on the device so it works offline.
// Same rule as the API's WorkoutFilter.search: a case-insensitive match anywhere in the
// title, the workout's notes, or any exercise's notes.

import type { Workout } from '../types';

/** Where a workout matched. `exerciseId` is set for an exercise's notes. */
export interface Hit {
  field: 'title' | 'notes' | 'exercise';
  exerciseId?: string;
  /** The text around the match, split so the match itself is `parts[1]`. */
  parts: [string, string, string];
}

export interface SearchResult {
  w: Workout;
  hits: Hit[];
}

const CONTEXT = 48;

/** The match in `text` with some text either side, or null. */
export function snippet(text: string, q: string, context = CONTEXT): Hit['parts'] | null {
  const lower = text.toLowerCase();
  const i = lower.indexOf(q.toLowerCase());
  if (i < 0) return null;
  // Lower-casing can change the length of a few characters; then just show the start.
  if (lower.length !== text.length) return [text.slice(0, context * 2), '', ''];
  let a = Math.max(0, i - context);
  let b = Math.min(text.length, i + q.length + context);
  // Start and end on a word boundary where there is one nearby.
  if (a > 0) {
    const sp = text.indexOf(' ', a);
    if (sp >= 0 && sp < i) a = sp + 1;
  }
  if (b < text.length) {
    const sp = text.lastIndexOf(' ', b);
    if (sp > i + q.length) b = sp;
  }
  const flat = (s: string) => s.replace(/\s+/g, ' ');
  return [(a > 0 ? '…' : '') + flat(text.slice(a, i)), flat(text.slice(i, i + q.length)), flat(text.slice(i + q.length, b)) + (b < text.length ? '…' : '')];
}

/** Workouts that match `query`, in the order given. A blank query matches nothing. */
export function searchWorkouts(workouts: Workout[], query: string): SearchResult[] {
  const q = query.trim();
  if (!q) return [];
  const out: SearchResult[] = [];
  for (const w of workouts) {
    const hits: Hit[] = [];
    const t = snippet(w.name, q, 200);
    if (t) hits.push({ field: 'title', parts: t });
    const n = snippet(w.notes ?? '', q);
    if (n) hits.push({ field: 'notes', parts: n });
    for (const e of w.exercises) {
      const s = snippet(e.notes ?? '', q);
      if (s) hits.push({ field: 'exercise', exerciseId: e.exerciseId, parts: s });
    }
    if (hits.length) out.push({ w, hits });
  }
  return out;
}
