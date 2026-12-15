// Split builder: a few answers in, a routine pack out. All rules, no AI.
//
// 1. Pick a split from the days a week (and level and goal): full body, upper/lower,
//    upper/lower + push/pull/legs, push/pull/legs, Arnold or a bro split.
// 2. Each day is a list of slots in priority order (a movement pattern and a role).
// 3. Each slot takes the first exercise that suits the equipment and level, skipping ones
//    already in that day. B days take the next choice, so they differ from A days.
// 4. Sets, reps and rest come from the goal and the role; the session length decides how
//    many slots fit; an emphasis adds a set to, and keeps, the slots it covers.
import type { Exercise } from '../types.ts';
import type { Pack, PackExercise, PackGoal, PackLevel, PackSet } from './pack.ts';
import { PACK_FORMAT, PACK_VERSION } from './pack.ts';

export type Setup = 'gym' | 'home' | 'dumbbells' | 'bodyweight';
export type Emphasis = 'balanced' | 'upper' | 'lower' | 'glutes' | 'arms';
export type TrainTime = 'morning' | 'midday' | 'evening' | 'varies';
export type SplitKey = 'fullBody2' | 'fullBody3' | 'upperLower' | 'hybrid5' | 'ppl' | 'arnold' | 'bro';

export interface Answers {
  goal: PackGoal;
  level: PackLevel;
  /** Weekdays, 0 = Monday … 6 = Sunday. */
  days: number[];
  minutes: number;
  setup: Setup;
  /** A pull-up bar, for dumbbell and bodyweight setups (gyms and home gyms have one). */
  pullUpBar?: boolean;
  emphasis: Emphasis;
  time: TrainTime;
  /** Use this split instead of the recommended one. */
  split?: SplitKey;
}

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
export const SPLIT_NAMES: Record<SplitKey, string> = {
  fullBody2: 'Full Body A/B',
  fullBody3: 'Full Body 3x',
  upperLower: 'Upper / Lower',
  hybrid5: 'Upper / Lower + Push / Pull / Legs',
  ppl: 'Push / Pull / Legs',
  arnold: 'Arnold Split',
  bro: 'Bro Split',
};

/* ---------------- exercises by movement ---------------- */

type Need = 'barbell' | 'dumbbell' | 'cable' | 'machine' | 'bar' | 'bench';
export type Pattern =
  | 'squat' | 'deadlift' | 'hinge' | 'lunge' | 'quad' | 'quadIso' | 'hamCurl' | 'glute' | 'calf'
  | 'hPush' | 'incline' | 'vPush' | 'hPull' | 'vPull' | 'chestIso' | 'latRaise' | 'rearDelt' | 'biceps' | 'triceps' | 'core';
/** [library name, what it needs, lowest level (0–2), highest level] */
type Cand = [string, Need[], number?, number?];

