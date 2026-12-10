import type { NavigateFunction } from 'react-router-dom';
import { ask } from '../components/ui';
import { useActive } from '../store/active';
import type { WorkoutExercise } from '../types';
import { cloneExercises } from './ops';

/** Start a workout, dealing with one that's already running. Returns false if the user backed out. */
export async function startWorkout(
  nav: NavigateFunction,
  init?: { name?: string; exercises?: WorkoutExercise[]; routineId?: string | null; programWeek?: number | null },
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
  start({ ...init, exercises: init?.exercises ? cloneExercises(init.exercises, 'target') : [] });
  nav('/log');
  return true;
}
