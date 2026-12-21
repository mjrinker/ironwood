// "Show only the next set": which exercise of a workout holds the next set to do.
import type { WorkoutExercise } from '../types';

/**
 * The exercise with the next set: the first with a set still to do. In a superset the round
 * goes across its exercises, so it's whichever has done the fewest sets (the earliest on a tie).
 * Null when every set is done.
 */
export function nextExerciseId(list: WorkoutExercise[]): string | null {
  const first = list.find((we) => we.sets.some((s) => !s.done));
  if (!first) return null;
  if (first.supersetId == null) return first.id;
  let best: WorkoutExercise | null = null;
  let fewest = Infinity;
  for (const we of list) {
    if (we.supersetId !== first.supersetId || !we.sets.some((s) => !s.done)) continue;
    const done = we.sets.filter((s) => s.done).length;
    if (done < fewest) {
      fewest = done;
      best = we;
    }
  }
  return best?.id ?? first.id;
}
