// Gyms in the local database, and the current one for this device.
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback } from 'react';
import { db, uid } from '../db';
import { useSettings } from '../store/settings';
import type { Exercise, Gym, GymConfig } from '../types';
import { ladderFor, newGymConfig } from './gym';
import type { Inc } from './loads';

const EMPTY: Gym[] = [];
// The last list seen, so components that mount later have the gym on their first render.
let last: Gym[] | undefined;
void db.gyms.orderBy('order').toArray().then((g) => (last ??= g));

export function useGyms(): Gym[] {
  const r = useLiveQuery(() => db.gyms.orderBy('order').toArray(), []);
  if (r) last = r;
  return r ?? last ?? EMPTY;
}

const pick = (gyms: Gym[], id: string) => gyms.find((g) => g.id === id) ?? gyms[0];

/** The gym you're at (undefined until one is set up: the old single steps apply). */
export function useGym(): Gym | undefined {
  const gyms = useGyms();
  const id = useSettings((s) => s.gymId);
  return pick(gyms, id);
}

export async function currentGym(): Promise<Gym | undefined> {
  return pick(await db.gyms.orderBy('order').toArray(), useSettings.getState().gymId);
}

/** Where an exercise's weights round to: the gym's ladder, else the old settings. */
export function incFor(gym: Gym | undefined) {
  const { increments, weightUnit } = useSettings.getState();
  return (ex: Pick<Exercise, 'id' | 'equipment'>): Inc => (gym ? ladderFor(gym.config, ex) : increments[weightUnit] ?? {});
}

export function useInc() {
  const gym = useGym();
  const increments = useSettings((s) => s.increments);
  const unit = useSettings((s) => s.weightUnit);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useCallback(incFor(gym), [gym, increments, unit]);
}

export async function addGym(name: string, from?: GymConfig): Promise<Gym> {
  const { weightUnit, increments } = useSettings.getState();
  const gyms = await db.gyms.toArray();
  const config: GymConfig = from ? structuredClone(from) : newGymConfig(weightUnit, gyms.length ? undefined : increments[weightUnit]);
  const g: Gym = { id: uid(), name, order: gyms.reduce((m, x) => Math.max(m, x.order + 1), 0), config };
  await db.gyms.add(g);
  return g;
}

export async function saveGymConfig(g: Gym, config: GymConfig) {
  await db.gyms.update(g.id, { config });
}

/** Remember (or forget) the machine you use for an exercise at this gym. */
export async function setMachineFor(g: Gym, exerciseId: string, machineId: string | null) {
  const fresh = (await db.gyms.get(g.id)) ?? g;
  const machineFor = { ...fresh.config.machineFor };
  if (machineId) machineFor[exerciseId] = machineId;
  else delete machineFor[exerciseId];
  await saveGymConfig(fresh, { ...fresh.config, machineFor });
}
