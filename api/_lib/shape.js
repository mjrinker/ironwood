// @ts-check
// Database rows (snake_case JSON from the api_* SQL functions) <-> GraphQL objects and inputs.
// Units match the app: kg, km in the database (meters in the API), cm, seconds.

import { GraphQLError } from 'graphql';

/** @typedef {Record<string, any>} Obj */
/** @typedef {{ routine: (id: string) => Promise<Obj | null>, folder: (id: string) => Promise<Obj | null> }} Loaders */

/** @param {string} message @param {string} [code] */
export const userError = (message, code = 'BAD_USER_INPUT') => new GraphQLError(message, { extensions: { code } });
/** @param {string} what */
export const notFound = (what) => userError(`${what} not found`, 'NOT_FOUND');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** @param {unknown} id */
export const isUuid = (id) => typeof id === 'string' && UUID.test(id);

/** @param {unknown} v */
const num = (v) => (v == null ? null : Number(v));
/** @param {unknown} v */
const iso = (v) => (v == null ? null : new Date(/** @type {string} */ (v)).toISOString());
/** @param {string | null | undefined} v */
const up = (v) => (v == null ? v : v.toUpperCase());

const SET_OUT = /** @type {Record<string, string>} */ ({ normal: 'NORMAL', warmup: 'WARMUP', drop: 'DROPSET', failure: 'FAILURE' });
const SET_IN = /** @type {Record<string, string>} */ ({ NORMAL: 'normal', WARMUP: 'warmup', DROPSET: 'drop', FAILURE: 'failure' });
const LOAD_OUT = /** @type {Record<string, string>} */ ({ same: 'SAME', percent: 'PERCENT', delta: 'DELTA_KG', rpe: 'RPE', rir: 'RIR' });
const LOAD_IN = /** @type {Record<string, [string, number, number] | [string]>} */ ({
  SAME: ['same'],
  PERCENT: ['percent', -95, 500],
  DELTA_KG: ['delta', -500, 500],
  RPE: ['rpe', 1, 10],
  RIR: ['rir', 0, 10],
});
const MYO_OUT = /** @type {Record<string, string>} */ ({ mini: 'MINI_SETS', extra: 'EXTRA_REPS' });
const MYO_IN = /** @type {Record<string, string>} */ ({ MINI_SETS: 'mini', EXTRA_REPS: 'extra' });

/** GraphQL field -> measurements column. */
export const MEASURES = /** @type {Record<string, string>} */ ({
  weightKg: 'weight_kg',
  bodyFatPercent: 'body_fat_pct',
  leanBodyMassKg: 'lean_mass_kg',
  neckCm: 'neck_cm',
  shouldersCm: 'shoulders_cm',
  chestCm: 'chest_cm',
  leftBicepCm: 'left_bicep_cm',
  rightBicepCm: 'right_bicep_cm',
  leftForearmCm: 'left_forearm_cm',
  rightForearmCm: 'right_forearm_cm',
  abdomenCm: 'abdomen_cm',
  waistCm: 'waist_cm',
  hipsCm: 'hips_cm',
  leftThighCm: 'left_thigh_cm',
  rightThighCm: 'right_thigh_cm',
  leftCalfCm: 'left_calf_cm',
  rightCalfCm: 'right_calf_cm',
});

/* ---------------- out ---------------- */

/** @param {Obj} x */
export function exerciseOut(x) {
  return {
    id: x.id,
    title: x.name,
    type: up(x.type),
    equipment: up(x.equipment),
    primaryMuscleGroup: up(x.primary_muscle),
    secondaryMuscleGroups: (x.secondary_muscles ?? []).map(up),
    isCustom: x.owner_id != null,
  };
}

/** @param {Obj} s @param {number} i */
function setOut(s, i) {
  return {
    index: i,
    type: SET_OUT[s.type] ?? 'NORMAL',
    weightKg: num(s.weight_kg),
    reps: num(s.reps),
    distanceMeters: s.distance_km == null ? null : Math.round(Number(s.distance_km) * 10000) / 10,
    durationSeconds: num(s.duration_seconds),
    rpe: num(s.rpe),
    restSeconds: num(s.rest_seconds) ?? null,
    myoReps: Array.isArray(s.myo_reps) ? s.myo_reps.map(Number) : null,
    repsMax: num(s.reps_max) ?? null,
    load: s.load_mode ? { mode: LOAD_OUT[s.load_mode], value: num(s.load_value) } : null,
    myo: s.myo_kind ? { kind: MYO_OUT[s.myo_kind], count: s.myo_count, reps: Array.isArray(s.myo_reps) ? null : num(s.myo_reps) } : null,
  };
}

