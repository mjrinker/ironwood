// Round-trips app-shaped data through the real SQL functions and back through
// the app's mapping, to catch any drift between client payloads and the schema.
// Run: npm run test:db
// @ts-expect-error -- plain JS module shared by the database tests
import { createDb } from './setup.mjs';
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
const measurement: Measurement = { id: id(), date: Date.parse('2026-12-01T07:00:00.000Z'), values: { weight: 81.4, bodyFat: 14.5, waist: 82 } };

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
