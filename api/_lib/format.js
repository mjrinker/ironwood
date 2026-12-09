// @ts-check
// Ironwood's internal rows <-> the public API's JSON, which follows Hevy's public API
// (api.hevyapp.com/v1) wherever the two overlap, so tools written for one work with the other.

export class ApiError extends Error {
  /** @param {number} status @param {string} message */
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** @typedef {Record<string, any>} Obj */

const SET_TYPES_OUT = /** @type {Record<string, string>} */ ({ normal: 'normal', warmup: 'warmup', drop: 'dropset', failure: 'failure' });
const SET_TYPES_IN = /** @type {Record<string, string>} */ ({ normal: 'normal', warmup: 'warmup', dropset: 'drop', drop: 'drop', failure: 'failure' });

// Exercise types: ours -> Hevy's names.
const TYPE_OUT = /** @type {Record<string, string>} */ ({
  weight_reps: 'weight_reps',
  reps_only: 'reps_only',
  weighted_bodyweight: 'bodyweight_weighted',
  assisted_bodyweight: 'bodyweight_assisted',
  duration: 'duration',
  weight_duration: 'weight_duration',
  distance_duration: 'distance_duration',
  weight_distance: 'short_distance_weight',
});
const TYPE_IN = /** @type {Record<string, string>} */ ({
  ...Object.fromEntries(Object.entries(TYPE_OUT).map(([ours, hevy]) => [hevy, ours])),
  ...Object.fromEntries(Object.keys(TYPE_OUT).map((t) => [t, t])),
  bodyweight_reps: 'weighted_bodyweight',
  bodyweight_assisted_reps: 'assisted_bodyweight',
});
const EQUIPMENT_OUT = /** @type {Record<string, string>} */ ({ band: 'resistance_band' });
const EQUIPMENT = ['none', 'barbell', 'dumbbell', 'kettlebell', 'machine', 'cable', 'plate', 'band', 'suspension', 'other'];
const MUSCLES = [
  'abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'cardio', 'chest', 'forearms', 'full_body', 'glutes',
  'hamstrings', 'lats', 'lower_back', 'neck', 'quadriceps', 'shoulders', 'traps', 'triceps', 'upper_back', 'other',
];
// Measurement columns: ours -> API field.
const MEASURE_OUT = /** @type {Record<string, string>} */ ({
  weight_kg: 'weight_kg',
  body_fat_pct: 'fat_percent',
  neck_cm: 'neck_cm',
  shoulders_cm: 'shoulder_cm',
  chest_cm: 'chest_cm',
  left_bicep_cm: 'left_bicep_cm',
  right_bicep_cm: 'right_bicep_cm',
  left_forearm_cm: 'left_forearm_cm',
  right_forearm_cm: 'right_forearm_cm',
  abdomen_cm: 'abdomen_cm',
  waist_cm: 'waist_cm',
  hips_cm: 'hips_cm',
  left_thigh_cm: 'left_thigh_cm',
  right_thigh_cm: 'right_thigh_cm',
  left_calf_cm: 'left_calf_cm',
  right_calf_cm: 'right_calf_cm',
});

/** @param {unknown} v */
const num = (v) => (v == null ? null : Number(v));
/** @param {unknown} v */
const iso = (v) => (v == null ? null : new Date(/** @type {string} */ (v)).toISOString());

/* ---------------- out ---------------- */

/** @param {Obj} s @param {number} i */
function setOut(s, i) {
  return {
    index: i,
    type: SET_TYPES_OUT[s.type] ?? 'normal',
    weight_kg: num(s.weight_kg),
    reps: num(s.reps),
    distance_meters: s.distance_km == null ? null : Math.round(Number(s.distance_km) * 1000 * 10) / 10,
    duration_seconds: num(s.duration_seconds),
    rpe: num(s.rpe),
  };
}

/** @param {Obj[]} list */
function exercisesOut(list) {
  return (list ?? []).map((e, i) => ({
    index: i,
    title: e.exercise_name,
    notes: e.notes ?? '',
    exercise_template_id: e.exercise_id,
    superset_id: e.superset_id ?? null,
    rest_seconds: num(e.rest_seconds),
    sets: (e.sets ?? []).map(setOut),
  }));
}

/** @param {Obj} w */
export function workoutOut(w) {
  return {
    id: w.id,
    title: w.name,
    description: w.notes ?? '',
    routine_id: w.routine_id ?? null,
    start_time: iso(w.started_at),
    end_time: iso(w.ended_at),
    updated_at: iso(w.updated_at),
    created_at: iso(w.created_at),
    exercises: exercisesOut(w.exercises),
  };
}

/** @param {Obj} r */
export function routineOut(r) {
  return {
    id: r.id,
    title: r.name,
    notes: r.notes ?? '',
    folder_id: r.folder_id ?? null,
    index: r.position ?? 0,
    updated_at: iso(r.updated_at),
    created_at: iso(r.created_at),
    exercises: exercisesOut(r.exercises),
  };
}

/** @param {Obj} f */
export function folderOut(f) {
  return { id: f.id, index: f.position ?? 0, title: f.name, updated_at: iso(f.updated_at), created_at: iso(f.created_at) };
}

/** @param {Obj} x */
export function exerciseOut(x) {
  return {
    id: x.id,
    title: x.name,
    type: TYPE_OUT[x.type] ?? x.type,
    primary_muscle_group: x.primary_muscle,
    secondary_muscle_groups: x.secondary_muscles ?? [],
    equipment: EQUIPMENT_OUT[x.equipment] ?? x.equipment,
    is_custom: x.owner_id != null,
  };
}

/** @param {Obj} m */
export function measurementOut(m) {
  /** @type {Obj} */
  const out = { id: m.id, date: localDate(m.measured_at), measured_at: iso(m.measured_at) };
  for (const [col, key] of Object.entries(MEASURE_OUT)) out[key] = num(m[col]);
  out.updated_at = iso(m.updated_at);
  out.created_at = iso(m.created_at);
  return out;
}

/** @param {unknown} v */
function localDate(v) {
  return v == null ? null : new Date(/** @type {string} */ (v)).toISOString().slice(0, 10);
}

/* ---------------- in ---------------- */

/** @param {unknown} v @param {string} what @returns {Obj} */
function obj(v, what) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ApiError(400, `${what} must be an object`);
  return /** @type {Obj} */ (v);
}