/** @param {Obj[]} list */
function exercisesOut(list) {
  return (list ?? []).map((e, i) => ({
    index: i,
    exercise: exerciseOut(e.exercise ?? { id: e.exercise_id, name: e.exercise_name, type: 'weight_reps', equipment: 'other', primary_muscle: 'other' }),
    notes: e.notes ?? '',
    supersetId: e.superset_id ?? null,
    restSeconds: e.rest_seconds ?? 0,
    sets: (e.sets ?? []).map(setOut),
  }));
}

/** @param {Obj} w @param {Loaders} load */
export function workoutOut(w, load) {
  const exercises = exercisesOut(w.exercises);
  const working = exercises.flatMap((e) => e.sets).filter((s) => s.type !== 'WARMUP');
  return {
    id: w.id,
    title: w.name,
    description: w.notes ?? '',
    startTime: iso(w.started_at),
    endTime: iso(w.ended_at),
    durationSeconds: Math.max(0, Math.round((Date.parse(w.ended_at) - Date.parse(w.started_at)) / 1000)),
    routineId: w.routine_id ?? null,
    programWeek: w.program_week ?? null,
    routine: () => (w.routine_id ? load.routine(w.routine_id) : null),
    exercises,
    volumeKg: Math.round(working.reduce((sum, s) => sum + (s.weightKg ?? 0) * (s.reps ?? 0), 0) * 100) / 100,
    setCount: exercises.reduce((n, e) => n + e.sets.length, 0),
    createdAt: iso(w.created_at),
    updatedAt: iso(w.updated_at),
  };
}

/** @param {Obj} r @param {Loaders} load */
export function routineOut(r, load) {
  return {
    id: r.id,
    title: r.name,
    notes: r.notes ?? '',
    folderId: r.folder_id ?? null,
    folder: () => (r.folder_id ? load.folder(r.folder_id) : null),
    index: r.position ?? 0,
    progression: !!r.progression,
    currentWeek: r.current_week ?? null,
    exercises: (/** @type {{ week?: number | null }} */ { week }) => {
      const v = week == null ? null : (r.variants ?? []).find((/** @type {Obj} */ x) => week >= x.from_week && week <= x.to_week);
      return exercisesOut(v ? v.exercises : r.exercises);
    },
    weekChanges: (r.variants ?? []).map((/** @type {Obj} */ v) => ({ fromWeek: v.from_week, toWeek: v.to_week, exercises: exercisesOut(v.exercises) })),
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
  };
}

/** @param {Obj} f */
export function folderOut(f) {
  return {
    id: f.id,
    title: f.name,
    index: f.position ?? 0,
    weeks: f.weeks ?? null,
    currentWeek: f.weeks ? (f.current_week ?? 1) : null,
    archivedAt: f.archived_at ? iso(f.archived_at) : null,
    progression: !!f.progression,
    createdAt: iso(f.created_at),
    updatedAt: iso(f.updated_at),
  };
}

/** @param {Obj} m */
export function measurementOut(m) {
  /** @type {Obj} */
  const out = { id: m.id, date: iso(m.measured_at)?.slice(0, 10), measuredAt: iso(m.measured_at), createdAt: iso(m.created_at), updatedAt: iso(m.updated_at) };
  for (const [field, col] of Object.entries(MEASURES)) out[field] = num(m[col]);
  return out;
}

/* ---------------- in ---------------- */

/** @param {unknown} v @param {string} what */
function time(v, what) {
  const t = typeof v === 'string' || typeof v === 'number' ? new Date(v) : null;
  if (!t || Number.isNaN(t.getTime())) throw userError(`${what} must be an ISO 8601 date and time`);
  return t.toISOString();
}

/** @param {unknown} v @param {string} what @param {number} min @param {number} max */
function range(v, what, min, max) {
  if (v == null) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) throw userError(`${what} must be between ${min} and ${max}`);
  return n;
}

/** @param {unknown} v @param {string} what @param {number} max */
function text(v, what, max) {
  if (v == null) return '';
  const s = String(v);
  if (s.length > max) throw userError(`${what} must be at most ${max} characters`);
  return s;
}

