// Round-trips app-shaped data through the real SQL functions and back through
// the app's mapping, to catch any drift between client payloads and the schema.
// Run: npm run test:db
// @ts-expect-error -- plain JS module shared by the database tests
import { createDb } from './setup.mjs';
import { gymIn, gymOut } from '../../src/lib/mapping.ts';
import { newGymConfig } from '../../src/lib/gym.ts';
import { measurementIn, measurementOut, routineIn, routineOut, workoutIn, workoutOut } from '../../src/lib/mapping.ts';
import type { Measurement, Routine, Workout } from '../../src/types.ts';

const db = await createDb({ quiet: true });
const U = '11111111-1111-1111-1111-111111111111';
await db.exec(`insert into auth.users values ('${U}', 'a@x'); set role authenticated; select set_config('request.jwt.claim.sub', '${U}', false);`);

const id = () => crypto.randomUUID();
const ok = (c: boolean, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
// Key order doesn't matter; undefined fields are dropped either way.
const canon = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canon) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])])) : v;
const same = (a: unknown, b: unknown, m: string) => {
  const x = JSON.stringify(canon(a)), y = JSON.stringify(canon(b));
  ok(x === y, m);
  if (x !== y) console.log('  sent:', x, '\n  back:', y);
};

const routine: Routine = {
  id: id(), name: 'Push', notes: 'n', folderId: null, order: 2, createdAt: 0, updatedAt: 0,
  exercises: [{ id: id(), exerciseId: 'bench-press-barbell', notes: '', restSec: 90, supersetId: 0,
    sets: [{ id: id(), type: 'warmup', weight: 40, reps: 10, done: false }, { id: id(), type: 'normal', weight: 82.5, reps: 5, done: false }] }],
};
const workout: Workout = {
  id: id(), name: 'Push', notes: 'felt good', start: Date.parse('2026-12-01T10:00:00.000Z'), end: Date.parse('2026-12-01T11:02:00.000Z'),
  routineId: routine.id, healthSyncedAt: undefined, exerciseIds: ['bench-press-barbell', 'running'],
  exercises: [
    { id: id(), exerciseId: 'bench-press-barbell', notes: 'pause reps', restSec: 120, supersetId: null,
      sets: [{ id: id(), type: 'normal', weight: 100, reps: 5, rpe: 8.5, done: true }, { id: id(), type: 'failure', weight: 90, reps: 9, done: true }] },
    { id: id(), exerciseId: 'running', notes: '', restSec: 0, supersetId: null, sets: [{ id: id(), type: 'normal', distance: 5.25, duration: 1530, done: true }] },
  ],
};
const measurement: Measurement = { id: id(), date: Date.parse('2026-12-01T07:00:00.000Z'), values: { weight: 81.4, bodyFat: 14.5, leanMass: 69.6, waist: 82, leftBicep: 38.5 } };

await db.query('select sync_push($1)', [{ routines: [routineOut(routine)], workouts: [workoutOut(workout)], measurements: [measurementOut(measurement)] }]);

// Same shape PostgREST returns for select('*, workout_exercises(*, workout_sets(*))')
const nested = async (parent: string, child: string, grand: string, fk: string, gfk: string, pid: string) =>
  (await db.query<{ j: Record<string, unknown> }>(`
    select to_jsonb(p) || jsonb_build_object('${child}', coalesce((
      select jsonb_agg(to_jsonb(c) || jsonb_build_object('${grand}', coalesce((select jsonb_agg(to_jsonb(g)) from ${grand} g where g.${gfk} = c.id), '[]')))
      from ${child} c where c.${fk} = p.id), '[]')) j
    from ${parent} p where p.id = $1`, [pid])).rows[0].j;

const wBack = workoutIn(await nested('workouts', 'workout_exercises', 'workout_sets', 'workout_id', 'workout_exercise_id', workout.id));
same({ ...wBack, healthSyncedAt: undefined }, workout, 'workout survives the round trip');
const rBack = routineIn(await nested('routines', 'routine_exercises', 'routine_sets', 'routine_id', 'routine_exercise_id', routine.id));
same({ ...rBack, createdAt: 0, updatedAt: 0 }, routine, 'routine survives the round trip');
const mBack = measurementIn((await db.query<{ j: Record<string, unknown> }>('select to_jsonb(m) j from measurements m where id = $1', [measurement.id])).rows[0].j);
same(mBack, measurement, 'measurement survives the round trip');

