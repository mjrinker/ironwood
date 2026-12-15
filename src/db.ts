import Dexie, { type Table } from 'dexie';
import type { Exercise, Folder, Gym, Measurement, Routine, Workout, Supplement } from './types';

/** A synced row that was deleted locally and still has to be deleted on the server. */
export interface Tombstone {
  id: string; // `${table}:${key}`
  table: SyncTable;
  key: string;
  row: unknown;
  deletedAt: number;
}

export interface Meta {
  key: string;
  value: unknown;
}

export type SyncTable = 'workouts' | 'routines' | 'folders' | 'exercises' | 'measurements' | 'gyms' | 'supplements';
export const SYNC_TABLES: SyncTable[] = ['exercises', 'folders', 'routines', 'workouts', 'measurements', 'gyms', 'supplements'];

class IronwoodDB extends Dexie {
  workouts!: Table<Workout, string>;
  routines!: Table<Routine, string>;
  folders!: Table<Folder, string>;
  exercises!: Table<Exercise, string>;
  measurements!: Table<Measurement, string>;
  gyms!: Table<Gym, string>;
  supplements!: Table<Supplement, string>;
  tombstones!: Table<Tombstone, string>;
  meta!: Table<Meta, string>;

  constructor() {
    super('ironwood');
    this.version(1).stores({
      workouts: 'id, start, routineId, *exerciseIds',
      routines: 'id, folderId, order',
      folders: 'id, order',
      exercises: 'id, name',
      measurements: 'id, date',
    });
    // v2: sync bookkeeping, and every id the server stores as a uuid becomes one.
    this.version(2)
      .stores({
        workouts: 'id, start, routineId, *exerciseIds, dirty',
        routines: 'id, folderId, order, dirty',
        folders: 'id, order, dirty',
        exercises: 'id, name, dirty',
        measurements: 'id, date, dirty',
        tombstones: 'id',
        meta: 'key',
      })
      .upgrade(async (tx) => {
        const map = new Map<string, string>();
        const fix = (id: string | null | undefined) => {
          if (!id || isUuid(id)) return id ?? null;
          if (!map.has(id)) map.set(id, uid());
          return map.get(id)!;
        };
        const fixChildren = <T extends { exercises: Workout['exercises'] }>(x: T): T => ({
          ...x,
          exercises: x.exercises.map((we) => ({ ...we, id: fix(we.id)!, sets: we.sets.map((s) => ({ ...s, id: fix(s.id)! })) })),
        });
        const folders = (await tx.table('folders').toArray()) as Folder[];
        const routines = (await tx.table('routines').toArray()) as Routine[];
        const workouts = (await tx.table('workouts').toArray()) as Workout[];
        const measurements = (await tx.table('measurements').toArray()) as Measurement[];
        await Promise.all(['folders', 'routines', 'workouts', 'measurements'].map((t) => tx.table(t).clear()));
        await tx.table('folders').bulkAdd(folders.map((f) => ({ ...f, id: fix(f.id), dirty: 1 })));
        await tx.table('routines').bulkAdd(routines.map((r) => fixChildren({ ...r, id: fix(r.id)!, folderId: fix(r.folderId), dirty: 1 })));
        await tx.table('workouts').bulkAdd(workouts.map((w) => fixChildren({ ...w, id: fix(w.id)!, routineId: fix(w.routineId), dirty: 1 })));
        await tx.table('measurements').bulkAdd(measurements.map((m) => ({ ...m, id: fix(m.id), dirty: 1 })));
        await tx.table('exercises').toCollection().modify({ dirty: 1 });
      });
    // v3: gyms.
    this.version(3).stores({ gyms: 'id, order, dirty' });
    // v4: saved supplements.
    this.version(4).stores({ supplements: 'id, order, dirty' });
  }
}

export const db = new IronwoodDB();

export function uid() {
  return crypto.randomUUID();
}

export function isUuid(s: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
}

/*
 * Change tracking for sync.
 * - Local creates/updates set dirty = 1.
 * - Writes from sync change `syncedAt`, which is how the hooks tell them apart.
 * - Deleting a row that has been synced leaves a tombstone so the server hears about it.
 */
type Syncable = { dirty?: number; syncedAt?: number; custom?: boolean };
let changeListener: (() => void) | null = null;
export function onLocalChange(fn: () => void) {
  changeListener = fn;
}
export const remoteDeletes = new Set<string>();

for (const name of SYNC_TABLES) {
  const table = db.table(name);
  table.hook('creating', function (_pk, obj: Syncable) {
    if (obj.syncedAt === undefined) {
      obj.dirty = 1;
      this.onsuccess = () => changeListener?.();
    }
  });
  table.hook('updating', function (mods: object) {
    if ('syncedAt' in mods || 'dirty' in mods) return undefined;
    this.onsuccess = () => changeListener?.();
    return { dirty: 1 };
  });
  table.hook('deleting', function (primKey, obj: Syncable, tx) {
    const pk = String(primKey);
    const id = `${name}:${pk}`;
    if (remoteDeletes.delete(id)) return;
    if (!obj?.syncedAt) return; // server never had it
    if (name === 'exercises' && !obj.custom) return;
    tx.on('complete', () => {
      db.tombstones.put({ id, table: name, key: pk, row: obj, deletedAt: Date.now() }).then(() => changeListener?.());
    });
  });
}

// Ask the browser not to evict our data. iOS honours this for installed PWAs.
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