/** A routine set's weight rule and myo-reps target. @param {Obj} s @param {string} sat */
function rulesIn(s, sat) {
  if (s.myoReps != null) throw userError(`${sat}.myoReps is for workouts; routines take myo`);
  /** @type {Obj} */
  const out = { load_mode: null, load_value: null, myo_kind: null, myo_count: null, myo_reps: null, reps_max: null };
  if (s.repsMax != null) {
    out.reps_max = range(s.repsMax, `${sat}.repsMax`, 1, 100000);
    if (s.reps != null && out.reps_max < Number(s.reps)) throw userError(`${sat}.repsMax must be at least reps`);
  }
  if (s.load != null) {
    const spec = LOAD_IN[s.load.mode];
    if (!spec) throw userError(`${sat}.load.mode is not valid`);
    out.load_mode = spec[0];
    if (spec.length === 3) {
      if (s.load.value == null) throw userError(`${sat}.load.value is required for ${s.load.mode}`);
      out.load_value = range(s.load.value, `${sat}.load.value`, spec[1], spec[2]);
    }
  }
  if (s.myo != null) {
    out.myo_kind = MYO_IN[s.myo.kind];
    if (!out.myo_kind) throw userError(`${sat}.myo.kind is not valid`);
    out.myo_count = range(s.myo.count, `${sat}.myo.count`, 1, 20);
    if (out.myo_count == null || !Number.isInteger(out.myo_count)) throw userError(`${sat}.myo.count must be a whole number from 1 to 20`);
    out.myo_reps = out.myo_kind === 'mini' ? range(s.myo.reps, `${sat}.myo.reps`, 1, 100) : null;
  }
  return out;
}

/** Reps done in each myo mini-set while logging. @param {Obj} s @param {string} sat */
function myoRepsIn(s, sat) {
  if (s.load != null || s.myo != null || s.repsMax != null) throw userError(`${sat}.load, myo and repsMax are for routines; workouts take myoReps`);
  if (s.myoReps == null) return { myo_reps: null };
  if (!Array.isArray(s.myoReps) || s.myoReps.length > 20) throw userError(`${sat}.myoReps can have at most 20 entries`);
  const reps = s.myoReps.map((/** @type {unknown} */ r, /** @type {number} */ k) => range(r, `${sat}.myoReps[${k}]`, 0, 1000));
  return { myo_reps: reps.length ? reps : null };
}

/** @param {Obj[] | null | undefined} list @param {string} what @param {() => string} id @param {'workout' | 'routine'} kind */
function exercisesIn(list, what, id, kind) {
  const entries = list ?? [];
  if (entries.length > 100) throw userError(`${what} can have at most 100 exercises`);
  return entries.map((e, i) => {
    const at = `${what}.exercises[${i}]`;
    const sets = e.sets ?? [];
    if (sets.length > 100) throw userError(`${at} can have at most 100 sets`);
    return {
      id: id(),
      exercise_id: text(e.exerciseId, `${at}.exerciseId`, 80),
      notes: text(e.notes, `${at}.notes`, 2000),
      rest_seconds: range(e.restSeconds, `${at}.restSeconds`, 0, 3600) ?? 0,
      superset_id: range(e.supersetId, `${at}.supersetId`, 0, 1000),
      sets: sets.map((/** @type {Obj} */ s, /** @type {number} */ j) => {
        const sat = `${at}.sets[${j}]`;
        const meters = range(s.distanceMeters, `${sat}.distanceMeters`, 0, 1e7);
        return {
          id: id(),
          type: SET_IN[s.type ?? 'NORMAL'],
          weight_kg: range(s.weightKg, `${sat}.weightKg`, -1000, 10000),
          reps: range(s.reps, `${sat}.reps`, 0, 100000),
          distance_km: meters == null ? null : meters / 1000,
          duration_seconds: range(s.durationSeconds, `${sat}.durationSeconds`, 0, 86400 * 7),
          rpe: range(s.rpe, `${sat}.rpe`, 1, 10),
          rest_seconds: range(s.restSeconds, `${sat}.restSeconds`, 0, 3600),
          ...(kind === 'routine' ? rulesIn(s, sat) : myoRepsIn(s, sat)),
        };
      }),
    };
  });
}

