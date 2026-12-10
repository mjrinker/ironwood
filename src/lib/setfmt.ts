import type { Settings } from '../store/settings';
import type { ExerciseType, WSet } from '../types';
import { fmtClock, toDisplayDistance, toDisplayWeight, trimNum } from './format';
import { fmtReps } from './loads';

type U = Pick<Settings, 'weightUnit' | 'distanceUnit'>;

export function fmtSet(s: Pick<WSet, 'weight' | 'reps' | 'distance' | 'duration' | 'myoReps'>, type: ExerciseType, u: U) {
  const w = s.weight != null ? `${trimNum(toDisplayWeight(s.weight, u.weightUnit))}${u.weightUnit}` : '';
  const d = s.distance != null ? `${trimNum(toDisplayDistance(s.distance, u.distanceUnit))}${u.distanceUnit}` : '';
  const t = s.duration != null ? fmtClock(s.duration) : '';
  const r = fmtReps(s);
  switch (type) {
    case 'weight_reps':
      return `${w || '0' + u.weightUnit} × ${r}`;
    case 'weighted_bodyweight':
      return s.weight ? `+${w} × ${r}` : `${r} reps`;
    case 'assisted_bodyweight':
      return s.weight ? `-${w} × ${r}` : `${r} reps`;
    case 'reps_only':
      return `${r} reps`;
    case 'duration':
      return t || '0:00';
    case 'weight_duration':
      return [w, t].filter(Boolean).join(' · ');
    case 'distance_duration':
      return [d, t].filter(Boolean).join(' · ');
    case 'weight_distance':
      return [w, d].filter(Boolean).join(' · ');
  }
}

export const SET_TYPE_TAG = { warmup: 'W', drop: 'D', failure: 'F' } as const;
