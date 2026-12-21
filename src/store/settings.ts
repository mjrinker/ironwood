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
/** The app's look: the new one, or the classic one people had before it (theirs to keep). */
export type UiLook = 'new' | 'classic';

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
  ui: UiLook;
  /** Whether this account had the app before the new look, and so may switch back to the classic one. */
  classicAllowed: boolean;
  /** The classic look's invitation to try the new one was answered (on this device). */
  newLookOffered: boolean;
  /** Accent color as #rrggbb; '' is the default wood. */
  accent: string;
  /** Secondary accent (progress, weeks, finished sets): #rrggbb, 'wood', or '' for the same as the accent. */
  accent2: string;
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
  /** During a workout, show each exercise's next set only (the rest are a tap away). */
  nextSetOnly: boolean;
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
      // New installs start on the new look; settings saved before it existed keep the classic one (migrate).
      ui: 'new',
      classicAllowed: false,
      newLookOffered: false,
      accent: '',
      accent2: '',
      bgLight: 'warm',
      bgDark: 'espresso',
      defaultRest: 90,
      warmupRest: 30,
      timerSound: true,
      keepAwake: true,
      askEffort: true,
      weekStartsMonday: true,
      showRpe: false,
      nextSetOnly: false,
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
      version: 2,
      // v1 split body weight from lifting weight: keep showing body weight as before.
      // v2 brought the new look: people who had the app before keep the classic one, and can switch.
      migrate: (persisted, version) => {
        const s = (persisted ?? {}) as Partial<Settings>;
        if (version < 1 && !s.bodyWeightUnit) s.bodyWeightUnit = s.weightUnit ?? deviceUnitDefaults().bodyWeightUnit;
        if (version < 2) Object.assign(s, { ui: 'classic', classicAllowed: true });
        return s as Settings;
      },
    },
  ),
);