export const PATTERNS: Record<Pattern, Cand[]> = {
  squat: [
    ['Goblet Squat', ['dumbbell'], 0, 0],
    ['Squat (Barbell)', ['barbell'], 1],
    ['Hack Squat (Machine)', ['machine']],
    ['Front Squat', ['barbell'], 1],
    ['Squat (Barbell)', ['barbell'], 0, 0],
    ['Squat (Smith Machine)', ['machine']],
    ['Goblet Squat', ['dumbbell']],
    ['Squat (Dumbbell)', ['dumbbell']],
    ['Pistol Squat', [], 2],
    ['Assisted Pistol Squats', [], 1],
    ['Bodyweight Squat', []],
  ],
  deadlift: [
    ['Deadlift (Barbell)', ['barbell'], 1],
    ['Deadlift (Trap Bar)', ['machine']],
    ['Deadlift (Dumbbell)', ['dumbbell']],
    ['Romanian Deadlift (Barbell)', ['barbell']],
    ['Romanian Deadlift (Dumbbell)', ['dumbbell']],
    ['Single Leg Romanian Deadlift (Dumbbell)', ['dumbbell']],
    ['Hip Thrust (Bodyweight)', []],
    ['Single Leg Glute Bridge', []],
  ],
  hinge: [
    ['Romanian Deadlift (Barbell)', ['barbell']],
    ['Romanian Deadlift (Dumbbell)', ['dumbbell']],
    ['Stiff Leg Deadlift', ['barbell'], 1],
    ['Good Morning (Barbell)', ['barbell'], 2],
    ['Single Leg Romanian Deadlift (Dumbbell)', ['dumbbell']],
    ['Nordic Hamstrings Curls', [], 1],
    ['Single Leg Glute Bridge', []],
  ],
  lunge: [
    ['Bulgarian Split Squat', ['dumbbell', 'bench']],
    ['Walking Lunge (Dumbbell)', ['dumbbell']],
    ['Reverse Lunge (Dumbbell)', ['dumbbell']],
    ['Step Up (Dumbbell)', ['dumbbell', 'bench']],
    ['Split Squat (Dumbbell)', ['dumbbell']],
    ['Reverse Lunge', []],
    ['Lunge (Bodyweight)', []],
  ],
  quad: [
    ['Leg Press (Machine)', ['machine']],
    ['Hack Squat (Machine)', ['machine']],
    ['Front Squat', ['barbell'], 1],
    ['Step Up (Dumbbell)', ['dumbbell', 'bench']],
    ['Split Squat (Dumbbell)', ['dumbbell']],
    ['Goblet Squat', ['dumbbell']],
    ['Assisted Pistol Squats', []],
    ['Bodyweight Squat', []],
  ],
  quadIso: [
    ['Leg Extension (Machine)', ['machine']],
    ['Reverse Nordic', [], 1],
    ['Wall Sit', []],
  ],
  hamCurl: [
    ['Lying Leg Curl (Machine)', ['machine']],
    ['Seated Leg Curl (Machine)', ['machine']],
    ['Leg Curl (Dumbbell)', ['dumbbell', 'bench']],
    ['Single Leg Romanian Deadlift (Dumbbell)', ['dumbbell']],
    ['Nordic Hamstrings Curls', [], 1],
    ['Single Leg Glute Bridge', []],
  ],
  glute: [
    ['Hip Thrust (Barbell)', ['barbell', 'bench']],
    ['Hip Thrust (Machine)', ['machine']],
    ['Hip Thrust (Dumbbell)', ['dumbbell', 'bench']],
    ['Cable Pull Through', ['cable']],
    ['Single Leg Hip Thrust', []],
    ['Hip Thrust (Bodyweight)', []],
  ],
  calf: [
    ['Standing Calf Raise (Machine)', ['machine']],
    ['Seated Calf Raise', ['machine']],
    ['Standing Calf Raise (Dumbbell)', ['dumbbell']],
    ['Single Leg Calf Raise (Dumbbell)', ['dumbbell']],
    ['Calf Raise (Bodyweight)', []],
  ],
  hPush: [
    ['Bench Press (Barbell)', ['barbell', 'bench']],
    ['Bench Press (Dumbbell)', ['dumbbell', 'bench']],
    ['Chest Press (Machine)', ['machine']],
    ['Floor Press (Dumbbell)', ['dumbbell']],
    ['Push Up', []],
    ['Archer Push Up', [], 2],
  ],
  incline: [
    ['Incline Bench Press (Dumbbell)', ['dumbbell', 'bench']],
    ['Incline Bench Press (Barbell)', ['barbell', 'bench']],
    ['Incline Chest Press (Machine)', ['machine']],
    ['Decline Push Up', []],
  ],
  vPush: [
    ['Seated Overhead Press (Dumbbell)', ['dumbbell', 'bench'], 0, 0],
    ['Overhead Press (Barbell)', ['barbell'], 1],
    ['Seated Overhead Press (Dumbbell)', ['dumbbell', 'bench']],
    ['Shoulder Press (Machine)', ['machine']],
    ['Overhead Press (Dumbbell)', ['dumbbell']],
    ['Arnold Press (Dumbbell)', ['dumbbell']],
    ['Handstand Push Up', [], 2],
    ['Pike Push Up', []],
  ],
  hPull: [
    ['Seated Cable Row - V Grip (Cable)', ['cable'], 0, 0],
    ['Bent Over Row (Barbell)', ['barbell'], 1],
    ['Chest Supported Incline Row (Dumbbell)', ['dumbbell', 'bench']],
    ['Seated Cable Row - V Grip (Cable)', ['cable']],
    ['Seated Row (Machine)', ['machine']],
    ['Dumbbell Row', ['dumbbell']],
    ['Inverted Row', []],
  ],
  vPull: [
    ['Lat Pulldown (Cable)', ['cable'], 0, 0],
    ['Pull Up', ['bar'], 1],
    ['Lat Pulldown (Cable)', ['cable']],
    ['Chin Up', ['bar'], 1],
    ['Lat Pulldown (Machine)', ['machine']],
    ['Pull Up (Assisted)', ['machine']],
    ['Chin Up (Negative)', ['bar']],
    ['Pullover (Dumbbell)', ['dumbbell', 'bench']],
  ],
  chestIso: [
    ['Cable Fly Crossovers', ['cable']],
    ['Butterfly (Pec Deck)', ['machine']],
    ['Chest Fly (Dumbbell)', ['dumbbell', 'bench']],
    ['Chest Dip', ['bar'], 1],
    ['Decline Push Up', []],
  ],
  latRaise: [
    ['Lateral Raise (Dumbbell)', ['dumbbell']],
    ['Lateral Raise (Cable)', ['cable']],
    ['Lateral Raise (Machine)', ['machine']],
  ],
  rearDelt: [
    ['Face Pull', ['cable']],
    ['Rear Delt Reverse Fly (Dumbbell)', ['dumbbell']],
    ['Rear Delt Reverse Fly (Machine)', ['machine']],
    ['Superman', []],
  ],
  biceps: [
    ['Bicep Curl (Barbell)', ['barbell']],
    ['Bicep Curl (Dumbbell)', ['dumbbell']],
    ['Hammer Curl (Dumbbell)', ['dumbbell']],
    ['Incline Curl (Dumbbell)', ['dumbbell', 'bench']],
    ['Bicep Curl (Cable)', ['cable']],
    ['Preacher Curl (Machine)', ['machine']],
    ['Chin Up', ['bar']],
  ],
  triceps: [
    ['Triceps Rope Pushdown', ['cable']],
    ['Skullcrusher (EZ Bar)', ['barbell', 'bench']],
    ['Overhead Triceps Extension (Dumbbell)', ['dumbbell']],
    ['Overhead Triceps Extension (Cable)', ['cable']],
    ['Close Grip Bench Press', ['barbell', 'bench'], 1],
    ['Skullcrusher (Dumbbell)', ['dumbbell', 'bench']],
    ['Diamond Push Up', []],
    ['Bench Dip', []],
  ],
  core: [
    ['Dead Bug', [], 0, 0],
    ['Plank', [], 0, 0],
    ['Hanging Leg Raise', ['bar'], 1],
    ['Cable Crunch', ['cable']],
    ['Plank', []],
    ['Hanging Knee Raise', ['bar']],
    ['Reverse Crunch', []],
    ['Dead Bug', []],
    ['Side Plank', []],
    ['Bird Dog', []],
  ],
};

