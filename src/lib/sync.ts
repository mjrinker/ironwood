import type { Session } from '@supabase/supabase-js';
import { create } from 'zustand';
import { db, onLocalChange, remoteDeletes, SYNC_TABLES, type SyncTable } from '../db';
import { useSettings } from '../store/settings';
import { missingPrefs, pickPrefs, readPrefs, SYNCED_PREFS } from './prefs';
import type { Exercise, Folder, Gym, Measurement, Routine, Supplement, Workout } from '../types';
import {
  exerciseIn,
  exerciseOut,
  folderIn,
  folderOut,
  gymIn,
  gymOut,
  supplementIn,
  supplementOut,
  measurementIn,
  measurementOut,
  routineIn,
  routineOut,
  workoutIn,
  workoutOut,
} from './mapping';
import { mergeAliasedExercises } from './fixups';
import { supabase } from './supabase';

/*
 * Offline-first sync. The device is the source of truth for anything it changed
 * since the last sync (dirty = 1); otherwise the server wins.
 *   push: dirty rows + tombstones -> sync_push() in one transaction per batch
 *   pull: rows with updated_at past the per-table cursor -> local DB
 */

interface SyncState {
  session: Session | null;
  ready: boolean;
  status: 'idle' | 'syncing' | 'error' | 'offline';
  error: string | null;
  lastSyncedAt: number | null;
}

export const useSync = create<SyncState>(() => ({ session: null, ready: false, status: 'idle', error: null, lastSyncedAt: null }));

export const cloudEnabled = !!supabase;

const PAGE = 500;
const WORKOUT_BATCH = 100;

type AnyRow = Workout | Routine | Folder | Exercise | Measurement | Gym | Supplement;

const OUT: Record<SyncTable, (row: never, deletedAt?: number) => unknown> = {
  workouts: workoutOut as never,
  routines: routineOut as never,
  folders: folderOut as never,
  exercises: exerciseOut as never,
  measurements: measurementOut as never,
  gyms: gymOut as never,
  supplements: supplementOut as never,
};

const SELECT: Record<SyncTable, string> = {
  exercises: '*',
  folders: '*',
  routines: '*, routine_exercises(*, routine_sets(*))',
  workouts: '*, workout_exercises(*, workout_sets(*))',
  measurements: '*',
  gyms: '*',
  supplements: '*',
};

const IN: Record<SyncTable, (r: Record<string, unknown>) => AnyRow> = {
  exercises: exerciseIn,
  folders: folderIn,
  routines: routineIn,
  workouts: workoutIn,
  measurements: measurementIn,
  gyms: gymIn,
  supplements: supplementIn,
};

function strip(row: unknown) {
  const { dirty: _d, syncedAt: _s, ...rest } = row as Record<string, unknown>;
  return JSON.stringify(rest);
}

async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await db.meta.get(key))?.value as T | undefined;
}
async function setMeta(key: string, value: unknown) {
  await db.meta.put({ key, value });
}

/** Remove everything synced data-wise from this device (sign out / account switch). */
export async function wipeLocal() {
  await db.transaction('rw', [...SYNC_TABLES.map((t) => db.table(t)), db.tombstones, db.meta], async () => {
    for (const t of SYNC_TABLES) await db.table(t).clear();
    await db.tombstones.clear();
    await db.meta.clear();
  });
}

export async function pendingChanges() {
  let n = await db.tombstones.count();
  for (const t of SYNC_TABLES) n += await db.table(t).where('dirty').equals(1).count();
  return n;
}

/* ---------------- push ---------------- */

