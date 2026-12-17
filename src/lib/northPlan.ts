// Syncing workout time to a North duration habit, and water and macros to quantity habits:
// the pure part (no database, no network).
//
// North keeps one entry per habit per day, in seconds. Several workouts can land on one day,
// and the person may also log time there by hand, so we never overwrite an entry: we remember
// what each workout added (`sent`) and change the entry by the difference. Editing a workout
// moves its time; deleting it takes its time back off.

import { ML_PER_FLOZ, totals, type Intake, type NutrientKey } from './intake.ts';

/** What one workout has added to North: seconds (or amounts) per North day (YYYY-MM-DD). */
export type Sent = Record<string, number>;
export type SentMap = Record<string, Sent>;

export interface WorkoutTime {
  id: string;
  start: number;
  end: number;
}

/** "03:30" → 210 minutes; anything unreadable → 0 (midnight). */
export function resetMinutes(resetTime: string | null | undefined): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(resetTime ?? '');
  if (!m) return 0;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : 0;
}

/**
 * The North day a moment belongs to: before the day's reset time, it's still yesterday.
 * In `timeZone` (an IANA name such as "America/Denver") when given, else this device's own.
 */
export function northDate(ms: number, resetTime?: string | null, timeZone?: string | null): string {
  const t = ms - resetMinutes(resetTime) * 60_000;
  if (timeZone) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(t).map((p) => [p.type, p.value]),
    );
    return `${parts.year}-${parts.month}-${parts.day}`;
  }
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Whether this runtime knows the time zone name. */
export function validTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Whole minutes, in seconds (North shows minutes; seconds would just be noise). */
export const workoutSeconds = (w: WorkoutTime) => Math.max(0, Math.round((w.end - w.start) / 60_000) * 60);

export interface NorthPlan {
  /** Seconds (or amounts) to add, or take off when negative, per North day. */
  deltas: Map<string, number>;
  /** The bookkeeping once the days in `done` are written (the rest are tried again next time). */
  next: (done: Set<string>) => SentMap;
}

/** Amounts can be fractional (fl oz, liters): keep sums clean so "no change" is exactly zero. */
const clean = (n: number) => Math.round(n * 1e6) / 1e6;

/** What each workout should have added, on the North day it started: compared with what was sent. */
export function planAmounts(items: { id: string; start: number; amount: number }[], sent: SentMap, since: number, resetTime?: string | null, timeZone?: string | null): NorthPlan {
  const want: SentMap = {};
  for (const it of items) {
    if (it.start < since || !(it.amount > 0)) continue;
    want[it.id] = { [northDate(it.start, resetTime, timeZone)]: it.amount };
  }
  const deltas = new Map<string, number>();
  const ids = new Set([...Object.keys(want), ...Object.keys(sent)]);
  for (const id of ids) {
    const have = sent[id] ?? {};
    const to = want[id] ?? {};
    for (const date of new Set([...Object.keys(have), ...Object.keys(to)])) {
      const d = clean((to[date] ?? 0) - (have[date] ?? 0));
      if (d) deltas.set(date, clean((deltas.get(date) ?? 0) + d));
    }
  }
  for (const [date, d] of deltas) if (!d) deltas.delete(date);
  return {
    deltas,
    next(done) {
      const out: SentMap = {};
      for (const id of ids) {
        const have = sent[id] ?? {};
        const to = want[id] ?? {};
        const parts: Sent = {};
        for (const date of new Set([...Object.keys(have), ...Object.keys(to)])) {
          // A day whose total didn't change needs no write, so it counts as done.
          const v = done.has(date) || !deltas.get(date) ? (to[date] ?? 0) : (have[date] ?? 0);
          if (v) parts[date] = v;
        }
        if (Object.keys(parts).length) out[id] = parts;
      }
      return out;
    },
  };
}

/** Compare the workouts (from `since` on) with what was sent, per day: workout time in seconds. */
export function planNorth(workouts: WorkoutTime[], sent: SentMap, since: number, resetTime?: string | null, timeZone?: string | null): NorthPlan {
  const items = workouts.filter((w) => w.end > w.start).map((w) => ({ id: w.id, start: w.start, amount: workoutSeconds(w) }));
  return planAmounts(items, sent, since, resetTime, timeZone);
}

// ---- water and macros, to North quantity habits

export type NorthMetric = 'water' | 'calories' | 'protein' | 'carbs' | 'fat';

