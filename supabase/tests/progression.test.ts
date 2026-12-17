// Run: npm run test:db
// Progressive overload (src/lib/progression.ts).
import { applyProgression, dropTip, lastTime, progress } from '../../src/lib/progression.ts';
import type { Workout, WorkoutExercise, WSet } from '../../src/types.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
const LB = 0.45359237;
const kg = (lb: number) => lb * LB;
const lb = (k: number | undefined) => (k == null ? undefined : Math.round((k / LB) * 100) / 100);
let n = 0;
const id = () => `id-${++n}`;
const bench = { type: 'weight_reps' as const, equipment: 'barbell' as const };
const plan: WorkoutExercise = { id: id(), exerciseId: 'bench', notes: '', restSec: 120, supersetId: null, sets: [
  { id: id(), type: 'warmup', weight: kg(95), reps: 10, done: false },
  { id: id(), type: 'normal', weight: kg(135), reps: 8, repsMax: 12, done: false },
  { id: id(), type: 'normal', weight: kg(135), reps: 8, repsMax: 12, done: false },
  { id: id(), type: 'normal', weight: kg(135), reps: 8, repsMax: 12, done: false },
] };
const logged = (reps: number[], w = 135, warm = true): WorkoutExercise => ({ id: id(), exerciseId: 'bench', notes: '', restSec: 120, supersetId: null, sets: [
  ...(warm ? [{ id: id(), type: 'warmup' as const, weight: kg(95), reps: 3, done: true }] : []),
  ...reps.map((r): WSet => ({ id: id(), type: 'normal', weight: kg(w), reps: r, done: true })),
] });
const p = (reps: number[], w = 135) => { const r = progress(plan, logged(reps, w), bench, 'lbs'); return r && `${r.verdict} ${lb(r.to)}`; };

ok(p([12, 12, 12]) === 'up 140', 'all sets at the top: up one step (barbell 5 lb) — ' + p([12, 12, 12]));
ok(p([12, 12, 11]) === 'hold 135', 'one set short of the top: same weight');
ok(p([7, 7, 7]) === 'down 130', 'every set under the bottom: down one step');
ok(p([8, 7, 6]) === 'hold 135', 'only some under: same weight');
ok(p([12, 13, 12], 140) === 'up 145', 'warm-ups are ignored');
const mixed: WorkoutExercise = { ...logged([12, 12]), sets: [...logged([12, 12]).sets, { id: id(), type: 'normal', weight: kg(125), reps: 12, done: true }] };
ok(progress(plan, mixed, bench, 'lbs')?.verdict === 'hold', 'a set done lighter than the working weight does not count as hitting the top');
ok(Math.abs(progress(plan, logged([12, 12, 12]), { type: 'weight_reps', equipment: 'dumbbell' }, 'lbs')!.to - kg(140)) < 1e-9, 'dumbbells step by 5 lb');
ok(lb(progress(plan, logged([12, 12, 12]), bench, 'lbs', { barbell: 1.25 })!.to) === 137.5, 'custom 1.25 lb plates: +2.5');
ok(progress(plan, logged([12, 12, 12]), { type: 'reps_only', equipment: 'none' }, 'lbs') === undefined, 'no weight, no progression');
const assisted = progress(plan, logged([12, 12, 12], 50), { type: 'assisted_bodyweight', equipment: 'machine' }, 'lbs');
ok(assisted?.verdict === 'up' && lb(assisted.to) === 45, 'assisted: progressing means less assistance');
const fixed: WorkoutExercise = { ...plan, sets: plan.sets.map((s) => ({ ...s, repsMax: undefined })) };
ok(progress(fixed, logged([8, 8, 8]), bench, 'lbs')?.verdict === 'up', 'a fixed rep target counts as both ends of the range');

// From history: the last time in this routine, not another routine.
const w = (routineId: string, start: number, reps: number[], weight: number): Workout => ({ id: id(), name: '', notes: '', start, end: start, routineId, exercises: [logged(reps, weight)], exerciseIds: ['bench'] });
const history = [w('R', 1, [12, 12, 12], 125), w('R', 3, [12, 12, 12], 135), w('other', 5, [5, 5, 5], 200)];
ok(lb(lastTime(history, 'R', 'bench')!.sets[1].weight) === 135, 'last time in this routine');
const { exercises, changes } = applyProgression([plan], history, 'R', new Map([['bench', bench]]), 'lbs');
ok(changes.length === 1 && changes[0].verdict === 'up' && lb(changes[0].to) === 140, 'applyProgression reports the change');
ok(exercises[0].sets.map((s) => lb(s.weight)).join() === '95,140,140,140', 'every working set gets the new weight; warm-ups keep theirs');
const ruled: WorkoutExercise = { ...plan, sets: [...plan.sets.slice(0, 3), { ...plan.sets[3], weight: undefined, load: { mode: 'percent', value: -20 } }] };
ok(applyProgression([ruled], history, 'R', new Map([['bench', bench]]), 'lbs').exercises[0].sets[3].weight === undefined, 'a set with a weight rule keeps its rule');
ok(applyProgression([plan], [], 'R', new Map([['bench', bench]]), 'lbs').changes.length === 0, 'first time: the routine as written');

