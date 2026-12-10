// Run: npm run test:db
// Convert a folder of day-by-day routines into a program (src/lib/convert.ts).
import { conversionChanges, parseTitle, planConversion } from '../../src/lib/convert.ts';
import { exercisesForWeek, fmtWeeks, changedWeeks } from '../../src/lib/program.ts';
import type { Folder, Routine, Workout, WorkoutExercise } from '../../src/types.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
const p = (t: string) => JSON.stringify(parseTitle(t));

ok(p('Day 1 (Upper 1)') === '{"week":1,"slot":1,"label":"Upper 1"}', 'Day 1 (Upper 1)');
ok(p('Day 55 (Lower 2)') === '{"week":8,"slot":6,"label":"Lower 2"}', 'Day 55 is week 8');
ok(p('Week 3 - Push') === '{"week":3,"slot":0,"label":"Push"}', 'Week 3 - Push');
ok(p('W2D4 Legs') === '{"week":2,"slot":4,"label":"Legs"}', 'W2D4 Legs');
ok(p('Week 2 Day 3: Pull') === '{"week":2,"slot":3,"label":"Pull"}', 'Week 2 Day 3: Pull');
ok(p('Upper 1 (Day8/W2D1)') === '{"week":2,"slot":1,"label":"Upper 1"}', 'Upper 1 (Day8/W2D1)');
ok(p('Legs 2 (Day6/Wk1D6)') === '{"week":1,"slot":6,"label":"Legs 2"}', 'Legs 2 (Day6/Wk1D6)');
ok(parseTitle('Push A') === null, 'no number, no week');

let n = 0;
const ex = (exerciseId: string): WorkoutExercise => ({ id: `e${++n}`, exerciseId, notes: '', restSec: 90, supersetId: null, sets: [{ id: `s${++n}`, type: 'normal', reps: 10, done: false }] });
const routine = (name: string, ids: string[], order: number): Routine => ({ id: `r-${name}`, name, notes: '', folderId: 'f1', order, exercises: ids.map(ex), createdAt: 0, updatedAt: 0 });

// Modern-Physique-style: five days a week on a 7-day cycle, eight weeks; Upper 1 changes from week 5.
const types: [string, number][] = [['Upper 1', 1], ['Lower 1', 2], ['Abs', 4], ['Upper 2', 5], ['Lower 2', 6]];
const routines: Routine[] = [];
for (let w = 1; w <= 8; w++)
  for (const [label, d] of types) {
    if (label === 'Abs' && w === 3) continue; // a missing week repeats the week before
    const ids = label === 'Upper 1' ? (w <= 4 ? ['close-grip-bench', 'face-pull'] : ['bench-press', 'pull-up']) : label === 'Abs' ? (w % 2 ? ['crunch'] : ['plank']) : [label.toLowerCase().replace(' ', '-')];
    routines.push(routine(`Day ${(w - 1) * 7 + d} (${label})`, ids, routines.length));
  }
routines.push(routine('Mobility', ['stretch'], routines.length));

const plan = planConversion(routines, []);
ok(plan.weeks === 8, 'eight weeks');
ok(plan.groups.map((g) => g.label).join('|') === 'Upper 1|Lower 1|Abs|Upper 2|Lower 2', 'five routines in day order');
ok(plan.unmatched.length === 1 && plan.unmatched[0].name === 'Mobility', 'routines without a day number are carried over');
ok(plan.currentWeek === 1, 'starts at week 1 with no history');

const folder: Folder = { id: 'f1', name: 'Modern Physique', order: 0 };
const copy = conversionChanges(folder, routines, [], plan, 'copy', 3);
ok(copy.program.id !== 'f1' && copy.program.name === 'Modern Physique (Program)' && copy.program.weeks === 8 && copy.program.order === 3, 'copy makes a new program folder');
ok(copy.removed.length === 0 && copy.relinked.length === 0, 'copy leaves the original alone');
ok(copy.routines.length === 6 && copy.routines.every((r) => r.folderId === copy.program.id), 'six routines in the program');
const upper1 = copy.routines[0];
const names = (l: WorkoutExercise[]) => l.map((e) => e.exerciseId).join(',');
ok(names(upper1.exercises) === 'close-grip-bench,face-pull' && fmtWeeks(changedWeeks(upper1)) === '5–8', 'Upper 1 changes in weeks 5–8');
ok(names(exercisesForWeek(upper1, 6)) === 'bench-press,pull-up', 'week 6 uses the new list');
const abs = copy.routines[2];
ok(names(exercisesForWeek(abs, 3)) === 'plank', 'missing week 3 repeats week 2');
ok(fmtWeeks(changedWeeks(abs)) === '2–4, 6, 8', 'abs alternate: ' + fmtWeeks(changedWeeks(abs)));
ok(copy.routines[1].variants === undefined, 'a routine that never changes has no week changes');
const allIds = copy.routines.flatMap((r) => [r.id, ...[r.exercises, ...(r.variants ?? []).map((v) => v.exercises)].flat().flatMap((e) => [e.id, ...e.sets.map((s) => s.id)])]);
ok(new Set(allIds).size === allIds.length && !allIds.some((i) => routines.some((r) => r.id === i || r.exercises.some((e) => e.id === i))), 'all ids are new and unique');

// Replace: same folder, history moves to the new routines, and the program picks up where you are.
const w = (rid: string, day: number): Workout => ({ id: `w${day}`, name: '', notes: '', start: day * 86400000, end: day * 86400000 + 3600000, routineId: rid, exercises: [] }) as Workout;
const history = types.map(([label, d]) => w(`r-Day ${14 + d} (${label})`, 14 + d)); // all of week 3
const plan2 = planConversion(routines, history);
ok(plan2.currentWeek === 4, 'week 3 done, so the program starts at week 4');
const rep = conversionChanges(folder, routines, history, plan2, 'replace', 0);
ok(rep.program.id === 'f1' && rep.program.name === 'Modern Physique' && rep.program.currentWeek === 4, 'replace converts the folder in place');
ok(rep.removed.length === routines.length, 'old routines are removed');
ok(rep.relinked.length === 4 && rep.relinked.every((x) => x.programWeek === 3 && rep.routines.some((r) => r.id === x.routineId)), 'past workouts point at the new routines with their week');
const half = planConversion(routines, history.slice(0, 2));
ok(half.currentWeek === 3, 'a week in progress stays current');
