// Weight rules for routine sets: compute a set's weight from the set before it, rounded to what
// your equipment can actually load, and describe rules in words.

import type { Equipment, LoadRule, MyoRule, WSet } from '../types';
import { isLadder, roundKg, stepKg, uniformLadder, type Ladder } from './ladder.ts';

export type WeightUnit = 'kg' | 'lbs';
export type IncrementKey = 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'kettlebell' | 'plate' | 'other';
export type Increments = Record<IncrementKey, number>;

/** Smallest change you can make, in the display unit. Barbell is the smallest plate (one per side). */
export const DEFAULT_INCREMENTS: Record<WeightUnit, Increments> = {
  lbs: { barbell: 2.5, dumbbell: 5, machine: 5, cable: 5, kettlebell: 5, plate: 5, other: 2.5 },
  kg: { barbell: 1.25, dumbbell: 2, machine: 2.5, cable: 2.5, kettlebell: 4, plate: 2.5, other: 1 },
};

export const INCREMENT_LABELS: Record<IncrementKey, { label: string; hint: string }> = {
  barbell: { label: 'Smallest barbell plate', hint: 'One per side, so the bar goes up by twice this' },
  dumbbell: { label: 'Dumbbells', hint: 'Gap between your dumbbells' },
  machine: { label: 'Machines', hint: 'Weight stack or plate-loaded steps' },
  cable: { label: 'Cables', hint: 'Cable stack steps' },
  kettlebell: { label: 'Kettlebells', hint: 'Gap between your kettlebells' },
  plate: { label: 'Plates (held)', hint: 'Plate raises, weighted carries…' },
  other: { label: 'Everything else', hint: 'Weighted vests, belts, bands…' },
};

const KG_PER_LB = 0.45359237;
export const toUnit = (kg: number, u: WeightUnit) => (u === 'kg' ? kg : kg / KG_PER_LB);
export const fromUnit = (v: number, u: WeightUnit) => (u === 'kg' ? v : v * KG_PER_LB);

export function incrementKey(eq: Equipment): IncrementKey {
  switch (eq) {
    case 'barbell':
    case 'dumbbell':
    case 'machine':
    case 'cable':
    case 'kettlebell':
    case 'plate':
      return eq;
    default:
      return 'other';
  }
}

/** The step weights move in for this equipment, in the display unit. */
export function stepFor(eq: Equipment, unit: WeightUnit, inc?: Inc): number {
  if (isLadder(inc)) return 0;
  const key = incrementKey(eq);
  const v = inc?.[key] ?? DEFAULT_INCREMENTS[unit][key];
  return key === 'barbell' ? v * 2 : v;
}

/** Where weights round to: the old per-equipment single steps, or a gym's ladder for the exercise. */
export type Inc = Partial<Increments> | Ladder;

/** The ladder weights move on, for this equipment. */
export function ladderOf(eq: Equipment, unit: WeightUnit, inc?: Inc): Ladder {
  if (isLadder(inc)) return inc;
  return uniformLadder(unit, stepFor(eq, unit, inc));
}

export const isRelative = (r?: LoadRule): r is Extract<LoadRule, { mode: 'same' | 'percent' | 'delta' }> =>
  !!r && (r.mode === 'same' || r.mode === 'percent' || r.mode === 'delta');

/**
 * The weight (kg) for a set whose rule is relative to the previous set's weight (kg).
 * Rounded to the nearest step in the display unit; a real increase or decrease always moves at
 * least one step, so "+5%" on a light dumbbell still goes up.
 */
export function nextWeight(prevKg: number, rule: LoadRule, eq: Equipment, unit: WeightUnit, inc?: Inc): number | undefined {
  if (!isRelative(rule)) return undefined;
  if (rule.mode === 'same') return prevKg;
  const l = ladderOf(eq, unit, inc);
  const raw = rule.mode === 'percent' ? prevKg * (1 + rule.value / 100) : prevKg + rule.value;
  let out = roundKg(l, raw);
  const dir = Math.sign(raw - prevKg);
  // A real increase or decrease always moves at least one rung.
  if (dir !== 0 && Math.abs(out - roundKg(l, prevKg)) < 1e-6) out = stepKg(l, prevKg, dir);
  return Math.abs(out - prevKg) < 1e-6 ? prevKg : out;
}

/**
 * Suggested weight for each set from the rules: a set's rule uses the weight entered for the set
 * before it, or that set's own suggestion. Returns kg per set (undefined where there is none).
 */
export function suggestedWeights(sets: WSet[], eq: Equipment, unit: WeightUnit, inc?: Inc, fallback?: (i: number) => number | undefined): (number | undefined)[] {
  const out: (number | undefined)[] = [];
  sets.forEach((s, i) => {
    const rule = s.target?.load ?? s.load;
    if (i > 0 && isRelative(rule)) {
      const before = sets[i - 1].weight ?? out[i - 1];
      out.push(before != null ? nextWeight(before, rule, eq, unit, inc) : undefined);
    } else {
      out.push(s.target?.weight ?? fallback?.(i));
    }
  });
  return out;
}

const fmt = (n: number) => String(Math.round(n * 100) / 100);

export const rirToRpe = (rir: number) => Math.max(1, 10 - rir);

