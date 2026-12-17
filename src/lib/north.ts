// Syncing workout time to a North duration habit (planning: northPlan.ts; server: api/north.js).
//
// Signed in: the connection belongs to the account. Ironwood's server keeps the key and adds
// the time from the workouts in the cloud, one run at a time, so every device can trigger it
// without adding a workout twice. This device keeps only a copy of the status to show.
// Signed out: the connection is kept on this device, which does the adding itself.
import { liveQuery } from 'dexie';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { db } from '../db';
import { nextValue, planMetric, planNorth, unitOf, type MetricLink, type NorthMetric, type SentMap } from './northPlan';
import { supabase } from './supabase';
import { useSync } from './sync';

export interface NorthHabit {
  id: string;
  title: string;
  type: string;
  unit?: string | null;
  standard?: number | null;
  target?: number | null;
  status?: string | null;
}

/** The account's connection, as the server reports it. */
export interface NorthStatus {
  habitId: string;
  habitTitle: string;
  since: number;
  resetTime: string;
  timeZone: string;
  lastSync: number | null;
  lastError: string;
  syncing: boolean;
  /** Water and macros, each to a quantity habit. */
  metrics?: Partial<Record<NorthMetric, Omit<MetricLink, 'sent'>>>;
}

interface NorthState {
  // ---- this device's own connection (signed out)
  key: string;
  habitId: string;
  habitTitle: string;
  /** Workouts that start before this (ms) are never sent. */
  since: number;
  resetTime: string;
  sent: SentMap;
  /** Water and macros, each to a quantity habit (this device's connection). */
  metrics: Partial<Record<NorthMetric, MetricLink>>;
  lastSync: number;
  lastError: string;
  // ---- the account's connection (signed in): the last status seen, and for whom
  account: { userId: string; status: NorthStatus | null } | null;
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
      metrics: {},
      lastSync: 0,
      lastError: '',
      account: null,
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

/** The signed-in person's id, or null (also when the build has no cloud). */
export const accountId = () => useSync.getState().session?.user.id ?? null;

/** What to show: the account's connection when signed in, else this device's. */
export function useNorthView() {
  const n = useNorth();
  const uid = useSync((s) => s.session?.user.id ?? null);
  if (uid) {
    const st = n.account?.userId === uid ? n.account.status : null;
    return {
      mode: 'account' as const,
      known: n.account?.userId === uid,
      connected: !!st,
      habitTitle: st?.habitTitle ?? '',
      since: st?.since ?? 0,
      lastSync: st?.lastSync ?? 0,
      lastError: st?.lastError ?? '',
      syncing: n.syncing || !!st?.syncing,
      metrics: (st?.metrics ?? {}) as Partial<Record<NorthMetric, Omit<MetricLink, 'sent'>>>,
    };
  }
  return {
    mode: 'device' as const,
    known: true,
    connected: !!(n.key && n.habitId),
    habitTitle: n.habitTitle,
    since: n.since,
    lastSync: n.lastSync,
    lastError: n.lastError,
    syncing: n.syncing,
    metrics: (n.metrics ?? {}) as Partial<Record<NorthMetric, Omit<MetricLink, 'sent'>>>,
  };
}

async function post<T>(headers: Record<string, string>, op: string, vars?: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch('/api/north', { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify({ op, vars }) });
  } catch {
    throw new NorthError("You're offline", 0);
  }
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new NorthError(body?.error ?? `Something went wrong (${res.status})`, res.status);
  return body as T;
}

/** A call with this device's own North key. */
const withKey = <T>(key: string, op: 'habits' | 'entry' | 'set' | 'clear', vars?: object) => post<T>({ 'x-north-key': key }, op, vars);

/** A call about the account's connection. */
async function withAccount<T>(op: 'status' | 'habits' | 'connect' | 'disconnect' | 'sync' | 'metric', vars?: object): Promise<T> {
  const token = supabase ? (await supabase.auth.getSession()).data.session?.access_token : null;
  if (!token) throw new NorthError('Sign in first', 401);
  return post<T>({ authorization: `Bearer ${token}` }, op, vars);
}

const setStatus = (userId: string, status: NorthStatus | null) => useNorth.setState({ account: { userId, status } });

/** Ask the server for the account's connection (signed in only). */
export async function refreshAccount() {
  const uid = accountId();
  if (!uid) return;
  const r = await withAccount<{ status: NorthStatus | null }>('status');
  if (accountId() === uid) setStatus(uid, r.status);
}

