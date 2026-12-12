// Syncing workout time to a North duration habit. The planning is in northPlan.ts; this file
// keeps the connection (on this device only) and talks to North through /api/north.
import { liveQuery } from 'dexie';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { db } from '../db';
import { planNorth, type SentMap } from './northPlan';

export interface NorthHabit {
  id: string;
  title: string;
  type: string;
  unit?: string | null;
  standard?: number | null;
  target?: number | null;
  status?: string | null;
}

interface NorthState {
  key: string;
  habitId: string;
  habitTitle: string;
  /** Workouts that start before this (ms) are never sent. */
  since: number;
  resetTime: string;
  sent: SentMap;
  lastSync: number;
  lastError: string;
  syncing: boolean;
  set: (p: Partial<NorthState>) => void;
}

export const useNorth = create<NorthState>()(
  persist(
    (set) => ({
      key: '',
      habitId: '',
      habitTitle: '',
      since: 0,
      resetTime: '',
      sent: {},
      lastSync: 0,
      lastError: '',
      syncing: false,
      set: (p) => set(p),
    }),
    { name: 'ironwood-north', partialize: ({ syncing: _s, set: _set, ...rest }) => rest },
  ),
);

export class NorthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function call<T>(key: string, op: 'habits' | 'entry' | 'set' | 'clear', vars?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api/north', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-north-key': key },
      body: JSON.stringify({ op, vars }),
    });
  } catch {
    throw new NorthError("You're offline", 0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new NorthError(body?.error ?? `Something went wrong (${res.status})`, res.status);
  return body as T;
}

/** The person's duration habits (active ones first) and their day-rollover time. */
export async function northHabits(key: string) {
  const r = await call<{ habits: NorthHabit[]; settings: { resetTime?: string | null } | null }>(key, 'habits');
  const habits = r.habits.filter((h) => h.type === 'duration').sort((a, b) => Number(isArchived(a)) - Number(isArchived(b)) || a.title.localeCompare(b.title));
  return { habits, resetTime: r.settings?.resetTime ?? '' };
}
export const isArchived = (h: NorthHabit) => !!h.status && h.status !== 'active';

/** Change the habit's entry for one day by `delta` seconds (never below zero). */
async function adjust(key: string, habitId: string, date: string, delta: number) {
  const { entry } = await call<{ entry: { value: number } | null }>(key, 'entry', { habitId, date });
  const value = Math.max(0, Math.round((entry?.value ?? 0) + delta));
  if (value === (entry?.value ?? 0)) return;
  if (value === 0) await call(key, 'clear', { habitId, date });
  else await call(key, 'set', { habitId, date, value });
}

let running: Promise<void> | null = null;
let again = false;

/** Send what changed since last time. Safe to call often: runs one at a time. */
export function syncNorth(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await syncOnce();
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
}

async function syncOnce() {
  const s = useNorth.getState();
  if (!s.key || !s.habitId || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
  const habitId = s.habitId;
  const workouts = await db.workouts.where('start').aboveOrEqual(s.since).toArray();
  const plan = planNorth(workouts, s.sent, s.since, s.resetTime);
  if (!plan.deltas.size) return;
  useNorth.setState({ syncing: true });
  const done = new Set<string>();
  let error = '';
  for (const [date, delta] of [...plan.deltas].sort()) {
    try {
      await adjust(s.key, habitId, date, delta);
      done.add(date);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      if (e instanceof NorthError && (e.status === 401 || e.status === 0)) break;
    }
  }
  // Disconnected or switched habits meanwhile: drop this round's bookkeeping.
  if (useNorth.getState().habitId !== habitId) return useNorth.setState({ syncing: false });
  useNorth.setState({ sent: plan.next(done), syncing: false, lastError: error, ...(done.size ? { lastSync: Date.now() } : {}) });
}

let timer: ReturnType<typeof setTimeout> | undefined;
function soon(ms = 2000) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNorth(), ms);
}

/** Call once at startup: syncs when workouts change (here or from another device), on coming back online and on reopening. */
export function initNorth() {
  // Watches the workouts that count (full rows: a key-only query misses edits).
  let watch: { unsubscribe(): void } | undefined;
  let watching = -1;
  const rewatch = () => {
    const { key, habitId, since } = useNorth.getState();
    const want = key && habitId ? since : -1;
    if (want === watching) return;
    watch?.unsubscribe();
    watch = undefined;
    watching = want;
    if (want < 0) return;
    watch = liveQuery(() => db.workouts.where('start').aboveOrEqual(want).toArray()).subscribe(() => soon());
  };
  rewatch();
  useNorth.subscribe((s, prev) => {
    if (s.habitId !== prev.habitId || s.key !== prev.key || s.since !== prev.since) {
      rewatch();
      soon(300);
    }
  });
  window.addEventListener('online', () => soon(500));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') soon(500);
  });
}
