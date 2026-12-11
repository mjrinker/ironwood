// Run: npm run test:db
// Routine packs (src/lib/pack.ts): reading forgiving input, exercise matching, import plans, export.
import { BUILTIN_EXERCISES } from '../../src/data/exercises.ts';
import { COMMON_NAMES, exerciseMatcher, exportPack, packSummary, PackError, planImport, readPack } from '../../src/lib/pack.ts';
import type { Exercise, Routine } from '../../src/types.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
const lib = BUILTIN_EXERCISES;
const m = exerciseMatcher(lib);
const name = (n: string) => m.match(n)?.name;

// ---- matching
ok(name('Bench Press (Barbell)') === 'Bench Press (Barbell)', 'exact name');
ok(name('barbell bench press') === 'Bench Press (Barbell)', 'same words, any order');
ok(name('DB Bench Press') === 'Bench Press (Dumbbell)', 'DB = dumbbell');
ok(name('Lat Pulldowns') === 'Lat Pulldown (Cable)', 'no equipment given: the library’s first');
ok(m.match('Lat Pulldown', undefined, { name: 'Lat Pulldown', equipment: 'machine' })?.name === 'Lat Pulldown (Machine)', 'equipment hint picks the variant');
ok(name('Pull-ups') === 'Pull Up', 'Pull-ups = Pull Up');
ok(m.match('anything', 'bench-press-dumbbell')?.name === 'Bench Press (Dumbbell)', 'id wins');
ok(name('Zercher Carry With Yoke') === undefined, 'unknown stays unknown');
ok(name('Back Squat') === 'Squat (Barbell)' && name('Seated Cable Row') === 'Seated Cable Row - V Grip (Cable)' && name('RDL') === 'Romanian Deadlift (Barbell)' && name('Tricep Pushdown') === 'Triceps Pushdown' && name('Skull Crushers') === 'Skullcrusher (Barbell)', 'everyday names');
const common = COMMON_NAMES;
ok(Object.values(common).every((id) => lib.some((e) => e.id === id)), 'every everyday name points at a library exercise');
const mine: Exercise = { id: 'c1', name: 'Bench Press (Barbell)', type: 'weight_reps', equipment: 'barbell', primary: 'chest', secondary: [], custom: true };
ok(exerciseMatcher([...lib, mine]).match('Bench Press (Barbell)')?.id === 'c1', 'your exercise wins on an exact name');

// ---- reading
const ai = '```json\n' + JSON.stringify({
  format: 'ironwood-pack', version: 1, title: 'AI Upper/Lower', goal: 'Hypertrophy', level: 'beginner', daysPerWeek: 4,
  routines: [
    { title: 'Upper A', exercises: [
      { exercise: 'Barbell Bench Press', sets: 3, reps: '6-8', restSeconds: 150, warmupSets: 2 },
      { exercise: 'Seated Cable Row', sets: [{ reps: '8-12' }, { reps: '8-12' }, { type: 'dropset', reps: 12 }] },
      { exercise: 'Lateral Raise (Dumbbell)', sets: 3, reps: 15, superset: 'A' },
      { exercise: 'Face Pull', sets: 3, reps: '15–20', superset: 'a' },
      { exercise: 'Zercher Hold Press', sets: 3, reps: 10 },
    ] },
    { title: 'Lower A', exercises: ['Back Squat', { name: 'Plank', sets: [{ durationSeconds: 60 }, { seconds: 45 }] }] },
    { title: 'Empty', exercises: [] },
  ],
  customExercises: [{ name: 'Zercher Hold Press', equipment: 'barbell', primaryMuscle: 'shoulders', secondaryMuscles: ['triceps', 'bogus'] }],
}) + '\n```\nHere is your plan!';
const { pack, warnings } = readPack(ai);
ok(pack.routines.length === 2 && warnings.some((w) => w.includes('Empty')), 'reads JSON in a code block; skips an empty routine');
ok(pack.goal === 'hypertrophy' && pack.level === 'beginner' && pack.daysPerWeek === 4, 'metadata, case-insensitive');
const bench = pack.routines[0].exercises[0];
ok(bench.sets.length === 5 && bench.sets[0].type === 'warmup' && bench.sets[2].reps === 6 && bench.sets[2].repsMax === 8, 'shorthand: 2 warm-ups + 3 × 6–8');
ok(pack.routines[0].exercises[1].sets[2].type === 'drop', 'dropset → drop');
ok(pack.routines[0].exercises[3].sets[0].repsMax === 20, 'en dash range');
ok(pack.routines[1].exercises[0].sets.length === 3, 'a bare name gets 3 sets');
ok(pack.customExercises?.[0].secondaryMuscles?.join() === 'triceps', 'unknown muscles dropped');
let threw = '';
try { readPack('{"title": "x"}'); } catch (e) { threw = e instanceof PackError ? e.message : 'other'; }
ok(threw.includes('routines'), 'no routines: a clear error');
try { readPack('hello there'); } catch (e) { threw = (e as Error).message; }
ok(threw.includes('JSON'), 'not JSON: a clear error');
ok(readPack({ title: 'Solo', exercises: [{ exercise: 'Squat (Barbell)', sets: 5, reps: 5 }] }).pack.routines[0].title === 'Solo', 'a single routine on its own reads');

