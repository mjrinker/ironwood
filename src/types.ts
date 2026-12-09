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
  target?: { weight?: number; reps?: number; distance?: number; duration?: number };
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
  exercises: WorkoutExercise[];
  exerciseIds: string[];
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
  exercises: WorkoutExercise[];
  createdAt: number;
  updatedAt: number;
  /** Sync bookkeeping, local only. */
  dirty?: number;
  syncedAt?: number;
}

export interface Folder {
  id: string;
  name: string;
  order: number;
  collapsed?: boolean;
  /** Sync bookkeeping, local only. */
  dirty?: number;
  syncedAt?: number;
}

export type MeasureKey =
  | 'weight'
  | 'bodyFat'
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
