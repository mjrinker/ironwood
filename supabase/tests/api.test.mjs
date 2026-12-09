// End-to-end test of the public API: the real request handler (api/_lib/handler.js)
// running against every migration in an in-memory Postgres, with RPCs made as service_role,
// the way the Vercel function calls Supabase with the secret key.
// Run: npm run test:db
import { createDb } from './setup.mjs';
import { createHandler, RATE_LIMIT_PER_MINUTE } from '../../api/_lib/handler.js';

const db = await createDb({ quiet: true });
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
await db.exec(`insert into auth.users values ('${A}','a@x'),('${B}','b@x');`);
await db.exec(`update profiles set display_name = 'Alex' where id = '${A}'`);
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };

// The same thing PostgREST does for supabase.rpc(fn, args): a call with named arguments, as service_role.
const rpc = async (fn, args) => {
  const names = Object.keys(args);
  const sql = `select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`;
  await db.exec('set role service_role');
  try {
    return (await db.query(sql, names.map((n) => args[n]))).rows[0].r;
  } finally {
    await db.exec('reset role');
  }
};
const handle = createHandler({ rpc, log: () => {} });

const mint = async (uid) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return (await db.query(`select create_api_key('test') k`)).rows[0].k; } finally { await db.exec('reset role'); }
};
const keyA = await mint(A), keyB = await mint(B);

