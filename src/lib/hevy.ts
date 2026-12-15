// Import JSON from Hevy's public API (api.hevyapp.com/v1):
//   /workouts, /routines, /routine_folders, /exercise_templates, /body_measurements
// Files can be the raw paged responses ({ page, workouts: [...] }), bare arrays,
// single objects, or several of those at once. Hevy's ids are reused (or derived
// deterministically), so importing the same files twice updates instead of duplicating.
import { BUILTIN_EXERCISES } from '../data/exercises';
import { db, isUuid, uid } from '../db';
import type { Equipment, Exercise, ExerciseType, Folder, MeasureKey, Measurement, Muscle, Routine, SetType, Workout, WorkoutExercise, WSet } from '../types';

/* ---------------- Hevy shapes (only the fields we use) ---------------- */

interface HevySet {
  index?: number;
  type?: string;
  weight_kg?: number | null;
  reps?: number | null;
  rep_range?: { start?: number | null; end?: number | null } | null;
  distance_meters?: number | null;
  duration_seconds?: number | null;
  rpe?: number | null;
}
interface HevyExercise {
  index?: number;
  title?: string;
  notes?: string | null;
  exercise_template_id?: string;
  superset_id?: number | null;
  rest_seconds?: number | null;
  sets?: HevySet[];
}
interface HevyWorkout {
  id: string;
  title?: string;
  description?: string | null;
  routine_id?: string | null;
  start_time: string;
  end_time?: string;
  exercises?: HevyExercise[];
}
interface HevyRoutine {
  id: string;
  title?: string;
  notes?: string | null;
  folder_id?: number | null;
  exercises?: HevyExercise[];
}
interface HevyFolder {
  id: number;
  index?: number;
  title?: string;
}
type HevyMeasurement = { id?: number | string; date: string } & Record<string, unknown>;
interface HevyTemplate {
  id: string;
  title: string;
  type?: string;
  primary_muscle_group?: string;
  secondary_muscle_groups?: string[];
  equipment?: string;
  is_custom?: boolean;
}

export interface HevyImportResult {
  workouts: number;
  routines: number;
  folders: number;
  measurements: number;
  newExercises: number;
  skipped: number;
  unrecognised: number;
}

/* ---------------- helpers ---------------- */