const HAVE: Record<Setup, Need[]> = {
  gym: ['barbell', 'dumbbell', 'cable', 'machine', 'bar', 'bench'],
  home: ['barbell', 'dumbbell', 'bar', 'bench'],
  dumbbells: ['dumbbell', 'bench'],
  bodyweight: [],
};

/* ---------------- days ---------------- */

export type Role = 'main' | 'sec' | 'acc' | 'iso';
/** pattern, role, which choice (0 = A day, 1 = B day…), muscles it counts toward for an emphasis */
export type Slot = [Pattern, Role, number?];
interface Day {
  title: string;
  notes?: string;
  slots: Slot[];
}

const TAGS: Record<Pattern, Emphasis[]> = {
  squat: ['lower'], deadlift: ['lower', 'glutes'], hinge: ['lower', 'glutes'], lunge: ['lower', 'glutes'], quad: ['lower'], quadIso: ['lower'],
  hamCurl: ['lower'], glute: ['glutes', 'lower'], calf: ['lower'],
  hPush: ['upper'], incline: ['upper'], vPush: ['upper'], hPull: ['upper'], vPull: ['upper'], chestIso: ['upper'], latRaise: ['upper'],
  rearDelt: ['upper'], biceps: ['upper', 'arms'], triceps: ['upper', 'arms'], core: [],
};

