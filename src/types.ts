import type { Intake, Nutrients, SupplementKind } from './lib/intake';
export type ExerciseType =
  | 'weight_reps'
  | 'reps_only'
  | 'weighted_bodyweight'
  | 'assisted_bodyweight'
  | 'duration'
  | 'weight_duration'
  | 'distance_duration'
  | 'weight_distance';

export type Equipment =
  | 'none'
  | 'barbell'
  | 'dumbbell'
  | 'kettlebell'
  | 'machine'
  | 'cable'
  | 'plate'
  | 'band'
  | 'suspension'
  | 'other';

export type Muscle =
  | 'abdominals'
  | 'abductors'
  | 'adductors'
  | 'biceps'
  | 'calves'
  | 'cardio'
  | 'chest'
  | 'forearms'
  | 'full_body'
  | 'glutes'
  | 'hamstrings'
  | 'lats'
  | 'lower_back'
  | 'neck'
  | 'quadriceps'
  | 'shoulders'
  | 'traps'
  | 'triceps'
  | 'upper_back'
  | 'other';

export interface Exercise {
  id: string;
  name: string;
  type: ExerciseType;
  equipment: Equipment;
  primary: Muscle;
  secondary: Muscle[];
  custom?: boolean;
  /** Sync bookkeeping, local only. */
  dirty?: number;
  syncedAt?: number;
}

export type SetType = 'normal' | 'warmup' | 'drop' | 'failure';

/**
 * How a routine set's weight is chosen.
 * same / percent / delta: from the weight of the set before it (delta in kg).
 * rpe / rir: by effort (RPE 1-10, or reps left in the tank).
 */
export type LoadRule =
  | { mode: 'same' }
  | { mode: 'percent'; value: number }
  | { mode: 'delta'; value: number }
  | { mode: 'rpe'; value: number }
  | { mode: 'rir'; value: number };

/** Myo-reps: `count` mini-sets of about `reps` each, or `count` extra reps after a short pause. */
export interface MyoRule {
  kind: 'mini' | 'extra';
  count: number;
  reps?: number;
}

/** All weights in kg, distances in km, durations in seconds. Conversion happens at the edges. */
export interface WSet {
  id: string;
  type: SetType;
  weight?: number;
  reps?: number;
  distance?: number;
  duration?: number;
  rpe?: number;
  done: boolean;
  /** Routine target, shown as placeholder while logging. */
  target?: { weight?: number; reps?: number; repsMax?: number; distance?: number; duration?: number; load?: LoadRule; myo?: MyoRule };
  /** Routine sets: top of the rep range (reps is the bottom). */
  repsMax?: number;
  /** Routine sets: how this set's weight is chosen (in place of, or alongside, a fixed weight). */
  load?: LoadRule;
  /** Routine sets: myo-reps after the main reps. */
  myo?: MyoRule;
  /** Logged sets: reps of each myo mini-set, or the extra reps (one entry). */
  myoReps?: number[];
  /** Rest after this set, in seconds, in place of the exercise's rest timer. */
  rest?: number;
}

export interface WorkoutExercise {
  id: string;
  exerciseId: string;
  notes: string;
  restSec: number;
  supersetId: number | null;
  sets: WSet[];
}

export interface Workout {
  id: string;
  name: string;
  notes: string;
  start: number;
  end: number;
  routineId?: string | null;
  /** The program week this workout was logged for, when started from a program. */
  programWeek?: number | null;
  exercises: WorkoutExercise[];
  exerciseIds: string[];
  /** Supplements and water taken before, during and after it. */
  intake?: Intake | null;
  healthSyncedAt?: number;
  /** Sync bookkeeping, local only. */
  dirty?: number;
  syncedAt?: number;
}

