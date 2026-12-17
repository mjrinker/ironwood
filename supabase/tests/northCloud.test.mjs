// North connected to the account: the saved link, the lease that keeps runs one at a time, and
// the server adding workout time from the workouts in the cloud. Real handler + every migration
// in an in-memory Postgres; a stand-in for North.
// Run: npm run test:db
import { createDb } from './setup.mjs';
import { createNorthHandler, syncAccount, DAYS_PER_CALL } from '../../api/_lib/north.js';

const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
const db = await createDb({ quiet: true });
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
await db.exec(`insert into auth.users values ('${A}','a@x'),('${B}','b@x');`);
const rpc = async (fn, args) => {
  const names = Object.keys(args);
  await db.exec('set role service_role');
  try {
    return (await db.query(`select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`, names.map((n) => args[n]))).rows[0].r;
  } catch (e) {
    throw Object.assign(new Error(e.message), { code: e.code });
  } finally {
    await db.exec('reset role');
  }
};
const fails = async (uid, sql) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { await db.query(sql); return null; } catch (e) { return e.message; } finally { await db.exec('reset role'); }
};

// ---- stand-in North: entries per key+habit+date
const HABITS = [
  { id: 'SGFiaXQ6MQ==', title: 'Exercise', type: 'duration', standard: 1800 },
  { id: 'SGFiaXQ6Mg==', title: 'Movement', type: 'duration' },
  { id: 'SGFiaXQ6Mw==', title: 'Read', type: 'binary' },
  { id: 'SGFiaXQ6NA==', title: 'Water', type: 'quantity', unit: 'oz' },
  { id: 'SGFiaXQ6NQ==', title: 'Protein', type: 'quantity', unit: 'g' },
];
const entries = new Map();
const ek = (key, habitId, date) => `${key}|${habitId}|${date}`;
let northCalls = 0;
let refuse = false;
const fakeFetch = async (_url, init) => {
  northCalls++;
  const key = init.headers['x-api-key'];
  const { query, variables: v } = JSON.parse(init.body);
  const reply = (data) => new Response(JSON.stringify(data), { status: 200 });
  if (refuse || !key.startsWith('nk_')) return reply({ errors: [{ message: 'Unauthorized' }] });
  if (query.includes('habits(')) return reply({ data: { habits: HABITS.filter((h) => !v?.type || h.type === v.type), settings: { resetTime: '03:00' } } });
  if (query.includes('entry(')) {
    const val = entries.get(ek(key, v.habitId, v.date));
    return reply({ data: { entry: val == null ? null : { date: v.date, value: val } } });
  }
  if (query.includes('upsertEntry')) { entries.set(ek(key, v.input.habitId, v.input.date), v.input.value); return reply({ data: { upsertEntry: v.input } }); }
  if (query.includes('deleteEntry')) { entries.delete(ek(key, v.habitId, v.date)); return reply({ data: { deleteEntry: true } }); }
  return reply({ errors: [{ message: 'unknown' }] });
};
const tokens = { 'tok-a': A, 'tok-b': B };
const handler = createNorthHandler({ rpc, userOf: async (t) => tokens[t] ?? null, fetch: fakeFetch, url: 'http://north.test' });
const call = async (token, op, vars) => {
  const r = await handler(new Request('http://x/api/north', { method: 'POST', headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify({ op, vars }) }));
  return { status: r.status, body: await r.json() };
};

// Workouts (Denver: UTC-7 in December). North's day turns over at 03:00.
let n = 0;
const workout = async (user, startIso, minutes, extra = '') => {
  const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  await db.query(`insert into public.workouts (id, user_id, name, started_at, ended_at${extra ? ', deleted_at' : ''}) values ($1, $2, 'W', $3, $3::timestamptz + make_interval(mins => $4)${extra ? ', now()' : ''})`, [id, user, startIso, minutes]);
  return id;
};
const EX = HABITS[0].id;
const val = (date, key = 'nk_a', habit = EX) => entries.get(ek(key, habit, date)) ?? 0;