const FB_A: Day = { title: 'Full Body A', slots: [['squat', 'main'], ['hPush', 'main'], ['hPull', 'sec'], ['hinge', 'acc'], ['latRaise', 'iso'], ['biceps', 'iso'], ['core', 'iso'], ['calf', 'iso']] };
const FB_B: Day = { title: 'Full Body B', slots: [['deadlift', 'main'], ['vPush', 'main'], ['vPull', 'sec'], ['lunge', 'acc'], ['triceps', 'iso'], ['glute', 'acc'], ['core', 'iso', 1], ['rearDelt', 'iso']] };
const FB_C: Day = { title: 'Full Body C', slots: [['quad', 'sec'], ['incline', 'sec'], ['hPull', 'sec', 1], ['hamCurl', 'acc'], ['rearDelt', 'iso'], ['biceps', 'iso', 1], ['triceps', 'iso', 1], ['core', 'iso', 2]] };
const UPPER = (v: number): Day => ({
  title: v ? 'Upper B' : 'Upper A',
  slots: v
    ? [['incline', 'sec'], ['vPull', 'sec', 1], ['hPull', 'sec', 1], ['vPush', 'acc', 1], ['chestIso', 'iso'], ['latRaise', 'iso'], ['triceps', 'iso', 1], ['biceps', 'iso', 1], ['rearDelt', 'iso']]
    : [['hPush', 'main'], ['hPull', 'main'], ['vPush', 'sec'], ['vPull', 'sec'], ['triceps', 'iso'], ['biceps', 'iso'], ['latRaise', 'iso']],
});
const LOWER = (v: number): Day => ({
  title: v ? 'Lower B' : 'Lower A',
  slots: v
    ? [['deadlift', 'main'], ['lunge', 'acc'], ['quadIso', 'iso'], ['hamCurl', 'iso', 1], ['glute', 'acc'], ['calf', 'iso', 1], ['core', 'iso', 1]]
    : [['squat', 'main'], ['hinge', 'sec'], ['quad', 'acc'], ['hamCurl', 'iso'], ['calf', 'iso'], ['core', 'iso']],
});
const PUSH = (v: number, suffix = ''): Day => ({
  title: 'Push' + suffix,
  notes: 'Chest, shoulders and triceps.',
  slots: v
    ? [['incline', 'main', 1], ['vPush', 'sec', 1], ['hPush', 'acc', 1], ['latRaise', 'iso', 1], ['chestIso', 'iso', 1], ['triceps', 'iso', 1], ['triceps', 'iso', 2]]
    : [['hPush', 'main'], ['vPush', 'sec'], ['incline', 'acc'], ['latRaise', 'iso'], ['chestIso', 'iso'], ['triceps', 'iso'], ['triceps', 'iso', 1]],
});
const PULL = (v: number, suffix = ''): Day => ({
  title: 'Pull' + suffix,
  notes: 'Back, rear delts and biceps.',
  slots: v
    ? [['hPull', 'main', 1], ['vPull', 'sec', 1], ['hPull', 'acc', 2], ['rearDelt', 'iso', 1], ['biceps', 'iso', 1], ['biceps', 'iso', 2], ['core', 'iso', 1]]
    : [['vPull', 'main'], ['hPull', 'sec'], ['deadlift', 'acc'], ['rearDelt', 'iso'], ['biceps', 'iso'], ['biceps', 'iso', 1], ['core', 'iso']],
});
const LEGS = (v: number, suffix = ''): Day => ({
  title: 'Legs' + suffix,
  notes: 'Quads, hamstrings, glutes and calves.',
  slots: v
    ? [['deadlift', 'main'], ['quad', 'sec', 1], ['lunge', 'acc'], ['hamCurl', 'iso', 1], ['glute', 'acc'], ['calf', 'iso', 1], ['core', 'iso', 1]]
    : [['squat', 'main'], ['hinge', 'sec'], ['quad', 'acc'], ['hamCurl', 'iso'], ['quadIso', 'iso'], ['calf', 'iso'], ['core', 'iso']],
});

const SPLITS: Record<SplitKey, (days: number) => Day[]> = {
  fullBody2: () => [FB_A, FB_B],
  fullBody3: () => [FB_A, FB_B, FB_C],
  upperLower: () => [UPPER(0), LOWER(0), UPPER(1), LOWER(1)],
  hybrid5: () => [UPPER(0), LOWER(0), PUSH(1), PULL(1), LEGS(1)],
  ppl: (n) => (n >= 6 ? [PUSH(0, ' A'), PULL(0, ' A'), LEGS(0, ' A'), PUSH(1, ' B'), PULL(1, ' B'), LEGS(1, ' B')] : [PUSH(0), PULL(0), LEGS(0)]),
  arnold: (n) => {
    const days = (v: number, s: string): Day[] => [
      { title: 'Chest & Back' + s, slots: [['hPush', 'main', v], ['vPull', 'main', v], ['incline', 'sec', v], ['hPull', 'sec', v], ['chestIso', 'iso', v], ['hPull', 'acc', v + 1], ['core', 'iso', v]] },
      { title: 'Shoulders & Arms' + s, slots: [['vPush', 'main', v], ['latRaise', 'iso', v], ['biceps', 'acc', v], ['triceps', 'acc', v], ['rearDelt', 'iso', v], ['biceps', 'iso', v + 1], ['triceps', 'iso', v + 1]] },
      { ...(v ? LEGS(1, s) : LEGS(0, s)) },
    ];
    return n >= 6 ? [...days(0, ' A'), ...days(1, ' B')] : days(0, '');
  },
  bro: () => [
    { title: 'Chest', slots: [['hPush', 'main'], ['incline', 'sec'], ['hPush', 'acc', 1], ['chestIso', 'iso'], ['chestIso', 'iso', 1], ['triceps', 'iso']] },
    { title: 'Back', slots: [['deadlift', 'main'], ['vPull', 'sec'], ['hPull', 'sec'], ['hPull', 'acc', 1], ['vPull', 'acc', 1], ['rearDelt', 'iso']] },
    { title: 'Shoulders', slots: [['vPush', 'main'], ['vPush', 'acc', 1], ['latRaise', 'iso'], ['latRaise', 'iso', 1], ['rearDelt', 'iso'], ['rearDelt', 'iso', 1], ['core', 'iso']] },
    LEGS(0),
    { title: 'Arms', slots: [['triceps', 'sec', 4], ['biceps', 'sec'], ['triceps', 'acc'], ['biceps', 'acc', 1], ['triceps', 'iso', 1], ['biceps', 'iso', 2], ['core', 'iso', 1]] },
  ],
};