/** Duration habits (or quantity ones, for water and macros), active first, and the day-rollover time: with a new key, or the account's saved one. */
export async function northHabits(key?: string, type: 'duration' | 'quantity' = 'duration') {
  const r = key
    ? await withKey<{ habits: NorthHabit[]; settings: { resetTime?: string | null } | null }>(key, 'habits', { type }).then((x) => ({ habits: x.habits, resetTime: x.settings?.resetTime ?? '' }))
    : await withAccount<{ habits: NorthHabit[]; resetTime: string }>('habits', { type });
  const habits = r.habits.filter((h) => h.type === type).sort((a, b) => Number(isArchived(a)) - Number(isArchived(b)) || a.title.localeCompare(b.title));
  return { habits, resetTime: r.resetTime ?? '' };
}
export const isArchived = (h: NorthHabit) => !!h.status && h.status !== 'active';

const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

/** Choose the habit to fill. `key` only when it's new (signed in, the saved one is kept otherwise). */
export async function connectNorth(habit: NorthHabit, since: number, resetTime: string, key?: string) {
  const uid = accountId();
  if (uid) {
    const r = await withAccount<{ status: NorthStatus }>('connect', { key, habitId: habit.id, since, timeZone: timeZone() });
    setStatus(uid, r.status);
  } else {
    const n = useNorth.getState();
    // The same habit again keeps what was sent; another one starts fresh.
    if (habit.id === n.habitId) n.set({ key: key || n.key, habitTitle: habit.title, resetTime, since: Math.min(n.since, since), lastError: '' });
    else n.set({ key: key || n.key, habitId: habit.id, habitTitle: habit.title, resetTime, since, sent: {}, lastError: '', lastSync: 0 });
  }
  void syncNorth();
}

/**
 * Choose the quantity habit a metric fills (null stops it). The same habit and unit again keeps
 * what was sent; another habit or unit starts fresh from `since`.
 */
export async function connectMetric(metric: NorthMetric, habit: NorthHabit | null, unit: string, since: number) {
  const uid = accountId();
  if (uid) {
    const r = await withAccount<{ status: NorthStatus }>('metric', habit ? { metric, habitId: habit.id, unit, since } : { metric, habitId: null });
    setStatus(uid, r.status);
  } else {
    const n = useNorth.getState();
    const metrics = { ...n.metrics };
    const had = metrics[metric];
    if (!habit) delete metrics[metric];
    else if (had && had.habitId === habit.id && had.unit === unit) metrics[metric] = { ...had, habitTitle: habit.title, since: Math.min(had.since, since) };
    else metrics[metric] = { habitId: habit.id, habitTitle: habit.title, unit, since, sent: {} };
    n.set({ metrics, lastError: '' });
  }
  void syncNorth();
}

export async function disconnectNorth() {
  const uid = accountId();
  if (uid) {
    await withAccount('disconnect');
    setStatus(uid, null);
  } else {
    useNorth.getState().set({ key: '', habitId: '', habitTitle: '', sent: {}, metrics: {}, since: 0, lastError: '', lastSync: 0 });
  }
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
        if (accountId()) await syncAccount();
        else await syncDevice();
      } while (again);
    } finally {
      running = null;
    }
  })();
  return running;
}

