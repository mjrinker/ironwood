// Routine packs: a portable set of routines (one, a split, or a program) plus the custom
// exercises they use. The same format is published to Discover, made by the split builder,
// written by AI assistants and imported from files. Pure functions only (no database).
//
// Reading is forgiving, because people and AIs write these by hand: exercise names are matched
// loosely against the library, "sets": 3 with "reps": "8-12" is fine, and a pack wrapped in a
// Markdown code block still reads.

import type { Equipment, Exercise, ExerciseType, LoadRule, Muscle, MyoRule, Routine, RoutineVariant, SetType, WorkoutExercise, WSet } from '../types';

export const PACK_FORMAT = 'ironwood-pack';
export const PACK_VERSION = 1;

export type PackGoal = 'strength' | 'hypertrophy' | 'general' | 'endurance';
export type PackLevel = 'beginner' | 'intermediate' | 'advanced';

export interface PackSet {
  type?: SetType;
  reps?: number;
  repsMax?: number;
  weightKg?: number;
  durationSeconds?: number;
  distanceMeters?: number;
  restSeconds?: number;
  load?: LoadRule;
  myo?: MyoRule;
}

export interface PackExercise {
  /** Library or custom exercise name, e.g. "Bench Press (Barbell)". */
  exercise: string;
  /** Built-in library id, when known (more robust than the name). */
  id?: string;
  notes?: string;
  restSeconds?: number;
  /** Same letter (or number) = done as a superset within the routine. */
  superset?: string | number | null;
  sets: PackSet[];
}

export interface PackRoutine {
  title: string;
  notes?: string;
  exercises: PackExercise[];
  /** Programs: weeks that use a different list. */
  variants?: { fromWeek: number; toWeek: number; exercises: PackExercise[] }[];
}

export interface PackCustomExercise {
  name: string;
  type?: ExerciseType;
  equipment?: Equipment;
  primaryMuscle?: Muscle;
  secondaryMuscles?: Muscle[];
}

export interface Pack {
  format: typeof PACK_FORMAT;
  version: number;
  title: string;
  description?: string;
  goal?: PackGoal;
  level?: PackLevel;
  daysPerWeek?: number;
  /** Equipment the routines need. */
  equipment?: Equipment[];
  /** Programs: how many weeks it runs. */
  weeks?: number;
  /** Turn progressive overload on for the routines. */
  progression?: boolean;
  routines: PackRoutine[];
  customExercises?: PackCustomExercise[];
}

export const LIMITS = { routines: 30, exercises: 40, sets: 30, variants: 12, customExercises: 200, text: 2000, name: 120 };

const TYPES: ExerciseType[] = ['weight_reps', 'reps_only', 'weighted_bodyweight', 'assisted_bodyweight', 'duration', 'weight_duration', 'distance_duration', 'weight_distance'];
const EQUIPMENT: Equipment[] = ['none', 'barbell', 'dumbbell', 'kettlebell', 'machine', 'cable', 'plate', 'band', 'suspension', 'other'];
const MUSCLES: Muscle[] = ['abdominals', 'abductors', 'adductors', 'biceps', 'calves', 'cardio', 'chest', 'forearms', 'full_body', 'glutes', 'hamstrings', 'lats', 'lower_back', 'neck', 'quadriceps', 'shoulders', 'traps', 'triceps', 'upper_back', 'other'];
const SET_TYPES: Record<string, SetType> = { normal: 'normal', working: 'normal', warmup: 'warmup', 'warm-up': 'warmup', warm_up: 'warmup', drop: 'drop', dropset: 'drop', drop_set: 'drop', failure: 'failure' };
const GOALS: PackGoal[] = ['strength', 'hypertrophy', 'general', 'endurance'];
const LEVELS: PackLevel[] = ['beginner', 'intermediate', 'advanced'];

export class PackError extends Error {}