/** The splits that fit, recommended first. */
export function splitOptions(a: Pick<Answers, 'days' | 'level' | 'goal' | 'emphasis'>): SplitKey[] {
  const n = Math.min(6, Math.max(2, a.days.length));
  const adv = a.level === 'advanced';
  const beg = a.level === 'beginner';
  const size = a.goal === 'hypertrophy';
  switch (n) {
    case 2:
      return ['fullBody2'];
    case 3:
      return beg ? ['fullBody2', 'fullBody3'] : ['fullBody3', 'fullBody2', 'ppl'];
    case 4:
      return ['upperLower', 'fullBody3'];
    case 5:
      return size && a.emphasis === 'arms' ? ['bro', 'hybrid5', 'upperLower'] : beg ? ['hybrid5', 'upperLower'] : ['hybrid5', 'bro', 'upperLower'];
    default:
      return adv && size ? ['arnold', 'ppl', 'hybrid5'] : ['ppl', 'arnold', 'hybrid5'];
  }
}

/* ---------------- sets ---------------- */

type Scheme = { sets: number; reps: [number, number]; rest: number };
const SCHEMES: Record<PackGoal, Record<Role, Scheme>> = {
  strength: { main: { sets: 5, reps: [3, 5], rest: 180 }, sec: { sets: 3, reps: [5, 8], rest: 150 }, acc: { sets: 3, reps: [8, 12], rest: 90 }, iso: { sets: 3, reps: [10, 15], rest: 60 } },
  hypertrophy: { main: { sets: 4, reps: [6, 10], rest: 150 }, sec: { sets: 3, reps: [8, 12], rest: 120 }, acc: { sets: 3, reps: [10, 12], rest: 90 }, iso: { sets: 3, reps: [12, 15], rest: 60 } },
  general: { main: { sets: 3, reps: [6, 10], rest: 120 }, sec: { sets: 3, reps: [8, 12], rest: 90 }, acc: { sets: 3, reps: [10, 12], rest: 75 }, iso: { sets: 2, reps: [12, 15], rest: 60 } },
  endurance: { main: { sets: 3, reps: [12, 15], rest: 75 }, sec: { sets: 3, reps: [12, 15], rest: 60 }, acc: { sets: 3, reps: [15, 20], rest: 45 }, iso: { sets: 2, reps: [15, 20], rest: 45 } },
};
const LEVEL_N: Record<PackLevel, number> = { beginner: 0, intermediate: 1, advanced: 2 };

/* ---------------- build ---------------- */

export interface BuildResult {
  split: SplitKey;
  options: SplitKey[];
  pack: Pack;
  /** Why this split, and anything worth knowing, in plain sentences. */
  notes: string[];
}

interface DayCtx {
  lv: number;
  have: Set<Need>;
  byName: Map<string, Exercise>;
  scheme: Record<Role, Scheme>;
  minutes: number;
  emphasis: Emphasis;
  time: TrainTime;
}

interface BuiltExercise {
  /** Which slot of the day it fills. */
  slot: Slot;
  out: PackExercise;
}

/** The exercises that can fill a pattern with this equipment and level, by name. */
function candidates(p: Pattern, ctx: DayCtx, used: Set<string>): string[] {
  const fits = PATTERNS[p].filter(([name, needs, min = 0, max = 2]) => ctx.lv >= min && ctx.lv <= max && needs.every((x) => ctx.have.has(x)) && ctx.byName.has(name));
  return [...new Set(fits.map((c) => c[0]))].filter((x) => !used.has(x));
}

