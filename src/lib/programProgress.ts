// After a program workout is saved: the routine moves on a week, and to the bottom of the
// program so the next routine to do is at the top.

import { toast } from '../components/ui';
import { db } from '../db';
import type { Folder, Workout } from '../types';
import { programWeek, routineWeek, startingWeeks, weekComplete } from './program';

export async function advanceProgram(program: Folder & { weeks: number }, routineId: string, w: Workout) {
  const week = w.programWeek;
  if (!week) return;
  await db.transaction('rw', db.routines, db.folders, db.workouts, async () => {
    const inside = await db.routines.where('folderId').equals(program.id).toArray();
    const routine = inside.find((r) => r.id === routineId);
    if (!routine) return;
    // Routines from before each kept its own week get theirs now (not counting this workout).
    const prior = (await db.workouts.where('routineId').anyOf(inside.map((r) => r.id)).toArray()).filter((x) => x.id !== w.id);
    const start = startingWeeks(program, inside, prior);
    const weeks = new Map(inside.map((r) => [r.id, start.get(r.id) ?? routineWeek(r, program)]));
    const before = programWeek(program, inside.map((r) => ({ currentWeek: weeks.get(r.id) })));
    const was = weeks.get(routine.id)!;
    const finished = week === was && week >= program.weeks;
    if (week === was && week < program.weeks) weeks.set(routine.id, week + 1);
    const after = programWeek(program, inside.map((r) => ({ currentWeek: weeks.get(r.id) })));

    const last = Math.max(0, ...(await db.routines.toArray()).map((r) => r.order ?? 0));
    const now = Date.now();
    for (const r of inside) {
      const changes: { currentWeek?: number; order?: number; updatedAt?: number } = {};
      if (r.currentWeek !== weeks.get(r.id)) changes.currentWeek = weeks.get(r.id);
      if (r.id === routine.id && (r.order ?? 0) < last) changes.order = last + 1;
      if (Object.keys(changes).length) await db.routines.update(r.id, { ...changes, updatedAt: now });
    }
    if ((program.currentWeek ?? 1) !== after) await db.folders.update(program.id, { currentWeek: after });

    if (after > before) toast(`Week ${before} done. On to week ${after}!`);
    else if (finished && weekComplete(inside.map((r) => r.id), [...prior, w], program.weeks)) toast(`${program.name} complete!`);
    else if (weeks.get(routine.id)! > was) toast(`${routine.name}: on to week ${weeks.get(routine.id)}`);
  });
}
