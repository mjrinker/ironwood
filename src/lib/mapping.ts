// Local (camelCase, nested, epoch ms) <-> server (snake_case, ISO dates) shapes.
import type { Exercise, Folder, Gym, Supplement, LoadRule, MeasureKey, Measurement, Routine, Workout, WorkoutExercise, WSet } from '../types';

import { intakeIn, intakeOut, readNutrients } from './intake.ts';
import { normalRange } from './progression.ts';

const iso = (ms: number | null | undefined) => (ms == null ? null : new Date(ms).toISOString());
const ms = (s: string | null | undefined) => (s ? Date.parse(s) : undefined);
const num = (v: unknown) => (v == null ? undefined : Number(v));

/* ---------------- to server ---------------- */

function setOut(s: WSet, kind: 'workout' | 'routine') {
  // Typed backwards (12–8) or the same at both ends (8–8): store it the right way round.
  if (kind === 'routine') s = normalRange(s);
  return {
    id: s.id,
    type: s.type,
    weight_kg: s.weight ?? null,
    reps: s.reps ?? null,
    distance_km: s.distance ?? null,
    duration_seconds: s.duration != null ? Math.round(s.duration) : null,
    rpe: s.rpe ?? null,
    rest_seconds: s.rest ?? null,
    ...(kind === 'workout'
      ? { myo_reps: s.myoReps?.length ? s.myoReps : null }
      : {
          load_mode: s.load?.mode ?? null,
          load_value: s.load && 'value' in s.load ? s.load.value : null,
          myo_kind: s.myo?.kind ?? null,
          myo_count: s.myo?.count ?? null,
          myo_reps: s.myo?.reps ?? null,
          reps_max: s.repsMax ?? null,
        }),
  };
}

function exercisesOut(list: WorkoutExercise[], kind: 'workout' | 'routine') {
  return list.map((we) => ({
    id: we.id,
    exercise_id: we.exerciseId,
    notes: we.notes ?? '',
    rest_seconds: we.restSec ?? 0,
    superset_id: we.supersetId ?? null,
    sets: we.sets.map((s) => setOut(s, kind)),
  }));
}

export function workoutOut(w: Workout, deletedAt?: number) {
  return {
    id: w.id,
    name: w.name,
    notes: w.notes ?? '',
    started_at: iso(w.start),
    ended_at: iso(w.end),
    routine_id: w.routineId ?? null,
    program_week: w.programWeek ?? null,
    health_synced_at: iso(w.healthSyncedAt),
    deleted_at: iso(deletedAt),
    intake: intakeOut(w.intake),
    exercises: exercisesOut(w.exercises, 'workout'),
  };
}

export function routineOut(r: Routine, deletedAt?: number) {
  return {
    id: r.id,
    name: r.name,
    notes: r.notes ?? '',
    folder_id: r.folderId ?? null,
    position: r.order ?? 0,
    progression: !!r.progression,
    current_week: r.currentWeek ?? null,
    deleted_at: iso(deletedAt),
    exercises: exercisesOut(r.exercises, 'routine'),
    variants: (r.variants ?? []).map((v) => ({ from_week: v.from, to_week: v.to, exercises: exercisesOut(v.exercises, 'routine') })),
  };
}

export function gymOut(g: Gym, deletedAt?: number) {
  return { id: g.id, name: g.name, position: g.order ?? 0, config: g.config, deleted_at: iso(deletedAt) };
}

export function supplementOut(x: Supplement, deletedAt?: number) {
  return { id: x.id, kind: x.kind, brand: x.brand, product: x.product, serving: x.serving, servings: x.servings, per: x.per, position: x.order ?? 0, deleted_at: iso(deletedAt) };
}

export function supplementIn(r: Row): Supplement {
  return {
    id: r.id,
    kind: r.kind,
    brand: r.brand ?? '',
    product: r.product ?? '',
    serving: r.serving ?? '',
    servings: Number(r.servings ?? 1),
    per: readNutrients(r.per),
    order: r.position ?? 0,
  };
}

export function gymIn(r: Row): Gym {
  return { id: r.id, name: r.name, order: r.position ?? 0, config: r.config };
}

export function folderOut(f: Folder, deletedAt?: number) {
  return {
    id: f.id,
    name: f.name,
    position: f.order ?? 0,
    collapsed: !!f.collapsed,
    weeks: f.weeks ?? null,
    current_week: f.weeks ? (f.currentWeek ?? 1) : null,
    archived_at: iso(f.archivedAt ?? undefined),
    progression: !!f.progression,
    deleted_at: iso(deletedAt),
  };
}

export function exerciseOut(e: Exercise, deletedAt?: number) {
  return {
    id: e.id,
    name: e.name,
    type: e.type,
    equipment: e.equipment,
    primary_muscle: e.primary,
    secondary_muscles: e.secondary,
    deleted_at: iso(deletedAt),
  };
}

