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
      return as === 'values'
        ? { id: uid(), type: s.type, ...vals, ...rest, done: false }
        : { id: uid(), type: s.type, ...rest, done: false, target: hasValue(s) ? vals : undefined };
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