/* ---------------- reading ---------------- */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : '');
const numIn = (v: unknown, min: number, max: number): number | undefined => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
};
const intIn = (v: unknown, min: number, max: number) => {
  const n = numIn(v, min, max);
  return n == null ? undefined : Math.round(n);
};
const pick = <T extends string>(v: unknown, from: readonly T[]): T | undefined => {
  const s = typeof v === 'string' ? (v.trim().toLowerCase().replace(/[\s-]+/g, '_') as T) : undefined;
  return s && from.includes(s) ? s : undefined;
};
const first = (o: Obj, ...keys: string[]) => {
  for (const k of keys) if (o[k] != null) return o[k];
  return undefined;
};

/** "8-12", "8–12", "8 to 12", 10 → [low, high?] */
function repsOf(v: unknown): [number | undefined, number | undefined] {
  if (typeof v === 'number') return [intIn(v, 1, 1000), undefined];
  if (typeof v !== 'string') return [undefined, undefined];
  const m = v.match(/(\d+)\s*(?:-|–|—|to)\s*(\d+)/i);
  if (m) {
    const a = intIn(m[1], 1, 1000);
    const b = intIn(m[2], 1, 1000);
    if (a != null && b != null) return a === b ? [a, undefined] : [Math.min(a, b), Math.max(a, b)];
  }
  return [intIn(v.replace(/[^\d.]/g, ''), 1, 1000), undefined];
}

function loadOf(v: unknown): LoadRule | undefined {
  if (!isObj(v)) return undefined;
  const mode = pick(v.mode, ['same', 'percent', 'delta', 'rpe', 'rir'] as const);
  if (mode === 'same') return { mode };
  const value = numIn(v.value, -500, 500);
  if (!mode || value == null) return undefined;
  if (mode === 'rpe' && (value < 1 || value > 10)) return undefined;
  if (mode === 'rir' && (value < 0 || value > 10)) return undefined;
  if (mode === 'percent' && (value < -95 || value > 500)) return undefined;
  return { mode, value } as LoadRule;
}

function myoOf(v: unknown): MyoRule | undefined {
  if (!isObj(v)) return undefined;
  const kind = pick(v.kind, ['mini', 'extra'] as const);
  const count = intIn(v.count, 1, 10);
  if (!kind || count == null) return undefined;
  const reps = intIn(v.reps, 1, 50);
  return kind === 'mini' && reps != null ? { kind, count, reps } : { kind, count };
}

function setOf(v: unknown, warn: (m: string) => void): PackSet | undefined {
  if (typeof v === 'number' || typeof v === 'string') {
    const [reps, repsMax] = repsOf(v);
    return reps != null ? { reps, ...(repsMax != null ? { repsMax } : {}) } : undefined;
  }
  if (!isObj(v)) return undefined;
  const out: PackSet = {};
  const t = first(v, 'type', 'setType');
  if (t != null) {
    const st = SET_TYPES[String(t).toLowerCase().trim()];
    if (st) out.type = st;
    else warn(`Unknown set type "${String(t)}" read as a normal set.`);
  }
  const [reps, top] = repsOf(first(v, 'reps', 'repRange', 'rep_range'));
  const repsMax = intIn(first(v, 'repsMax', 'reps_max', 'maxReps'), 1, 1000) ?? top;
  if (reps != null) out.reps = reps;
  if (repsMax != null && (reps == null || repsMax > reps)) out.repsMax = repsMax;
  const kg = numIn(first(v, 'weightKg', 'weight_kg'), 0, 2000);
  const lb = numIn(first(v, 'weightLb', 'weight_lb', 'weightLbs'), 0, 4000);
  if (kg != null) out.weightKg = kg;
  else if (lb != null) out.weightKg = Math.round(lb * 0.45359237 * 1000) / 1000;
  const dur = numIn(first(v, 'durationSeconds', 'duration_seconds', 'seconds'), 0, 86400);
  if (dur != null) out.durationSeconds = dur;
  const dist = numIn(first(v, 'distanceMeters', 'distance_meters', 'meters'), 0, 1_000_000);
  if (dist != null) out.distanceMeters = dist;
  const rest = intIn(first(v, 'restSeconds', 'rest_seconds', 'rest'), 0, 3600);
  if (rest != null) out.restSeconds = rest;
  const load = loadOf(v.load);
  if (load) out.load = load;
  const myo = myoOf(v.myo);
  if (myo) out.myo = myo;
  return out;
}