// ---- locked down
ok(!!(await fails(A, 'select * from public.north_links')), 'the app cannot read north_links');
ok(!!(await fails(A, `select public.north_key('${A}')`)), 'the app cannot call the key function');
ok(!!(await fails(A, `select public.north_lease('${A}', 60)`)), 'or take a lease');

// ---- auth
ok((await call(null, 'status')).status === 401, 'no session, no key: 401');
ok((await call('bogus', 'status')).status === 401, 'unknown session: 401');
let r = await call('tok-a', 'status');
ok(r.status === 200 && r.body.status === null, 'not connected yet');
ok((await syncAccount(A, rpc, { fetch: fakeFetch })).connected === false, 'sync when not connected does nothing');
ok((await call('tok-a', 'habits')).status === 404, 'habits with no saved key: 404');

// ---- connect
const since = Date.parse('2026-12-01T00:00:00Z');
r = await call('tok-a', 'connect', { key: 'nk_a', habitId: HABITS[2].id, since, timeZone: 'America/Denver' });
ok(r.status === 400 && /duration/.test(r.body.error), 'a non-duration habit is refused');
r = await call('tok-a', 'connect', { key: 'bad_key', habitId: EX, since, timeZone: 'America/Denver' });
ok(r.status === 401, 'a key North refuses is not saved');
r = await call('tok-a', 'connect', { key: 'nk_a', habitId: EX, since, timeZone: 'Mars/Olympus' });
ok(r.status === 400, 'unknown time zone refused');
r = await call('tok-a', 'connect', { key: 'nk_a', habitId: EX, habitTitle: 'ignored', since, timeZone: 'America/Denver' });
ok(r.status === 200 && r.body.status.habitTitle === 'Exercise' && r.body.status.resetTime === '03:00' && r.body.status.timeZone === 'America/Denver', 'connected; title and reset time come from North');
ok(!JSON.stringify(r.body).includes('nk_a'), 'the key is never sent back');
r = await call('tok-a', 'habits');
ok(r.status === 200 && r.body.habits.length === 2, 'another device can list habits with the saved key (duration ones)');

// ---- adding time
entries.set(ek('nk_a', EX, '2026-12-10'), 600); // logged by hand in North
await workout(A, '2026-12-10T18:00:00Z', 60); // Dec 10, 11:00 Denver
const late = await workout(A, '2026-12-11T09:30:00Z', 30); // Dec 11, 02:30 Denver: still Dec 10 in North
await workout(A, '2026-11-20T18:00:00Z', 45); // before `since`
await workout(A, '2026-12-09T18:00:00Z', 20, 'deleted');
const dayEdge = await workout(A, '2026-12-11T05:00:00Z', 15); // Dec 10, 22:00 Denver (Dec 11 in UTC)
await workout(B, '2026-12-10T18:00:00Z', 90);
let s = await syncAccount(A, rpc, { fetch: fakeFetch });
ok(s.connected && !s.more && !s.status.lastError && s.status.lastSync > 0, 'sync ran');
ok(val('2026-12-10') === 600 + 3600 + 1800 + 900, `same North day: workouts added on top of hand-logged time, in the person's time zone (${val('2026-12-10')})`);
ok(val('2026-12-11') === 0 && val('2026-11-20') === 0 && val('2026-12-09') === 0, 'nothing else: older and deleted workouts skipped');
let calls = northCalls;
s = await syncAccount(A, rpc, { fetch: fakeFetch });
ok(northCalls === calls, 'nothing changed: North not called');

// edit, move, delete
await db.query(`update public.workouts set ended_at = started_at + interval '45 minutes' where id = $1`, [late]);
await syncAccount(A, rpc, { fetch: fakeFetch });
ok(val('2026-12-10') === 600 + 3600 + 2700 + 900, 'a longer workout adds the difference');
await db.query(`update public.workouts set started_at = '2026-12-12T18:00:00Z', ended_at = '2026-12-12T18:15:00Z' where id = $1`, [dayEdge]);
await syncAccount(A, rpc, { fetch: fakeFetch });
ok(val('2026-12-10') === 600 + 3600 + 2700 && val('2026-12-12') === 900, 'a moved workout moves its time');
await db.query(`update public.workouts set deleted_at = now() where id = $1`, [dayEdge]);
await syncAccount(A, rpc, { fetch: fakeFetch });
ok(val('2026-12-12') === 0 && !entries.has(ek('nk_a', EX, '2026-12-12')), 'a deleted workout takes its time off (empty entry removed)');