async function push(): Promise<void> {
  const dirty = {} as Record<SyncTable, AnyRow[]>;
  for (const t of SYNC_TABLES) dirty[t] = (await db.table(t).where('dirty').equals(1).toArray()) as AnyRow[];
  // Shared library rows are read-only; never push them.
  const sharedDirty = (dirty.exercises as Exercise[]).filter((e) => !e.custom);
  dirty.exercises = (dirty.exercises as Exercise[]).filter((e) => e.custom);
  const tombs = await db.tombstones.toArray();

  if (sharedDirty.length) await db.exercises.bulkUpdate(sharedDirty.map((e) => ({ key: e.id, changes: { dirty: 0, syncedAt: Date.now() } })));
  const total = SYNC_TABLES.reduce((n, t) => n + dirty[t].length, 0) + tombs.length;
  if (!total) return;

  const payload = (rows: Partial<Record<SyncTable, AnyRow[]>>, deleted: typeof tombs) => {
    const p: Record<string, unknown[]> = {};
    for (const t of SYNC_TABLES) p[t] = (rows[t] ?? []).map((r) => OUT[t](r as never));
    for (const tb of deleted) p[tb.table].push(OUT[tb.table](tb.row as never, tb.deletedAt));
    return p;
  };

  // Everything but workouts goes in the first batch; workouts are chunked (big imports).
  const batches: { rows: Partial<Record<SyncTable, AnyRow[]>>; tombs: typeof tombs }[] = [];
  const workouts = dirty.workouts;
  const first = { exercises: dirty.exercises, folders: dirty.folders, routines: dirty.routines, measurements: dirty.measurements, gyms: dirty.gyms, supplements: dirty.supplements, workouts: workouts.slice(0, WORKOUT_BATCH) };
  batches.push({ rows: first, tombs });
  for (let i = WORKOUT_BATCH; i < workouts.length; i += WORKOUT_BATCH) batches.push({ rows: { workouts: workouts.slice(i, i + WORKOUT_BATCH) }, tombs: [] });

  for (const b of batches) {
    const { data, error } = await supabase!.rpc('sync_push', { payload: payload(b.rows, b.tombs) });
    if (error) throw new Error(error.message);
    const serverTime = Date.parse(data as string);
    // Mark clean only what hasn't changed again while we were pushing.
    await db.transaction('rw', [...SYNC_TABLES.map((t) => db.table(t)), db.tombstones], async () => {
      for (const t of SYNC_TABLES) {
        for (const snap of b.rows[t] ?? []) {
          const cur = await db.table(t).get(snap.id);
          if (!cur) continue;
          await db.table(t).update(snap.id, strip(cur) === strip(snap) ? { dirty: 0, syncedAt: serverTime } : { syncedAt: serverTime });
        }
      }
      if (b.tombs.length) await db.tombstones.bulkDelete(b.tombs.map((x) => x.id));
    });
  }
}

/* ---------------- pull ---------------- */

async function pull(): Promise<void> {
  const cursors = (await getMeta<Record<string, string>>('cursors')) ?? {};
  for (const t of SYNC_TABLES) {
    let from = 0;
    let newest = cursors[t];
    for (;;) {
      let q = supabase!.from(t).select(SELECT[t]).order('updated_at').order('id').range(from, from + PAGE - 1);
      if (cursors[t]) q = q.gt('updated_at', cursors[t]);
      const { data, error } = await q;
      if (error) throw new Error(`${t}: ${error.message}`);
      const rows = (data ?? []) as unknown as Record<string, unknown>[];
      if (rows.length) {
        await apply(t, rows);
        newest = rows[rows.length - 1].updated_at as string;
      }
      if (rows.length < PAGE) break;
      from += PAGE;
    }
    if (newest) cursors[t] = newest;
    await setMeta('cursors', cursors);
  }
}

async function apply(t: SyncTable, rows: Record<string, unknown>[]) {
  const table = db.table(t);
  await db.transaction('rw', table, async () => {
    for (const r of rows) {
      const id = r.id as string;
      const remoteTs = Date.parse(r.updated_at as string);
      const local = (await table.get(id)) as (AnyRow & { dirty?: number; syncedAt?: number }) | undefined;
      if (local?.dirty) continue; // local edits win; they'll be pushed
      if (r.deleted_at) {
        if (local) {
          remoteDeletes.add(`${t}:${id}`);
          await table.delete(id);
        }
        continue;
      }
      if (local?.syncedAt === remoteTs) continue;
      await table.put({ ...IN[t](r), dirty: 0, syncedAt: remoteTs });
    }
  });
}