/** @param {Obj} input @param {string} wid @param {() => string} id */
export function workoutIn(input, wid, id) {
  const start = time(input.startTime, 'startTime');
  const end = input.endTime == null ? start : time(input.endTime, 'endTime');
  if (end < start) throw userError('endTime must not be before startTime');
  if (input.routineId != null && !isUuid(input.routineId)) throw notFound('routine');
  return {
    id: wid,
    name: text(input.title, 'title', 120) || 'Workout',
    notes: text(input.description, 'description', 5000),
    started_at: start,
    ended_at: end,
    routine_id: input.routineId ?? null,
    program_week: range(input.programWeek, 'programWeek', 1, 104),
    exercises: exercisesIn(input.exercises, 'input', id, 'workout'),
  };
}

/** @param {Obj} input @param {string} rid @param {() => string} id */
export function routineIn(input, rid, id) {
  const name = text(input.title, 'title', 120).trim();
  if (!name) throw userError('title is required');
  if (input.folderId != null && !isUuid(input.folderId)) throw notFound('routine folder');
  return {
    id: rid,
    name,
    notes: text(input.notes, 'notes', 5000),
    folder_id: input.folderId ?? null,
    position: range(input.index, 'index', 0, 100000) ?? 0,
    ...(input.progression != null ? { progression: !!input.progression } : {}),
    exercises: exercisesIn(input.exercises, 'input', id, 'routine'),
  };
}

/** @param {Obj} input @param {string} fid */
export function folderIn(input, fid) {
  const name = text(input.title, 'title', 80).trim();
  if (!name) throw userError('title is required');
  return { id: fid, name, position: range(input.index, 'index', 0, 100000) ?? 0 };
}

/** @param {Obj} input @param {string} eid */
export function exerciseIn(input, eid) {
  const name = text(input.title, 'title', 120).trim();
  if (!name) throw userError('title is required');
  const primary = (input.primaryMuscleGroup ?? 'OTHER').toLowerCase();
  return {
    id: eid,
    name,
    type: (input.type ?? 'WEIGHT_REPS').toLowerCase(),
    equipment: (input.equipment ?? 'NONE').toLowerCase(),
    primary_muscle: primary,
    secondary_muscles: [...new Set((input.secondaryMuscleGroups ?? []).map((/** @type {string} */ m) => m.toLowerCase()))].filter((m) => m !== primary),
  };
}

/** @param {Obj} input @param {string} mid */
export function measurementIn(input, mid) {
  /** @type {Obj} */
  const out = { id: mid };
  if (input.measuredAt != null) out.measured_at = time(input.measuredAt, 'measuredAt');
  else if (input.date != null) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(input.date)) || Number.isNaN(Date.parse(input.date))) throw userError('date must look like 2026-12-09');
    out.measured_at = `${input.date}T12:00:00.000Z`;
  } else out.measured_at = new Date().toISOString();
  let any = false;
  for (const [field, col] of Object.entries(MEASURES)) {
    const v = range(input[field], field, 0, field === 'bodyFatPercent' ? 100 : 1000);
    out[col] = v;
    if (v != null) any = true;
  }
  if (!any) throw userError('give at least one measurement value');
  return out;
}

// ---------------------------------------------------------------- filters

const low = (/** @type {unknown} */ v) => (typeof v === 'string' ? v.toLowerCase() : undefined);

/** A list filter as the api_* functions take it: snake_case keys, nothing unset. @param {Obj | null | undefined} f */
export function filterIn(f) {
  /** @type {Record<string, unknown>} */
  const out = {};
  if (!f) return out;
  if (f.search != null) {
    const s = String(f.search).trim();
    if (s.length > 200) throw userError('search must be 200 characters or fewer');
    if (s) out.search = s;
  }
  for (const [k, key] of [['fromDate', 'from'], ['beforeDate', 'before']]) {
    if (f[k] == null) continue;
    const d = new Date(f[k]);
    if (typeof f[k] !== 'string' || Number.isNaN(d.getTime())) throw userError(`${k} must be an ISO 8601 date and time`);
    out[key] = d.toISOString();
  }
  for (const [k, col] of [['routineId', 'routine_id'], ['folderId', 'folder_id']]) {
    if (f[k] == null) continue;
    if (!isUuid(f[k])) throw userError(`${k} must be a UUID`);
    out[col] = f[k];
  }
  if (f.exerciseId != null) {
    if (typeof f.exerciseId !== 'string' || f.exerciseId.length > 80) throw userError('exerciseId is not a valid exercise id');
    out.exercise_id = f.exerciseId;
  }
  if (f.unfiled != null) out.unfiled = f.unfiled;
  if (f.archived != null) out.archived = f.archived;
  if (f.isCustom != null) out.custom = f.isCustom;
  if (f.type != null) out.type = low(f.type);
  if (f.equipment != null) out.equipment = low(f.equipment);
  if (f.muscleGroup != null) out.muscle = low(f.muscleGroup);
  if (out.from && out.before && out.from >= out.before) throw userError('fromDate must be earlier than beforeDate');
  return out;
}