const TYPE: Record<string, ExerciseType> = {
  weight_reps: 'weight_reps',
  reps_only: 'reps_only',
  bodyweight_reps: 'weighted_bodyweight',
  bodyweight_weighted: 'weighted_bodyweight',
  bodyweight_assisted: 'assisted_bodyweight',
  bodyweight_assisted_reps: 'assisted_bodyweight',
  floors_duration: 'duration',
  steps_duration: 'duration',
  duration: 'duration',
  weight_duration: 'weight_duration',
  distance_duration: 'distance_duration',
  short_distance_weight: 'weight_distance',
};
const SET_TYPE: Record<string, SetType> = { normal: 'normal', warmup: 'warmup', dropset: 'drop', drop: 'drop', failure: 'failure' };
const MUSCLES = new Set<Muscle>(['abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'cardio', 'chest', 'forearms', 'full_body', 'glutes', 'hamstrings', 'lats', 'lower_back', 'neck', 'quadriceps', 'shoulders', 'traps', 'triceps', 'upper_back', 'other']);
const EQUIPMENT: Record<string, Equipment> = {
  none: 'none', barbell: 'barbell', dumbbell: 'dumbbell', kettlebell: 'kettlebell', machine: 'machine', cable: 'cable',
  plate: 'plate', resistance_band: 'band', band: 'band', suspension: 'suspension', other: 'other',
};
/** Hevy built-ins whose library entry has a different name. Only for true equivalents: when Hevy has both
 *  names as separate exercises they stay separate here too. */
export const HEVY_ALIAS: Record<string, string> = {
  // Not a Hevy built-in: a custom exercise some exports carry, same movement as the machine rear delt fly.
  'Reverse Pec Deck Fly': 'rear-delt-reverse-fly-machine',
  'Band Pullaparts': 'band-pull-apart',
  'Bench Press - Close Grip (Barbell)': 'close-grip-bench-press',
  'Bulgarian Split Squat (Dumbbell)': 'bulgarian-split-squat',
  'Cable Core Pallof Press': 'pallof-press',
  'Clap Push Ups': 'clap-push-up',
  'Drag Curl': 'drag-curl-barbell',
  'Dumbbell Step Up': 'step-up-dumbbell',
  'Incline Push Ups': 'incline-push-up',
  'Kneeling Push Up': 'push-up-knees',
  'Pike Pushup': 'pike-push-up',
  'Reverse Grip Lat Pulldown (Cable)': 'lat-pulldown-reverse-grip-cable',
  'Reverse Grip Triceps Pushdown': 'reverse-grip-pushdown',
  'Ring Dips': 'ring-dip',
  'Single Arm Landmine Press (Barbell)': 'single-arm-landmine-press',
  'Behind the Back Wrist Curl (Barbell)': 'behind-the-back-wrist-curl',
  'Straight Leg Deadlift': 'stiff-leg-deadlift',
  'Seated Incline Curl (Dumbbell)': 'incline-curl-dumbbell',
  'Seated Shoulder Press (Machine)': 'shoulder-press-machine',
  'Standing Calf Raise': 'calf-raise-bodyweight',
  'Plate Front Raise': 'front-raise-plate',
  'Wide Pull Up': 'wide-grip-pull-up',
  'Leg Raise Parallel Bars': 'captains-chair-leg-raise',
  'Rope Cable Curl': 'rope-hammer-curl-cable',
  'Seated Wrist Curl (Barbell)': 'wrist-curl-barbell',
  'Single Leg Standing Calf Raise (Dumbbell)': 'single-leg-calf-raise-dumbbell',
  'Push Up - Close Grip': 'close-grip-push-up',
  'Triceps Kickback (Cable)': 'cable-kickback-triceps',
  'Hip Thrust': 'hip-thrust-bodyweight',
  'Farmers Walk': 'farmers-walk',
  'Squat (Bodyweight)': 'bodyweight-squat',
  'Meadows Rows (Barbell)': 'meadows-row-barbell',
  'Single Arm Cable Crossover': 'single-arm-cable-fly',
  'Kettlebell Shoulder Press': 'kettlebell-press',
  'Lunge': 'lunge-bodyweight',
  'Ball Slams': 'medicine-ball-slam',
  'Calf Extension (Machine)': 'calf-raise-leg-press',
  'Stair Machine (Steps)': 'stair-machine',
  'Stair Machine (Floors)': 'stair-machine',
};
/** Hevy body measurement fields -> ours. Lengths are cm on both sides; Hevy has used both `waist` and `waist_cm`. */
const MEASURE: Record<string, MeasureKey> = {
  weight_kg: 'weight', fat_percent: 'bodyFat', lean_mass_kg: 'leanMass', lean_body_mass_kg: 'leanMass', lean_mass: 'leanMass', neck: 'neck', shoulder: 'shoulders', shoulders: 'shoulders', chest: 'chest',
  left_bicep: 'leftBicep', right_bicep: 'rightBicep', left_forearm: 'leftForearm', right_forearm: 'rightForearm',
  abdomen: 'abdomen', waist: 'waist', hips: 'hips', left_thigh: 'leftThigh', right_thigh: 'rightThigh', left_calf: 'leftCalf', right_calf: 'rightCalf',
};
const measureKey = (k: string) => MEASURE[k] ?? MEASURE[k.replace(/_cm$/, '')];
const muscle = (m?: string): Muscle => (m && MUSCLES.has(m as Muscle) ? (m as Muscle) : 'other');
const n = (v: number | null | undefined) => (v == null ? undefined : Number(v));
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Same inputs -> same uuid, so re-imports land on the same rows. */
async function stableUuid(...parts: (string | number)[]) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-1', new TextEncoder().encode('hevy:' + parts.join(':')))).slice(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const idFor = async (hevyId: string | number, kind: string) => (typeof hevyId === 'string' && isUuid(hevyId) ? hevyId : stableUuid(kind, hevyId));

/** Sort whatever came in into buckets, whatever the file layout. */
type Collected = { workouts: HevyWorkout[]; routines: HevyRoutine[]; folders: HevyFolder[]; templates: HevyTemplate[]; measurements: HevyMeasurement[]; unrecognised: number };
function collect(json: unknown, into: Collected) {
  const visit = (v: unknown) => {
    if (Array.isArray(v)) return v.forEach(visit);
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.workouts)) return visit(o.workouts.map((w) => ({ __kind: 'workout', ...w })));
    if (Array.isArray(o.routines)) return visit(o.routines.map((r) => ({ __kind: 'routine', ...r })));
    if (Array.isArray(o.routine_folders)) return o.routine_folders.forEach((f) => into.folders.push(f as HevyFolder));
    if (Array.isArray(o.exercise_templates)) return o.exercise_templates.forEach((t) => into.templates.push(t as HevyTemplate));
    if (Array.isArray(o.body_measurements)) return o.body_measurements.forEach((m) => into.measurements.push(m as HevyMeasurement));
    if (o.workout && typeof o.workout === 'object') return visit({ __kind: 'workout', ...(o.workout as object) });
    if (o.routine && typeof o.routine === 'object') return visit({ __kind: 'routine', ...(o.routine as object) });
    if (o.__kind === 'workout' || (o.start_time && Array.isArray(o.exercises))) return into.workouts.push(o as unknown as HevyWorkout);
    if (o.__kind === 'routine' || ('folder_id' in o && Array.isArray(o.exercises))) return into.routines.push(o as unknown as HevyRoutine);
    if (typeof o.id === 'string' && typeof o.title === 'string' && ('primary_muscle_group' in o || 'is_custom' in o)) return into.templates.push(o as unknown as HevyTemplate);
    if (typeof o.id === 'number' && typeof o.title === 'string') return into.folders.push(o as unknown as HevyFolder);
    if (typeof o.date === 'string' && Object.keys(o).some(measureKey)) return into.measurements.push(o as HevyMeasurement);
    into.unrecognised++;
  };
  visit(json);
}