// ---- import plan
let n = 0;
const plan = planImport(pack, lib, { defaultRest: 120, id: () => 'id' + n++ });
const up = plan.routines[0].exercises;
ok(up.length === 5 && up[0].restSec === 150 && up[1].restSec === 120, 'rest: given, else the default');
ok(up[2].supersetId === 0 && up[3].supersetId === 0 && up[0].supersetId === null, 'superset letters (any case) group');
ok(plan.newExercises.length === 1 && plan.newExercises[0].name === 'Zercher Hold Press' && plan.newExercises[0].equipment === 'barbell' && plan.newExercises[0].primary === 'shoulders', 'unknown exercise created from its definition');
ok(plan.renamed.some((r) => r.from === 'Barbell Bench Press' && r.to === 'Bench Press (Barbell)'), 'renames reported');
const plank = plan.routines[1].exercises[1];
ok(lib.find((e) => e.id === plank.exerciseId)?.name === 'Plank' && plank.sets[0].duration === 60, 'timed sets');
ok(up[1].sets.every((s) => !s.done), 'routine sets are not done');
// The same unknown name twice makes one exercise.
const twice = planImport(readPack({ routines: [{ title: 'X', exercises: ['Mystery Lift', 'mystery lift'] }] }).pack, lib);
ok(twice.newExercises.length === 1 && twice.routines[0].exercises[0].exerciseId === twice.routines[0].exercises[1].exerciseId, 'one custom exercise per name');
const lone = planImport(readPack({ routines: [{ title: 'X', exercises: [{ exercise: 'Squat (Barbell)', superset: 'A' }] }] }).pack, lib);
ok(lone.routines[0].exercises[0].supersetId === null, 'a superset of one is not one');

// ---- program weeks
const prog = readPack({ title: 'P', weeks: 4, routines: [{ title: 'D1', exercises: ['Squat (Barbell)'], variants: [{ fromWeek: 3, toWeek: 4, exercises: [{ exercise: 'Squat (Barbell)', sets: 5, reps: 3 }] }, { fromWeek: 9, toWeek: 2, exercises: ['x'] }] }] }).pack;
ok(prog.weeks === 4 && prog.routines[0].variants?.length === 1, 'program variants; bad ones dropped');

