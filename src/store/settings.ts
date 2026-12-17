import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { WaterBottle } from '../lib/intake';
import type { Increments } from '../lib/loads';
import { deviceUnitDefaults, type BodyWeightUnit } from '../lib/region';
export type { BodyWeightUnit };

export type WeightUnit = 'kg' | 'lbs';
export type DistanceUnit = 'km' | 'mi';
export type LengthUnit = 'cm' | 'in';
export type VolumeUnit = 'ml' | 'floz';
export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  name: string;
  /** Lifting weights. */
  weightUnit: WeightUnit;
  /** Body weight and lean mass (stone in the UK and Ireland). */
  bodyWeightUnit: BodyWeightUnit;
  distanceUnit: DistanceUnit;
  lengthUnit: LengthUnit;
  /** For water. */
  volumeUnit: VolumeUnit;
  /** Water bottle presets (mL); null means the defaults for the volume unit. */
  waterBottles: WaterBottle[] | null;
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
  /** Ask about supplements and water when saving a workout. */
  askIntake: boolean;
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
      // By where the device is (src/lib/region.ts); an account's own units replace these when it syncs.
      ...deviceUnitDefaults(),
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
      askIntake: true,
      waterBottles: null,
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
    {
      name: 'ironwood-settings',
      version: 1,
      // v1 split body weight from lifting weight: keep showing body weight as before.
      migrate: (persisted, version) => {
        const s = (persisted ?? {}) as Partial<Settings>;
        if (version < 1 && !s.bodyWeightUnit) s.bodyWeightUnit = s.weightUnit ?? deviceUnitDefaults().bodyWeightUnit;
        return s as Settings;
      },
    },
  ),
);