/** @param {unknown} v @param {string} what @param {{ min?: number, max?: number, int?: boolean }} [o] */
function optNum(v, what, o = {}) {
  if (v == null || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new ApiError(400, `${what} must be a number`);
  if (o.int && !Number.isInteger(n)) throw new ApiError(400, `${what} must be a whole number`);
  if (o.min != null && n < o.min) throw new ApiError(400, `${what} must be at least ${o.min}`);
  if (o.max != null && n > o.max) throw new ApiError(400, `${what} must be at most ${o.max}`);
  return n;
}

/** @param {unknown} v @param {string} what @param {number} max @param {string} [fallback] */
function str(v, what, max, fallback) {
  if (v == null || v === '') {
    if (fallback != null) return fallback;
    throw new ApiError(400, `${what} is required`);
  }
  if (typeof v !== 'string') throw new ApiError(400, `${what} must be a string`);
  if (v.length > max) throw new ApiError(400, `${what} must be at most ${max} characters`);
  return v;
}

/** @param {unknown} v @param {string} what */
function time(v, what) {
  if (typeof v !== 'string' && typeof v !== 'number') throw new ApiError(400, `${what} is required (ISO 8601)`);
  const t = new Date(v);
  if (Number.isNaN(t.getTime())) throw new ApiError(400, `${what} is not a valid date`);
  return t.toISOString();
}

/** @param {unknown} list @param {string} what @param {boolean} routine @param {() => string} id */
function exercisesIn(list, what, routine, id) {
  if (list == null) return [];
  if (!Array.isArray(list)) throw new ApiError(400, `${what}.exercises must be an array`);
  if (list.length > 100) throw new ApiError(400, `${what} can have at most 100 exercises`);
  return list.map((raw, i) => {
    const e = obj(raw, `${what}.exercises[${i}]`);
    const at = `${what}.exercises[${i}]`;
    const sets = e.sets ?? [];
    if (!Array.isArray(sets)) throw new ApiError(400, `${at}.sets must be an array`);
    if (sets.length > 100) throw new ApiError(400, `${at} can have at most 100 sets`);
    return {
      id: id(),
      exercise_id: str(e.exercise_template_id, `${at}.exercise_template_id`, 80),
      notes: str(e.notes, `${at}.notes`, 2000, ''),
      rest_seconds: optNum(e.rest_seconds, `${at}.rest_seconds`, { min: 0, max: 3600, int: true }) ?? 0,
      superset_id: optNum(e.superset_id, `${at}.superset_id`, { min: 0, int: true }),
      sets: sets.map((rawSet, j) => {
        const s = obj(rawSet, `${at}.sets[${j}]`);
        const sat = `${at}.sets[${j}]`;
        const type = SET_TYPES_IN[s.type ?? 'normal'];
        if (!type) throw new ApiError(400, `${sat}.type must be one of normal, warmup, dropset, failure`);
        const range = s.rep_range && typeof s.rep_range === 'object' ? s.rep_range : null;
        const meters = optNum(s.distance_meters, `${sat}.distance_meters`, { min: 0 });
        return {
          id: id(),
          type,
          weight_kg: optNum(s.weight_kg, `${sat}.weight_kg`, { min: -1000, max: 10000 }),
          reps: optNum(s.reps ?? (routine ? range?.start : null), `${sat}.reps`, { min: 0, max: 100000, int: true }),
          distance_km: meters == null ? null : meters / 1000,
          duration_seconds: optNum(s.duration_seconds, `${sat}.duration_seconds`, { min: 0, max: 86400 * 7, int: true }),
          rpe: optNum(s.rpe, `${sat}.rpe`, { min: 1, max: 10 }),
        };
      }),
    };
  });
}

/** Body of POST/PUT /workouts: `{ workout: {...} }` (or the workout itself). */
export function workoutIn(/** @type {any} */ body, /** @type {string} */ wid, /** @type {() => string} */ id) {
  const w = obj(body?.workout ?? body, 'workout');
  const start = time(w.start_time, 'workout.start_time');
  const end = w.end_time == null ? start : time(w.end_time, 'workout.end_time');
  if (end < start) throw new ApiError(400, 'workout.end_time must not be before start_time');
  return {
    id: wid,
    name: str(w.title, 'workout.title', 120, 'Workout'),
    notes: str(w.description, 'workout.description', 5000, ''),
    started_at: start,
    ended_at: end,
    routine_id: w.routine_id == null ? null : str(w.routine_id, 'workout.routine_id', 80),
    exercises: exercisesIn(w.exercises, 'workout', false, id),
  };
}

/** Body of POST/PUT /routines: `{ routine: {...} }`. */
export function routineIn(/** @type {any} */ body, /** @type {string} */ rid, /** @type {() => string} */ id) {
  const r = obj(body?.routine ?? body, 'routine');
  return {
    id: rid,
    name: str(r.title, 'routine.title', 120),
    notes: str(r.notes, 'routine.notes', 5000, ''),
    folder_id: r.folder_id == null ? null : str(String(r.folder_id), 'routine.folder_id', 80),
    position: optNum(r.index, 'routine.index', { min: 0, int: true }) ?? 0,
    exercises: exercisesIn(r.exercises, 'routine', true, id),
  };
}

/** Body of POST/PUT /routine_folders: `{ routine_folder: { title } }`. */
export function folderIn(/** @type {any} */ body, /** @type {string} */ fid) {
  const f = obj(body?.routine_folder ?? body, 'routine_folder');
  return { id: fid, name: str(f.title, 'routine_folder.title', 80), position: optNum(f.index, 'routine_folder.index', { min: 0, int: true }) ?? 0 };
}

/** Body of POST/PUT /exercise_templates: `{ exercise: {...} }`, Hevy's names or ours. */
export function exerciseIn(/** @type {any} */ body, /** @type {string} */ eid) {
  const e = obj(body?.exercise ?? body, 'exercise');
  const type = TYPE_IN[e.exercise_type ?? e.type ?? 'weight_reps'];
  if (!type) throw new ApiError(400, `exercise.exercise_type must be one of ${Object.values(TYPE_OUT).join(', ')}`);
  let equipment = e.equipment_category ?? e.equipment ?? 'none';
  if (equipment === 'resistance_band') equipment = 'band';
  if (!EQUIPMENT.includes(equipment)) throw new ApiError(400, `exercise.equipment_category must be one of ${EQUIPMENT.join(', ')}`);
  const primary = e.muscle_group ?? e.primary_muscle_group ?? 'other';
  if (!MUSCLES.includes(primary)) throw new ApiError(400, `exercise.muscle_group must be one of ${MUSCLES.join(', ')}`);
  const others = e.other_muscles ?? e.secondary_muscle_groups ?? [];
  if (!Array.isArray(others) || others.some((m) => !MUSCLES.includes(m))) throw new ApiError(400, 'exercise.other_muscles must be a list of muscle groups');
  return { id: eid, name: str(e.title, 'exercise.title', 120), type, equipment, primary_muscle: primary, secondary_muscles: others.filter((m) => m !== primary) };
}

/** Body of POST/PUT /body_measurements: the measurement itself, or `{ body_measurement: {...} }`. */
export function measurementIn(/** @type {any} */ body, /** @type {string} */ mid) {
  const m = obj(body?.body_measurement ?? body, 'body_measurement');
  /** @type {Obj} */
  const out = { id: mid };
  if (m.measured_at != null) out.measured_at = time(m.measured_at, 'measured_at');
  else if (typeof m.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.date)) out.measured_at = `${m.date}T12:00:00.000Z`;
  else if (m.date != null) throw new ApiError(400, 'date must look like 2026-12-09');
  else out.measured_at = new Date().toISOString();
  let any = false;
  for (const [col, key] of Object.entries(MEASURE_OUT)) {
    const raw = m[key] ?? m[col];
    const v = optNum(raw, key, { min: 0, max: col === 'body_fat_pct' ? 100 : 1000 });
    out[col] = v;
    if (v != null) any = true;
  }
  if (!any) throw new ApiError(400, 'at least one measurement value is required');
  return out;
}
