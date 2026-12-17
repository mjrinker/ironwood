// Progressive overload (double progression): each working set has a rep range. When every working
// set reached the top of its range last time, the weight goes up one step; when every one fell short
// of the bottom, it comes down one step; otherwise it stays.

import type { Exercise, Workout, WorkoutExercise, WSet } from '../types';
import { isRelative, ladderOf, type Inc, type WeightUnit } from './loads.ts';
import { stepKg } from './ladder.ts';

export const isWorking = (s: Pick<WSet, 'type'>) => s.type === 'normal' || s.type === 'failure';

/** The set's rep range: target (logging) or own values (routine). */
export function repRange(s: WSet): { min?: number; max?: number } {
  const min = s.target?.reps ?? s.reps;
  const max = s.target?.repsMax ?? s.repsMax ?? min;
  return { min, max };
}

/** Does this exercise carry weight that progression can move? */
export const progressable = (ex?: Pick<Exercise, 'type'>) => !!ex && (ex.type === 'weight_reps' || ex.type === 'weighted_bodyweight' || ex.type === 'assisted_bodyweight');

/** Assisted exercises get harder as the assistance goes down. */
const direction = (ex: Pick<Exercise, 'type'>) => (ex.type === 'assisted_bodyweight' ? -1 : 1);

/** Move a weight one step, in the display unit (kg in, kg out). */
export function stepWeight(kg: number, dir: number, ex: Pick<Exercise, 'equipment'>, unit: WeightUnit, inc?: Inc): number {
  return Math.max(0, stepKg(ladderOf(ex.equipment, unit, inc), kg, dir));
}

/** The most recent time this exercise was done in this routine (workouts newest first or any order). */
export function lastTime(history: Workout[], routineId: string, exerciseId: string): WorkoutExercise | undefined {
  let best: { at: number; we: WorkoutExercise } | undefined;
  for (const w of history) {
    if (w.routineId !== routineId) continue;
    const we = w.exercises.find((e) => e.exerciseId === exerciseId && e.sets.some((s) => s.done !== false && isWorking(s) && s.weight != null && s.reps != null));
    if (we && (!best || w.start > best.at)) best = { at: w.start, we };
  }
  return best?.we;
}

export type Verdict = 'up' | 'down' | 'hold';

export interface Progress {
  verdict: Verdict;
  /** Working weight last time, kg. */
  from: number;
  /** Working weight for this time, kg. */
  to: number;
}

/** Decide the working weight from last time's sets, judged against the routine's rep ranges. */
export function progress(plan: WorkoutExercise, last: WorkoutExercise | undefined, ex: Pick<Exercise, 'type' | 'equipment'>, unit: WeightUnit, inc?: Inc): Progress | undefined {
  if (!last || !progressable(ex)) return undefined;
  const ranges = plan.sets.filter(isWorking).map(repRange);
  if (!ranges.length || ranges.every((r) => r.min == null)) return undefined;
  const done = last.sets.filter((s) => s.done !== false && isWorking(s) && s.weight != null && s.reps != null);
  if (!done.length) return undefined;
  const dir = direction(ex);
  // The working weight: the heaviest set (lightest for assisted).
  const from = done.map((s) => s.weight!).reduce((a, b) => (dir * (b - a) > 0 ? b : a));
  const range = (k: number) => ranges[Math.min(k, ranges.length - 1)];
  const atWeight = (s: WSet) => Math.abs(s.weight! - from) < 0.01;
  const allTop = done.every((s, k) => atWeight(s) && range(k).max != null && s.reps! >= range(k).max!);
  const allUnder = done.every((s, k) => range(k).min != null && s.reps! < range(k).min!);
  const verdict: Verdict = allTop ? 'up' : allUnder ? 'down' : 'hold';
  const to = verdict === 'hold' ? from : stepWeight(from, verdict === 'up' ? dir : -dir, ex, unit, inc);
  return { verdict, from, to };
}

/** Put the working weight on every working set that doesn't get its weight from a rule. */
export function withWorkingWeight(plan: WorkoutExercise, kg: number): WorkoutExercise {
  return {
    ...plan,
    sets: plan.sets.map((s) => {
      if (!isWorking(s)) return s;
      const rule = s.target?.load ?? s.load;
      if (rule && (isRelative(rule) || rule.mode === 'rpe' || rule.mode === 'rir')) return s;
      return { ...s, weight: kg };
    }),
  };
}

export interface ProgressionChange {
  exerciseId: string;
  verdict: Verdict;
  from: number;
  to: number;
}

