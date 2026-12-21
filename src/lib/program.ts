// Programs: a folder with a number of weeks, whose routines can change from week to week.
//
// A routine keeps its usual exercise list (`exercises`) plus `variants`: week ranges that use
// a different list. Editing works on whole weeks: the editor shows one week's list, and the
// change is applied to that week only, to it and every later week, or to all weeks. The result
// is stored compactly again: week 1's list is the usual one, and runs of later weeks that differ
// from it become variants.

import type { Folder, Routine, RoutineVariant, Workout, WorkoutExercise } from '../types';

const uid = () => crypto.randomUUID();

export type EditScope = 'week' | 'onward' | 'all';

export const MAX_WEEKS = 104;

export const isProgram = (f: Folder | null | undefined): f is Folder & { weeks: number } => !!f?.weeks;

/** The week a program is on, kept within its length. */
export function currentWeek(f: Folder): number {
  return Math.min(Math.max(1, f.currentWeek ?? 1), Math.max(1, f.weeks ?? 1));
}

/** The exercises a routine uses in a given week. */
export function exercisesForWeek(r: Pick<Routine, 'exercises' | 'variants'>, week: number | null | undefined): WorkoutExercise[] {
  if (week == null) return r.exercises;
  return r.variants?.find((v) => week >= v.from && week <= v.to)?.exercises ?? r.exercises;
}

/** One list per week, 1-based weeks at index week - 1. */
export function weekLists(r: Pick<Routine, 'exercises' | 'variants'>, weeks: number): WorkoutExercise[][] {
  return Array.from({ length: weeks }, (_, i) => exercisesForWeek(r, i + 1));
}

/** What a list means, ignoring ids and logging state, to tell weeks apart. */
export function signature(list: WorkoutExercise[]): string {
  return JSON.stringify(
    list.map((we) => [
      we.exerciseId,
      we.notes ?? '',
      we.restSec ?? 0,
      we.supersetId ?? null,
      we.sets.map((s) => [s.type, s.weight ?? null, s.reps ?? null, s.distance ?? null, s.duration ?? null, s.rpe ?? null, s.rest ?? null, s.load ?? null, s.myo ?? null, s.repsMax ?? null]),
    ]),
  );
}

/** Store per-week lists compactly: week 1's list is the usual one, the rest are runs. */
export function compress(lists: WorkoutExercise[][]): Pick<Routine, 'exercises' | 'variants'> {
  if (!lists.length) return { exercises: [], variants: [] };
  const sigs = lists.map(signature);
  // Week 1's list is the usual one; later weeks that differ from it are the changes.
  const base = sigs[0];
  const exercises = lists[0];

  const variants: RoutineVariant[] = [];
  for (let i = 0; i < lists.length; i++) {
    if (sigs[i] === base) continue;
    const last = variants[variants.length - 1];
    if (last && last.to === i && sigs[last.to - 1] === sigs[i]) last.to = i + 1;
    else variants.push({ from: i + 1, to: i + 1, exercises: lists[i] });
  }
  return uniqueIds({ exercises, variants });
}

/** Every exercise and set row needs its own id on the server: copies get fresh ones. */
function uniqueIds(r: { exercises: WorkoutExercise[]; variants: RoutineVariant[] }) {
  const seen = new Set<string>();
  const fix = (list: WorkoutExercise[]) =>
    list.map((we) => {
      const id = seen.has(we.id) ? uid() : we.id;
      seen.add(id);
      return {
        ...we,
        id,
        sets: we.sets.map((s) => {
          const sid = seen.has(s.id) ? uid() : s.id;
          seen.add(sid);
          return sid === s.id ? s : { ...s, id: sid };
        }),
      };
    });
  return { exercises: fix(r.exercises), variants: r.variants.map((v) => ({ ...v, exercises: fix(v.exercises) })) };
}