/* ---------------- import ---------------- */

export async function importHevyJSON(texts: string[]): Promise<HevyImportResult> {
  const got: Collected = { workouts: [], routines: [], folders: [], templates: [], measurements: [], unrecognised: 0 };
  for (const t of texts) {
    try {
      collect(JSON.parse(t.replace(/^﻿/, '')), got);
    } catch {
      got.unrecognised++;
    }
  }
  if (!got.workouts.length && !got.routines.length && !got.folders.length && !got.templates.length && !got.measurements.length)
    throw new Error("Couldn't find any Hevy workouts, routines, folders, exercises or measurements in those files.");

  // ---- exercises: Hevy template id -> our exercise id
  const templates = new Map(got.templates.map((t) => [t.id, t]));
  const stored = await db.exercises.toArray();
  const byName = new Map<string, Exercise>();
  const byId = new Map(BUILTIN_EXERCISES.map((e) => [e.id, e]));
  for (const e of [...BUILTIN_EXERCISES, ...stored]) byName.set(norm(e.name), e);
  const saved = ((await db.meta.get('hevyTemplateMap'))?.value as Record<string, string> | undefined) ?? {};
  const templateMap = new Map<string, string>(Object.entries(saved));
  const created: Exercise[] = [];

  const guessType = (sets: HevySet[] = []): ExerciseType => {
    const has = (k: keyof HevySet) => sets.some((s) => s[k] != null);
    if (has('distance_meters')) return has('weight_kg') ? 'weight_distance' : 'distance_duration';
    if (has('duration_seconds')) return has('weight_kg') ? 'weight_duration' : 'duration';
    return has('weight_kg') ? 'weight_reps' : 'reps_only';
  };

  const resolve = (he: HevyExercise): string => {
    const tid = he.exercise_template_id ?? '';
    if (tid && templateMap.has(tid)) return templateMap.get(tid)!;
    const tpl = templates.get(tid);
    const title = tpl?.title ?? he.title ?? 'Unknown Exercise';
    // An alias wins over a custom exercise of the same name left by an earlier import.
    let ex = (HEVY_ALIAS[title] ? byId.get(HEVY_ALIAS[title]) : undefined) ?? byName.get(norm(title));
    if (!ex) {
      ex = {
        id: uid(),
        name: title,
        type: (tpl?.type && TYPE[tpl.type]) || guessType(he.sets),
        equipment: (tpl?.equipment && EQUIPMENT[tpl.equipment]) || 'other',
        primary: muscle(tpl?.primary_muscle_group),
        secondary: (tpl?.secondary_muscle_groups ?? []).map(muscle).filter((m) => m !== 'other'),
        custom: true,
      };
      byName.set(norm(title), ex);
      created.push(ex);
    }
    if (tid) templateMap.set(tid, ex.id);
    return ex.id;
  };
  // Templates on their own (e.g. only exercise_templates.json) still create custom exercises.
  for (const t of got.templates) if (t.is_custom) resolve({ exercise_template_id: t.id, title: t.title });

  const convertExercises = async (list: HevyExercise[] = [], parentId: string, asRoutine: boolean): Promise<WorkoutExercise[]> => {
    const sorted = list.slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    const out: WorkoutExercise[] = [];
    for (const [i, he] of sorted.entries()) {
      const weId = await stableUuid(parentId, 'ex', i);
      const sets: WSet[] = [];
      for (const [j, s] of (he.sets ?? []).slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).entries()) {
        const reps = n(s.reps) ?? (asRoutine ? n(s.rep_range?.start) : undefined);
        const top = asRoutine ? n(s.rep_range?.end) : undefined;
        sets.push({
          id: await stableUuid(parentId, 'set', i, j),
          type: SET_TYPE[s.type ?? 'normal'] ?? 'normal',
          weight: n(s.weight_kg),
          reps,
          ...(top != null && (reps == null || top > reps) ? { repsMax: top } : {}),
          distance: s.distance_meters != null ? s.distance_meters / 1000 : undefined,
          duration: n(s.duration_seconds),
          rpe: n(s.rpe),
          done: !asRoutine,
        });
      }
      out.push({ id: weId, exerciseId: resolve(he), notes: he.notes ?? '', restSec: n(he.rest_seconds) ?? 90, supersetId: he.superset_id ?? null, sets });
    }
    return out;
  };

  // ---- folders
  const folders: Folder[] = [];
  for (const [i, f] of got.folders.entries()) folders.push({ id: await idFor(f.id, 'folder'), name: f.title || 'Folder', order: f.index ?? i });

  // ---- routines
  const routines: Routine[] = [];
  const existingRoutines = await db.routines.count();
  // Hevy's API has no routine position and lists them newest first, the reverse of how the app shows them.
  for (const [i, r] of got.routines.slice().reverse().entries()) {
    const id = await idFor(r.id, 'routine');
    routines.push({
      id,
      name: r.title || 'Routine',
      notes: r.notes ?? '',
      folderId: r.folder_id != null ? await idFor(r.folder_id, 'folder') : null,
      order: existingRoutines + i,
      exercises: await convertExercises(r.exercises, id, true),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }
  // Routines pointing at a folder that wasn't in the files: keep them, unfiled.
  const folderIds = new Set([...folders.map((f) => f.id), ...(await db.folders.toCollection().primaryKeys())]);
  for (const r of routines) if (r.folderId && !folderIds.has(r.folderId)) r.folderId = null;

  // ---- workouts (skip ones that already exist under another id, e.g. from a CSV import)
  const existing = await db.workouts.toArray();
  const existingKey = new Map(existing.map((w) => [`${Math.floor(w.start / 60000)}|${w.name}`, w.id]));
  const routineIds = new Set([...routines.map((r) => r.id), ...(await db.routines.toCollection().primaryKeys())]);
  const workouts: Workout[] = [];
  let skipped = 0;
  for (const w of got.workouts) {
    const start = Date.parse(w.start_time);
    if (Number.isNaN(start)) {
      skipped++;
      continue;
    }
    const id = await idFor(w.id, 'workout');
    const name = w.title || 'Workout';
    const dupe = existingKey.get(`${Math.floor(start / 60000)}|${name}`);
    if (dupe && dupe !== id) {
      skipped++;
      continue;
    }
    const exercises = (await convertExercises(w.exercises, id, false)).filter((e) => e.sets.length);
    const routineId = w.routine_id ? await idFor(w.routine_id, 'routine') : null;
    workouts.push({
      id,
      name,
      notes: w.description ?? '',
      start,
      end: Math.max(start, Date.parse(w.end_time ?? '') || start + 3600000),
      routineId: routineId && routineIds.has(routineId) ? routineId : null,
      exercises,
      exerciseIds: [...new Set(exercises.map((e) => e.exerciseId))],
    });
  }

  // ---- body measurements (one per day; skip days that already have an entry from elsewhere)
  const existingMeasures = await db.measurements.toArray();
  const dayOf = (t: number) => new Date(t).toDateString();
  const measuredDays = new Map(existingMeasures.map((m) => [dayOf(m.date), m.id]));
  const measurements: Measurement[] = [];
  for (const m of got.measurements) {
    const [y, mo, d] = m.date.slice(0, 10).split('-').map(Number);
    if (!y || !mo || !d) {
      got.unrecognised++;
      continue;
    }
    const date = new Date(y, mo - 1, d, 12).getTime();
    const id = await idFor(m.id ?? m.date, 'measurement');
    const other = measuredDays.get(dayOf(date));
    if (other && other !== id) {
      skipped++;
      continue;
    }
    const values: Measurement['values'] = {};
    for (const [k, v] of Object.entries(m)) {
      const key = measureKey(k);
      if (key && typeof v === 'number' && Number.isFinite(v)) values[key] = Math.round(v * 100) / 100;
    }
    if (!Object.keys(values).length) continue;
    measuredDays.set(dayOf(date), id);
    measurements.push({ id, date, values });
  }

  // Re-imports overwrite rows that may already exist (and be synced). Keep their local bookkeeping and the
  // fields Hevy doesn't know about; without syncedAt and dirty carried over, the change hook would skip them
  // (a write that drops either looks like it came from sync).
  const keep = async <T extends { id: string }>(table: { bulkGet(keys: string[]): Promise<(T | undefined)[]> }, rows: T[], fields: (keyof T)[]) => {
    const old = await table.bulkGet(rows.map((r) => r.id));
    rows.forEach((r, i) => {
      const o = old[i];
      if (o) for (const f of fields) if (o[f] !== undefined) r[f] = o[f];
    });
  };

  await db.transaction('rw', [db.exercises, db.folders, db.routines, db.workouts, db.measurements, db.meta], async () => {
    await keep(db.folders, folders, ['syncedAt', 'dirty', 'order', 'collapsed']);
    await keep(db.routines, routines, ['syncedAt', 'dirty', 'order', 'createdAt']);
    await keep(db.workouts, workouts, ['syncedAt', 'dirty', 'healthSyncedAt']);
    await keep(db.measurements, measurements, ['syncedAt', 'dirty']);
    if (created.length) await db.exercises.bulkPut(created);
    if (folders.length) await db.folders.bulkPut(folders);
    if (routines.length) await db.routines.bulkPut(routines);
    if (workouts.length) await db.workouts.bulkPut(workouts);
    if (measurements.length) await db.measurements.bulkPut(measurements);
    await db.meta.put({ key: 'hevyTemplateMap', value: Object.fromEntries(templateMap) });
  });

  return { workouts: workouts.length, routines: routines.length, folders: folders.length, measurements: measurements.length, newExercises: created.length, skipped, unrecognised: got.unrecognised };
}
