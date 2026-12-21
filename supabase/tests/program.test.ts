// Run: npm run test:db
// Program weeks (src/lib/program.ts): which exercises each week uses, and how edits apply.
import { applyWeekEdit, changedWeeks, clampVariants, compress, exercisesForWeek, fmtWeeks, laterChanges, programWeek, routineWeek, signature, startingWeeks, weekComplete, weekLists } from '../../src/lib/program.ts';
import type { Folder, Routine, Workout, WorkoutExercise } from '../../src/types.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
let n = 0;
const id = () => `id-${++n}`;
const ex = (exerciseId: string, reps = 10): WorkoutExercise => ({ id: id(), exerciseId, notes: '', restSec: 90, supersetId: null, sets: [{ id: id(), type: 'normal', reps, done: false }] });
const names = (l: WorkoutExercise[]) => l.map((e) => e.exerciseId).join(',');

const base = [ex('bicep-curl-barbell'), ex('triceps-pushdown')];
let r: Pick<Routine, 'exercises' | 'variants'> = { exercises: base };
ok(weekLists(r, 8).every((l) => names(l) === 'bicep-curl-barbell,triceps-pushdown'), 'every week uses the usual list by default');

// From week 5 on, swap barbell curls for seated dumbbell curls.
const swapped = [ex('bicep-curl-dumbbell'), base[1]];
r = applyWeekEdit(r, 8, 5, swapped, 'onward');
ok(names(exercisesForWeek(r, 4)) === 'bicep-curl-barbell,triceps-pushdown' && names(exercisesForWeek(r, 5)) === 'bicep-curl-dumbbell,triceps-pushdown' && names(exercisesForWeek(r, 8)) === 'bicep-curl-dumbbell,triceps-pushdown', 'from week 5 on');
ok(r.variants?.length === 1 && r.variants[0].from === 5 && r.variants[0].to === 8, 'stored as one variant for weeks 5–8');

// Just week 3 changes; week 4 goes back to normal.
r = applyWeekEdit(r, 8, 3, [ex('hammer-curl-dumbbell'), base[1]], 'week');
ok(names(exercisesForWeek(r, 3)).startsWith('hammer') && names(exercisesForWeek(r, 4)).startsWith('bicep-curl-barbell'), 'just this week');
ok(fmtWeeks(changedWeeks(r)) === '3, 5–8', 'changed weeks: ' + fmtWeeks(changedWeeks(r)));
ok(JSON.stringify(laterChanges(r, 8, 2)) === '[3,5,6,7,8]', 'weeks after 2 that have their own changes');

// Week 6 onward: weeks 6-8 take the new list; week 5 keeps its own.
r = applyWeekEdit(r, 8, 6, [ex('preacher-curl-barbell')], 'onward');
ok(names(exercisesForWeek(r, 5)) === 'bicep-curl-dumbbell,triceps-pushdown' && names(exercisesForWeek(r, 7)) === 'preacher-curl-barbell', 'a later onward edit keeps earlier weeks');

// All weeks.
r = applyWeekEdit(r, 8, 2, [ex('concentration-curl')], 'all');
ok(!r.variants?.length && names(r.exercises) === 'concentration-curl', 'all weeks: back to one list');

// Week 1's list is the usual one.
const a = [ex('a')], b = [ex('b')];
const c = compress([a, b, b, b]);
ok(names(c.exercises) === 'a' && c.variants?.length === 1 && c.variants[0].from === 2 && c.variants[0].to === 4, "week 1's list is the usual one");

// Ids are unique across the usual list and variants (they're primary keys on the server).
const shared = ex('x');
const u = compress([[shared], [shared, ex('y')], [shared]]);
const all = [...u.exercises, ...(u.variants ?? []).flatMap((v) => v.exercises)].flatMap((e) => [e.id, ...e.sets.map((s) => s.id)]);
ok(new Set(all).size === all.length, 'every exercise and set row gets its own id');
ok(signature(u.exercises) === signature([shared]), 'ids are not part of what makes weeks differ');

// Per-set rest is part of the week's content.
const withRest = [{ ...shared, sets: [{ ...shared.sets[0], rest: 180 }] }];
ok(signature(withRest) !== signature([shared]), 'a set rest change counts as a change');

// Shortening a program drops variants past its end.
const long = applyWeekEdit({ exercises: [ex('a')] }, 8, 7, [ex('z')], 'week');
const short = clampVariants(long, 6);
ok(!short.variants?.length && names(short.exercises) === 'a', 'variants past the end are dropped');

// Week completion looks at the latest run of workouts.
const W = (routineId: string, programWeek: number, start: number) => ({ id: id(), routineId, programWeek, start }) as Workout;
const ws = [W('r1', 1, 1), W('r2', 1, 2), W('r1', 2, 3)];
ok(weekComplete(['r1', 'r2'], ws, 1) === false, 'week 1 is no longer the latest run');
ok(weekComplete(['r1', 'r2'], [...ws, W('r2', 2, 4)], 2) === true, 'both routines done for week 2');
ok(weekComplete(['r1', 'r2'], ws, 2) === false, 'week 2 still has a routine to do');
ok(weekComplete(['r1', 'r2'], [W('r1', 2, 1), W('r2', 2, 2), W('r1', 1, 3)], 2) === false, 'a second run through the program starts fresh');

// Each routine moves through the weeks on its own.
const P = { id: 'p', name: 'P', order: 0, weeks: 4, currentWeek: 2 } as Folder & { weeks: number };
ok(routineWeek({}, P) === 2 && routineWeek({ currentWeek: 3 }, P) === 3, "a routine's own week, else the program's");
ok(routineWeek({ currentWeek: 9 }, P) === 4, 'kept within the program');
ok(programWeek(P, [{ currentWeek: 3 }, { currentWeek: 2 }, {}]) === 2, 'the program is on its furthest-behind routine');
const R = (id: string, currentWeek?: number) => ({ id, currentWeek }) as Routine;
const start = startingWeeks(P, [R('a'), R('b'), R('c', 1)], [W('a', 1, 1), W('a', 2, 5), W('b', 1, 2)]);
ok(start.get('a') === 3 && start.get('b') === 2 && !start.has('c'), 'routines already done for the week start on the next; ones with a week keep it');
ok(startingWeeks({ ...P, currentWeek: 4 }, [R('a')], [W('a', 4, 9)]).get('a') === 4, 'the last week stays the last week');
import { inProgramOrder } from '../../src/lib/program.ts';
{
  const rs = [{ id: 'a', order: 0, w: 2 }, { id: 'b', order: 1, w: 1 }, { id: 'c', order: 2, w: 1 }];
  ok(inProgramOrder(rs, (r) => r.w).map((r) => r.id).join() === 'b,c,a', 'routines on a later week go below the rest');
}