/** Apply an edited list for `week` to that week, to it and every later week, or to all weeks. */
export function applyWeekEdit(
  r: Pick<Routine, 'exercises' | 'variants'>,
  weeks: number,
  week: number,
  list: WorkoutExercise[],
  scope: EditScope,
): Pick<Routine, 'exercises' | 'variants'> {
  const lists = weekLists(r, weeks).map((l, i) => {
    const w = i + 1;
    const hit = scope === 'all' || w === week || (scope === 'onward' && w > week);
    return hit ? list : l;
  });
  return compress(lists);
}

/** Later weeks that would lose their own changes if an edit to `week` is applied onward. */
export function laterChanges(r: Pick<Routine, 'exercises' | 'variants'>, weeks: number, week: number): number[] {
  const lists = weekLists(r, weeks);
  const here = signature(lists[week - 1] ?? []);
  const out: number[] = [];
  for (let w = week + 1; w <= weeks; w++) if (signature(lists[w - 1]) !== here) out.push(w);
  return out;
}

/** Keep variants inside a program's length (after it gets shorter). */
export function clampVariants(r: Pick<Routine, 'exercises' | 'variants'>, weeks: number): Pick<Routine, 'exercises' | 'variants'> {
  return compress(weekLists(r, weeks));
}

/** Weeks that differ from the usual list, for showing on the routine card. */
export function changedWeeks(r: Pick<Routine, 'variants'>): number[] {
  return (r.variants ?? []).flatMap((v) => Array.from({ length: v.to - v.from + 1 }, (_, i) => v.from + i));
}

/** "2", "2–4". */
export function fmtWeeks(weeks: number[]): string {
  const runs: [number, number][] = [];
  for (const w of [...weeks].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1];
    if (last && w === last[1] + 1) last[1] = w;
    else runs.push([w, w]);
  }
  return runs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ');
}

/**
 * Whether every routine in a program has been done for `week`. Looks at the program's most
 * recent workouts: the run of them logged for this week must cover every routine, so a program
 * run a second time isn't counted as done by the first time through.
 */
export function weekComplete(routineIds: string[], workouts: Workout[], week: number): boolean {
  if (!routineIds.length) return false;
  const ids = new Set(routineIds);
  const done = new Set<string>();
  const newestFirst = workouts.filter((w) => w.routineId && ids.has(w.routineId)).sort((a, b) => b.start - a.start);
  for (const w of newestFirst) {
    if (w.programWeek !== week) break;
    done.add(w.routineId!);
  }
  return done.size === ids.size;
}

/** The week a routine in a program starts on next: its own, or the program's. */
export function routineWeek(r: Pick<Routine, 'currentWeek'>, f: Folder & { weeks: number }): number {
  return Math.min(Math.max(1, r.currentWeek ?? currentWeek(f)), f.weeks);
}

/** The week a program is on as a whole: the furthest-behind routine's week. */
export function programWeek(f: Folder & { weeks: number }, routines: Pick<Routine, 'currentWeek'>[]): number {
  return routines.length ? Math.min(...routines.map((r) => routineWeek(r, f))) : currentWeek(f);
}

/**
 * Routines with no week of their own yet (programs from before routines moved on their own):
 * the program's week, or the week after it for routines already done for it. A routine counts
 * as done for the week when its latest workout was logged for that week.
 */
export function startingWeeks(f: Folder & { weeks: number }, routines: Routine[], workouts: Workout[]): Map<string, number> {
  const week = currentWeek(f);
  const latest = new Map<string, Workout>();
  for (const w of workouts) if (w.routineId && (latest.get(w.routineId)?.start ?? -Infinity) < w.start) latest.set(w.routineId, w);
  const out = new Map<string, number>();
  for (const r of routines) {
    if (r.currentWeek != null) continue;
    out.set(r.id, latest.get(r.id)?.programWeek === week ? Math.min(week + 1, f.weeks) : week);
  }
  return out;
}

/** A program's routines in the order to do them: earlier weeks first, then the folder's order. */
export function inProgramOrder<R extends Pick<Routine, 'order'>>(routines: R[], weekOf: (r: R) => number): R[] {
  return [...routines].sort((a, b) => weekOf(a) - weekOf(b) || a.order - b.order);
}
