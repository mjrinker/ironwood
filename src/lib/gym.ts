// What a gym has, and the weight ladder each exercise uses there.
// Pure functions only (tests import this without the database).

import type { Equipment, Exercise, GymConfig, GymMachine, GymStepRule, StepKey } from '../types';
import { DEFAULT_INCREMENTS, incrementKey, type Increments, type WeightUnit } from './loads.ts';
import { plateLadder, plateLoad, ruleLadder, type Ladder, type PlateLoad } from './ladder.ts';

export const STEP_KEYS: StepKey[] = ['dumbbell', 'kettlebell', 'machine', 'cable', 'plate', 'other'];

export const STEP_LABELS: Record<StepKey, string> = {
  dumbbell: 'Dumbbells',
  kettlebell: 'Kettlebells',
  machine: 'Machines',
  cable: 'Cables',
  plate: 'Plates (held)',
  other: 'Everything else',
};

const PLATES: Record<WeightUnit, number[]> = {
  lbs: [45, 35, 25, 10, 5, 2.5],
  kg: [25, 20, 15, 10, 5, 2.5, 1.25],
};

const BAR: Record<WeightUnit, number> = { lbs: 45, kg: 20 };

/** The steps a gym uses for this equipment when none are set: one even step from the smallest. */
export function defaultRule(key: StepKey, unit: WeightUnit, inc?: Partial<Increments>): GymStepRule {
  const step = inc?.[key] ?? DEFAULT_INCREMENTS[unit][key];
  return { min: key === 'other' ? 0 : step, max: null, tiers: [{ step }] };
}

/** A new gym, seeded from the old single-step settings when there are any. */
export function newGymConfig(unit: WeightUnit, inc?: Partial<Increments>): GymConfig {
  const plates = PLATES[unit].slice();
  const small = inc?.barbell;
  if (small && !plates.includes(small)) plates.push(small);
  const steps: GymConfig['steps'] = {};
  for (const k of STEP_KEYS) if (inc?.[k] != null) steps[k] = defaultRule(k, unit, inc);
  return {
    unit,
    bar: BAR[unit],
    plates: plates.sort((a, b) => b - a).map((size) => ({ size })),
    steps,
    machines: [],
    machineFor: {},
  };
}

export const ruleFor = (cfg: GymConfig, key: StepKey): GymStepRule => cfg.steps[key] ?? defaultRule(key, cfg.unit);

export const machineOf = (cfg: GymConfig, exerciseId: string): GymMachine | undefined => {
  const id = cfg.machineFor[exerciseId];
  return id ? cfg.machines.find((m) => m.id === id) : undefined;
};

/** Is this equipment loaded with plates on a bar at this gym? */
const usesBar = (eq: Equipment) => eq === 'barbell';

/** Machines can stand in for these. */
export const machineable = (eq: Equipment) => eq !== 'dumbbell' && eq !== 'kettlebell' && eq !== 'band' && eq !== 'suspension';

const cache = new WeakMap<object, Map<string, Ladder>>();
function memo(cfg: GymConfig, key: string, make: () => Ladder): Ladder {
  let m = cache.get(cfg);
  if (!m) cache.set(cfg, (m = new Map()));
  let l = m.get(key);
  if (!l) m.set(key, (l = make()));
  return l;
}

export function machineLadder(cfg: GymConfig, m: GymMachine): Ladder {
  return memo(cfg, 'm:' + m.id, () =>
    m.kind === 'plates' ? plateLadder(m.base ?? 0, m.sides ?? 2, cfg.plates, cfg.unit, m.steps?.max) : ruleLadder(m.steps ?? defaultRule('machine', cfg.unit), cfg.unit),
  );
}

/** The ladder for an exercise at this gym: its saved machine, else its equipment. */
export function ladderFor(cfg: GymConfig, ex: Pick<Exercise, 'id' | 'equipment'>): Ladder {
  const m = machineOf(cfg, ex.id);
  if (m) return machineLadder(cfg, m);
  if (usesBar(ex.equipment)) return memo(cfg, 'bar', () => plateLadder(cfg.bar, 2, cfg.plates, cfg.unit));
  const key = incrementKey(ex.equipment) as StepKey;
  return memo(cfg, 'eq:' + key, () => ruleLadder(ruleFor(cfg, key), cfg.unit));
}

/** Plates to load for an exercise, when it's plate-loaded (barbell or a plate machine). */
export function platesFor(cfg: GymConfig, ex: Pick<Exercise, 'id' | 'equipment'>, total: number): PlateLoad | undefined {
  const m = machineOf(cfg, ex.id);
  if (m?.kind === 'plates') return plateLoad(total, m.base ?? 0, m.sides ?? 2, cfg.plates, cfg.unit, m.steps?.max);
  if (!m && usesBar(ex.equipment)) return plateLoad(total, cfg.bar, 2, cfg.plates, cfg.unit);
  return undefined;
}

/** Can this exercise use the plate calculator here? */
export const hasPlates = (cfg: GymConfig, ex: Pick<Exercise, 'id' | 'equipment'>) => {
  const m = machineOf(cfg, ex.id);
  return m ? m.kind === 'plates' : usesBar(ex.equipment);
};

const n = (v: number) => String(Math.round(v * 100) / 100);

/** "2.5 up to 30, then 5 · 5–150" */
export function ruleSummary(r: GymStepRule, unit: WeightUnit): string {
  const u = unit === 'kg' ? 'kg' : 'lb';
  const tiers = r.tiers.map((t, i) => (i === 0 ? n(t.step) : `then ${n(t.step)}`) + (t.upTo != null ? ` up to ${n(t.upTo)}` : '')).join(', ');
  const range = r.max != null ? `${n(r.min)}–${n(r.max)} ${u}` : `from ${n(r.min)} ${u}`;
  return `${tiers || '—'} · ${range}`;
}

export function machineSummary(m: GymMachine, unit: WeightUnit): string {
  const u = unit === 'kg' ? 'kg' : 'lb';
  if (m.kind === 'plates') return `Plate-loaded · starts at ${n(m.base ?? 0)} ${u}${m.sides === 1 ? ' · one side' : ''}`;
  return `Stack · ${ruleSummary(m.steps ?? defaultRule('machine', unit), unit)}`;
}

/** Keep tiers in order and sane: positive steps, rising bounds, only the last open-ended. */
export function cleanRule(r: GymStepRule): GymStepRule {
  const tiers = r.tiers.filter((t) => t.step > 0);
  tiers.sort((a, b) => (a.upTo ?? Infinity) - (b.upTo ?? Infinity));
  const out = tiers.map((t, i) => (i === tiers.length - 1 ? { step: t.step } : t));
  const min = Math.max(0, r.min || 0);
  const max = r.max != null && r.max > min ? r.max : null;
  return { min, max, tiers: out.length ? out : [{ step: 1 }] };
}
