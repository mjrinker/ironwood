import { create } from 'zustand';
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware';
import { ACTIVE_KEY, idbSet, readLocal, restoreNewer } from '../lib/activeBackup';
import { db, uid } from '../db';
import type { WorkoutExercise } from '../types';

export interface ActiveWorkout {
  id: string;
  name: string;
  notes: string;
  start: number;
  routineId: string | null;
  /** Set when started from a program: the week it's for. */
  programWeek?: number | null;
  /** Progressive overload is on: sets under their rep range suggest a lighter next set. */
  progression?: boolean;
  exercises: WorkoutExercise[];
}

export interface RestTimer {
  endsAt: number;
  total: number;
}

/** The set just completed, waiting for a 1–10 rating. */
export interface EffortAsk {
  exId: string;
  setId: string;
}

interface ActiveState {
  workout: ActiveWorkout | null;
  rest: RestTimer | null;
  effort: EffortAsk | null;
  askEffort: (a: EffortAsk | null) => void;
  start: (init?: Partial<Pick<ActiveWorkout, 'name' | 'exercises' | 'routineId' | 'programWeek' | 'progression'>>) => void;
  patch: (p: Partial<ActiveWorkout>) => void;
  setExercises: (fn: (list: WorkoutExercise[]) => WorkoutExercise[]) => void;
  discard: () => void;
  startRest: (sec: number) => void;
  adjustRest: (delta: number) => void;
  stopRest: () => void;
}

export function defaultWorkoutName(ts = Date.now()) {
  const h = new Date(ts).getHours();
  if (h < 5) return 'Night Workout';
  if (h < 12) return 'Morning Workout';
  if (h < 17) return 'Afternoon Workout';
  if (h < 21) return 'Evening Workout';
  return 'Night Workout';
}

/** localStorage, with each write copied to IndexedDB and stamped so the newer copy wins on launch. */
const storage: PersistStorage<ActiveState> = {
  getItem: (name) => readLocal(name) as StorageValue<ActiveState> | null,
  setItem: (name, value) => {
    const json = JSON.stringify({ ...value, savedAt: Date.now() });
    try {
      localStorage.setItem(name, json);
    } catch {
      /* full or blocked: the IndexedDB copy still lands */
    }
    void idbSet(name, json).catch(() => {});
  },
  removeItem: (name) => localStorage.removeItem(name),
};

export const useActive = create<ActiveState>()(
  persist(
    (set, get) => ({
      workout: null,
      rest: null,
      effort: null,
      askEffort: (effort) => set({ effort }),
      start: (init) =>
        set({
          rest: null,
          effort: null,
          workout: {
            id: uid(),
            name: init?.name ?? defaultWorkoutName(),
            notes: '',
            start: Date.now(),
            routineId: init?.routineId ?? null,
            programWeek: init?.programWeek ?? null,
            progression: !!init?.progression,
            exercises: init?.exercises ?? [],
          },
        }),
      patch: (p) => {
        const w = get().workout;
        if (w) set({ workout: { ...w, ...p } });
      },
      setExercises: (fn) => {
        const w = get().workout;
        if (w) set({ workout: { ...w, exercises: fn(w.exercises) } });
      },
      discard: () => set({ workout: null, rest: null, effort: null }),
      startRest: (sec) => set({ rest: sec > 0 ? { endsAt: Date.now() + sec * 1000, total: sec } : null }),
      adjustRest: (delta) => {
        const r = get().rest;
        if (!r) return;
        const endsAt = r.endsAt + delta * 1000;
        if (endsAt <= Date.now()) set({ rest: null, effort: null });
        else set({ rest: { endsAt, total: Math.max(1, r.total + delta) } });
      },
      stopRest: () => set({ rest: null }),
    }),
    { name: ACTIVE_KEY, storage },
  ),
);

/**
 * On launch: take the IndexedDB copy if it's newer, drop a workout that was already saved
 * (its finish may not have reached storage), and let a rest timer that ran out while the app was closed go.
 */
export async function recoverActive() {
  if (await restoreNewer(ACTIVE_KEY)) await useActive.persist.rehydrate();
  const { workout, rest } = useActive.getState();
  if (workout) {
    if (await db.workouts.get(workout.id).catch(() => undefined)) useActive.getState().discard();
  }
  if (rest && rest.endsAt < Date.now() - 5000) useActive.setState({ rest: null, effort: null });
}