// ---- programs and per-set rest
{
  const { folderIn, folderOut } = await import('../../src/lib/mapping.ts');
  const folder = { id: id(), name: 'Modern Physique', order: 0, collapsed: false, weeks: 8, currentWeek: 3, archivedAt: Date.parse('2026-12-01T10:00:00.123Z') };
  const ex = (exerciseId: string, rest?: number) => ({ id: id(), exerciseId, notes: '', restSec: 60, supersetId: null,
    sets: [{ id: id(), type: 'warmup' as const, reps: 12, done: false, ...(rest != null ? { rest } : {}) }, { id: id(), type: 'normal' as const, weight: 30, reps: 10, done: false }] });
  const prog: Routine = {
    id: id(), name: 'Arms', notes: '', folderId: folder.id, order: 0, createdAt: 0, updatedAt: 0,
    exercises: [ex('bicep-curl-barbell', 120), ex('triceps-pushdown')],
    variants: [{ from: 3, to: 3, exercises: [ex('hammer-curl-dumbbell')] }, { from: 5, to: 8, exercises: [ex('bicep-curl-dumbbell', 0), ex('triceps-pushdown')] }],
  };
  const pw: Workout = { ...workout, id: id(), routineId: prog.id, programWeek: 3,
    exercises: [{ ...workout.exercises[0], id: id(), sets: [{ id: id(), type: 'normal', weight: 100, reps: 5, rest: 240, done: true }] }], exerciseIds: ['bench-press-barbell'] };
  await db.query('select sync_push($1)', [{ folders: [folderOut(folder)], routines: [routineOut(prog)], workouts: [workoutOut(pw)] }]);
  const fBack = folderIn((await db.query<{ j: Record<string, unknown> }>('select to_jsonb(f) j from folders f where id = $1', [folder.id])).rows[0].j);
  same(fBack, folder, 'program folder (weeks, current week, archived) survives the round trip');
  const pBack = routineIn(await nested('routines', 'routine_exercises', 'routine_sets', 'routine_id', 'routine_exercise_id', prog.id));
  same({ ...pBack, createdAt: 0, updatedAt: 0 }, prog, 'routine week variants and set rests survive the round trip');
  const pwBack = workoutIn(await nested('workouts', 'workout_exercises', 'workout_sets', 'workout_id', 'workout_exercise_id', pw.id));
  same({ ...pwBack, healthSyncedAt: undefined }, pw, 'workout program week and set rest survive the round trip');

  // The public API saves a routine without variants: they stay.
  await db.exec('reset role');
  await db.query(`select private.save_routine_as($1, $2)`, [U, { id: prog.id, name: 'Arms (API)', folder_id: folder.id, exercises: routineOut(prog).exercises }]);
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${U}', false);`);
  const apiBack = routineIn(await nested('routines', 'routine_exercises', 'routine_sets', 'routine_id', 'routine_exercise_id', prog.id));
  ok(apiBack.name === 'Arms (API)' && apiBack.variants?.length === 2 && apiBack.exercises.length === 2, 'a save without variants keeps them');
  // And the app's save with fewer variants drops the rest.
  await db.query('select sync_push($1)', [{ routines: [routineOut({ ...prog, variants: [prog.variants![0]] })] }]);
  const fewer = routineIn(await nested('routines', 'routine_exercises', 'routine_sets', 'routine_id', 'routine_exercise_id', prog.id));
  ok(fewer.variants?.length === 1 && fewer.variants[0].from === 3, 'the app removes variants it no longer has');
}