/** Signed in: hand over this device's own connection if it had one, then let the server add the time. */
async function syncAccount() {
  const uid = accountId();
  if (!uid || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
  const n = useNorth.getState();
  useNorth.setState({ syncing: true });
  try {
    if (n.key && n.habitId) {
      const r = await withAccount<{ status: NorthStatus }>('connect', {
        key: n.key,
        habitId: n.habitId,
        since: n.since,
        timeZone: timeZone(),
        sent: n.sent,
        merge: true,
      });
      setStatus(uid, r.status);
      for (const [metric, link] of Object.entries(n.metrics ?? {})) {
        if (!link) continue;
        const m = await withAccount<{ status: NorthStatus }>('metric', { metric, habitId: link.habitId, unit: link.unit, since: link.since, sent: link.sent, merge: true });
        setStatus(uid, m.status);
      }
      useNorth.setState({ key: '', habitId: '', habitTitle: '', sent: {}, metrics: {}, since: 0, lastSync: 0, lastError: '' });
    }
    // Several calls when there's a lot to send (each call writes a limited number of days).
    for (let i = 0; i < 8; i++) {
      const r = await withAccount<{ connected: boolean; busy?: boolean; more?: boolean; status?: NorthStatus | null }>('sync');
      if (accountId() !== uid) return;
      setStatus(uid, r.connected ? (r.status ?? null) : null);
      if (!r.more) break;
    }
  } catch (e) {
    // Leave the last status; the next sync tries again.
    if (e instanceof NorthError && e.status !== 0) console.warn('North:', e.message);
  } finally {
    useNorth.setState({ syncing: false });
  }
}

/** Change a habit's entry for one day by `delta` (never below zero), rounded to `decimals`. */
async function adjust(key: string, habitId: string, date: string, delta: number, decimals = 0) {
  const { entry } = await withKey<{ entry: { value: number } | null }>(key, 'entry', { habitId, date });
  const value = nextValue(entry?.value ?? 0, delta, decimals);
  if (value === (entry?.value ?? 0)) return;
  if (value === 0) await withKey(key, 'clear', { habitId, date });
  else await withKey(key, 'set', { habitId, date, value });
}

/** The earliest start among the workout link and the metric links. */
const earliest = (s: Pick<NorthState, 'since' | 'metrics'>) => Math.min(s.since, ...Object.values(s.metrics ?? {}).map((m) => m!.since));

/** Signed out: this device adds the time (and water, macros) itself. */
async function syncDevice() {
  const s = useNorth.getState();
  if (!s.key || !s.habitId || (typeof navigator !== 'undefined' && !navigator.onLine)) return;
  const habitId = s.habitId;
  const workouts = await db.workouts.where('start').aboveOrEqual(earliest(s)).toArray();
  const plan = planNorth(workouts, s.sent, s.since, s.resetTime);
  const writes: { link: string; habitId: string; date: string; delta: number; decimals: number }[] = [];
  for (const [date, delta] of plan.deltas) writes.push({ link: '', habitId, date, delta, decimals: 0 });
  const plans: [NorthMetric, MetricLink, ReturnType<typeof planMetric>][] = [];
  for (const [metric, link] of Object.entries(s.metrics ?? {}) as [NorthMetric, MetricLink][]) {
    const unit = unitOf(metric, link.unit);
    if (!unit) continue;
    const p = planMetric(workouts, metric, link, s.resetTime);
    plans.push([metric, link, p]);
    for (const [date, delta] of p.deltas) writes.push({ link: metric, habitId: link.habitId, date, delta, decimals: unit.decimals });
  }
  if (!writes.length) return;
  writes.sort((x, y) => x.date.localeCompare(y.date) || x.link.localeCompare(y.link));
  useNorth.setState({ syncing: true });
  const done = new Map<string, Set<string>>();
  let error = '';
  for (const w of writes) {
    try {
      await adjust(s.key, w.habitId, w.date, w.delta, w.decimals);
      if (!done.has(w.link)) done.set(w.link, new Set());
      done.get(w.link)!.add(w.date);
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      if (e instanceof NorthError && (e.status === 401 || e.status === 0)) break;
    }
  }
  // Disconnected, switched habits or signed in meanwhile: drop this round's bookkeeping.
  const now = useNorth.getState();
  if (now.habitId !== habitId) return useNorth.setState({ syncing: false });
  const metrics = { ...now.metrics };
  for (const [metric, link, p] of plans) {
    const cur = metrics[metric];
    // Only if the metric still fills the habit (in the unit) this round wrote to.
    if (cur && cur.habitId === link.habitId && cur.unit === link.unit) metrics[metric] = { ...cur, sent: p.next(done.get(metric) ?? new Set()) };
  }
  useNorth.setState({ sent: plan.next(done.get('') ?? new Set()), metrics, syncing: false, lastError: error, ...(done.size ? { lastSync: Date.now() } : {}) });
}

let timer: ReturnType<typeof setTimeout> | undefined;
function soon(ms = 2000) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNorth(), ms);
}

/** Call once at startup (after initSync). */
export function initNorth() {
  // Signed out: watch this device's workouts (full rows: a key-only query misses edits).
  let watch: { unsubscribe(): void } | undefined;
  let watching = -1;
  const rewatch = () => {
    const n = useNorth.getState();
    const want = n.key && n.habitId && !accountId() ? earliest(n) : -1;
    if (want === watching) return;
    watch?.unsubscribe();
    watch = undefined;
    watching = want;
    if (want < 0) return;
    watch = liveQuery(() => db.workouts.where('start').aboveOrEqual(want).toArray()).subscribe(() => soon());
  };
  rewatch();
  useNorth.subscribe((s, prev) => {
    if (s.habitId !== prev.habitId || s.key !== prev.key || s.since !== prev.since || s.metrics !== prev.metrics) rewatch();
  });

  // Signed in: workouts reach the server through the cloud sync, so run after each one. Ask once
  // per session even when this device last saw no connection: another device may have made one.
  let askedFor: string | null = null;
  useSync.subscribe((s, prev) => {
    const uid = s.session?.user.id ?? null;
    if (uid !== (prev.session?.user.id ?? null)) rewatch();
    if (!uid || s.lastSyncedAt === prev.lastSyncedAt || !s.lastSyncedAt) return;
    const n = useNorth.getState();
    const linked = n.account?.userId === uid && !!n.account.status;
    if (linked || askedFor !== uid || (n.key && n.habitId)) {
      askedFor = uid;
      soon(500);
    }
  });

  window.addEventListener('online', () => !accountId() && soon(500));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !accountId()) soon(500);
  });
}