/* ---------------- gyms ---------------- */

const GYM_KEYS = ['dumbbell', 'kettlebell', 'machine', 'cable', 'plate', 'other'];
const GYM_DEFAULTS = /** @type {Record<string, { bar: number, plates: number[] }>} */ ({
  lbs: { bar: 45, plates: [45, 35, 25, 10, 5, 2.5] },
  kg: { bar: 20, plates: [25, 20, 15, 10, 5, 2.5, 1.25] },
});

/** @param {Obj | null | undefined} r */
const stepsOut = (r) => (r ? { min: num(r.min) ?? 0, max: num(r.max), tiers: (r.tiers ?? []).map((/** @type {Obj} */ t) => ({ step: Number(t.step), upTo: num(t.upTo) })) } : null);

/** @param {Obj} g */
export function gymOut(g) {
  /** @type {Obj} */
  const c = g.config ?? {};
  return {
    id: g.id,
    title: g.name,
    index: g.position ?? 0,
    unit: c.unit === 'kg' ? 'KG' : 'LB',
    barWeight: Number(c.bar ?? 0),
    plates: (c.plates ?? []).map((/** @type {Obj} */ p) => ({ size: Number(p.size), pairs: p.pairs ?? null })).sort((/** @type {Obj} */ a, /** @type {Obj} */ b) => b.size - a.size),
    weightSteps: GYM_KEYS.filter((k) => c.steps?.[k]).map((k) => ({ equipment: k.toUpperCase(), steps: stepsOut(c.steps[k]) })),
    machines: (c.machines ?? []).map((/** @type {Obj} */ m) => ({
      id: m.id,
      title: m.name,
      kind: m.kind === 'stack' ? 'STACK' : 'PLATE_LOADED',
      startingWeight: m.kind === 'stack' ? null : Number(m.base ?? 0),
      sides: m.kind === 'stack' ? null : (m.sides ?? 2),
      maxWeight: m.kind === 'stack' ? null : num(m.steps?.max),
      steps: m.kind === 'stack' ? stepsOut(m.steps) : null,
    })),
    exerciseMachines: Object.entries(c.machineFor ?? {}).map(([exerciseId, machineId]) => ({ exerciseId, machineId })),
    createdAt: iso(g.created_at),
    updatedAt: iso(g.updated_at),
  };
}

/** @param {Obj} s @param {string} what */
function stepsIn(s, what) {
  const min = range(s.min, `${what}.min`, 0, 10000) ?? 0;
  const max = range(s.max, `${what}.max`, 0, 10000);
  if (max != null && max <= min) throw userError(`${what}.max must be more than min`);
  const tiers = /** @type {Obj[]} */ (s.tiers ?? []);
  if (!tiers.length || tiers.length > 10) throw userError(`${what}.tiers must have 1 to 10 tiers`);
  const out = tiers.map((t, i) => ({ step: range(t.step, `${what}.tiers[${i}].step`, 0.01, 1000), upTo: range(t.upTo, `${what}.tiers[${i}].upTo`, 0, 10000) }));
  out.sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
  // Only the last tier is open-ended.
  out.forEach((t, i) => {
    if (i < out.length - 1 && t.upTo == null) throw userError(`${what}: only the last tier can leave out upTo`);
  });
  return { min, max, tiers: out.map((t, i) => (i === out.length - 1 ? { step: t.step } : { upTo: t.upTo, step: t.step })) };
}

/**
 * A gym's row from an input, on top of the current one (update) or the defaults (create).
 * @param {Obj} input @param {string} gid @param {Obj | null} current @param {() => string} newId
 */