// While logging: a set under the range suggests one step lighter next.
const live: WSet[] = [
  { id: id(), type: 'normal', weight: kg(135), reps: 6, done: true, target: { reps: 8, repsMax: 12 } },
  { id: id(), type: 'normal', done: false, target: { reps: 8, repsMax: 12, weight: kg(135) } },
];
const t = dropTip(live, 0, bench, 'lbs');
ok(t?.nextIndex === 1 && lb(t.weight) === 130 && t.min === 8, '6 reps under 8: next set 130');
ok(dropTip([{ ...live[0], reps: 8 }, live[1]], 0, bench, 'lbs') === undefined, 'in range: no tip');
ok(dropTip([live[0], { ...live[1], weight: kg(120) }], 0, bench, 'lbs') === undefined, 'next weight already typed: no tip');
ok(dropTip([live[0]], 0, bench, 'lbs') === undefined, 'last set: no tip');

// Fixed rep counts → ranges when progression is switched on.
{
  const { suggestRange, fixedCountExercises, withRanges, rangeChange } = await import('../../src/lib/progression.ts');
  const { movementOf } = await import('../../src/lib/progression.ts');
  const r = (n: number, m: 'compound' | 'isolation' = 'compound') => { const x = suggestRange(n, m); return `${x.reps}-${x.repsMax}`; };
  const counts = [1, 3, 5, 6, 8, 10, 12, 15, 20];
  ok(counts.map((n) => r(n)).join(' ') === '1-3 3-5 5-7 6-8 8-10 8-12 12-15 15-20 20-25', `compound ranges: ${counts.map((n) => r(n)).join(' ')}`);
  ok(counts.map((n) => r(n, 'isolation')).join(' ') === '1-4 3-6 5-8 6-8 8-12 10-12 12-15 15-20 20-25', `isolation ranges: ${counts.map((n) => r(n, 'isolation')).join(' ')}`);
  ok(suggestRange(17).reps <= 17 && suggestRange(17).repsMax > 17, 'range never starts above the count');
  const mv = (name: string, secondary: string[] = []) => movementOf({ name, secondary: secondary as never });
  const names: [string, string][] = [['Bench Press (Barbell)', 'compound'], ['Romanian Deadlift (Barbell)', 'compound'], ['Lat Pulldown (Cable)', 'compound'], ['Leg Press', 'compound'], ['Pull Up', 'compound'], ['Hip Thrust (Barbell)', 'compound'], ['Close Grip Bench Press', 'compound'], ['Thruster (Barbell)', 'compound'], ['Kettlebell Turkish Get Up', 'compound'], ['Upright Row (Barbell)', 'compound'],
    ['Bicep Curl (Dumbbell)', 'isolation'], ['Leg Curl (Machine)', 'isolation'], ['Lateral Raise (Cable)', 'isolation'], ['Leg Extension (Machine)', 'isolation'], ['Overhead Triceps Extension (Dumbbell)', 'isolation'], ['Triceps Rope Pushdown', 'isolation'], ['Chest Fly (Dumbbell)', 'isolation'], ['Skullcrusher (EZ Bar)', 'isolation'], ['Standing Calf Raise', 'isolation'], ['Face Pull', 'isolation'], ['JM Press (Barbell)', 'isolation'], ['Straight Arm Lat Pulldown (Cable)', 'isolation'], ['Pallof Press', 'isolation'], ['Jump Shrug', 'compound']];
  const wrong = names.filter(([n, m]) => mv(n) !== m);
  ok(!wrong.length, `movement by name${wrong.length ? ': wrong ' + wrong.map((w) => w[0]).join(', ') : ''}`);
  ok(mv('Landmine Thing', ['triceps', 'shoulders']) === 'compound' && mv('Odd Thing', ['forearms']) === 'isolation', 'unknown names fall back to muscles worked');
  const mk = (exerciseId: string, sets: Partial<WSet>[]): WorkoutExercise => ({ id: id(), exerciseId, notes: '', restSec: 90, supersetId: null, sets: sets.map((s) => ({ id: id(), type: 'normal', done: false, ...s }) as WSet) });
  const fixed = mk('bench', [{ type: 'warmup', reps: 12 }, { reps: 8 }, { reps: 8 }, { reps: 8 }]);
  const pyramid = mk('row', [{ reps: 10 }, { reps: 8 }, { reps: 6 }, {}]);
  const ranged = mk('squat', [{ reps: 6, repsMax: 10 }]);
  const plank = mk('plank', [{ duration: 60 }]);
  const pushup = mk('pushup', [{ reps: 15 }]);
  const types: Record<string, string> = { bench: 'weight_reps', row: 'weight_reps', squat: 'weight_reps', plank: 'duration', pushup: 'reps_only' };
  const found = fixedCountExercises([fixed, pyramid, ranged, plank, pushup], (x) => ({ type: types[x] as 'weight_reps' }));
  ok(found.map((w) => w.exerciseId).join() === 'bench,row', `fixed-count exercises: ${found.map((w) => w.exerciseId).join()}`);
  const conv = withRanges(fixed);
  ok(conv.sets[0].repsMax == null && conv.sets[0].reps === 12, 'warm-up left alone');
  ok(conv.sets.slice(1).every((s) => s.reps === 8 && s.repsMax === 10), 'working sets 8 → 8–10');
  ok(JSON.stringify(rangeChange(fixed)) === JSON.stringify({ from: '3 × 8', to: '3 × 8–10' }), `summary: ${JSON.stringify(rangeChange(fixed))}`);
  ok(rangeChange(pyramid).to === '8–12, 8–10, 6–8', `pyramid (compound): ${rangeChange(pyramid).to}`);
  ok(rangeChange(pyramid, 'isolation').to === '10–12, 8–12, 6–8', `pyramid (isolation): ${rangeChange(pyramid, 'isolation').to}`);
  ok(withRanges(ranged).sets[0].repsMax === 10, 'existing range kept');
}