// ---- one run at a time
const w2 = await workout(A, '2026-12-13T18:00:00Z', 40);
const [x, y] = await Promise.all([syncAccount(A, rpc, { fetch: fakeFetch }), syncAccount(A, rpc, { fetch: fakeFetch })]);
ok([x, y].filter((q) => q.busy).length === 1, 'two devices at once: the second is told it is busy');
ok(val('2026-12-13') === 2400, 'and the workout is added once');
await db.query(`update public.north_links set lease_until = now() + interval '1 minute' where user_id = $1`, [A]);
ok((await syncAccount(A, rpc, { fetch: fakeFetch })).busy === true, 'a held lease blocks');
r = await call('tok-a', 'status');
ok(r.body.status.syncing === true, 'status shows a run in progress');
await db.query(`update public.north_links set lease_until = now() - interval '1 second' where user_id = $1`, [A]);
ok((await syncAccount(A, rpc, { fetch: fakeFetch })).busy === undefined, 'an expired lease (a crashed run) is taken over');

// ---- North refuses the key: nothing recorded, error shown, tried again later
await db.query(`update public.workouts set ended_at = started_at + interval '50 minutes' where id = $1`, [w2]);
refuse = true;
s = await syncAccount(A, rpc, { fetch: fakeFetch });
ok(/API key/.test(s.status.lastError) && val('2026-12-13') === 2400, "a refused key: error saved, North unchanged");
refuse = false;
s = await syncAccount(A, rpc, { fetch: fakeFetch });
ok(!s.status.lastError && val('2026-12-13') === 3000, 'next run catches up and clears the error');

// ---- many days: split across calls
for (let d = 0; d < DAYS_PER_CALL + 3; d++) await workout(A, `2026-12-${String(14 + d).padStart(2, '0')}T18:00:00Z`, 10);
s = await syncAccount(A, rpc, { fetch: fakeFetch });
ok(s.more === true, `more than ${DAYS_PER_CALL} days: asks to be called again`);
s = await syncAccount(A, rpc, { fetch: fakeFetch });
ok(!s.more && val('2026-12-28') === 600 && val('2026-12-14') === 600, 'second call finishes, each day once');

// ---- through the handler
r = await call('tok-a', 'sync');
ok(r.status === 200 && r.body.connected && !r.body.more, 'sync through the handler');

// ---- choosing habits
r = await call('tok-a', 'connect', { habitId: EX, since: Date.parse('2026-12-20T00:00:00Z'), timeZone: 'America/Denver' });
ok(r.status === 200 && r.body.status.since === since, 'choosing the same habit again keeps the earlier start');
calls = northCalls;
await syncAccount(A, rpc, { fetch: fakeFetch });
ok(northCalls === calls, '…and what was sent (nothing re-added)');
r = await call('tok-a', 'connect', { habitId: HABITS[1].id, since: Date.parse('2026-12-27T00:00:00Z'), timeZone: 'America/Denver' });
ok(r.body.status.habitTitle === 'Movement' && !r.body.status.lastSync, 'another habit (no key needed: the saved one is used)');
await syncAccount(A, rpc, { fetch: fakeFetch });
ok(val('2026-12-27', 'nk_a', HABITS[1].id) === 600 && val('2026-12-26', 'nk_a', HABITS[1].id) === 0, 'the new habit gets workouts from its own start');
ok(val('2026-12-27') === 600 && val('2026-12-10') === 600 + 3600 + 2700, 'the old habit keeps what it had');