/* ---------------- profile ---------------- */

async function syncProfile(userId: string) {
  const { data, error } = await supabase!.from('profiles').select('display_name, prefs, prefs_updated_at').eq('id', userId).maybeSingle();
  if (error) throw new Error(`profile: ${error.message}`);
  const local = useSettings.getState();
  const remote = (data?.display_name ?? '').trim();
  if (remote && remote !== local.name.trim()) local.set({ name: remote });
  else if (!remote && local.name.trim()) await supabase!.from('profiles').update({ display_name: local.name.trim() }).eq('id', userId);

  // Synced settings: whichever side changed last wins.
  const remoteAt = data?.prefs_updated_at ? Date.parse(data.prefs_updated_at) : 0;
  let push = false;
  if (remoteAt > local.prefsUpdatedAt) {
    applyingRemotePrefs = true;
    try {
      useSettings.getState().set({ ...readPrefs(data?.prefs), prefsUpdatedAt: remoteAt });
    } finally {
      applyingRemotePrefs = false;
    }
    // Settings the account's copy doesn't have yet (synced since a newer version): fill them in from here.
    push = missingPrefs(data?.prefs).length > 0;
  } else if (data && (local.prefsUpdatedAt > remoteAt || !remoteAt)) {
    push = true;
  }
  if (push && data) {
    const at = Math.max(useSettings.getState().prefsUpdatedAt || Date.now(), remoteAt + 1);
    const { error: e } = await supabase!.from('profiles').update({ prefs: pickPrefs(useSettings.getState()), prefs_updated_at: new Date(at).toISOString() }).eq('id', userId);
    if (e) throw new Error(`profile: ${e.message}`);
    applyingRemotePrefs = true;
    try {
      useSettings.getState().set({ prefsUpdatedAt: at });
    } finally {
      applyingRemotePrefs = false;
    }
  }
}

let applyingRemotePrefs = false;

/** Note when a synced setting changes here, and send it. */
function watchPrefs() {
  useSettings.subscribe((s, prev) => {
    if (applyingRemotePrefs || SYNCED_PREFS.every((k) => s[k] === prev[k])) return;
    useSettings.getState().set({ prefsUpdatedAt: Date.now() });
    requestSync();
  });
}

export async function saveDisplayName(name: string) {
  const s = useSync.getState().session;
  if (!supabase || !s) return;
  await supabase.from('profiles').update({ display_name: name.trim() }).eq('id', s.user.id);
}

/* ---------------- orchestration ---------------- */

let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;

export function requestSync(delay = 1500) {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), delay);
}

export async function syncNow(): Promise<void> {
  const session = useSync.getState().session;
  if (!supabase || !session) return;
  if (!navigator.onLine) {
    useSync.setState({ status: 'offline' });
    return;
  }
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    useSync.setState({ status: 'syncing', error: null });
    try {
      // A different account than last time on this device: start clean.
      const owner = await getMeta<string>('userId');
      if (owner && owner !== session.user.id) await wipeLocal();
      await setMeta('userId', session.user.id);
      do {
        again = false;
        await push();
        await pull();
        // Data pulled from another device may still need the cleanup; push it if so.
        if (await mergeAliasedExercises()) again = true;
      } while (again);
      await syncProfile(session.user.id);
      useSync.setState({ status: 'idle', lastSyncedAt: Date.now() });
    } catch (e) {
      useSync.setState({ status: navigator.onLine ? 'error' : 'offline', error: (e as Error).message });
    }
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Call once at startup. */
export function initSync() {
  if (!supabase) {
    useSync.setState({ ready: true });
    return;
  }
  supabase.auth.getSession().then(({ data }) => {
    useSync.setState({ session: data.session, ready: true });
    if (data.session) void syncNow();
  });
  supabase.auth.onAuthStateChange((event, session) => {
    useSync.setState({ session });
    if (event === 'SIGNED_IN') void syncNow();
  });
  onLocalChange(() => requestSync());
  watchPrefs();
  window.addEventListener('online', () => requestSync(0));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') requestSync(0);
  });
}
