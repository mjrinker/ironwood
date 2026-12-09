import Dexie, { type Table } from 'dexie';
import type { Exercise, Folder, Measurement, Routine, Workout } from './types';

class LiftbookDB extends Dexie {
  workouts!: Table<Workout, string>;
  routines!: Table<Routine, string>;
  folders!: Table<Folder, string>;
  exercises!: Table<Exercise, string>;
  measurements!: Table<Measurement, string>;

  constructor() {
    super('liftbook');
    this.version(1).stores({
      workouts: 'id, start, routineId, *exerciseIds',
      routines: 'id, folderId, order',
      folders: 'id, order',
      exercises: 'id, name',
      measurements: 'id, date',
    });
  }
}

export const db = new LiftbookDB();

export function uid() {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 16);
}

// Ask the browser not to evict our data. iOS honours this for installed PWAs.
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