function exerciseOf(v: unknown, where: string, warn: (m: string) => void): PackExercise | undefined {
  if (typeof v === 'string') return { exercise: str(v, LIMITS.name), sets: [{ reps: 10 }, { reps: 10 }, { reps: 10 }] };
  if (!isObj(v)) return undefined;
  const name = str(first(v, 'exercise', 'name', 'title'), LIMITS.name);
  const id = typeof v.id === 'string' ? v.id.slice(0, 80) : typeof v.exerciseId === 'string' ? v.exerciseId.slice(0, 80) : undefined;
  if (!name && !id) {
    warn(`${where}: an exercise without a name was skipped.`);
    return undefined;
  }
  let sets: PackSet[] = [];
  const rawSets = v.sets;
  if (Array.isArray(rawSets)) {
    sets = rawSets.slice(0, LIMITS.sets).map((s) => setOf(s, warn)).filter((s): s is PackSet => !!s);
  } else {
    // Shorthand: "sets": 3, "reps": "8-12" (and optionally warmupSets).
    const n = intIn(rawSets, 1, LIMITS.sets) ?? 3;
    const [reps, repsMax] = repsOf(first(v, 'reps', 'repRange'));
    const base: PackSet = { ...(reps != null ? { reps } : {}), ...(repsMax != null ? { repsMax } : {}) };
    const dur = numIn(first(v, 'durationSeconds', 'seconds'), 0, 86400);
    if (dur != null) base.durationSeconds = dur;
    const warm = intIn(first(v, 'warmupSets', 'warmups'), 0, 5) ?? 0;
    sets = [...Array.from({ length: warm }, () => ({ type: 'warmup' as const, reps: reps ?? 10 })), ...Array.from({ length: n }, () => ({ ...base }))];
  }
  if (!sets.length) sets = [{ reps: 10 }];
  const ss = first(v, 'superset', 'supersetGroup', 'supersetId');
  return {
    exercise: name || id!,
    ...(id ? { id } : {}),
    ...(v.notes ? { notes: str(v.notes, LIMITS.text) } : {}),
    ...(intIn(first(v, 'restSeconds', 'rest_seconds', 'rest'), 0, 3600) != null ? { restSeconds: intIn(first(v, 'restSeconds', 'rest_seconds', 'rest'), 0, 3600) } : {}),
    ...(ss != null && ss !== '' && (typeof ss === 'string' || typeof ss === 'number') ? { superset: typeof ss === 'string' ? ss.slice(0, 8) : ss } : {}),
    sets,
  };
}

function exercisesOf(v: unknown, where: string, warn: (m: string) => void): PackExercise[] {
  if (!Array.isArray(v)) return [];
  if (v.length > LIMITS.exercises) warn(`${where}: only the first ${LIMITS.exercises} exercises were kept.`);
  return v.slice(0, LIMITS.exercises).map((e, i) => exerciseOf(e, `${where}, exercise ${i + 1}`, warn)).filter((e): e is PackExercise => !!e);
}

/** Drop // comments (outside strings) and trailing commas. */
function looseJson(text: string): string {
  let out = '';
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      out += ch;
      if (ch === '\\') out += text[++i] ?? '';
      else if (ch === '"') inStr = false;
    } else if (ch === '"') {
      inStr = true;
      out += ch;
    } else if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else out += ch;
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
}

/** Pull the JSON out of whatever was pasted: a bare object, or one inside a ```json block. */
export function extractJson(text: string): unknown {
  const t = text.replace(/^﻿/, '').trim();
  const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [t, fenced?.[1] ?? '', t.slice(t.indexOf('{'), t.lastIndexOf('}') + 1)];
  for (const loose of [false, true])
    for (const c of candidates) {
      if (!c.trim()) continue;
      try {
        // Second pass: AI answers sometimes carry // comments or trailing commas.
        return JSON.parse(loose ? looseJson(c) : c);
      } catch {
        /* try the next */
      }
    }
  throw new PackError("That doesn't look like a routine pack: couldn't find any JSON in it.");
}

