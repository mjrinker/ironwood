import { BUILTIN_EXERCISES } from '../data/exercises';
import { db } from '../db';
import type { WorkoutExercise } from '../types';
import { HEVY_ALIAS } from './hevy';

const LIBRARY = new Set(BUILTIN_EXERCISES.map((e) => e.id));

/**
 * Custom exercises that an earlier Hevy import created for a name that now has a library alias:
 * moves their history onto the library exercise and deletes them. The edits sync like any other.
 * Returns whether anything changed.
 */
export async function mergeAliasedExercises(): Promise<boolean> {
  const stale = await db.exercises.filter((e) => !!e.custom && LIBRARY.has(HEVY_ALIAS[e.name] ?? '')).toArray();
  if (!stale.length) return false;
  const to = new Map(stale.map((e) => [e.id, HEVY_ALIAS[e.name]]));

  const swap = (list: WorkoutExercise[]) =>
    list.some((x) => to.has(x.exerciseId)) ? list.map((x) => (to.has(x.exerciseId) ? { ...x, exerciseId: to.get(x.exerciseId)! } : x)) : null;

  await db.transaction('rw', [db.exercises, db.workouts, db.routines, db.meta], async () => {
    await db.workouts.filter((w) => !!swap(w.exercises)).modify((w) => {
      const ex = swap(w.exercises);
      if (ex) {
        w.exercises = ex;
        w.exerciseIds = [...new Set(ex.map((e) => e.exerciseId))];
      }
    });
    await db.routines.filter((r) => !!swap(r.exercises)).modify((r) => {
      const ex = swap(r.exercises);
      if (ex) r.exercises = ex;
    });
    const map = (await db.meta.get('hevyTemplateMap'))?.value as Record<string, string> | undefined;
    if (map) {
      for (const [k, v] of Object.entries(map)) if (to.has(v)) map[k] = to.get(v)!;
      await db.meta.put({ key: 'hevyTemplateMap', value: map });
    }
    await db.exercises.bulkDelete([...to.keys()]);
  });
  return true;
}