/** Sets, reps and rest for one exercise in a slot, and roughly how long it takes (seconds). */
function prescribe(ex: Exercise, [p, role]: Slot, ctx: DayCtx): { out: PackExercise; cost: number; boost: boolean } {
  // Short sessions: a set less and a little less rest on the big lifts.
  const short = ctx.minutes <= 45 && (role === 'main' || role === 'sec');
  const base = ctx.scheme[role];
  const s = short ? { ...base, sets: base.sets - (role === 'main' ? 1 : 0), rest: base.rest - 30 } : base;
  const boost = ctx.emphasis !== 'balanced' && TAGS[p].includes(ctx.emphasis);
  const sets = Math.max(2, s.sets - (ctx.lv === 0 && role === 'main' ? 1 : 0)) + (boost ? 1 : 0);
  const barbell = ex.equipment === 'barbell' || ex.equipment === 'machine';
  const warm = role === 'main' && ex.type === 'weight_reps' ? (barbell ? 2 : 1) + (ctx.time === 'morning' ? 1 : 0) : role === 'sec' && barbell && ex.type === 'weight_reps' ? 1 : 0;
  const timed = ex.type === 'duration';
  const work: PackSet = timed ? { durationSeconds: [30, 45, 60][ctx.lv] } : { reps: s.reps[0], repsMax: s.reps[1] };
  const cost = sets * (30 + s.rest) + warm * 60 + 60;
  const out: PackExercise = {
    exercise: ex.name,
    id: ex.id,
    restSeconds: s.rest,
    sets: [...Array.from({ length: warm }, (): PackSet => ({ type: 'warmup', reps: 10 })), ...Array.from({ length: sets }, () => ({ ...work }))],
  };
  return { out, cost, boost };
}

/**
 * Fill a day's slots, then keep what fits the time: the most important first (at least 3,
 * at most 9), back in their order. `choose` picks a name from the ones that fit each slot.
 */
function buildDay(slots: Slot[], ctx: DayCtx, choose: (fits: string[], slot: Slot) => string): { exercises: BuiltExercise[]; minutes: number } {
  const budget = Math.max(20, ctx.minutes) * 60 - 5 * 60;
  const used = new Set<string>();
  const chosen = slots.flatMap((slot, i) => {
    const [p, role] = slot;
    const fits = candidates(p, ctx, used);
    if (!fits.length) return [];
    const ex = ctx.byName.get(choose(fits, slot))!;
    used.add(ex.name);
    const { out, cost, boost } = prescribe(ex, slot, ctx);
    return [{ slot, out, cost, i, prio: i - (boost ? 5 : 0) - (role === 'main' ? 10 : 0) }];
  });
  let spent = 0;
  const keep = new Set<number>();
  for (const c of [...chosen].sort((x, y) => x.prio - y.prio)) {
    if (keep.size >= 3 && spent + c.cost > budget) continue;
    if (keep.size >= 9) break;
    keep.add(c.i);
    spent += c.cost;
  }
  return { exercises: chosen.filter((c) => keep.has(c.i)).map(({ slot, out }) => ({ slot, out })), minutes: Math.round(spent / 60) + 5 };
}