/** Read a pack from parsed JSON (or text), checking and cleaning everything. */
export function readPack(input: unknown): { pack: Pack; warnings: string[] } {
  const warnings: string[] = [];
  const warn = (m: string) => warnings.length < 50 && warnings.push(m);
  const raw = typeof input === 'string' ? extractJson(input) : input;
  // A single routine on its own is fine too.
  const o: Obj | undefined = isObj(raw) ? (Array.isArray(raw.routines) ? raw : Array.isArray(raw.exercises) ? { title: raw.title ?? raw.name, routines: [raw] } : raw) : Array.isArray(raw) ? { routines: raw } : undefined;
  if (!o || !Array.isArray(o.routines)) throw new PackError('A routine pack needs a "routines" list.');
  if (o.format != null && o.format !== PACK_FORMAT) warn(`Format "${String(o.format)}" isn't "${PACK_FORMAT}"; reading it anyway.`);
  const version = intIn(o.version, 1, 1000) ?? PACK_VERSION;
  if (version > PACK_VERSION) warn(`This pack is version ${version}; this app reads version ${PACK_VERSION}, so some details may be lost.`);
  if (o.routines.length > LIMITS.routines) warn(`Only the first ${LIMITS.routines} routines were kept.`);
  const weeks = intIn(o.weeks, 1, 52);
  const routines: PackRoutine[] = o.routines.slice(0, LIMITS.routines).flatMap((r, i): PackRoutine[] => {
    if (!isObj(r)) return [];
    const title = str(first(r, 'title', 'name', 'day'), LIMITS.name) || `Day ${i + 1}`;
    const exercises = exercisesOf(r.exercises, title, warn);
    if (!exercises.length) {
      warn(`"${title}" has no exercises and was skipped.`);
      return [];
    }
    const variants = weeks && Array.isArray(r.variants)
      ? r.variants.slice(0, LIMITS.variants).flatMap((v) => {
          if (!isObj(v)) return [];
          const from = intIn(first(v, 'fromWeek', 'from'), 1, weeks);
          const to = intIn(first(v, 'toWeek', 'to'), 1, weeks);
          const ex = exercisesOf(v.exercises, `${title}, weeks ${from}–${to}`, warn);
          return from != null && to != null && to >= from && ex.length ? [{ fromWeek: from, toWeek: to, exercises: ex }] : [];
        })
      : [];
    return [{ title, ...(r.notes ? { notes: str(r.notes, LIMITS.text) } : {}), exercises, ...(variants.length ? { variants } : {}) }];
  });
  if (!routines.length) throw new PackError('There are no routines with exercises in it.');
  const customExercises: PackCustomExercise[] = (Array.isArray(o.customExercises) ? o.customExercises : []).slice(0, LIMITS.customExercises).flatMap((c) => {
    if (!isObj(c)) return [];
    const name = str(first(c, 'name', 'title'), LIMITS.name);
    if (!name) return [];
    const secondary = Array.isArray(first(c, 'secondaryMuscles', 'secondary')) ? (first(c, 'secondaryMuscles', 'secondary') as unknown[]).map((m) => pick(m, MUSCLES)).filter((m): m is Muscle => !!m) : [];
    return [{
      name,
      ...(pick(c.type, TYPES) ? { type: pick(c.type, TYPES) } : {}),
      ...(pick(c.equipment, EQUIPMENT) ? { equipment: pick(c.equipment, EQUIPMENT) } : {}),
      ...(pick(first(c, 'primaryMuscle', 'primary'), MUSCLES) ? { primaryMuscle: pick(first(c, 'primaryMuscle', 'primary'), MUSCLES) } : {}),
      ...(secondary.length ? { secondaryMuscles: secondary } : {}),
    }];
  });
  const equipment = Array.isArray(o.equipment) ? [...new Set(o.equipment.map((e) => pick(e, EQUIPMENT)).filter((e): e is Equipment => !!e))] : undefined;
  const pack: Pack = {
    format: PACK_FORMAT,
    version: PACK_VERSION,
    title: str(first(o, 'title', 'name'), LIMITS.name) || routines[0].title,
    ...(o.description ? { description: str(o.description, LIMITS.text) } : {}),
    ...(pick(o.goal, GOALS) ? { goal: pick(o.goal, GOALS) } : {}),
    ...(pick(o.level, LEVELS) ? { level: pick(o.level, LEVELS) } : {}),
    ...(intIn(o.daysPerWeek, 1, 7) != null ? { daysPerWeek: intIn(o.daysPerWeek, 1, 7) } : {}),
    ...(equipment?.length ? { equipment } : {}),
    ...(weeks ? { weeks } : {}),
    ...(o.progression === true ? { progression: true } : {}),
    routines,
    ...(customExercises.length ? { customExercises } : {}),
  };
  return { pack, warnings };
}