/** A routine's exercises with progression applied from history, and what changed. */
export function applyProgression(
  list: WorkoutExercise[],
  history: Workout[],
  routineId: string,
  exMap: Map<string, Pick<Exercise, 'type' | 'equipment'>>,
  unit: WeightUnit,
  /** One for all exercises, or per exercise (a gym's ladder for each). */
  inc?: Inc | ((exerciseId: string) => Inc | undefined),
): { exercises: WorkoutExercise[]; changes: ProgressionChange[] } {
  const changes: ProgressionChange[] = [];
  const exercises = list.map((we) => {
    const ex = exMap.get(we.exerciseId);
    if (!ex) return we;
    const p = progress(we, lastTime(history, routineId, we.exerciseId), ex, unit, typeof inc === 'function' ? inc(we.exerciseId) : inc);
    if (!p) return we;
    changes.push({ exerciseId: we.exerciseId, ...p });
    return withWorkingWeight(we, p.to);
  });
  return { exercises, changes };
}

/** While logging: a set fell short of its range, so suggest one step lighter for the next working set. */
export function dropTip(sets: WSet[], index: number, ex: Pick<Exercise, 'type' | 'equipment'>, unit: WeightUnit, inc?: Inc): { nextIndex: number; weight: number; min: number } | undefined {
  const done = sets[index];
  const { min } = repRange(done);
  if (!progressable(ex) || !isWorking(done) || min == null || done.reps == null || done.weight == null || done.reps >= min) return undefined;
  const nextIndex = sets.findIndex((s, k) => k > index && !s.done && isWorking(s));
  const next = sets[nextIndex];
  if (!next || next.weight != null) return undefined;
  const rule = next.target?.load ?? next.load;
  if (rule && rule.mode !== 'same') return undefined;
  const weight = stepWeight(done.weight, -direction(ex), ex, unit, inc);
  if (Math.abs(weight - done.weight) < 1e-6) return undefined;
  return { nextIndex, weight, min };
}

/** A routine set's range the right way round: lower number first; the same at both ends is a fixed count. */
export function normalRange<T extends Pick<WSet, 'reps' | 'repsMax'>>(s: T): T {
  if (s.repsMax == null || s.reps == null) return s;
  const [lo, hi] = s.reps <= s.repsMax ? [s.reps, s.repsMax] : [s.repsMax, s.reps];
  const { repsMax: _m, ...rest } = s;
  return (lo === hi ? { ...rest, reps: lo } : { ...rest, reps: lo, repsMax: hi }) as T;
}

/**
 * A rep range for a fixed count, starting at the count so you build up from where you are:
 * two reps of room at low counts, about a quarter more past 8 (5→5–7, 8→8–10, 12→12–15, 20→20–25).
 */
export function suggestRange(reps: number): { reps: number; repsMax: number } {
  const n = Math.max(1, Math.round(reps));
  return { reps: n, repsMax: n + Math.max(2, Math.floor(n / 4)) };
}

/** A working set with one rep count and no range. */
const isFixed = (s: WSet) => isWorking(s) && s.reps != null && s.reps > 0 && (s.repsMax == null || s.repsMax === s.reps);

/** Exercises in a list that progression could move but whose working sets are a single rep count. */
export function fixedCountExercises(list: WorkoutExercise[], exOf: (id: string) => Pick<Exercise, 'type'> | undefined): WorkoutExercise[] {
  return list.filter((we) => progressable(exOf(we.exerciseId)) && we.sets.some(isFixed));
}

/** Turn an exercise's fixed-count working sets into ranges (sets already on a range are left alone). */
export function withRanges(we: WorkoutExercise): WorkoutExercise {
  return { ...we, sets: we.sets.map((s) => (isFixed(s) ? { ...s, ...suggestRange(s.reps!) } : s)) };
}

/** "3 × 8 → 8–10" or "10, 8, 6 → 10–12, 8–10, 6–8": the working sets before and after. */
export function rangeChange(we: WorkoutExercise): { from: string; to: string } {
  const counted = (s: WSet) => isWorking(s) && s.reps != null;
  const before = we.sets.filter(counted);
  const after = withRanges(we).sets.filter(counted);
  const fmt = (s: WSet) => (s.repsMax != null && s.repsMax !== s.reps ? `${s.reps}–${s.repsMax}` : `${s.reps}`);
  const join = (sets: WSet[]) => {
    const parts = sets.map(fmt);
    return parts.length > 1 && parts.every((p) => p === parts[0]) ? `${parts.length} × ${parts[0]}` : parts.join(', ');
  };
  return { from: join(before), to: join(after) };
}