export function buildSplit(a: Answers, library: Exercise[]): BuildResult {
  const byName = new Map(library.filter((e) => !e.custom).map((e) => [e.name, e]));
  const lv = LEVEL_N[a.level];
  const have = new Set<Need>(HAVE[a.setup]);
  if (a.pullUpBar) have.add('bar');
  const days = [...new Set(a.days)].filter((d) => d >= 0 && d <= 6).sort((x, y) => x - y);
  const n = Math.min(6, Math.max(2, days.length || 3));
  const options = splitOptions({ ...a, days: days.length ? days : [0, 2, 4] });
  const split = a.split && options.includes(a.split) ? a.split : options[0];
  const plan = SPLITS[split](n);
  const scheme = SCHEMES[a.goal];

  const ctx: DayCtx = { lv, have, byName, scheme, minutes: a.minutes, emphasis: a.emphasis, time: a.time };
  const routines = plan.map((day) => {
    const built = buildDay(day.slots, ctx, (fits, [, , v = 0]) => fits[v % fits.length]);
    return { title: day.title, ...(day.notes ? { notes: day.notes } : {}), exercises: built.exercises.map((x) => x.out), minutes: built.minutes };
  });

  // Which weekday runs which routine.
  const cycle = routines.length;
  const schedule = days.length ? days : [0, 2, 4];
  const byRoutine = routines.map((_, i) => schedule.filter((_, k) => k % cycle === i).map((d) => WEEKDAYS[d]));
  routines.forEach((r, i) => {
    const when = byRoutine[i].length && schedule.length % cycle === 0 ? byRoutine[i].join(' & ') : '';
    const bits = [when, `about ${r.minutes} min`, r.notes].filter(Boolean);
    r.notes = bits.join(' · ');
  });

  const notes: string[] = [];
  const name = SPLIT_NAMES[split];
  const why: Record<SplitKey, string> = {
    fullBody2: 'Two full-body workouts cover everything each session, so even two or three days a week trains each muscle often enough.',
    fullBody3: 'Three different full-body days: each muscle gets trained three times a week, with variety between days.',
    upperLower: 'Upper and lower days, twice each: every muscle twice a week with enough rest between.',
    hybrid5: 'An upper/lower pair plus push, pull and legs: five days with each muscle trained about twice a week.',
    ppl: n >= 6 ? 'Push, pull and legs twice through: high volume, each muscle twice a week.' : 'Push, pull and legs once a week each.',
    arnold: 'Chest & back, shoulders & arms, legs, twice a week: lots of volume for experienced lifters.',
    bro: 'One muscle group a day: lots of work per muscle with a full week to recover.',
  };
  notes.push(why[split]);
  if (schedule.length % cycle !== 0 && cycle < schedule.length) notes.push(`You train ${schedule.length} days and the split has ${cycle} routines: just do the next one in order each day.`);
  if (schedule.length > cycle && schedule.length % cycle === 0 && cycle < schedule.length) notes.push('Each routine runs more than once a week.');
  if (cycle > schedule.length) notes.push(`There are ${cycle} routines for ${schedule.length} days: rotate through them in order (${routines.map((r) => r.title.replace('Full Body ', '')).join(', ')}, then start again).`);
  const fullBody = split === 'fullBody2' || split === 'fullBody3';
  if (fullBody && schedule.some((d, i) => i > 0 && d - schedule[i - 1] === 1)) notes.push('Full-body days back to back are hard to recover from. If you can, leave a day between them.');
  if (a.level === 'beginner' && n >= 5) notes.push('Five or six days is a lot when starting out. Three or four days usually brings the same progress with better recovery.');
  if (a.days.length > 6) notes.push('Seven days a week leaves no rest: the plan uses six. Take one day off.');
  if (a.time === 'morning') notes.push('Training early: the first lift of each day has an extra warm-up set.');
  if (a.setup === 'bodyweight' && !a.pullUpBar) notes.push("Without a pull-up bar there's little to pull with: a bar (or rings) adds pull-ups, chin-ups and hanging leg raises.");
  const over = routines.filter((r) => r.minutes > a.minutes + 5);
  if (over.length) notes.push(`Some days run past ${a.minutes} minutes even at their shortest. Drop the last exercise if you're short on time.`);

  const progression =
    a.goal === 'strength'
      ? 'Add a little weight to the main lifts whenever you hit the top of the reps on every set.'
      : 'Use double progression: when every set reaches the top of its rep range, add the smallest weight step and work back up.';
  const pack: Pack = {
    format: PACK_FORMAT,
    version: PACK_VERSION,
    title: `My ${name}`,
    description: [notes[0], `Days: ${schedule.map((d) => WEEKDAYS[d]).join(', ')}. About ${a.minutes} minutes a session.`, progression].join(' '),
    goal: a.goal,
    level: a.level,
    daysPerWeek: Math.min(7, schedule.length),
    equipment: equipmentOf(a),
    routines: routines.map(({ minutes: _m, ...r }) => r),
  };
  return { split, options, pack, notes };
}

function equipmentOf(a: Answers): NonNullable<Pack['equipment']> {
  switch (a.setup) {
    case 'gym':
      return ['barbell', 'dumbbell', 'cable', 'machine', 'none'];
    case 'home':
      return ['barbell', 'dumbbell', 'none'];
    case 'dumbbells':
      return ['dumbbell', 'none'];
    default:
      return ['none'];
  }
}

/* ---------------- random workout ---------------- */

export type Focus = 'full' | 'upper' | 'lower' | 'push' | 'pull' | 'legs' | 'arms';
export const FOCUS_NAMES: Record<Focus, string> = {
  full: 'Full Body',
  upper: 'Upper Body',
  lower: 'Lower Body',
  push: 'Push',
  pull: 'Pull',
  legs: 'Legs',
  arms: 'Arms & Shoulders',
};
export const FOCUSES = Object.keys(FOCUS_NAMES) as Focus[];

