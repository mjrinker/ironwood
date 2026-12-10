// Weight rules for routine sets: compute a set's weight from the set before it, rounded to what
// your equipment can actually load, and describe rules in words.

import type { Equipment, LoadRule, MyoRule, WSet } from '../types';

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
const toUnit = (kg: number, u: WeightUnit) => (u === 'kg' ? kg : kg / KG_PER_LB);
const fromUnit = (v: number, u: WeightUnit) => (u === 'kg' ? v : v * KG_PER_LB);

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
export function stepFor(eq: Equipment, unit: WeightUnit, inc?: Partial<Increments>): number {
  const key = incrementKey(eq);
  const v = inc?.[key] ?? DEFAULT_INCREMENTS[unit][key];
  return key === 'barbell' ? v * 2 : v;
}

export const isRelative = (r?: LoadRule): r is Extract<LoadRule, { mode: 'same' | 'percent' | 'delta' }> =>
  !!r && (r.mode === 'same' || r.mode === 'percent' || r.mode === 'delta');

/**
 * The weight (kg) for a set whose rule is relative to the previous set's weight (kg).
 * Rounded to the nearest step in the display unit; a real increase or decrease always moves at
 * least one step, so "+5%" on a light dumbbell still goes up.
 */
export function nextWeight(prevKg: number, rule: LoadRule, eq: Equipment, unit: WeightUnit, inc?: Partial<Increments>): number | undefined {
  if (!isRelative(rule)) return undefined;
  if (rule.mode === 'same') return prevKg;
  const prev = toUnit(prevKg, unit);
  const raw = rule.mode === 'percent' ? prev * (1 + rule.value / 100) : prev + toUnit(rule.value, unit);
  const step = stepFor(eq, unit, inc);
  let out = Math.round(raw / step) * step;
  const dir = Math.sign(raw - prev);
  if (dir !== 0 && Math.abs(out - prev) < step / 2) out = Math.round(prev / step) * step + dir * step;
  out = Math.max(0, out);
  // Undo float noise (0.1 + 0.2) before converting back.
  out = Math.round(out * 1000) / 1000;
  return Math.abs(out - prev) < 1e-9 ? prevKg : fromUnit(out, unit);
}

/**
 * Suggested weight for each set from the rules: a set's rule uses the weight entered for the set
 * before it, or that set's own suggestion. Returns kg per set (undefined where there is none).
 */
export function suggestedWeights(sets: WSet[], eq: Equipment, unit: WeightUnit, inc?: Partial<Increments>, fallback?: (i: number) => number | undefined): (number | undefined)[] {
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
