// The app's look: the new one, or the classic one that people who had the app before it can keep.

import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { useSettings } from '../store/settings';

/** When the new look arrived: workouts logged before it mean the account had the classic one. */
export const NEW_LOOK_SINCE = Date.parse('2026-12-21T00:00:00Z');

/**
 * Whether the classic look is offered: this device had the app before the new look, or the
 * account has workouts from before it (a new phone for someone who's been using it).
 */
export function useClassicAllowed(): boolean {
  const local = useSettings((s) => s.classicAllowed);
  const older = useLiveQuery(() => (local ? 1 : db.workouts.where('start').below(NEW_LOOK_SINCE).count()), [local]);
  return local || (older ?? 0) > 0;
}

/** Whether the new look is showing. */
export const useNewLook = () => useSettings((s) => s.ui) === 'new';