const ARMS: Day[] = [
  { title: 'Arms', slots: [['vPush', 'sec'], ['biceps', 'sec'], ['triceps', 'sec'], ['latRaise', 'iso'], ['biceps', 'acc'], ['triceps', 'acc'], ['rearDelt', 'iso'], ['core', 'iso']] },
  { title: 'Arms', slots: [['triceps', 'sec'], ['biceps', 'sec'], ['vPush', 'acc'], ['triceps', 'iso'], ['biceps', 'iso'], ['latRaise', 'iso'], ['rearDelt', 'iso']] },
];
/** The day layouts each focus draws from. */
const FOCUS_DAYS: Record<Focus, Day[]> = {
  full: [FB_A, FB_B, FB_C],
  upper: [UPPER(0), UPPER(1)],
  lower: [LOWER(0), LOWER(1)],
  push: [PUSH(0), PUSH(1)],
  pull: [PULL(0), PULL(1)],
  legs: [LEGS(0), LEGS(1)],
  arms: ARMS,
};

export interface RandomOptions {
  /** 'any' picks a focus at random. */
  focus: Focus | 'any';
  minutes: number;
  setup: Setup;
  goal: PackGoal;
  level?: PackLevel;
  pullUpBar?: boolean;
  /** Exercise names done lately: chosen only when nothing else fits a slot. */
  avoid?: string[];
}

export interface RandomExercise {
  /** Movement pattern and role of the slot it fills (for swapping). */
  slot: Slot;
  out: PackExercise;
}

export interface RandomWorkout {
  title: string;
  focus: Focus;
  exercises: RandomExercise[];
  /** About how long it takes. */
  minutes: number;
}

function randomCtx(o: RandomOptions, library: Exercise[]): DayCtx {
  const have = new Set<Need>(HAVE[o.setup]);
  if (o.pullUpBar) have.add('bar');
  return {
    lv: LEVEL_N[o.level ?? 'intermediate'],
    have,
    byName: new Map(library.filter((e) => !e.custom).map((e) => [e.name, e])),
    scheme: SCHEMES[o.goal],
    minutes: o.minutes,
    emphasis: 'balanced',
    time: 'varies',
  };
}

/**
 * One name from the ones that fit a slot. The lists run from the best choice to the fallbacks,
 * so: with equipment, skip the bodyweight fallbacks (core aside); prefer ones not done lately;
 * then pick among the first few (the usual three for the big lifts).
 */
function randomPick(fits: string[], [p, role]: Slot, ctx: DayCtx, avoid: Set<string>, rand: () => number): string {
  const bodyweight = (n: string) => PATTERNS[p].some(([x, needs]) => x === n && needs.length === 0);
  const kitted = ctx.have.size && p !== 'core' ? fits.filter((n) => !bodyweight(n)) : [];
  const usable = kitted.length ? kitted : fits;
  const fresh = usable.filter((x) => !avoid.has(x));
  const pool = (fresh.length ? fresh : usable).slice(0, role === 'main' ? 3 : 5);
  return pool[Math.floor(rand() * pool.length) % pool.length];
}

const minutesOf = (list: RandomExercise[], ctx: DayCtx) =>
  Math.round(list.reduce((t, x) => t + prescribe(ctx.byName.get(x.out.exercise)!, x.slot, ctx).cost, 0) / 60) + 5;

/** A workout made up on the spot: a day layout for the focus, filled with random exercises that suit the equipment. */
export function randomWorkout(o: RandomOptions, library: Exercise[], rand: () => number = Math.random): RandomWorkout {
  const focus = o.focus === 'any' ? FOCUSES[Math.floor(rand() * FOCUSES.length) % FOCUSES.length] : o.focus;
  const days = FOCUS_DAYS[focus];
  const day = days[Math.floor(rand() * days.length) % days.length];
  const ctx = randomCtx(o, library);
  const avoid = new Set(o.avoid ?? []);
  const built = buildDay(day.slots, ctx, (fits, slot) => randomPick(fits, slot, ctx, avoid, rand));
  return { title: `Random ${FOCUS_NAMES[focus]}`, focus, exercises: built.exercises, minutes: built.minutes };
}

/** Swap one exercise for another that fills the same slot. Unchanged when nothing else fits. */
export function swapExercise(w: RandomWorkout, index: number, o: RandomOptions, library: Exercise[], rand: () => number = Math.random): RandomWorkout {
  const cur = w.exercises[index];
  if (!cur) return w;
  const ctx = randomCtx(o, library);
  const used = new Set(w.exercises.map((x) => x.out.exercise));
  const fits = candidates(cur.slot[0], ctx, used);
  if (!fits.length) return w;
  const ex = ctx.byName.get(randomPick(fits, cur.slot, ctx, new Set(o.avoid ?? []), rand))!;
  const exercises = w.exercises.map((x, k) => (k === index ? { slot: x.slot, out: prescribe(ex, x.slot, ctx).out } : x));
  return { ...w, exercises, minutes: minutesOf(exercises, ctx) };
}
