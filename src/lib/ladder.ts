// Weight ladders: every weight you can actually load on a piece of equipment, in the gym's unit.
// A dumbbell rack that goes 5, 7.5 … 30, 35 … 150; a barbell that's the bar plus pairs of plates;
// a cable stack. Rounding snaps to the ladder and stepping moves to the next rung.

export type LadderUnit = 'kg' | 'lbs';

export interface Ladder {
  unit: LadderUnit;
  /** The rung nearest v (ties go up). */
  snap(v: number): number;
  /** The first rung strictly past v in direction dir (±1); the end rung when there is none. */
  next(v: number, dir: number): number;
  /** Lightest and heaviest rung. */
  min: number;
  max: number;
}

const KG_PER_LB = 0.45359237;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const toU = (kg: number, u: LadderUnit) => (u === 'kg' ? kg : kg / KG_PER_LB);
const fromU = (v: number, u: LadderUnit) => (u === 'kg' ? v : v * KG_PER_LB);
const EPS = 1e-6;

export const isLadder = (x: unknown): x is Ladder => !!x && typeof (x as Ladder).snap === 'function';

/** Nearest rung to a weight in kg, in kg. */
export const roundKg = (l: Ladder, kg: number) => fromU(r3(l.snap(r3(toU(kg, l.unit)))), l.unit);
/** One rung up or down from a weight in kg, in kg. */
export const stepKg = (l: Ladder, kg: number, dir: number) => fromU(r3(l.next(r3(toU(kg, l.unit)), dir)), l.unit);

/** Evenly spaced: 0, step, 2·step … (no top). */
export function uniformLadder(unit: LadderUnit, step: number, min = 0, max = Infinity): Ladder {
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  return {
    unit,
    min,
    max,
    snap: (v) => clamp(r3(min + Math.floor((v - min) / step + 0.5) * step)),
    next: (v, dir) => {
      const k = (v - min) / step;
      const n = dir > 0 ? Math.floor(k + EPS) + 1 : Math.ceil(k - EPS) - 1;
      return clamp(r3(min + n * step));
    },
  };
}

