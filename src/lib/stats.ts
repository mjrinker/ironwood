import type { Exercise, ExerciseType, Workout, WorkoutExercise, WSet } from '../types';
import { totalReps } from './loads';

export function isCounted(s: WSet) {
  return s.done && s.type !== 'warmup';
}

export function setVolume(s: WSet, type: ExerciseType) {
  if (type === 'weight_reps' || type === 'weighted_bodyweight') return (s.weight ?? 0) * totalReps(s);
  return 0;
}

export function workoutVolume(w: Pick<Workout, 'exercises'>, exMap: Map<string, Exercise>) {
  let v = 0;
  for (const we of w.exercises) {
    const type = exMap.get(we.exerciseId)?.type ?? 'weight_reps';
    for (const s of we.sets) if (s.done) v += setVolume(s, type);
  }
  return v;
}

export function workoutSetCount(w: Pick<Workout, 'exercises'>) {
  let n = 0;
  for (const we of w.exercises) for (const s of we.sets) if (s.done) n++;
  return n;
}

export function workoutReps(w: Pick<Workout, 'exercises'>) {
  let n = 0;
  for (const we of w.exercises) for (const s of we.sets) if (s.done) n += totalReps(s);
  return n;
}

/** Epley, capped so a 30-rep set doesn't produce silly numbers. */
export function e1rm(weight: number, reps: number) {
  if (!weight || !reps) return 0;
  if (reps === 1) return weight;
  return weight * (1 + Math.min(reps, 15) / 30);
}

export type RecordKey =
  | 'heaviest'
  | 'oneRm'
  | 'setVolume'
  | 'mostReps'
  | 'longestDuration'
  | 'longestDistance';

export const RECORD_LABEL: Record<RecordKey, string> = {
  heaviest: 'Heaviest Weight',
  oneRm: 'Best 1RM',
  setVolume: 'Best Set Volume',
  mostReps: 'Most Reps',
  longestDuration: 'Longest Duration',
  longestDistance: 'Longest Distance',
};

export function recordKeysFor(type: ExerciseType): RecordKey[] {
  switch (type) {
    case 'weight_reps':
    case 'weighted_bodyweight':
      return ['heaviest', 'oneRm', 'setVolume'];
    case 'reps_only':
    case 'assisted_bodyweight':
      return ['mostReps'];
    case 'duration':
      return ['longestDuration'];
    case 'weight_duration':
      return ['heaviest', 'longestDuration'];
    case 'distance_duration':
      return ['longestDistance', 'longestDuration'];
    case 'weight_distance':
      return ['heaviest', 'longestDistance'];
  }
}

export function setMetric(s: WSet, key: RecordKey): number {
  switch (key) {
    case 'heaviest':
      return s.weight ?? 0;
    case 'oneRm':
      return e1rm(s.weight ?? 0, s.reps ?? 0);
    case 'setVolume':
      return (s.weight ?? 0) * (s.reps ?? 0);
    case 'mostReps':
      return s.reps ?? 0;
    case 'longestDuration':
      return s.duration ?? 0;
    case 'longestDistance':
      return s.distance ?? 0;
  }
}

export function bestOf(sets: WSet[], key: RecordKey) {
  let best = 0;
  let bestSet: WSet | null = null;
  for (const s of sets) {
    if (!isCounted(s)) continue;
    const v = setMetric(s, key);
    if (v > best) {
      best = v;
      bestSet = s;
    }
  }
  return { value: best, set: bestSet };
}

export interface PR {
  exerciseId: string;
  key: RecordKey;
  value: number;
  setId: string;
}

/**
 * Records set in `w`, compared against every workout that started before it.
 * `history` may include `w` itself; it is skipped.
 */
export function workoutRecords(w: Workout, history: Workout[], exMap: Map<string, Exercise>): PR[] {
  const prs: PR[] = [];
  const earlier = history.filter((h) => h.id !== w.id && h.start < w.start);
  const seen = new Set<string>();
  for (const we of w.exercises) {
    if (seen.has(we.exerciseId)) continue;
    seen.add(we.exerciseId);
    const ex = exMap.get(we.exerciseId);
    if (!ex) continue;
    const prevSets = earlier.flatMap((h) => h.exercises.filter((e) => e.exerciseId === we.exerciseId).flatMap((e) => e.sets));
    if (prevSets.filter(isCounted).length === 0) continue; // first time doing it isn't a record
    const allSetsHere = w.exercises.filter((e) => e.exerciseId === we.exerciseId).flatMap((e) => e.sets);
    for (const key of recordKeysFor(ex.type)) {
      const now = bestOf(allSetsHere, key);
      const before = bestOf(prevSets, key);
      if (now.set && now.value > before.value) prs.push({ exerciseId: we.exerciseId, key, value: now.value, setId: now.set.id });
    }
  }
  return prs;
}

/** Most recent completed instance of an exercise before `before`, for the PREVIOUS column. */
export function previousSets(exerciseId: string, history: Workout[], before = Infinity): WSet[] | null {
  for (const w of history) {
    if (w.start >= before) continue;
    const we = w.exercises.find((e) => e.exerciseId === exerciseId);
    if (we) {
      const done = we.sets.filter((s) => s.done);
      if (done.length) return done;
    }
  }
  return null;
}

/** Pick the previous set matching position, by set type where possible (like Hevy). */
export function matchPrevious(prev: WSet[] | null, sets: WSet[], index: number): WSet | undefined {
  if (!prev) return undefined;
  const s = sets[index];
  const sameTypeIdx = sets.slice(0, index).filter((x) => x.type === s.type).length;
  const sameType = prev.filter((p) => p.type === s.type);
  return sameType[sameTypeIdx] ?? (s.type === 'normal' ? prev[index] : undefined);
}

export function workingSetNumber(sets: WSet[], index: number) {
  let n = 0;
  for (let i = 0; i <= index; i++) if (sets[i].type !== 'warmup') n++;
  return n;
}

export function startOfWeek(ts: number, monday: boolean) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  const dow = d.getDay();
  const diff = monday ? (dow + 6) % 7 : dow;
  d.setDate(d.getDate() - diff);
  return d.getTime();
}

/** Consecutive weeks (ending this week or last) with at least one workout. */
export function weekStreak(workouts: Workout[], monday: boolean) {
  const weeks = new Set(workouts.map((w) => startOfWeek(w.start, monday)));
  let cur = startOfWeek(Date.now(), monday);
  if (!weeks.has(cur)) cur = shiftWeek(cur, -1);
  let n = 0;
  while (weeks.has(cur)) {
    n++;
    cur = shiftWeek(cur, -1);
  }
  return n;
}

export function shiftWeek(ts: number, by: number) {
  const d = new Date(ts);
  d.setDate(d.getDate() + by * 7);
  return d.getTime();
}

export function exerciseSummaryLine(we: WorkoutExercise) {
  return `${we.sets.filter((s) => s.done).length} sets`;
}
