import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Increments } from '../lib/loads';

export type WeightUnit = 'kg' | 'lbs';
export type DistanceUnit = 'km' | 'mi';
export type LengthUnit = 'cm' | 'in';
export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  name: string;
  weightUnit: WeightUnit;
  distanceUnit: DistanceUnit;
  lengthUnit: LengthUnit;
  theme: Theme;
  /** Accent color as #rrggbb; '' is the default wood. */
  accent: string;
  bgLight: string;
  bgDark: string;
  defaultRest: number;
  /** Rest after warm-up sets, whatever the exercise's rest. 0 = none. */
  warmupRest: number;
  timerSound: boolean;
  keepAwake: boolean;
  /** Ask how hard each working set was (1–10) after completing it. */
  askEffort: boolean;
  weekStartsMonday: boolean;
  showRpe: boolean;
  /** Apple Health via Shortcuts */
  healthEnabled: boolean;
  healthWorkoutShortcut: string;
  healthMeasureShortcut: string;
  healthAutoRun: boolean;
  bodyweightKg: number | null;
  /** Smallest weight steps per equipment, per unit (display units); defaults where unset. */
  increments: Partial<Record<WeightUnit, Partial<Increments>>>;
  /** The gym you're training at on this device ('' = the first one). */
  gymId: string;
  /** When a setting in SYNCED_PREFS last changed on this device (ms; 0 = never). */
  prefsUpdatedAt: number;
  set: (patch: Partial<Omit<Settings, 'set'>>) => void;
}

export const useSettings = create<Settings>()(
  persist(
    (set) => ({
      name: '',
      weightUnit: 'kg',
      distanceUnit: 'km',
      lengthUnit: 'cm',
      theme: 'system',
      accent: '',
      bgLight: 'warm',
      bgDark: 'espresso',
      defaultRest: 90,
      warmupRest: 30,
      timerSound: true,
      keepAwake: true,
      askEffort: true,
      weekStartsMonday: true,
      showRpe: false,
      healthEnabled: false,
      healthWorkoutShortcut: 'Ironwood Workout',
      healthMeasureShortcut: 'Ironwood Measurement',
      healthAutoRun: true,
      bodyweightKg: null,
      increments: {},
      gymId: '',
      prefsUpdatedAt: 0,
      set: (patch) => set(patch),
    }),
    { name: 'ironwood-settings' },
  ),
);

/** Settings that follow the account (profiles.prefs); the newest change wins. */
export const SYNCED_PREFS = ['healthEnabled', 'healthAutoRun', 'healthWorkoutShortcut', 'healthMeasureShortcut', 'bodyweightKg'] as const;
export type SyncedPrefs = Pick<Settings, (typeof SYNCED_PREFS)[number]>;

export const pickPrefs = (s: Settings): SyncedPrefs => Object.fromEntries(SYNCED_PREFS.map((k) => [k, s[k]])) as SyncedPrefs;

/** The settings from a profile's prefs that look right (anything else is ignored). */
export function readPrefs(raw: unknown): Partial<SyncedPrefs> {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Partial<SyncedPrefs> = {};
  if (typeof p.healthEnabled === 'boolean') out.healthEnabled = p.healthEnabled;
  if (typeof p.healthAutoRun === 'boolean') out.healthAutoRun = p.healthAutoRun;
  if (typeof p.healthWorkoutShortcut === 'string' && p.healthWorkoutShortcut.trim()) out.healthWorkoutShortcut = p.healthWorkoutShortcut.slice(0, 200);
  if (typeof p.healthMeasureShortcut === 'string' && p.healthMeasureShortcut.trim()) out.healthMeasureShortcut = p.healthMeasureShortcut.slice(0, 200);
  if (p.bodyweightKg === null || (typeof p.bodyweightKg === 'number' && p.bodyweightKg > 0 && p.bodyweightKg < 1000)) out.bodyweightKg = p.bodyweightKg as number | null;
  return out;
}