export interface MetricUnit {
  key: string;
  label: string;
  /** How many of this unit in one base unit (mL, kcal or g). */
  perBase: number;
  /** Decimal places sent to North. */
  decimals: number;
}

export interface MetricInfo {
  key: NorthMetric;
  label: string;
  /** Where the amount comes from: the workout's water, or a nutrient's total. */
  nutrient: NutrientKey | null;
  units: MetricUnit[];
}

const GRAMS: MetricUnit[] = [{ key: 'g', label: 'g', perBase: 1, decimals: 1 }];

export const NORTH_METRICS: MetricInfo[] = [
  {
    key: 'water',
    label: 'Water',
    nutrient: null,
    units: [
      { key: 'floz', label: 'fl oz', perBase: 1 / ML_PER_FLOZ, decimals: 1 },
      { key: 'ml', label: 'mL', perBase: 1, decimals: 0 },
      { key: 'l', label: 'L', perBase: 0.001, decimals: 2 },
      { key: 'cup', label: 'cups (8 fl oz)', perBase: 1 / (8 * ML_PER_FLOZ), decimals: 2 },
    ],
  },
  {
    key: 'calories',
    label: 'Calories',
    nutrient: 'calories_kcal',
    units: [
      { key: 'kcal', label: 'kcal', perBase: 1, decimals: 0 },
      { key: 'kj', label: 'kJ', perBase: 4.184, decimals: 0 },
    ],
  },
  { key: 'protein', label: 'Protein', nutrient: 'protein_g', units: GRAMS },
  { key: 'carbs', label: 'Carbs', nutrient: 'carbs_g', units: GRAMS },
  { key: 'fat', label: 'Fat', nutrient: 'fat_g', units: GRAMS },
];
export const NORTH_METRIC = Object.fromEntries(NORTH_METRICS.map((m) => [m.key, m])) as Record<NorthMetric, MetricInfo>;
export const isMetric = (k: unknown): k is NorthMetric => typeof k === 'string' && Object.hasOwn(NORTH_METRIC, k);
export const unitOf = (metric: NorthMetric, unit: string | null | undefined) => NORTH_METRIC[metric].units.find((u) => u.key === unit);

/** The unit a North habit most likely counts in, from the text of its unit ("oz", "glasses", "kcal"…). */
export function guessUnit(metric: NorthMetric, habitUnit: string | null | undefined, volume: 'ml' | 'floz' = 'floz'): string {
  const u = (habitUnit ?? '').trim().toLowerCase();
  if (metric === 'water') {
    if (/^(ml|millilit(er|re)s?)$/.test(u)) return 'ml';
    if (/^(l|lit(er|re)s?)$/.test(u)) return 'l';
    if (/oz|ounce/.test(u)) return 'floz';
    if (/cup|glass/.test(u)) return 'cup';
    return volume;
  }
  if (metric === 'calories') return /kj|kilojoule/.test(u) ? 'kj' : 'kcal';
  return 'g';
}

/** How much of a metric one workout's intake comes to, in the chosen unit (rounded as sent). */
export function metricAmount(metric: NorthMetric, unit: string, intake: Intake | null | undefined): number {
  const info = NORTH_METRIC[metric];
  const u = unitOf(metric, unit) ?? info.units[0];
  const base = info.nutrient ? (totals(intake)[info.nutrient] ?? 0) : (intake?.waterMl ?? 0);
  const f = 10 ** u.decimals;
  return Math.round(base * u.perBase * f) / f;
}

export interface MetricLink {
  habitId: string;
  habitTitle: string;
  unit: string;
  /** Workouts that start before this (ms) are never sent. */
  since: number;
  sent: SentMap;
}

/** One metric's plan: each workout's amount on the North day it started. */
export function planMetric(
  workouts: { id: string; start: number; intake?: Intake | null }[],
  metric: NorthMetric,
  link: Pick<MetricLink, 'unit' | 'since' | 'sent'>,
  resetTime?: string | null,
  timeZone?: string | null,
): NorthPlan {
  const items = workouts.map((w) => ({ id: w.id, start: w.start, amount: metricAmount(metric, link.unit, w.intake) }));
  return planAmounts(items, link.sent, link.since, resetTime, timeZone);
}

/** A day's new value: never below zero, rounded to what the unit shows. */
export const nextValue = (was: number, delta: number, decimals = 0) => {
  const f = 10 ** decimals;
  return Math.max(0, Math.round((was + delta) * f) / f);
};