// ---- water and protein to quantity habits
const WATER = HABITS[3].id, PROTEIN = HABITS[4].id;
r = await call('tok-a', 'habits', { type: 'quantity' });
ok(r.status === 200 && r.body.habits.map((h) => h.title).join() === 'Water,Protein', 'quantity habits listed for water and macros');
ok((await call('tok-a', 'metric', { metric: 'water', habitId: EX, unit: 'floz', since: 0 })).status === 400, "a duration habit can't take water");
ok((await call('tok-a', 'metric', { metric: 'water', habitId: WATER, unit: 'kg', since: 0 })).status === 400 && (await call('tok-a', 'metric', { metric: 'sodium', habitId: WATER, unit: 'g', since: 0 })).status === 400, 'unknown unit or metric refused');
const mSince = Date.parse('2026-12-29T00:00:00Z');
r = await call('tok-a', 'metric', { metric: 'water', habitId: WATER, unit: 'floz', since: mSince });
ok(r.status === 200 && r.body.status.metrics.water.habitTitle === 'Water' && r.body.status.metrics.water.unit === 'floz' && !('sent' in r.body.status.metrics.water), 'water linked (status leaves out the bookkeeping)');
r = await call('tok-a', 'metric', { metric: 'protein', habitId: PROTEIN, unit: 'g', since: mSince });
const shake = { water_ml: 709.764, items: [{ timing: 'after', kind: 'protein', brand: 'X', product: 'Whey', serving: '1 scoop', servings: 1.5, per: { protein_g: 24, calories_kcal: 120 } }] };
const m1 = await workout(A, '2026-12-29T18:00:00Z', 30);
const m2 = await workout(A, '2026-12-29T23:00:00Z', 20);
const old = await workout(A, '2026-12-28T18:00:00Z', 30);
await db.query(`update public.workouts set intake = $2 where id = $1`, [m1, shake]);
await db.query(`update public.workouts set intake = $2 where id = $1`, [m2, { water_ml: 236.588, items: [] }]);
await db.query(`update public.workouts set intake = $2 where id = $1`, [old, shake]);
entries.set(ek('nk_a', WATER, '2026-12-29'), 16); // logged in North by hand
s = await syncAccount(A, rpc, { fetch: fakeFetch });
ok(!s.status.lastError, 'synced with metrics');
ok(val('2026-12-29', 'nk_a', WATER) === 16 + 24 + 8, `water: two workouts on top of hand-logged (${val('2026-12-29', 'nk_a', WATER)})`);
ok(val('2026-12-29', 'nk_a', PROTEIN) === 36, 'protein: 1.5 × 24 g');
ok(val('2026-12-28', 'nk_a', WATER) === 0, "older than the metric's start: left alone");
ok(val('2026-12-29', 'nk_a', HABITS[1].id) === 3000, 'workout time still goes to the duration habit');
calls = northCalls;
await syncAccount(A, rpc, { fetch: fakeFetch });
ok(northCalls === calls, 'nothing changed: North not called');
await db.query(`update public.workouts set intake = $2 where id = $1`, [m1, { water_ml: 354.882, items: [] }]);
await syncAccount(A, rpc, { fetch: fakeFetch });
ok(val('2026-12-29', 'nk_a', WATER) === 16 + 12 + 8 && val('2026-12-29', 'nk_a', PROTEIN) === 0 && !entries.has(ek('nk_a', PROTEIN, '2026-12-29')), 'editing the intake moves the difference; removed protein comes off');
await db.query(`update public.workouts set deleted_at = now() where id = $1`, [m2]);
await syncAccount(A, rpc, { fetch: fakeFetch });
ok(val('2026-12-29', 'nk_a', WATER) === 16 + 12, 'a deleted workout takes its water back off');
r = await call('tok-a', 'metric', { metric: 'water', habitId: WATER, unit: 'floz', since: Date.parse('2027-01-05T00:00:00Z') });
calls = northCalls;
await syncAccount(A, rpc, { fetch: fakeFetch });
ok(northCalls === calls && r.body.status.metrics.water.since === mSince, 'choosing the same habit and unit again keeps the bookkeeping and earlier start');
r = await call('tok-a', 'metric', { metric: 'water', habitId: WATER, unit: 'ml', since: Date.parse('2026-12-29T00:00:00Z') });
ok(r.body.status.metrics.water.unit === 'ml', 'another unit starts fresh');
await syncAccount(A, rpc, { fetch: fakeFetch });
ok(val('2026-12-29', 'nk_a', WATER) === 28 + 355, 'and counts in the new unit');
r = await call('tok-a', 'metric', { metric: 'protein', habitId: null });
ok(r.status === 200 && !r.body.status.metrics.protein && r.body.status.metrics.water, 'protein stopped, water kept');
r = await call('tok-a', 'connect', { habitId: EX, since: Date.parse('2026-12-29T00:00:00Z'), timeZone: 'America/Denver' });
ok(!!r.body.status.metrics.water, 'choosing another workout habit keeps the metrics');
await call('tok-a', 'connect', { habitId: HABITS[1].id, since: Date.parse('2026-12-29T00:00:00Z'), timeZone: 'America/Denver' });