// ---- set weight rules and myo-reps
{
  const r2: Routine = {
    id: id(), name: 'Rules', notes: '', folderId: null, order: 0, createdAt: 0, updatedAt: 0,
    exercises: [{ id: id(), exerciseId: 'bicep-curl-dumbbell', notes: '', restSec: 60, supersetId: null, sets: [
      { id: id(), type: 'normal', weight: 13.608, reps: 10, done: false, myo: { kind: 'mini', count: 3, reps: 4 } },
      { id: id(), type: 'normal', reps: 10, done: false, load: { mode: 'percent', value: 50 }, myo: { kind: 'extra', count: 2 } },
      { id: id(), type: 'normal', reps: 10, done: false, load: { mode: 'delta', value: -2.268 } },
      { id: id(), type: 'normal', reps: 10, done: false, load: { mode: 'same' } },
      { id: id(), type: 'normal', reps: 10, done: false, load: { mode: 'rir', value: 2 }, myo: { kind: 'mini', count: 1 } },
    ] }],
    variants: [{ from: 2, to: 2, exercises: [{ id: id(), exerciseId: 'bicep-curl-dumbbell', notes: '', restSec: 60, supersetId: null, sets: [
      { id: id(), type: 'normal', reps: 8, done: false, load: { mode: 'rpe', value: 8.5 } }] }] }],
  };
  const w2: Workout = { ...workout, id: id(), routineId: r2.id, exerciseIds: ['bicep-curl-dumbbell'],
    exercises: [{ id: id(), exerciseId: 'bicep-curl-dumbbell', notes: '', restSec: 60, supersetId: null, sets: [
      { id: id(), type: 'normal', weight: 13.608, reps: 10, myoReps: [4, 3, 2], done: true },
      { id: id(), type: 'normal', weight: 20.412, reps: 8, done: true }] }] };
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${U}', false);`);
  await db.query('select sync_push($1)', [{ routines: [routineOut(r2)], workouts: [workoutOut(w2)] }]);
  const back = routineIn(await nested('routines', 'routine_exercises', 'routine_sets', 'routine_id', 'routine_exercise_id', r2.id));
  same({ ...back, createdAt: 0, updatedAt: 0 }, r2, 'routine weight rules and myo targets survive the round trip');
  const wb = workoutIn(await nested('workouts', 'workout_exercises', 'workout_sets', 'workout_id', 'workout_exercise_id', w2.id));
  same({ ...wb, healthSyncedAt: undefined }, w2, 'logged myo-reps survive the round trip');
  let bad = false;
  try {
    await db.query('select sync_push($1)', [{ routines: [routineOut({ ...r2, id: id(), exercises: [{ ...r2.exercises[0], id: id(), sets: [{ id: id(), type: 'normal', done: false, load: { mode: 'rpe', value: 12 } }] }] })] }]);
  } catch { bad = true; }
  ok(bad, 'the database rejects RPE 12');
}