/* ---------------- exercise matching ---------------- */

const STOP = new Set(['the', 'a', 'an', 'with', 'on', 'and', 'of']);
const ALIASES: [RegExp, string][] = [
  [/\bdb\b/g, 'dumbbell'],
  [/\bbb\b/g, 'barbell'],
  [/\bkb\b/g, 'kettlebell'],
  [/\bdumbbells\b/g, 'dumbbell'],
  [/\bkettlebells\b/g, 'kettlebell'],
  [/\bpull[\s-]?downs?\b/g, 'pulldown'],
  [/\bpush[\s-]?ups?\b/g, 'push up'],
  [/\bpull[\s-]?ups?\b/g, 'pull up'],
  [/\bchin[\s-]?ups?\b/g, 'chin up'],
  [/\bsit[\s-]?ups?\b/g, 'sit up'],
  [/\bcurls\b/g, 'curl'],
  [/\braises\b/g, 'raise'],
  [/\brows\b/g, 'row'],
  [/\bpresses\b/g, 'press'],
  [/\bextensions\b/g, 'extension'],
  [/\bflyes\b|\bflies\b|\bflys\b/g, 'fly'],
  [/\bdips\b/g, 'dip'],
  [/\blunges\b/g, 'lunge'],
  [/\bsquats\b/g, 'squat'],
  [/\bdeadlifts\b/g, 'deadlift'],
  [/\bcrunches\b/g, 'crunch'],
  [/\bshrugs\b/g, 'shrug'],
  [/\btricep\b/g, 'triceps'],
  [/\bbiceps\b/g, 'bicep'],
  [/\bskull[\s-]?crushers?\b/g, 'skullcrusher'],
];

/** Everyday names for library exercises (by the same words in any order). */
export const COMMON_NAMES: Record<string, string> = {
  'back squat': 'squat-barbell',
  squat: 'squat-barbell',
  'squat barbell back': 'squat-barbell',
  deadlift: 'deadlift-barbell',
  'conventional deadlift': 'deadlift-barbell',
  'bench press': 'bench-press-barbell',
  'flat bench press': 'bench-press-barbell',
  rdl: 'romanian-deadlift-barbell',
  'romanian deadlift': 'romanian-deadlift-barbell',
  ohp: 'overhead-press-barbell',
  'overhead press': 'overhead-press-barbell',
  'military press': 'overhead-press-barbell',
  'shoulder press': 'overhead-press-dumbbell',
  'seated cable row': 'seated-cable-row-v-grip-cable',
  'cable row': 'seated-cable-row-v-grip-cable',
  'seated row': 'seated-cable-row-v-grip-cable',
  'barbell row': 'bent-over-row-barbell',
  'dumbbell row': 'bent-over-row-dumbbell',
  'leg curl': 'lying-leg-curl-machine',
  'calf raise': 'standing-calf-raise-machine',
  'triceps pushdown': 'triceps-pushdown',
  'bicep curl': 'bicep-curl-dumbbell',
  'dip': 'triceps-dip',
};
export const normName = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const tokens = (s: string) => {
  let t = normName(s);
  for (const [re, to] of ALIASES) t = t.replace(re, to);
  return t.split(' ').filter((w) => w && !STOP.has(w));
};
const tokenKey = (s: string) => [...new Set(tokens(s))].sort().join(' ');
/** "Lat Pulldown (Cable)" -> "lat pulldown" */
const baseKey = (s: string) => tokenKey(s.replace(/\([^)]*\)/g, ' '));

