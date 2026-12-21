// Settings that follow the account (profiles.prefs). The newest change wins (see syncProfile
// in sync.ts). Left out on purpose, as they belong to the device: timer sound, keep screen
// awake, and the gym you're at (gymId). The display name syncs separately.
import type { Settings } from '../store/settings';
import { readBottles } from './intake.ts';

export const SYNCED_PREFS = [
  'weightUnit',
  'bodyWeightUnit',
  'distanceUnit',
  'lengthUnit',
  'volumeUnit',
  'theme',
  'accent',
  'accent2',
  'bgLight',
  'bgDark',
  'defaultRest',
  'warmupRest',
  'askEffort',
  'weekStartsMonday',
  'showRpe',
  'nextSetOnly',
  'askIntake',
  'waterBottles',
  'increments',
  'healthEnabled',
  'healthAutoRun',
  'healthWorkoutShortcut',
  'healthMeasureShortcut',
  'bodyweightKg',
] as const satisfies readonly (keyof Settings)[];

export type SyncedPrefs = Pick<Settings, (typeof SYNCED_PREFS)[number]>;

export const pickPrefs = (s: SyncedPrefs): SyncedPrefs => Object.fromEntries(SYNCED_PREFS.map((k) => [k, s[k]])) as SyncedPrefs;

const INCREMENT_KEYS = ['barbell', 'dumbbell', 'machine', 'cable', 'kettlebell', 'plate', 'other'];
const oneOf = <T extends string>(v: unknown, options: readonly T[]): v is T => typeof v === 'string' && (options as readonly string[]).includes(v);
const seconds = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 3600;
const text = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= 200;

function increments(v: unknown): SyncedPrefs['increments'] | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: Record<string, Record<string, number>> = {};
  for (const unit of ['kg', 'lbs']) {
    const per = (v as Record<string, unknown>)[unit];
    if (!per || typeof per !== 'object') continue;
    const steps: Record<string, number> = {};
    for (const k of INCREMENT_KEYS) {
      const n = (per as Record<string, unknown>)[k];
      if (typeof n === 'number' && n > 0 && n < 1000) steps[k] = n;
    }
    out[unit] = steps;
  }
  return out as SyncedPrefs['increments'];
}

/** The settings in a profile's prefs that look right; anything else is left as it is here. */
export function readPrefs(raw: unknown): Partial<SyncedPrefs> {
  const p = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: Partial<SyncedPrefs> = {};
  if (oneOf(p.weightUnit, ['kg', 'lbs'] as const)) out.weightUnit = p.weightUnit;
  if (oneOf(p.bodyWeightUnit, ['kg', 'lbs', 'st'] as const)) out.bodyWeightUnit = p.bodyWeightUnit;
  if (oneOf(p.distanceUnit, ['km', 'mi'] as const)) out.distanceUnit = p.distanceUnit;
  if (oneOf(p.lengthUnit, ['cm', 'in'] as const)) out.lengthUnit = p.lengthUnit;
  if (oneOf(p.volumeUnit, ['ml', 'floz'] as const)) out.volumeUnit = p.volumeUnit;
  if (oneOf(p.theme, ['system', 'light', 'dark'] as const)) out.theme = p.theme;
  if (p.accent2 === '' || p.accent2 === 'wood' || (typeof p.accent2 === 'string' && /^#[0-9a-f]{6}$/i.test(p.accent2))) out.accent2 = p.accent2;
  if (p.accent === '' || (typeof p.accent === 'string' && /^#[0-9a-f]{6}$/i.test(p.accent))) out.accent = p.accent;
  if (typeof p.bgLight === 'string' && /^[a-z]{1,20}$/.test(p.bgLight)) out.bgLight = p.bgLight;
  if (typeof p.bgDark === 'string' && /^[a-z]{1,20}$/.test(p.bgDark)) out.bgDark = p.bgDark;
  if (seconds(p.defaultRest)) out.defaultRest = p.defaultRest;
  if (seconds(p.warmupRest)) out.warmupRest = p.warmupRest;
  for (const k of ['askEffort', 'weekStartsMonday', 'showRpe', 'nextSetOnly', 'askIntake', 'healthEnabled', 'healthAutoRun'] as const) {
    if (typeof p[k] === 'boolean') out[k] = p[k];
  }
  const inc = increments(p.increments);
  if (inc) out.increments = inc;
  if (text(p.healthWorkoutShortcut)) out.healthWorkoutShortcut = p.healthWorkoutShortcut;
  if (text(p.healthMeasureShortcut)) out.healthMeasureShortcut = p.healthMeasureShortcut;
  if (p.bodyweightKg === null || (typeof p.bodyweightKg === 'number' && p.bodyweightKg > 0 && p.bodyweightKg < 1000)) out.bodyweightKg = p.bodyweightKg;
  const bottles = readBottles(p.waterBottles);
  if (bottles !== undefined) out.waterBottles = bottles;
  return out;
}

/** Settings this device has that the account's copy doesn't (yet): added after it was saved. */
export const missingPrefs = (raw: unknown) => {
  const have = readPrefs(raw);
  return SYNCED_PREFS.filter((k) => !(k in have));
};