export interface Routine {
  id: string;
  name: string;
  notes: string;
  folderId: string | null;
  order: number;
  /** The usual exercises: every week of a program, unless a variant covers it. */
  exercises: WorkoutExercise[];
  /** Program weeks that use a different list. Sorted, never overlapping. */
  variants?: RoutineVariant[];
  /** Progressive overload: raise or lower working weights from the last time, by rep range. */
  progression?: boolean;
  /** In a program: the week this routine starts on next. Unset: the program's week. */
  currentWeek?: number | null;
  createdAt: number;
  updatedAt: number;
  /** Sync bookkeeping, local only. */
  dirty?: number;
  syncedAt?: number;
}

export interface RoutineVariant {
  from: number;
  to: number;
  exercises: WorkoutExercise[];
}

/** A folder of routines. With `weeks` set, it's a program run week by week. */
export interface Folder {
  id: string;
  name: string;
  order: number;
  collapsed?: boolean;
  weeks?: number | null;
  currentWeek?: number | null;
  /** When it was archived: hidden from the routine list, kept until unarchived or deleted. */
  archivedAt?: number | null;
  /** Programs: progressive overload for every routine in it. */
  progression?: boolean;
  /** Sync bookkeeping, local only. */
  dirty?: number;
  syncedAt?: number;
}

/** Equipment keys that have their own weight steps at a gym (barbells use the bar and plates). */
export type StepKey = 'dumbbell' | 'machine' | 'cable' | 'kettlebell' | 'plate' | 'other';

export interface GymTier {
  /** This step applies below this weight; the last tier has none. */
  upTo?: number | null;
  step: number;
}

export interface GymStepRule {
  min: number;
  max?: number | null;
  tiers: GymTier[];
}

export interface GymPlate {
  size: number;
  /** Pairs available; none = plenty. */
  pairs?: number | null;
}

export interface GymMachine {
  id: string;
  name: string;
  /** Plates on a sled/arm with a starting weight, or a pin-selected stack. */
  kind: 'plates' | 'stack';
  /** Plate-loaded: what it weighs empty (counts toward the logged weight). */
  base?: number;
  /** Plate-loaded: plates go on both sides (2) or one peg (1). */
  sides?: 1 | 2;
  /** Stack: its steps, lightest and heaviest. */
  steps?: GymStepRule;
}

/** Everything about a gym's weights, in its own unit. */
export interface GymConfig {
  unit: 'kg' | 'lbs';
  /** Barbell weight. */
  bar: number;
  plates: GymPlate[];
  steps: Partial<Record<StepKey, GymStepRule>>;
  machines: GymMachine[];
  /** The machine last used for each exercise (exercise id → machine id). */
  machineFor: Record<string, string>;
  /** The membership code scanned at the door. */
  checkIn?: CheckInCode;
}

export type CheckInFormat = 'qrcode' | 'code128' | 'code39' | 'ean13' | 'upca' | 'interleaved2of5' | 'rationalizedCodabar' | 'pdf417' | 'azteccode' | 'datamatrix';
export interface CheckInCode {
  value: string;
  format: CheckInFormat;
}

/** A supplement saved for quick picking (My Supplements). */
export interface Supplement {
  id: string;
  kind: SupplementKind;
  brand: string;
  product: string;
  serving: string;
  /** Usual servings taken. */
  servings: number;
  per: Nutrients;
  order: number;
  /** Sync bookkeeping, local only. */
  dirty?: number;
  syncedAt?: number;
}

export interface Gym {
  id: string;
  name: string;
  order: number;
  config: GymConfig;
  /** Sync bookkeeping, local only. */
  dirty?: number;
  syncedAt?: number;
}

export type MeasureKey =
  | 'weight'
  | 'bodyFat'
  | 'leanMass'
  | 'neck'
  | 'shoulders'
  | 'chest'
  | 'leftBicep'
  | 'rightBicep'
  | 'leftForearm'
  | 'rightForearm'
  | 'abdomen'
  | 'waist'
  | 'hips'
  | 'leftThigh'
  | 'rightThigh'
  | 'leftCalf'
  | 'rightCalf';

export interface Measurement {
  id: string;
  date: number;
  values: Partial<Record<MeasureKey, number>>;
  /** Sync bookkeeping, local only. */
  dirty?: number;
  syncedAt?: number;
}
