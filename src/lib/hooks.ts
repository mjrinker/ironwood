import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo, useState } from 'react';
import { BUILTIN_EXERCISES } from '../data/exercises';
import { db } from '../db';
import type { Exercise, Workout } from '../types';

const EMPTY: Workout[] = [];

/** All finished workouts, newest first. */
export function useWorkouts(): Workout[] {
  return useLiveQuery(() => db.workouts.orderBy('start').reverse().toArray(), []) ?? EMPTY;
}

export function useWorkoutsLoaded() {
  const w = useLiveQuery(() => db.workouts.orderBy('start').reverse().toArray(), []);
  return { workouts: w ?? EMPTY, loaded: w !== undefined };
}

export function useExercises(): Exercise[] {
  const stored = useLiveQuery(() => db.exercises.toArray(), []);
  return useMemo(() => {
    // Bundled library first so the app works offline before the first sync; rows
    // from the database (custom ones, and server copies of built-ins) override by id.
    const byId = new Map(BUILTIN_EXERCISES.map((e) => [e.id, e]));
    for (const e of stored ?? []) byId.set(e.id, e);
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [stored]);
}

export function useExerciseMap(): Map<string, Exercise> {
  const list = useExercises();
  return useMemo(() => new Map(list.map((e) => [e.id, e])), [list]);
}

/** Re-render every `ms`. */
export function useTick(ms = 1000, enabled = true) {
  const [, set] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => set((n) => n + 1), ms);
    return () => clearInterval(t);
  }, [ms, enabled]);
}