/** Short label: "+50%", "−10 lb", "Same", "RPE 8", "2 left". */
export function loadLabel(r: LoadRule, unit: WeightUnit): string {
  switch (r.mode) {
    case 'same':
      return 'Same';
    case 'percent':
      return r.value === 100 ? '×2' : `${r.value > 0 ? '+' : '−'}${fmt(Math.abs(r.value))}%`;
    case 'delta': {
      const v = toUnit(r.value, unit);
      return `${v > 0 ? '+' : '−'}${fmt(Math.abs(Math.round(v * 100) / 100))} ${unit === 'kg' ? 'kg' : 'lb'}`;
    }
    case 'rpe':
      return `RPE ${fmt(r.value)}`;
    case 'rir':
      return `${fmt(r.value)} left`;
  }
}

/** Sentence for under a set: what the rule means. */
export function loadSentence(r: LoadRule, unit: WeightUnit): string {
  switch (r.mode) {
    case 'same':
      return 'Same weight as the set before';
    case 'percent':
      return r.value === 100 ? 'Double the weight of the set before' : `${fmt(Math.abs(r.value))}% ${r.value > 0 ? 'more' : 'less'} than the set before`;
    case 'delta':
      return `${loadLabel(r, unit).slice(1)} ${r.value > 0 ? 'more' : 'less'} than the set before`;
    case 'rpe':
      return `A weight that feels like RPE ${fmt(r.value)} (about ${fmt(Math.max(0, 10 - r.value))} reps left)`;
    case 'rir':
      return `A weight you could do ${fmt(r.value)} more rep${r.value === 1 ? '' : 's'} with (RPE ${fmt(rirToRpe(r.value))})`;
  }
}

export function myoSentence(m: MyoRule): string {
  if (m.kind === 'extra') return `Then ${m.count} extra rep${m.count === 1 ? '' : 's'} after a short pause`;
  return `Then ${m.count} myo mini-set${m.count === 1 ? '' : 's'}${m.reps ? ` of ${m.reps} rep${m.reps === 1 ? '' : 's'}` : ''}, ~15 s rest`;
}

/** Reps including myo-reps, for volume and totals. */
export const totalReps = (s: Pick<WSet, 'reps' | 'myoReps'>) => (s.reps ?? 0) + (s.myoReps ?? []).reduce((a, b) => a + (b || 0), 0);

/** "12+4+3" for a set with myo-reps; plain reps otherwise. */
export const fmtReps = (s: Pick<WSet, 'reps' | 'myoReps'>) => [s.reps ?? 0, ...(s.myoReps ?? []).filter((n) => n > 0)].join('+');

// ---------------------------------------------------------------- how hard was that?

/** Estimated one-rep max (Epley), counting the reps left in the tank. */
const e1rm = (kg: number, reps: number, rpe: number) => kg * (1 + (reps + Math.max(0, 10 - rpe)) / 30);

/** Effort a set was meant to be done at: its own RPE/RIR target, else a typical hard set. */
const plannedEffort = (s: WSet) => {
  const r = s.target?.load ?? s.load;
  return r?.mode === 'rpe' ? r.value : r?.mode === 'rir' ? rirToRpe(r.value) : 8;
};

function roundTo(kg: number, eq: Equipment, unit: WeightUnit, inc?: Inc) {
  return Math.max(0, roundKg(ladderOf(eq, unit, inc), kg));
}

export interface EffortTip {
  /** Suggested weight for the next set, kg. */
  weight: number;
  /** The weight the plan would have used, kg (none for effort targets). */
  planned?: number;
  /** The next set's effort target, when it has one. */
  targetRpe?: number;
}

/**
 * After you rate a set 1–10: a better weight for the next set, or nothing when the plan still fits.
 * `planned` is the next set's weight from its rule or target (kg).
 */
export function effortTip(done: WSet, rating: number, next: WSet, planned: number | undefined, eq: Equipment, unit: WeightUnit, inc?: Inc): EffortTip | undefined {
  if (!done.weight || !done.reps || next.weight != null) return undefined;
  const max = e1rm(done.weight, done.reps, rating);
  const reps = next.reps ?? next.target?.reps ?? done.reps;
  const rule = next.target?.load ?? next.load;
  if (rule?.mode === 'rpe' || rule?.mode === 'rir') {
    const targetRpe = rule.mode === 'rpe' ? rule.value : rirToRpe(rule.value);
    const weight = roundTo(max / (1 + (reps + 10 - targetRpe) / 30), eq, unit, inc);
    if (!weight || (planned != null && Math.abs(weight - planned) < 1e-6)) return undefined;
    return { weight, planned, targetRpe };
  }
  if (planned == null || planned <= 0) return undefined;
  const expected = plannedEffort(done);
  if (Math.abs(rating - expected) <= 1) return undefined;
  const raw = planned * (max / e1rm(done.weight, done.reps, expected));
  let weight = roundTo(raw, eq, unit, inc);
  // A real difference always moves at least one step.
  if (Math.abs(weight - roundTo(planned, eq, unit, inc)) < 1e-6) weight = stepKg(ladderOf(eq, unit, inc), planned, Math.sign(raw - planned));
  if (weight <= 0 || Math.abs(weight - planned) < 1e-6) return undefined;
  return { weight, planned };
}