export const MEASURE_COLUMN: Record<MeasureKey, string> = {
  weight: 'weight_kg',
  bodyFat: 'body_fat_pct',
  leanMass: 'lean_mass_kg',
  neck: 'neck_cm',
  shoulders: 'shoulders_cm',
  chest: 'chest_cm',
  leftBicep: 'left_bicep_cm',
  rightBicep: 'right_bicep_cm',
  leftForearm: 'left_forearm_cm',
  rightForearm: 'right_forearm_cm',
  abdomen: 'abdomen_cm',
  waist: 'waist_cm',
  hips: 'hips_cm',
  leftThigh: 'left_thigh_cm',
  rightThigh: 'right_thigh_cm',
  leftCalf: 'left_calf_cm',
  rightCalf: 'right_calf_cm',
};

export function measurementOut(m: Measurement, deletedAt?: number) {
  const out: Record<string, unknown> = { id: m.id, measured_at: iso(m.date), deleted_at: iso(deletedAt) };
  for (const [k, col] of Object.entries(MEASURE_COLUMN)) out[col] = m.values[k as MeasureKey] ?? null;
  return out;
}

/* ---------------- from server ---------------- */

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function setRulesIn(s: Row): Partial<WSet> {
  const out: Partial<WSet> = {};
  if (s.load_mode) out.load = (s.load_mode === 'same' ? { mode: 'same' } : { mode: s.load_mode, value: Number(s.load_value) }) as LoadRule;
  if (s.myo_kind) out.myo = { kind: s.myo_kind, count: Number(s.myo_count), ...(s.myo_reps != null && !Array.isArray(s.myo_reps) ? { reps: Number(s.myo_reps) } : {}) };
  else if (Array.isArray(s.myo_reps) && s.myo_reps.length) out.myoReps = s.myo_reps.map(Number);
  if (s.reps_max != null) out.repsMax = Number(s.reps_max);
  return out;
}

function setsIn(rows: Row[] | undefined, done: boolean): WSet[] {
  return (rows ?? [])
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((s) => ({
      id: s.id,
      type: s.type,
      weight: num(s.weight_kg),
      reps: num(s.reps),
      distance: num(s.distance_km),
      duration: num(s.duration_seconds),
      rpe: num(s.rpe),
      rest: num(s.rest_seconds),
      ...setRulesIn(s),
      done,
    }));
}

function exercisesIn(rows: Row[] | undefined, setsKey: string, done: boolean): WorkoutExercise[] {
  return (rows ?? [])
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((e) => ({
      id: e.id,
      exerciseId: e.exercise_id,
      notes: e.notes ?? '',
      restSec: e.rest_seconds ?? 0,
      supersetId: e.superset_id ?? null,
      sets: setsIn(e[setsKey], done),
    }));
}

export function workoutIn(r: Row): Workout {
  const exercises = exercisesIn(r.workout_exercises, 'workout_sets', true);
  const intake = intakeIn(r.intake);
  return {
    id: r.id,
    name: r.name,
    notes: r.notes ?? '',
    start: ms(r.started_at)!,
    end: ms(r.ended_at)!,
    routineId: r.routine_id ?? null,
    ...(r.program_week != null ? { programWeek: r.program_week } : {}),
    healthSyncedAt: ms(r.health_synced_at),
    ...(intake ? { intake } : {}),
    exercises,
    exerciseIds: [...new Set(exercises.map((e) => e.exerciseId))],
  };
}

/** A routine's rows split into its usual list and its week variants. */
function routineExercisesIn(rows: Row[]): Pick<Routine, 'exercises' | 'variants'> {
  const groups = new Map<string, Row[]>();
  for (const e of rows) {
    const k = e.week_from == null ? '' : `${e.week_from}-${e.week_to}`;
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  const variants = [...groups.entries()]
    .filter(([k]) => k)
    .map(([k, list]) => {
      const [from, to] = k.split('-').map(Number);
      return { from, to, exercises: exercisesIn(list, 'routine_sets', false) };
    })
    .sort((a, b) => a.from - b.from);
  return { exercises: exercisesIn(groups.get('') ?? [], 'routine_sets', false), ...(variants.length ? { variants } : {}) };
}

export function routineIn(r: Row): Routine {
  return {
    id: r.id,
    name: r.name,
    notes: r.notes ?? '',
    folderId: r.folder_id ?? null,
    order: r.position ?? 0,
    ...(r.progression ? { progression: true } : {}),
    ...(r.current_week != null ? { currentWeek: r.current_week } : {}),
    ...routineExercisesIn(r.routine_exercises ?? []),
    createdAt: ms(r.created_at)!,
    updatedAt: ms(r.updated_at)!,
  };
}

export function folderIn(r: Row): Folder {
  return { id: r.id, name: r.name, order: r.position ?? 0, collapsed: !!r.collapsed, weeks: r.weeks ?? null, currentWeek: r.current_week ?? null, ...(r.archived_at ? { archivedAt: Date.parse(r.archived_at) } : {}), ...(r.progression ? { progression: true } : {}) };
}

export function exerciseIn(r: Row): Exercise {
  return {
    id: r.id,
    name: r.name,
    type: r.type,
    equipment: r.equipment,
    primary: r.primary_muscle,
    secondary: r.secondary_muscles ?? [],
    custom: r.owner_id != null,
  };
}

export function measurementIn(r: Row): Measurement {
  const values: Measurement['values'] = {};
  for (const [k, col] of Object.entries(MEASURE_COLUMN)) if (r[col] != null) values[k as MeasureKey] = Number(r[col]);
  return { id: r.id, date: ms(r.measured_at)!, values };
}