export function gymIn(input, gid, current, newId) {
  /** @type {Obj} */
  const cur = current?.config ?? {};
  const name = input.title != null ? text(input.title, 'title', 80).trim() : current?.name;
  if (!name) throw userError('title is required');
  const unit = input.unit != null ? (input.unit === 'KG' ? 'kg' : 'lbs') : (cur.unit ?? 'lbs');
  const d = GYM_DEFAULTS[unit];
  /** @type {Obj} */
  const config = {
    unit,
    bar: input.barWeight != null ? range(input.barWeight, 'barWeight', 0, 1000) : (cur.bar ?? d.bar),
    plates: cur.plates ?? d.plates.map((size) => ({ size })),
    steps: cur.steps ?? {},
    machines: cur.machines ?? [],
    machineFor: cur.machineFor ?? {},
  };
  if (input.plates != null) {
    if (input.plates.length > 30) throw userError('plates: at most 30 sizes');
    config.plates = input.plates.map((/** @type {Obj} */ p, /** @type {number} */ i) => {
      const size = range(p.size, `plates[${i}].size`, 0.01, 1000);
      const pairs = p.pairs == null ? null : range(p.pairs, `plates[${i}].pairs`, 0, 100);
      if (pairs != null && !Number.isInteger(pairs)) throw userError(`plates[${i}].pairs must be a whole number`);
      return pairs == null ? { size } : { size, pairs };
    }).sort((/** @type {Obj} */ a, /** @type {Obj} */ b) => b.size - a.size);
  }
  if (input.weightSteps != null) {
    /** @type {Obj} */
    const steps = {};
    input.weightSteps.forEach((/** @type {Obj} */ w, /** @type {number} */ i) => {
      const k = String(w.equipment).toLowerCase();
      if (steps[k]) throw userError(`weightSteps: ${w.equipment} is listed twice`);
      steps[k] = stepsIn(w.steps, `weightSteps[${i}].steps`);
    });
    config.steps = steps;
  }
  if (input.machines != null) {
    if (input.machines.length > 200) throw userError('machines: at most 200');
    const seen = new Set();
    config.machines = input.machines.map((/** @type {Obj} */ m, /** @type {number} */ i) => {
      const id = m.id ?? newId();
      if (!isUuid(id)) throw userError(`machines[${i}].id must be a UUID`);
      if (seen.has(id)) throw userError(`machines[${i}].id is used twice`);
      seen.add(id);
      const title = text(m.title, `machines[${i}].title`, 80).trim();
      if (!title) throw userError(`machines[${i}].title is required`);
      if (m.kind === 'STACK') {
        if (!m.steps) throw userError(`machines[${i}].steps is required for a stack`);
        return { id, name: title, kind: 'stack', steps: stepsIn(m.steps, `machines[${i}].steps`) };
      }
      const sides = m.sides ?? 2;
      if (sides !== 1 && sides !== 2) throw userError(`machines[${i}].sides must be 1 or 2`);
      const base = range(m.startingWeight, `machines[${i}].startingWeight`, 0, 5000) ?? 0;
      const max = range(m.maxWeight, `machines[${i}].maxWeight`, 0, 10000);
      if (max != null && max <= base) throw userError(`machines[${i}].maxWeight must be more than startingWeight`);
      return { id, name: title, kind: 'plates', base, sides, ...(max != null ? { steps: { min: 0, max, tiers: [{ step: 1 }] } } : {}) };
    });
  }
  const ids = new Set(config.machines.map((/** @type {Obj} */ m) => m.id));
  if (input.exerciseMachines != null) {
    if (input.exerciseMachines.length > 2000) throw userError('exerciseMachines: at most 2000');
    /** @type {Record<string, string>} */
    const map = {};
    input.exerciseMachines.forEach((/** @type {Obj} */ e, /** @type {number} */ i) => {
      if (typeof e.exerciseId !== 'string' || !e.exerciseId || e.exerciseId.length > 80) throw userError(`exerciseMachines[${i}].exerciseId is not a valid exercise id`);
      if (!ids.has(e.machineId)) throw userError(`exerciseMachines[${i}].machineId is not one of this gym's machines`);
      map[e.exerciseId] = e.machineId;
    });
    config.machineFor = map;
  } else {
    // Machines that are gone take their exercises with them.
    config.machineFor = Object.fromEntries(Object.entries(config.machineFor).filter(([, id]) => ids.has(id)));
  }
  const position = input.index != null ? range(input.index, 'index', 0, 100000) : (current?.position ?? 0);
  return { id: gid, name, position, config };
}
