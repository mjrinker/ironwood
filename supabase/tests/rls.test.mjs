// Applies every migration to an in-memory Postgres (PGlite) with stand-ins for
// Supabase auth, then checks the row-level security and write functions.
// Run: npm run test:db
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'fs';
const dir = new URL('../migrations', import.meta.url).pathname;
const db = new PGlite({ extensions: { pgcrypto } });
// --- Supabase stand-ins
await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema extensions; create extension pgcrypto schema extensions;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, extensions, public to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated;
grant execute on all functions in schema extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`);
for (const f of fs.readdirSync(dir).sort()) {
  try { await db.exec(fs.readFileSync(dir + '/' + f, 'utf8')); console.log('applied', f); }
  catch (e) { console.log('FAILED', f, e.message); process.exit(1); }
}
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
await db.exec(`insert into auth.users values ('${A}','a@x'),('${B}','b@x');`);
const as = async (uid, sql, params) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role;'); }
};
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
ok((await db.query('select count(*)::int n from profiles')).rows[0].n === 2, 'profiles created by trigger');
const exCount = (await db.query('select count(*)::int n from exercises where owner_id is null')).rows[0].n;
console.log('built-in exercises:', exCount);
const exId = (await db.query('select id from exercises where owner_id is null limit 1')).rows[0]?.id ?? 'x';
const uuid = () => crypto.randomUUID();
const custom = uuid();
const w = { id: uuid(), name: 'Push', notes: '', started_at: '2026-12-01T10:00:00Z', ended_at: '2026-12-01T11:00:00Z',
  exercises: [{ id: uuid(), exercise_id: exId, notes: 'n', rest_seconds: 90, superset_id: null,
    sets: [{ id: uuid(), type: 'warmup', weight_kg: 40, reps: 10 }, { id: uuid(), type: 'normal', weight_kg: 100, reps: 5, rpe: 8 }] },
    { id: uuid(), exercise_id: custom, sets: [{ id: uuid(), type: 'normal', reps: 12 }] }] };
await as(A, 'select sync_push($1)', [{ exercises: [{ id: custom, name: 'My Thing', type: 'reps_only', equipment: 'none', primary_muscle: 'chest', secondary_muscles: ['triceps'] }], workouts: [w],
  measurements: [{ id: uuid(), measured_at: '2026-12-01T08:00:00Z', weight_kg: 82.5 }] }]);
let r = await as(A, `select w.name, (select count(*)::int from workout_sets s where s.user_id = w.user_id) sets from workouts w`);
ok(r.rows.length === 1 && r.rows[0].sets === 3, 'A pushes workout with 3 sets');
r = await as(B, 'select count(*)::int n from workouts'); ok(r.rows[0].n === 0, 'B cannot see A workout');
r = await as(B, 'select count(*)::int n from exercises where id = $1', [custom]); ok(r.rows[0].n === 0, 'B cannot see A custom exercise');
r = await as(B, 'select count(*)::int n from measurements'); ok(r.rows[0].n === 0, 'B cannot see A measurements');
// B tries to use A's custom exercise
let err = null; try { await as(B, 'select save_workout($1)', [{ ...w, id: uuid(), exercises: [{ id: uuid(), exercise_id: custom, sets: [] }] }]); } catch (e) { err = e.message; }
ok(err && err.includes('unknown exercise'), 'B cannot log against A custom exercise: ' + err);
// B tries to overwrite A's workout
err = null; try { await as(B, 'select save_workout($1)', [{ ...w, name: 'hacked', exercises: [w.exercises[0]] }]); } catch (e) { err = e.message; }
r = await db.query('select name from workouts where id = $1', [w.id]);
ok(r.rows[0].name === 'Push', 'B cannot overwrite A workout (' + (err ?? 'no error') + ')');
// edit replaces children
await as(A, 'select save_workout($1)', [{ ...w, exercises: [w.exercises[0]] }]);
r = await as(A, 'select count(*)::int n from workout_sets'); ok(r.rows[0].n === 2, 'editing replaces children');
// soft delete
await as(A, 'select save_workout($1)', [{ ...w, deleted_at: '2026-12-02T00:00:00Z' }]);
r = await as(A, 'select deleted_at is not null d, (select count(*)::int from workout_exercises) c from workouts'); ok(r.rows[0].d && r.rows[0].c === 0, 'soft delete clears children');
// routine
const rt = { id: uuid(), name: 'R', exercises: [{ id: uuid(), exercise_id: exId, rest_seconds: 60, sets: [{ id: uuid(), weight_kg: 60, reps: 8 }] }] };
await as(A, 'select save_routine($1)', [rt]);
r = await as(A, 'select count(*)::int n from routine_sets'); ok(r.rows[0].n === 1, 'routine saved');
// API keys
r = await as(A, `select create_api_key('cli') k`); const key = r.rows[0].k; ok(key.startsWith('iw_') && key.length === 51, 'api key minted');
err = null; try { await as(A, 'select key_hash from api_keys'); } catch (e) { err = e.message; } ok(err?.includes('permission denied'), 'client cannot read key hash');
r = await as(A, 'select name, prefix from api_keys'); ok(r.rows.length === 1 && key.startsWith(r.rows[0].prefix), 'client can list own keys');
r = await as(B, 'select count(*)::int n from api_keys'); ok(r.rows[0].n === 0, 'B cannot see A keys');
err = null; try { await as(A, `insert into api_keys (name, prefix, key_hash) values ('x','x','x')`); } catch (e) { err = e.message; } ok(!!err, 'client cannot insert key rows directly');
r = await db.query(`select user_id from api_keys where key_hash = encode(extensions.digest($1, 'sha256'), 'hex')`, [key]); ok(r.rows[0]?.user_id === A, 'server can resolve key by hash');
// anon
err = null; try { await db.exec(`set role anon;`); await db.query('select sync_push($1)', [{}]); } catch (e) { err = e.message; } finally { await db.exec('reset role'); }
ok(err?.includes('permission denied'), 'anon cannot call sync_push');
r = await (async () => { await db.exec('set role anon'); try { return await db.query('select count(*)::int n from exercises'); } finally { await db.exec('reset role'); } })();
ok(r.rows[0].n === 0, 'anon sees no exercises (policies are for signed-in users)');
