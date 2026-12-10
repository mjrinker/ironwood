// How long to rest after a set.

import type { WorkoutExercise, WSet } from '../types';

/** True when the exercise is in a superset and another exercise of the round comes after it. */
export function midSuperset(we: Pick<WorkoutExercise, 'id' | 'supersetId'>, list: Pick<WorkoutExercise, 'id' | 'supersetId'>[]): boolean {
  if (we.supersetId == null) return false;
  const group = list.filter((x) => x.supersetId === we.supersetId);
  return group.length > 1 && group[group.length - 1].id !== we.id;
}

/**
 * Seconds of rest after a set (0 = no timer):
 * the set's own rest if it has one; warm-ups use the warm-up rest; within a superset round, none
 * until the last exercise; otherwise the exercise's rest.
 */
export function restAfter(set: Pick<WSet, 'rest' | 'type'>, we: Pick<WorkoutExercise, 'id' | 'supersetId' | 'restSec'>, list: Pick<WorkoutExercise, 'id' | 'supersetId'>[], warmupRest: number): number {
  if (set.rest != null) return set.rest;
  if (set.type === 'warmup') return warmupRest;
  if (midSuperset(we, list)) return 0;
  return we.restSec ?? 0;
}