// ---- a device that was connected before signing in hands over its connection
const bw = (await db.query(`select id from public.workouts where user_id = $1`, [B])).rows[0].id;
entries.set(ek('nk_b', EX, '2026-12-10'), 5400); // sent by B's device while signed out
r = await call('tok-b', 'connect', { key: 'nk_b', habitId: EX, since, timeZone: 'America/Denver', merge: true, sent: { [bw]: { '2026-12-10': 5400 } } });
ok(r.status === 200 && r.body.status.habitTitle === 'Exercise', 'handed over');
await syncAccount(B, rpc, { fetch: fakeFetch });
ok(val('2026-12-10', 'nk_b') === 5400, "its bookkeeping came along: the workout isn't added again");
ok(val('2026-12-10') === 600 + 3600 + 2700, "and B never touches A's North");
await db.query(`update public.workouts set intake = $2 where id = $1`, [bw, { water_ml: 709.764, items: [] }]);
entries.set(ek('nk_b', WATER, '2026-12-10'), 24); // sent by B's device while signed out
r = await call('tok-b', 'metric', { metric: 'water', habitId: WATER, unit: 'floz', since, merge: true, sent: { [bw]: { '2026-12-10': 24 } } });
ok(r.status === 200 && r.body.status.metrics.water.unit === 'floz', 'a device hands over its water link too');
await syncAccount(B, rpc, { fetch: fakeFetch });
ok(val('2026-12-10', 'nk_b', WATER) === 24, "with its bookkeeping: the water isn't added again");
r = await call('tok-b', 'metric', { metric: 'water', habitId: WATER, unit: 'ml', since, merge: true, sent: {} });
ok(r.body.status.metrics.water.unit === 'floz', 'a second device handing over a different unit: the account link wins');
r = await call('tok-b', 'connect', { key: 'nk_b', habitId: HABITS[1].id, since, timeZone: 'America/Denver', merge: true, sent: {} });
ok(r.body.status.habitTitle === 'Exercise', 'a second device handing over a different habit: the account link wins');

// ---- disconnect
r = await call('tok-b', 'disconnect');
ok(r.status === 200 && (await call('tok-b', 'status')).body.status === null, 'disconnected');
ok((await rpc('north_key', { p_user: B })) === null, 'and the key is gone');
ok((await call('tok-a', 'status')).body.status.habitTitle === 'Movement', "A's link untouched");
await db.exec(`delete from auth.users where id = '${A}'`);
ok((await db.query('select count(*)::int c from public.north_links')).rows[0].c === 0, 'deleting the account deletes the link');

// ---- profile prefs
await db.exec(`insert into auth.users values ('${A}','a@x'); insert into public.profiles (id) values ('${A}') on conflict do nothing;`);
await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${A}', false);`);
await db.query(`update public.profiles set prefs = $1, prefs_updated_at = now() where id = $2`, [{ healthEnabled: true, healthWorkoutShortcut: 'Log Lift' }, A]);
const pr = (await db.query(`select prefs from public.profiles where id = $1`, [A])).rows[0];
let big = null;
try { await db.query(`update public.profiles set prefs = $1 where id = $2`, [{ x: 'y'.repeat(20000) }, A]); } catch (e) { big = e.message; }
let arr = null;
try { await db.query(`update public.profiles set prefs = '[]' where id = $1`, [A]); } catch (e) { arr = e.message; }
await db.exec('reset role');
ok(pr.prefs.healthWorkoutShortcut === 'Log Lift', 'people save their own synced settings');
ok(!!big && !!arr, 'settings must be a small object');