// ---- progressive overload: rep ranges and the progression switch
{
  const { folderIn, folderOut } = await import('../../src/lib/mapping.ts');
  const f = { id: id(), name: 'Block', order: 1, collapsed: false, weeks: 4, currentWeek: 1, progression: true };
  const r3: Routine = {
    id: id(), name: 'Ranges', notes: '', folderId: f.id, order: 0, createdAt: 0, updatedAt: 0, progression: true,
    exercises: [{ id: id(), exerciseId: 'bench-press-barbell', notes: '', restSec: 120, supersetId: null, sets: [
      { id: id(), type: 'warmup', weight: 40, reps: 10, done: false },
      { id: id(), type: 'normal', weight: 80, reps: 8, repsMax: 12, done: false },
      { id: id(), type: 'normal', weight: 80, reps: 8, repsMax: 12, done: false }] }],
  };
  await db.query('select sync_push($1)', [{ folders: [folderOut(f)], routines: [routineOut(r3)] }]);
  const fb = folderIn((await db.query<{ j: Record<string, unknown> }>('select to_jsonb(f) j from folders f where id = $1', [f.id])).rows[0].j);
  same(fb, f, 'program progression survives the round trip');
  const back = routineIn(await nested('routines', 'routine_exercises', 'routine_sets', 'routine_id', 'routine_exercise_id', r3.id));
  same({ ...back, createdAt: 0, updatedAt: 0 }, r3, 'rep ranges and routine progression survive the round trip');
  // The public API's save leaves progression alone.
  await db.exec('reset role');
  await db.query('select private.save_routine_as($1, $2)', [U, { id: r3.id, name: 'Ranges (API)', folder_id: f.id, exercises: routineOut(r3).exercises }]);
  const kept = (await db.query<{ progression: boolean }>('select progression from routines where id = $1', [r3.id])).rows[0];
  ok(kept.progression === true, 'a save without progression keeps it');
  // A routine's own program week: round trip, and an API save that doesn't mention it keeps it.
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${U}', false);`);
  const wk = { ...r3, currentWeek: 3, updatedAt: 0 };
  await db.query('select sync_push($1)', [{ routines: [routineOut(wk)] }]);
  const wkBack = routineIn(await nested('routines', 'routine_exercises', 'routine_sets', 'routine_id', 'routine_exercise_id', r3.id));
  ok(wkBack.currentWeek === 3, "a routine's own program week survives the round trip");
  await db.exec('reset role');
  await db.query('select private.save_routine_as($1, $2)', [U, { id: r3.id, name: 'Ranges (API)', folder_id: f.id, exercises: routineOut(r3).exercises }]);
  const keptWeek = (await db.query<{ current_week: number }>('select current_week from routines where id = $1', [r3.id])).rows[0];
  ok(keptWeek.current_week === 3, 'a save without current_week keeps it');
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${U}', false);`);
  const back12 = { ...r3, id: id(), exercises: [{ ...r3.exercises[0], id: id(), sets: [{ id: id(), type: 'normal' as const, reps: 12, repsMax: 8, done: false }, { id: id(), type: 'normal' as const, reps: 10, repsMax: 10, done: false }] }] };
  await db.query('select sync_push($1)', [{ routines: [routineOut(back12)] }]);
  const fixed = routineIn(await nested('routines', 'routine_exercises', 'routine_sets', 'routine_id', 'routine_exercise_id', back12.id)).exercises[0].sets;
  ok(fixed[0].reps === 8 && fixed[0].repsMax === 12 && fixed[1].reps === 10 && fixed[1].repsMax === undefined, 'a range typed backwards is stored the right way round; 10–10 is just 10');
  let bad = false;
  const raw = routineOut(back12);
  raw.exercises[0].sets[0] = { ...raw.exercises[0].sets[0], reps: 12, reps_max: 8 };
  try {
    await db.query('select sync_push($1)', [{ routines: [{ ...raw, id: id(), exercises: [{ ...raw.exercises[0], id: id(), sets: [{ ...raw.exercises[0].sets[0], id: id() }] }] }] }]);
  } catch { bad = true; }
  ok(bad, 'the database rejects a range whose top is below its bottom');
}

// ---- gyms
{
  const g = { id: id(), name: 'Main gym', order: 1, config: { ...newGymConfig('lbs'), steps: { dumbbell: { min: 5, max: 150, tiers: [{ upTo: 30, step: 2.5 }, { step: 5 }] } },
    plates: [{ size: 45, pairs: 6 }, { size: 2.5 }], machines: [{ id: id(), name: 'Leg press #2', kind: 'plates' as const, base: 118, sides: 2 as const }], machineFor: { 'leg-press': 'x' } } };
  await db.query('select sync_push($1)', [{ gyms: [gymOut(g)] }]);
  const row = (await db.query<{ j: Record<string, unknown> }>('select to_jsonb(g) j from gyms g where id = $1', [g.id])).rows[0].j;
  same(gymIn(row), g, 'a gym survives the round trip');
  await db.query('select sync_push($1)', [{ gyms: [gymOut({ ...g, name: 'Home' }, Date.now())] }]);
  const del = (await db.query<{ name: string; deleted_at: string | null }>('select name, deleted_at from gyms where id = $1', [g.id])).rows[0];
  ok(del.name === 'Home' && del.deleted_at != null, 'gym renames and deletes sync');
  const V = '22222222-2222-2222-2222-222222222222';
  await db.exec(`reset role; insert into auth.users values ('${V}', 'b@x'); set role authenticated; select set_config('request.jwt.claim.sub', '${V}', false);`);
  const seen = (await db.query<{ n: number }>('select count(*)::int n from gyms')).rows[0].n;
  ok(seen === 0, "another user can't see your gyms");
  let stolen = false;
  try { await db.query('select sync_push($1)', [{ gyms: [gymOut({ ...g, name: 'Mine now' })] }]); } catch { stolen = true; }
  await db.exec(`reset role; set role authenticated; select set_config('request.jwt.claim.sub', '${U}', false);`);
  const still = (await db.query<{ name: string }>('select name from gyms where id = $1', [g.id])).rows[0].name;
  ok(stolen && still === 'Home', "another user can't overwrite your gym");
}