// ---- export → import round trip
const custom: Exercise = { id: 'cx', name: 'Banded Hip Thrust', type: 'weight_reps', equipment: 'band', primary: 'glutes', secondary: ['hamstrings'], custom: true };
const exMap = new Map([...lib, custom].map((e) => [e.id, e]));
const r: Routine = {
  id: 'r', name: 'Legs', notes: 'go hard', folderId: null, order: 0, createdAt: 0, updatedAt: 0,
  exercises: [
    { id: 'a', exerciseId: 'squat-barbell', notes: '', restSec: 180, supersetId: null, sets: [
      { id: 's1', type: 'warmup', reps: 5, weight: 60, done: false },
      { id: 's2', type: 'normal', reps: 6, repsMax: 8, weight: 120, done: false, rest: 200 },
      { id: 's3', type: 'normal', reps: 6, repsMax: 8, done: false, load: { mode: 'percent', value: -10 }, myo: { kind: 'mini', count: 3, reps: 4 } }] },
    { id: 'b', exerciseId: 'cx', notes: 'slow', restSec: 60, supersetId: 7, sets: [{ id: 's4', type: 'normal', reps: 12, done: false }] },
    { id: 'c', exerciseId: 'plank', notes: '', restSec: 60, supersetId: 7, sets: [{ id: 's5', type: 'normal', duration: 45, done: false }] },
  ],
};
ok(lib.some((e) => e.id === 'squat-barbell') && lib.some((e) => e.id === 'plank'), 'test exercises exist');
const out = exportPack([r], exMap, { title: 'Legs Day', goal: 'strength' });
ok(out.routines[0].exercises[0].sets.every((s) => s.weightKg == null), 'sharing leaves your weights out');
ok(out.customExercises?.length === 1 && out.customExercises[0].name === 'Banded Hip Thrust' && out.equipment?.includes('band'), 'custom exercises and equipment travel with it');
ok(out.routines[0].exercises[1].superset === 'A' && out.routines[0].exercises[2].superset === 'A', 'supersets become letters');
const keep = exportPack([r], exMap, { title: 'Mine', keepWeights: true });
ok(keep.routines[0].exercises[0].sets[1].weightKg === 120, 'backup keeps weights');
// Someone else imports it: they don't have the custom exercise yet.
const back = planImport(readPack(JSON.parse(JSON.stringify(out))).pack, lib);
const bx = back.routines[0].exercises;
ok(back.newExercises.length === 1 && back.newExercises[0].equipment === 'band' && back.newExercises[0].secondary.join() === 'hamstrings', 'their copy gets the custom exercise');
ok(bx[0].sets[2].load?.mode === 'percent' && bx[0].sets[2].myo?.count === 3 && bx[0].sets[1].rest === 200 && bx[0].sets[1].repsMax === 8, 'rules, myo, rest and ranges survive');
ok(bx[1].supersetId === bx[2].supersetId && bx[1].supersetId != null && bx[1].notes === 'slow', 'superset and notes survive');
// You import your own: your custom exercise is reused.
ok(planImport(readPack(out).pack, [...lib, custom]).newExercises.length === 0, 'your own custom exercise is reused');
ok(packSummary(out) === '1 day/week · 1 routine · Strength', 'summary ' + packSummary(out));

// ---- the AI prompt's own example reads cleanly (comments and all)
{
  const { PACK_FORMAT_GUIDE, aiPrompt } = await import('../../src/lib/aiPrompt.ts');
  const example = PACK_FORMAT_GUIDE.slice(PACK_FORMAT_GUIDE.indexOf('{'), PACK_FORMAT_GUIDE.indexOf('\n}\n') + 2);
  const { pack: ex, warnings: w } = readPack(example);
  ok(!w.length && ex.title === 'Upper / Lower 4x' && ex.goal === 'hypertrophy' && ex.daysPerWeek === 4, 'prompt example reads with // comments: ' + w.join('; '));
  const day = ex.routines[0].exercises;
  ok(day.length === 5 && day[0].sets[0].type === 'warmup' && day[0].sets[1].repsMax === 8 && day[1].superset === 'A' && day[4].sets[0].durationSeconds === 45, 'prompt example: sets, ranges, supersets, timed sets');
  ok(ex.customExercises?.[0]?.primaryMuscle === 'shoulders', 'prompt example: custom exercise');
  const plan = planImport(ex, lib);
  ok(plan.newExercises.map((e) => e.name).join() === 'Zercher Hold Press' && plan.renamed.length === 0, 'prompt example: library names match exactly, the custom one is added');
  ok(readPack('Sure! Here it is:\n```json\n{"title": "T", "routines": [{"title": "A", "exercises": ["Push Up",],},],}\n```').pack.routines[0].exercises[0].exercise === 'Push Up', 'trailing commas in an AI answer');
  ok(readPack('{"title": "A // not a comment", "routines": [{"title": "x", "exercises": ["Push Up"]}]} // done').pack.title === 'A // not a comment', '// inside strings is kept');
  const p = aiPrompt({ request: 'PPL for 6 days', exerciseNames: ['Push Up', 'Pull Up'] });
  ok(p.includes('What I want:\nPPL for 6 days') && p.includes('Push Up; Pull Up') && p.includes('"format": "ironwood-pack"'), 'prompt includes the request, the names and the format');
}
