import type { NavigateFunction } from 'react-router-dom';
import { ask, toast } from '../components/ui';
import { currentGym, incFor } from './gyms';
import { db } from '../db';
import { useActive } from '../store/active';
import { useSettings } from '../store/settings';
import type { Exercise, WorkoutExercise } from '../types';
import { fmtWeight } from './format';
import { cloneExercises } from './ops';
import { applyProgression, type ProgressionChange } from './progression';

/** Start a workout, dealing with one that's already running. Returns false if the user backed out. */
export async function startWorkout(
  nav: NavigateFunction,
  init?: {
    name?: string;
    exercises?: WorkoutExercise[];
    routineId?: string | null;
    programWeek?: number | null;
    /** Progressive overload: set working weights from the last time this routine was done. */
    progression?: boolean;
    exMap?: Map<string, Exercise>;
  },
) {
  const { workout, start, discard } = useActive.getState();
  if (workout) {
    const r = await ask('Workout in progress', 'You already have a workout going. Finish or discard it before starting another.', [
      { label: 'Resume Workout', kind: 'primary', value: 'resume' },
      { label: 'Discard & Start New', kind: 'danger', value: 'new' },
      { label: 'Cancel', kind: 'secondary', value: 'cancel' },
    ]);
    if (r === 'resume') {
      nav('/log');
      return false;
    }
    if (r !== 'new') return false;
    discard();
  }
  let exercises = init?.exercises ?? [];
  let changes: ProgressionChange[] = [];
  const progression = !!(init?.progression && init.routineId && init.exMap);
  if (progression) {
    const history = await db.workouts.where('routineId').equals(init!.routineId!).toArray();
    const { weightUnit } = useSettings.getState();
    const inc = incFor(await currentGym());
    const exMap = init!.exMap!;
    ({ exercises, changes } = applyProgression(exercises, history, init!.routineId!, exMap, weightUnit, (id) => {
      const ex = exMap.get(id);
      return ex ? inc({ id, equipment: ex.equipment }) : undefined;
    }));
  }
  start({ name: init?.name, routineId: init?.routineId, programWeek: init?.programWeek, progression, exercises: cloneExercises(exercises, 'target') });
  nav('/log');
  const moved = changes.filter((c) => c.verdict !== 'hold');
  if (moved.length) {
    const unit = useSettings.getState().weightUnit;
    const name = (id: string) => init?.exMap?.get(id)?.name ?? 'Exercise';
    toast(
      'Progressive overload: ' +
        moved.map((c) => `${name(c.exerciseId)} ${c.verdict === 'up' ? '↑' : '↓'} ${fmtWeight(c.to, unit)}`).join(', '),
    );
  }
  return true;
}
