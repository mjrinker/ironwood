import { uid } from '../db';
import type { Exercise, WorkoutExercise, WSet } from '../types';

export function newSet(prev?: WSet): WSet {
  return {
    id: uid(),
    type: prev?.type === 'warmup' ? 'normal' : prev?.type ?? 'normal',
    weight: prev?.weight,
    reps: prev?.reps,
    distance: prev?.distance,
    duration: prev?.duration,
    // A set rest chosen for working sets carries on to the next one.
    ...(prev?.rest != null && prev.type !== 'warmup' ? { rest: prev.rest } : {}),
    done: false,
  };
}

export function newWorkoutExercise(ex: Exercise, restSec: number, sets = 1): WorkoutExercise {
  const isCardio = ex.type === 'distance_duration' || ex.type === 'duration';
  return {
    id: uid(),
    exerciseId: ex.id,
    notes: '',
    restSec: isCardio ? 0 : restSec,
    supersetId: null,
    sets: Array.from({ length: sets }, () => newSet()),
  };
}

/**
 * Fresh copy of a routine's (or past workout's) exercises.
 * 'target' puts the old numbers in as placeholders (starting a workout),
 * 'values' copies them as real values (saving a workout as a routine).
 */
export function cloneExercises(list: WorkoutExercise[], as: 'target' | 'values'): WorkoutExercise[] {
  return list.map((we) => ({
    ...we,
    id: uid(),
    sets: we.sets.map((s): WSet => {
      const vals = { weight: s.weight, reps: s.reps, distance: s.distance, duration: s.duration };
      const rest = s.rest != null ? { rest: s.rest } : {};
      if (as === 'values') {
        // Back into a routine: keep the routine's rules; a weight that comes from the set before isn't stored.
        const load = s.target?.load ?? s.load;
        const myo = s.target?.myo ?? s.myo;
        const relative = load && (load.mode === 'same' || load.mode === 'percent' || load.mode === 'delta');
        const repsMax = s.target?.repsMax ?? s.repsMax;
        // A rep range stays a range: the reps done don't replace it.
        const range = repsMax != null ? { reps: s.target ? s.target.reps : s.reps } : {};
        return { id: uid(), type: s.type, ...vals, ...range, ...(relative ? { weight: undefined } : {}), ...rest, ...(load ? { load } : {}), ...(myo ? { myo } : {}), ...(repsMax != null ? { repsMax } : {}), done: false };
      }
      const rules = { ...(s.load ? { load: s.load } : {}), ...(s.myo ? { myo: s.myo } : {}), ...(s.repsMax != null ? { repsMax: s.repsMax } : {}) };
      return { id: uid(), type: s.type, ...rest, done: false, target: hasValue(s) || s.load || s.myo ? { ...vals, ...rules } : undefined };
    }),
  }));
}

export function hasValue(s: WSet) {
  return s.weight != null || s.reps != null || s.distance != null || s.duration != null;
}

/** Keep only completed sets; drop exercises left empty. */
export function completedOnly(list: WorkoutExercise[]): WorkoutExercise[] {
  return list
    .map((we) => ({ ...we, sets: we.sets.filter((s) => s.done) }))
    .filter((we) => we.sets.length > 0);
}

export function nextSupersetId(list: WorkoutExercise[]) {
  return list.reduce((m, we) => Math.max(m, we.supersetId ?? -1), -1) + 1;
}

/** The same exercises and sets under new ids (copies must not share rows with the original). */
export function freshIds(list: WorkoutExercise[]): WorkoutExercise[] {
  return list.map((we) => ({ ...we, id: uid(), sets: we.sets.map((s) => ({ ...s, id: uid() })) }));
}
