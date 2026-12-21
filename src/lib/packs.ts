// Routine packs in and out of this device's database.
import { db, uid } from '../db';
import type { Exercise, Folder, Routine } from '../types';
import { exportPack, planImport, type ExportOptions, type ImportPlan, type Pack } from './pack';
import { BUILTIN_EXERCISES } from '../data/exercises';
import { useSettings } from '../store/settings';

/** Everything you could match against: the library plus your custom exercises. */
export async function myLibrary(): Promise<Exercise[]> {
  const stored = await db.exercises.toArray();
  const ids = new Set(stored.map((e) => e.id));
  return [...stored, ...BUILTIN_EXERCISES.filter((e) => !ids.has(e.id))];
}

export async function planPack(pack: Pack): Promise<ImportPlan> {
  return planImport(pack, await myLibrary(), { defaultRest: useSettings.getState().defaultRest });
}

/** Add a pack: a folder named after it, its routines, and any new custom exercises. Returns the folder. */
export async function importPlan(plan: ImportPlan): Promise<Folder> {
  const now = Date.now();
  return db.transaction('rw', [db.folders, db.routines, db.exercises], async () => {
    const folders = await db.folders.toArray();
    const taken = new Set(folders.map((f) => f.name.toLowerCase()));
    let name = plan.title.trim() || 'Imported';
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${plan.title} (${i})`;
    const folder: Folder = {
      id: uid(),
      name,
      order: Math.max(-1, ...folders.map((f) => f.order)) + 1,
      ...(plan.weeks ? { weeks: plan.weeks, currentWeek: 1 } : {}),
      ...(plan.progression ? { progression: true } : {}),
    };
    await db.folders.add(folder);
    if (plan.newExercises.length) await db.exercises.bulkAdd(plan.newExercises);
    const order = await db.routines.count();
    const routines: Routine[] = plan.routines.map((r, i) => ({
      id: uid(),
      name: r.name,
      notes: r.notes,
      folderId: folder.id,
      order: order + i,
      exercises: r.exercises,
      ...(plan.weeks && r.variants?.length ? { variants: r.variants } : {}),
      createdAt: now,
      updatedAt: now,
    }));
    await db.routines.bulkAdd(routines);
    return folder;
  });
}

/** A folder's routines (or some routines) as a pack. */
export async function packFrom(routineIds: string[], opts: ExportOptions): Promise<Pack> {
  const routines = (await db.routines.bulkGet(routineIds)).filter((r): r is Routine => !!r);
  const exMap = new Map((await myLibrary()).map((e) => [e.id, e]));
  return exportPack(routines, exMap, opts);
}

/** Save a pack as a .ironwood.json file. */
export function downloadPack(pack: Pack) {
  const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${pack.title.replace(/[^\w\- ]+/g, '').trim() || 'routines'}.ironwood.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/** Add a pack's routines on their own, outside any folder (a single shared routine). */
export async function importLoose(plan: ImportPlan): Promise<Routine[]> {
  const now = Date.now();
  return db.transaction('rw', [db.routines, db.exercises], async () => {
    if (plan.newExercises.length) await db.exercises.bulkAdd(plan.newExercises);
    const order = await db.routines.count();
    const routines: Routine[] = plan.routines.map((r, i) => ({
      id: uid(),
      name: r.name,
      notes: r.notes,
      folderId: null,
      order: order + i,
      exercises: r.exercises,
      createdAt: now,
      updatedAt: now,
    }));
    await db.routines.bulkAdd(routines);
    return routines;
  });
}