/** A sorted list of rungs. */
export function listLadder(unit: LadderUnit, values: number[]): Ladder {
  const vs = [...new Set(values.map(r3))].sort((a, b) => a - b);
  if (!vs.length) vs.push(0);
  // Index of the first rung >= v.
  const lower = (v: number) => {
    let lo = 0;
    let hi = vs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (vs[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return {
    unit,
    min: vs[0],
    max: vs[vs.length - 1],
    snap: (v) => {
      const i = lower(v);
      if (i <= 0) return vs[0];
      if (i >= vs.length) return vs[vs.length - 1];
      return v - vs[i - 1] < vs[i] - v ? vs[i - 1] : vs[i];
    },
    next: (v, dir) => {
      if (dir > 0) {
        const i = lower(v + EPS);
        return vs[Math.min(i, vs.length - 1)];
      }
      const i = lower(v - EPS) - 1;
      return vs[Math.max(i, 0)];
    },
  };
}

/* ---------------- tiers: "2.5 up to 30, then 5, from 5 to 150" ---------------- */

export interface Tier {
  /** This step applies below this weight; the last tier has none. */
  upTo?: number | null;
  step: number;
}

export interface StepRule {
  min: number;
  max?: number | null;
  tiers: Tier[];
}

/** Upper bound for open-ended ladders. */
export const LADDER_CAP: Record<LadderUnit, number> = { lbs: 2000, kg: 1000 };

export function ruleValues(rule: StepRule, unit: LadderUnit): number[] {
  const max = rule.max ?? LADDER_CAP[unit];
  const tiers = rule.tiers.filter((t) => t.step > 0);
  if (!tiers.length) return [rule.min];
  const out: number[] = [];
  let v = rule.min;
  while (v <= max + EPS && out.length < 5000) {
    out.push(r3(v));
    const t = tiers.find((x) => x.upTo == null || v < x.upTo - EPS) ?? tiers[tiers.length - 1];
    let nv = v + t.step;
    // Land on a tier boundary rather than stepping over it.
    if (t.upTo != null && nv > t.upTo + EPS) nv = t.upTo;
    v = r3(nv);
  }
  return out;
}

export const ruleLadder = (rule: StepRule, unit: LadderUnit): Ladder => listLadder(unit, ruleValues(rule, unit));

/* ---------------- plates ---------------- */

export interface PlateSize {
  size: number;
  /** Pairs you can use; none = plenty. */
  pairs?: number | null;
}

const H = 100; // work in hundredths so 1.25 and 0.5 are whole numbers
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/** Plates on each side, heaviest first, for a per-side load; fewest plates wins. */
function perSide(target: number, plates: PlateSize[], sides: number): number[] | undefined {
  const t = Math.round(target * H);
  if (t < 0) return undefined;
  if (t === 0) return [];
  const sizes = plates.filter((p) => p.size > 0).sort((a, b) => b.size - a.size);
  if (!sizes.length) return undefined;
  const g = sizes.map((p) => Math.round(p.size * H)).reduce(gcd);
  if (t % g) return undefined;
  const n = t / g;
  // Each pair gives one plate per side on a 2-sided load, two plates on a 1-sided one.
  const kinds = sizes.map((p) => {
    const w = Math.round(p.size * H) / g;
    return { w, max: p.pairs == null ? Math.floor(n / w) : Math.min(Math.floor(n / w), p.pairs * (sides === 1 ? 2 : 1)) };
  });
  // best[i][s]: fewest plates making s from kinds i.. (heaviest first).
  const K = kinds.length;
  const best: Float64Array[] = Array.from({ length: K + 1 }, () => new Float64Array(n + 1).fill(Infinity));
  best[K][0] = 0;
  for (let i = K - 1; i >= 0; i--) {
    const { w, max } = kinds[i];
    for (let s = 0; s <= n; s++) {
      let b = Infinity;
      for (let c = 0; c <= max && c * w <= s; c++) b = Math.min(b, best[i + 1][s - c * w] + c);
      best[i][s] = b;
    }
  }
  if (!Number.isFinite(best[0][n])) return undefined;
  // Walk back taking as many of the heavier plates as still gives the fewest.
  const out: number[] = [];
  let s = n;
  for (let i = 0; i < K; i++) {
    const { w, max } = kinds[i];
    for (let c = Math.min(max, Math.floor(s / w)); c >= 0; c--) {
      if (best[i + 1][s - c * w] + c === best[i][s]) {
        for (let k = 0; k < c; k++) out.push((w * g) / H);
        s -= c * w;
        break;
      }
    }
  }
  return out;
}

/** Every total you can make: base plus plates (on both sides, or on one). */
export function plateValues(base: number, sides: number, plates: PlateSize[], unit: LadderUnit, max?: number | null): number[] {
  const top = max ?? LADDER_CAP[unit];
  const sizes = plates.filter((p) => p.size > 0);
  if (!sizes.length) return [base];
  const g = sizes.map((p) => Math.round(p.size * H)).reduce(gcd);
  const cap = Math.floor(((top - base) / sides) * H / g);
  if (cap < 0) return [base];
  const reach = new Uint8Array(cap + 1);
  reach[0] = 1;
  for (const p of sizes) {
    const w = Math.round(p.size * H) / g;
    if (p.pairs == null) {
      for (let s = w; s <= cap; s++) if (reach[s - w]) reach[s] = 1;
    } else {
      const count = p.pairs * (sides === 1 ? 2 : 1);
      for (let k = 0; k < count; k++) for (let s = cap; s >= w; s--) if (reach[s - w]) reach[s] = 1;
    }
  }
  const out: number[] = [];
  for (let s = 0; s <= cap; s++) if (reach[s]) out.push(r3(base + (sides * s * g) / H));
  return out;
}

export const plateLadder = (base: number, sides: number, plates: PlateSize[], unit: LadderUnit, max?: number | null): Ladder =>
  listLadder(unit, plateValues(base, sides, plates, unit, max));

export interface PlateLoad {
  /** The total these plates make (the nearest you can load when the asked weight can't be). */
  total: number;
  exact: boolean;
  /** Plates for each side (or on the one peg), heaviest first. */
  plates: number[];
  base: number;
  sides: number;
}

/** What to put on for a total weight, in the gym's unit. */
export function plateLoad(total: number, base: number, sides: number, plates: PlateSize[], unit: LadderUnit, max?: number | null): PlateLoad | undefined {
  const exact = perSide((total - base) / sides, plates, sides);
  if (exact) return { total: r3(total), exact: true, plates: exact, base, sides };
  const near = plateLadder(base, sides, plates, unit, max).snap(total);
  const got = perSide((near - base) / sides, plates, sides);
  return got ? { total: near, exact: false, plates: got, base, sides } : undefined;
}