const call = async (method, path, { key = keyA, body, headers = {} } = {}) => {
  const res = await handle(new Request('https://ironwood.test/api/v1' + path, {
    method,
    headers: { ...(key ? { 'api-key': key } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
    body: body == null ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  }));
  const text = await res.text();
  return { status: res.status, body: text ? (res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) : null, headers: res.headers };
};

// ---- public bits
let r = await call('GET', '/openapi.json', { key: null });
ok(r.status === 200 && r.body.openapi === '3.1.0', 'openapi.json is public');
r = await call('GET', '/docs', { key: null });
ok(r.status === 200 && String(r.body).includes('redoc'), 'docs page is public');

// ---- auth
r = await call('GET', '/workouts', { key: null }); ok(r.status === 401, 'no key -> 401');
r = await call('GET', '/workouts', { key: 'iw_' + '0'.repeat(48) }); ok(r.status === 401, 'unknown key -> 401');
r = await call('GET', '/user/info', { key: null, headers: { authorization: 'Bearer ' + keyA } });
ok(r.status === 200 && r.body.data.name === 'Alex' && r.body.data.id === A, 'Authorization: Bearer works too, /user/info');
ok(r.headers.get('x-ratelimit-limit') === String(RATE_LIMIT_PER_MINUTE), 'rate limit headers present');
r = await call('OPTIONS', '/workouts', { key: null });
ok(r.status === 204, 'CORS preflight');

// ---- exercise templates
r = await call('GET', '/exercise_templates?pageSize=100');
ok(r.status === 200 && r.body.exercise_templates.length === 100 && r.body.page_count > 1, 'lists library exercises with paging');
r = await call('GET', '/exercise_templates/bench-press-barbell');
ok(r.status === 200 && r.body.title === 'Bench Press (Barbell)' && r.body.is_custom === false, 'gets a built-in exercise');
r = await call('POST', '/exercise_templates', { body: { exercise: { title: 'Zercher Carry', exercise_type: 'short_distance_weight', equipment_category: 'barbell', muscle_group: 'full_body', other_muscles: ['traps'] } } });
ok(r.status === 201 && r.body.exercise_template.type === 'short_distance_weight' && r.body.exercise_template.is_custom, 'creates a custom exercise');
const customEx = r.body.id;
r = await call('GET', '/exercise_templates/' + customEx, { key: keyB }); ok(r.status === 404, "B can't see A's custom exercise");
r = await call('PUT', '/exercise_templates/bench-press-barbell', { body: { exercise: { title: 'Mine now' } } }); ok(r.status === 403, "built-in exercises can't be changed");
r = await call('PUT', '/exercise_templates/' + customEx, { key: keyB, body: { exercise: { title: 'Hijack' } } }); ok(r.status === 404, "B can't change A's exercise");
r = await call('POST', '/exercise_templates', { body: { exercise: { title: 'x', exercise_type: 'nope' } } }); ok(r.status === 400, 'bad exercise type -> 400');

// ---- folders + routines
r = await call('POST', '/routine_folders', { body: { routine_folder: { title: 'PPL' } } });
ok(r.status === 201 && r.body.routine_folder.title === 'PPL', 'creates a folder');
const folder = r.body.routine_folder.id;
r = await call('POST', '/routines', { body: { routine: { title: 'Push A', folder_id: folder, exercises: [
  { exercise_template_id: 'bench-press-barbell', rest_seconds: 180, notes: 'pause', sets: [{ type: 'warmup', weight_kg: 60, reps: 10 }, { type: 'normal', weight_kg: 100, rep_range: { start: 5, end: 8 } }] },
] } } });
ok(r.status === 201 && r.body.routine.folder_id === folder && r.body.routine.exercises[0].sets[1].reps === 5 && r.body.routine.exercises[0].rest_seconds === 180, 'creates a routine (rep_range.start -> reps)');
const routine = r.body.routine.id;
r = await call('GET', '/routines'); ok(r.body.routines.length === 1 && r.body.routines[0].exercises[0].title === 'Bench Press (Barbell)', 'lists routines with exercise titles');
r = await call('POST', '/routines', { key: keyB, body: { routine: { title: 'Sneaky', folder_id: folder } } });
ok(r.status === 201 && r.body.routine.folder_id === null, "B can't file a routine in A's folder");
r = await call('GET', '/routine_folders', { key: keyB }); ok(r.body.routine_folders.length === 0, "B doesn't see A's folders");

// ---- workouts
const workout = { workout: { title: 'Push Day', description: 'felt good', start_time: '2026-12-01T17:00:00Z', end_time: '2026-12-01T18:05:00Z', routine_id: routine, exercises: [
  { exercise_template_id: 'bench-press-barbell', sets: [{ type: 'warmup', weight_kg: 60, reps: 10 }, { type: 'normal', weight_kg: 100, reps: 5, rpe: 8.5 }, { type: 'dropset', weight_kg: 80, reps: 8 }] },
  { exercise_template_id: customEx, superset_id: 0, sets: [{ weight_kg: 80, distance_meters: 40 }] },
] } };
r = await call('POST', '/workouts', { body: workout });
ok(r.status === 201, 'creates a workout: ' + JSON.stringify(r.body).slice(0, 120));
const w = r.body.workout;
ok(w.title === 'Push Day' && w.routine_id === routine && w.exercises.length === 2, 'workout fields round trip');
ok(w.exercises[0].sets[1].rpe === 8.5 && w.exercises[0].sets[2].type === 'dropset', 'set type and rpe round trip');
ok(w.exercises[1].sets[0].distance_meters === 40 && w.exercises[1].title === 'Zercher Carry', 'distance in meters, custom exercise title');
r = await call('GET', '/workouts/' + w.id); ok(r.status === 200 && r.body.id === w.id, 'gets a workout');
r = await call('GET', '/workouts/' + w.id, { key: keyB }); ok(r.status === 404, "B can't read A's workout");
r = await call('PUT', '/workouts/' + w.id, { key: keyB, body: workout }); ok(r.status === 404, "B can't overwrite A's workout");
r = await call('DELETE', '/workouts/' + w.id, { key: keyB }); ok(r.status === 404, "B can't delete A's workout");
r = await call('POST', '/workouts', { key: keyB, body: workout }); ok(r.status === 400 && /unknown exercise/.test(r.body.error), "B can't log against A's custom exercise");
r = await call('GET', '/workouts/count'); ok(r.body.workout_count === 1, 'count');
const before = new Date(Date.now() - 1000).toISOString();
r = await call('PUT', '/workouts/' + w.id, { body: { workout: { ...workout.workout, title: 'Push Day (edited)', exercises: [workout.workout.exercises[0]] } } });
ok(r.status === 200 && r.body.workout.title === 'Push Day (edited)' && r.body.workout.exercises.length === 1, 'PUT replaces the workout');
r = await call('GET', '/workouts?page=1&pageSize=10'); ok(r.body.page === 1 && r.body.page_count === 1 && r.body.workouts.length === 1, 'lists workouts');
r = await call('POST', '/workouts', { body: { workout: { title: 'Bad', start_time: '2026-12-01T18:00:00Z', end_time: '2026-12-01T17:00:00Z' } } }); ok(r.status === 400, 'end before start -> 400');
r = await call('POST', '/workouts', { body: { workout: { title: 'Bad', start_time: 'yesterday' } } }); ok(r.status === 400, 'bad date -> 400');
r = await call('POST', '/workouts', { body: '{nope' }); ok(r.status === 400, 'invalid JSON -> 400');
r = await call('POST', '/workouts', { body: { workout: { start_time: '2026-12-01T18:00:00Z', exercises: [{ exercise_template_id: 'bench-press-barbell', sets: [{ rpe: 14 }] }] } } }); ok(r.status === 400, 'rpe out of range -> 400');
r = await call('GET', '/workouts/not-a-uuid'); ok(r.status === 404, 'bad id -> 404');
r = await call('PATCH', '/workouts'); ok(r.status === 405, 'unsupported method -> 405');
r = await call('DELETE', '/workouts/' + w.id); ok(r.status === 204, 'deletes a workout');
r = await call('GET', '/workouts/' + w.id); ok(r.status === 404, 'deleted workout is gone');
r = await call('GET', '/workouts/events?since=' + encodeURIComponent(before));
ok(r.status === 200 && r.body.events.length === 1 && r.body.events[0].type === 'deleted' && r.body.events[0].id === w.id, 'events report the deletion');
const sync = (await db.query('select deleted_at is not null d from workouts where id = $1', [w.id])).rows[0];
ok(sync.d, 'delete is a soft delete, so the app syncs it away');

// ---- measurements
r = await call('POST', '/body_measurements', { body: { date: '2026-12-05', weight_kg: 82.4, fat_percent: 14.2, waist_cm: 81 } });
ok(r.status === 201 && r.body.body_measurement.date === '2026-12-05' && r.body.body_measurement.fat_percent === 14.2 && r.body.body_measurement.waist_cm === 81, 'creates a measurement');
const meas = r.body.body_measurement.id;
r = await call('GET', '/body_measurements', { key: keyB }); ok(r.body.body_measurements.length === 0, "B can't see A's measurements");
r = await call('POST', '/body_measurements', { body: { date: '2026-12-05' } }); ok(r.status === 400, 'measurement without values -> 400');
r = await call('PUT', '/body_measurements/' + meas, { body: { body_measurement: { date: '2026-12-05', weight_kg: 82.1 } } });
ok(r.status === 200 && r.body.body_measurement.weight_kg === 82.1 && r.body.body_measurement.fat_percent === null, 'PUT replaces a measurement');

// ---- the app's own sync sees API writes
const pulled = (await db.query(`select count(*)::int n from routines where user_id = $1`, [A])).rows[0].n;
ok(pulled === 1, 'API writes land in the same tables the app syncs from');

// ---- revoked keys and rate limit
await db.query(`update api_keys set revoked_at = now() where user_id = $1`, [B]);
r = await call('GET', '/user/info', { key: keyB }); ok(r.status === 401, 'revoked key -> 401');
await db.query(`update api_usage set hits = $1`, [RATE_LIMIT_PER_MINUTE]);
r = await call('GET', '/user/info'); ok(r.status === 429 && Number(r.headers.get('retry-after')) > 0, 'rate limited -> 429 with retry-after');

// ---- clients can't call the api_* functions directly
let err = null;
try {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${B}', false);`);
  await db.query(`select api_workouts($1, 0, 10)`, [A]);
} catch (e) { err = e.message; } finally { await db.exec('reset role'); }
ok(err?.includes('permission denied'), "signed-in users can't call api_* with someone else's id");
err = null;
try { await db.exec('set role anon'); await db.query(`select api_authenticate('x')`); } catch (e) { err = e.message; } finally { await db.exec('reset role'); }
ok(err?.includes('permission denied'), "anon can't call api_authenticate");

// ---- account deletion cascades
await db.query(`delete from auth.users where id = $1`, [A]);
const left = (await db.query(`select
  (select count(*) from workouts where user_id = $1) + (select count(*) from routines where user_id = $1) +
  (select count(*) from exercises where owner_id = $1) + (select count(*) from measurements where user_id = $1) +
  (select count(*) from api_keys where user_id = $1) + (select count(*) from profiles where id = $1) as n`, [A])).rows[0].n;
ok(Number(left) === 0, 'deleting the user removes all their data');