export interface ExerciseMatcher {
  match(name: string, id?: string, hint?: PackCustomExercise): Exercise | undefined;
}

/** Library + your exercises, matched by id, exact name, the same words in any order, then the name without its equipment. */
export function exerciseMatcher(all: Exercise[]): ExerciseMatcher {
  const byId = new Map(all.map((e) => [e.id, e]));
  const byName = new Map<string, Exercise>();
  const byTokens = new Map<string, Exercise>();
  const byBase = new Map<string, Exercise[]>();
  const common = new Map(Object.entries(COMMON_NAMES).map(([k, v]) => [tokenKey(k), v]));
  // Custom exercises win over the library on an exact name (they're yours); the library wins otherwise.
  for (const e of [...all].sort((a, b) => Number(!!b.custom) - Number(!!a.custom))) {
    const n = normName(e.name);
    if (!byName.has(n)) byName.set(n, e);
  }
  for (const e of all) {
    const k = tokenKey(e.name);
    if (!byTokens.has(k)) byTokens.set(k, e);
    const b = baseKey(e.name);
    byBase.set(b, [...(byBase.get(b) ?? []), e]);
  }
  return {
    match(name, id, hint) {
      if (id && byId.has(id)) return byId.get(id);
      const exact = byName.get(normName(name));
      if (exact) return exact;
      const t = byTokens.get(tokenKey(name));
      if (t) return t;
      const c = common.get(tokenKey(name));
      if (c && byId.has(c)) return byId.get(c);
      // "Lat Pulldown" on its own: the library's first, or the one for the equipment the pack says.
      if (!/\(/.test(name)) {
        const list = byBase.get(baseKey(name));
        if (list?.length) return (hint?.equipment && list.find((e) => e.equipment === hint.equipment)) || list.find((e) => !e.custom) || list[0];
      }
      return undefined;
    },
  };
}

/* ---------------- pack -> routines ---------------- */

export interface ImportPlan {
  title: string;
  description?: string;
  weeks?: number;
  progression?: boolean;
  routines: { name: string; notes: string; exercises: WorkoutExercise[]; variants?: RoutineVariant[] }[];
  /** Exercises to create (custom), for names nothing matched. */
  newExercises: Exercise[];
  /** Names written differently from the exercise they were matched to. */
  renamed: { from: string; to: string }[];
  warnings: string[];
}

const EQUIPMENT_WORDS: [RegExp, Equipment][] = [
  [/barbell|\bbb\b|ez bar|trap bar/i, 'barbell'],
  [/dumbbell|\bdb\b/i, 'dumbbell'],
  [/kettlebell|\bkb\b/i, 'kettlebell'],
  [/cable|rope/i, 'cable'],
  [/machine|smith|pec deck|leg press|hack squat/i, 'machine'],
  [/band/i, 'band'],
  [/plate/i, 'plate'],
  [/trx|suspension|ring/i, 'suspension'],
  [/bodyweight|push up|pull up|chin up|dip|plank|sit up|crunch/i, 'none'],
];

function guessExercise(name: string, sets: PackSet[], hint: PackCustomExercise | undefined, id: () => string): Exercise {
  const equipment = hint?.equipment ?? EQUIPMENT_WORDS.find(([re]) => re.test(name))?.[1] ?? 'other';
  const timed = sets.some((s) => s.durationSeconds != null);
  const far = sets.some((s) => s.distanceMeters != null);
  const type: ExerciseType =
    hint?.type ?? (far ? 'distance_duration' : timed ? (equipment === 'none' ? 'duration' : 'weight_duration') : equipment === 'none' ? 'reps_only' : 'weight_reps');
  return { id: id(), name, type, equipment, primary: hint?.primaryMuscle ?? 'other', secondary: hint?.secondaryMuscles ?? [], custom: true };
}

function setsIn(list: PackSet[], id: () => string): WSet[] {
  return list.map((s) => {
    const out: WSet = { id: id(), type: s.type ?? 'normal', done: false };
    if (s.reps != null) out.reps = s.reps;
    if (s.repsMax != null && (s.reps == null || s.repsMax > s.reps)) out.repsMax = s.repsMax;
    if (s.weightKg != null) out.weight = s.weightKg;
    if (s.durationSeconds != null) out.duration = s.durationSeconds;
    if (s.distanceMeters != null) out.distance = s.distanceMeters / 1000;
    if (s.restSeconds != null) out.rest = s.restSeconds;
    if (s.load && out.type !== 'warmup') out.load = s.load;
    if (s.myo && out.type !== 'warmup') out.myo = s.myo;
    return out;
  });
}

/** Work out what importing a pack would create, without touching anything. */
export function planImport(pack: Pack, library: Exercise[], opts: { defaultRest?: number; id?: () => string } = {}): ImportPlan {
  const id = opts.id ?? (() => crypto.randomUUID());
  const matcher = exerciseMatcher(library);
  const hints = new Map((pack.customExercises ?? []).map((c) => [normName(c.name), c]));
  const created = new Map<string, Exercise>();
  const renamed = new Map<string, string>();
  const warnings: string[] = [];

  const resolve = (pe: PackExercise): Exercise => {
    const hint = hints.get(normName(pe.exercise));
    const hit = matcher.match(pe.exercise, pe.id, hint) ?? created.get(normName(pe.exercise));
    if (hit) {
      if (!hit.custom && normName(hit.name) !== normName(pe.exercise) && !created.has(normName(pe.exercise))) renamed.set(pe.exercise, hit.name);
      return hit;
    }
    const ex = guessExercise(pe.exercise, pe.sets, hint, id);
    created.set(normName(pe.exercise), ex);
    return ex;
  };

  const exercisesIn = (list: PackExercise[]): WorkoutExercise[] => {
    const groups = new Map<string, number>();
    return list.map((pe) => {
      const ex = resolve(pe);
      let supersetId: number | null = null;
      if (pe.superset != null) {
        const k = String(pe.superset).toLowerCase();
        if (!groups.has(k)) groups.set(k, groups.size);
        supersetId = groups.get(k)!;
      }
      return { id: id(), exerciseId: ex.id, notes: pe.notes ?? '', restSec: pe.restSeconds ?? opts.defaultRest ?? 90, supersetId, sets: setsIn(pe.sets, id) };
    }).map((we, _i, all) => {
      // A "superset" of one isn't one.
      if (we.supersetId == null) return we;
      return all.filter((x) => x.supersetId === we.supersetId).length > 1 ? we : { ...we, supersetId: null };
    });
  };

  const routines = pack.routines.map((r) => ({
    name: r.title,
    notes: r.notes ?? '',
    exercises: exercisesIn(r.exercises),
    ...(r.variants?.length ? { variants: r.variants.map((v) => ({ from: v.fromWeek, to: v.toWeek, exercises: exercisesIn(v.exercises) })).sort((a, b) => a.from - b.from).filter((v, i, all) => i === 0 || v.from > all[i - 1].to) } : {}),
  }));
  return {
    title: pack.title,
    ...(pack.description ? { description: pack.description } : {}),
    ...(pack.weeks ? { weeks: pack.weeks } : {}),
    ...(pack.progression ? { progression: true } : {}),
    routines,
    newExercises: [...created.values()],
    renamed: [...renamed].map(([from, to]) => ({ from, to })),
    warnings,
  };
}

/* ---------------- routines -> pack ---------------- */

export interface ExportOptions {
  title: string;
  description?: string;
  goal?: PackGoal;
  level?: PackLevel;
  daysPerWeek?: number;
  weeks?: number | null;
  progression?: boolean;
  /** Keep the fixed weights (your own numbers). Off for sharing. */
  keepWeights?: boolean;
}

/** Your routines as a pack, with the custom exercises they use. */
export function exportPack(routines: Routine[], exMap: Map<string, Exercise>, opts: ExportOptions): Pack {
  const customs = new Map<string, PackCustomExercise>();
  const equipment = new Set<Equipment>();
  const exOut = (list: WorkoutExercise[]): PackExercise[] => {
    const letters = new Map<number, string>();
    return list.flatMap((we) => {
      const ex = exMap.get(we.exerciseId);
      if (!ex) return [];
      if (ex.equipment !== 'none') equipment.add(ex.equipment);
      if (ex.custom) customs.set(ex.id, { name: ex.name, type: ex.type, equipment: ex.equipment, primaryMuscle: ex.primary, ...(ex.secondary.length ? { secondaryMuscles: ex.secondary } : {}) });
      let superset: string | undefined;
      if (we.supersetId != null) {
        if (!letters.has(we.supersetId)) letters.set(we.supersetId, String.fromCharCode(65 + letters.size));
        superset = letters.get(we.supersetId);
      }
      return [{
        exercise: ex.name,
        ...(ex.custom ? {} : { id: ex.id }),
        ...(we.notes ? { notes: we.notes } : {}),
        restSeconds: we.restSec,
        ...(superset ? { superset } : {}),
        sets: we.sets.map((s): PackSet => ({
          ...(s.type !== 'normal' ? { type: s.type } : {}),
          ...(s.reps != null ? { reps: s.reps } : {}),
          ...(s.repsMax != null ? { repsMax: s.repsMax } : {}),
          ...(opts.keepWeights && s.weight != null ? { weightKg: s.weight } : {}),
          ...(s.duration != null ? { durationSeconds: s.duration } : {}),
          ...(s.distance != null ? { distanceMeters: Math.round(s.distance * 1000) } : {}),
          ...(s.rest != null ? { restSeconds: s.rest } : {}),
          ...(s.load ? { load: s.load } : {}),
          ...(s.myo ? { myo: s.myo } : {}),
        })),
      }];
    });
  };
  const out: Pack = {
    format: PACK_FORMAT,
    version: PACK_VERSION,
    title: opts.title,
    ...(opts.description ? { description: opts.description } : {}),
    ...(opts.goal ? { goal: opts.goal } : {}),
    ...(opts.level ? { level: opts.level } : {}),
    daysPerWeek: opts.daysPerWeek ?? Math.min(7, routines.length),
    ...(opts.weeks ? { weeks: opts.weeks } : {}),
    ...(opts.progression ? { progression: true } : {}),
    routines: routines.map((r) => ({
      title: r.name,
      ...(r.notes ? { notes: r.notes } : {}),
      exercises: exOut(r.exercises),
      ...(opts.weeks && r.variants?.length ? { variants: r.variants.map((v) => ({ fromWeek: v.from, toWeek: v.to, exercises: exOut(v.exercises) })) } : {}),
    })),
  };
  if (equipment.size) out.equipment = [...equipment].sort();
  if (customs.size) out.customExercises = [...customs.values()];
  return out;
}

/** Short line for lists: "4 days · 6 routines · Intermediate · Hypertrophy" */
export function packSummary(p: Pick<Pack, 'daysPerWeek' | 'routines' | 'level' | 'goal' | 'weeks'>): string {
  const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
  return [
    p.weeks ? `${p.weeks}-week program` : null,
    p.daysPerWeek ? `${p.daysPerWeek} day${p.daysPerWeek === 1 ? '' : 's'}/week` : null,
    `${p.routines.length} routine${p.routines.length === 1 ? '' : 's'}`,
    p.level ? cap(p.level) : null,
    p.goal ? cap(p.goal) : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
