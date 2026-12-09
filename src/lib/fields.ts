import type { ExerciseType } from '../types';

export type Field = 'weight' | 'reps' | 'duration' | 'distance';

export function fieldsFor(type: ExerciseType): Field[] {
  switch (type) {
    case 'weight_reps':
    case 'weighted_bodyweight':
    case 'assisted_bodyweight':
      return ['weight', 'reps'];
    case 'reps_only':
      return ['reps'];
    case 'duration':
      return ['duration'];
    case 'weight_duration':
      return ['weight', 'duration'];
    case 'distance_duration':
      return ['distance', 'duration'];
    case 'weight_distance':
      return ['weight', 'distance'];
  }
}

export function weightHeader(type: ExerciseType, unit: string) {
  if (type === 'weighted_bodyweight') return `+${unit.toUpperCase()}`;
  if (type === 'assisted_bodyweight') return `-${unit.toUpperCase()}`;
  return unit.toUpperCase();
}
