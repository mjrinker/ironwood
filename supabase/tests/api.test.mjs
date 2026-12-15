// End-to-end test of the GraphQL API: the real handler (api/_lib/graphql.js) running against
// every migration in an in-memory Postgres, with RPCs made as service_role, the way the
// Vercel function calls Supabase with the secret key.
// Run: npm run test:db
import { createDb } from './setup.mjs';
import { createHandler, MAX_DEPTH, RATE_LIMIT_PER_MINUTE } from '../../api/_lib/graphql.js';

const db = await createDb({ quiet: true });
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
await db.exec(`insert into auth.users values ('${A}','a@x'),('${B}','b@x');`);
await db.exec(`update profiles set display_name = 'Alex' where id = '${A}'`);
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };

// What PostgREST does for supabase.rpc(fn, args): a call with named arguments, as service_role.
const rpc = async (fn, args) => {
  const names = Object.keys(args);
  await db.exec('set role service_role');
  try {
    return (await db.query(`select public.${fn}(${names.map((n, i) => `${n} => $${i + 1}`).join(', ')}) as r`, names.map((n) => args[n]))).rows[0].r;
  } finally {
    await db.exec('reset role');
  }
};
const logged = [];
const handle = createHandler({ rpc, log: (e) => logged.push(e) });

const mint = async (uid) => {
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`);
  try { return (await db.query(`select create_api_key('test') k`)).rows[0].k; } finally { await db.exec('reset role'); }
};
const keyA = await mint(A), keyB = await mint(B);

const send = async (req) => {
  const res = await handle(req);
  const text = await res.text();
  return { status: res.status, headers: res.headers, text, body: res.headers.get('content-type')?.includes('json') && text ? JSON.parse(text) : null };
};
const gql = (query, variables, { key = keyA, headers = {} } = {}) =>
  send(new Request('https://ironwood.test/api/graphql', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(key ? { 'api-key': key } : {}), ...headers },
    body: JSON.stringify({ query, variables }),
  }));
const code = (r) => r.body?.errors?.[0]?.extensions?.code;

// ---- public bits
let r = await send(new Request('https://ironwood.test/api/graphql'));
ok(r.status === 200 && r.text.includes('GraphiQL'), 'GET without a query serves the GraphiQL explorer');
r = await send(new Request('https://ironwood.test/api/graphql?sdl'));
ok(r.status === 200 && r.text.includes('type Workout {'), 'GET ?sdl serves the schema');
r = await gql('{ __schema { queryType { name } } }', undefined, { key: null });
ok(r.status === 200 && r.body.data.__schema.queryType.name === 'Query', 'introspection works without a key');

// ---- auth
r = await gql('{ me { name } }', undefined, { key: null }); ok(r.status === 401 && code(r) === 'UNAUTHENTICATED', 'no key -> 401');
r = await gql('{ me { name } }', undefined, { key: 'iw_' + '0'.repeat(48) }); ok(r.status === 401, 'unknown key -> 401');
r = await gql('{ me { id name } }', undefined, { key: null, headers: { authorization: 'Bearer ' + keyA } });
ok(r.status === 200 && r.body.data.me.name === 'Alex' && r.body.data.me.id === A, 'Authorization: Bearer works too; me');
ok(r.headers.get('x-ratelimit-limit') === String(RATE_LIMIT_PER_MINUTE), 'rate limit headers');
r = await send(new Request('https://ironwood.test/api/graphql', { method: 'OPTIONS' })); ok(r.status === 204, 'CORS preflight');
r = await send(new Request('https://ironwood.test/api/graphql?query=' + encodeURIComponent('{ workoutCount }'), { headers: { 'api-key': keyA } }));
ok(r.status === 200 && r.body.data.workoutCount === 0, 'queries work over GET');
r = await send(new Request('https://ironwood.test/api/graphql?query=' + encodeURIComponent('mutation { deleteWorkout(id: "x") }'), { headers: { 'api-key': keyA } }));
ok(r.status === 405, 'mutations are refused over GET');

// ---- query validation and limits
r = await gql('{ workouts { items { nope } } }'); ok(r.status === 400 && /nope/.test(r.body.errors[0].message), 'unknown field -> 400');
r = await gql('{ workouts('); ok(r.status === 400, 'syntax error -> 400');
r = await gql('{ workouts(pageSize: 500) { totalCount } }'); ok(code(r) === 'BAD_USER_INPUT', 'pageSize over 100 -> BAD_USER_INPUT');
let deep = '{ routines { items { folder { title } } } }';
r = await gql(deep); ok(r.status === 200, 'normal nesting is fine');
deep = '{ workouts { items { routine { folder { title } exercises { exercise { title } sets { weightKg } } } } } }';
r = await gql(deep); ok(r.status === 200 && !r.body.errors, `the deepest real query (7 levels, limit ${MAX_DEPTH}) is fine`);
const wide = '{ ' + Array.from({ length: 300 }, (_, i) => `w${i}: workouts { totalCount pageCount page items { id } }`).join(' ') + ' }';
r = await gql(wide); ok(r.status === 400 && code(r) === 'QUERY_TOO_COMPLEX', 'too many fields -> QUERY_TOO_COMPLEX');
r = await gql('query A { me { name } } query B { workoutCount }'); ok(r.status === 400, 'several operations need operationName');

// ---- exercises
r = await gql('{ exercises(pageSize: 100) { page pageCount totalCount items { id title } } }');
ok(r.body.data.exercises.items.length === 100 && r.body.data.exercises.pageCount > 1, 'lists library exercises with paging');
r = await gql('{ exercise(id: "bench-press-barbell") { title type equipment primaryMuscleGroup isCustom } }');
ok(r.body.data.exercise.title === 'Bench Press (Barbell)' && r.body.data.exercise.type === 'WEIGHT_REPS' && r.body.data.exercise.primaryMuscleGroup === 'CHEST' && !r.body.data.exercise.isCustom, 'gets a built-in exercise with enum values');
r = await gql(`mutation($i: ExerciseInput!) { createExercise(input: $i) { id title type equipment secondaryMuscleGroups isCustom } }`,
  { i: { title: 'Zercher Carry', type: 'WEIGHT_DISTANCE', equipment: 'BARBELL', primaryMuscleGroup: 'FULL_BODY', secondaryMuscleGroups: ['TRAPS', 'FULL_BODY'] } });
const customEx = r.body.data?.createExercise?.id;
ok(customEx && r.body.data.createExercise.isCustom && r.body.data.createExercise.secondaryMuscleGroups.join() === 'TRAPS', 'creates a custom exercise');
r = await gql(`{ exercise(id: "${customEx}") { id } }`, undefined, { key: keyB }); ok(r.body.data.exercise === null, "B can't see A's custom exercise");
r = await gql(`mutation { updateExercise(id: "bench-press-barbell", input: { title: "Mine" }) { id } }`); ok(code(r) === 'FORBIDDEN', "built-in exercises can't be changed");
r = await gql(`mutation { updateExercise(id: "${customEx}", input: { title: "Hijack" }) { id } }`, undefined, { key: keyB }); ok(code(r) === 'NOT_FOUND', "B can't change A's exercise");
r = await gql(`mutation { createExercise(input: { title: "x", type: NOPE }) { id } }`); ok(r.status === 400, 'bad enum value -> 400');

// ---- folders + routines
r = await gql(`mutation { createRoutineFolder(input: { title: "PPL" }) { id title index } }`);
const folder = r.body.data.createRoutineFolder.id;
ok(r.body.data.createRoutineFolder.title === 'PPL', 'creates a folder');
r = await gql(`mutation($i: RoutineInput!) { createRoutine(input: $i) { id title folder { id title } exercises { restSeconds notes exercise { id } sets { type weightKg reps } } } }`,
  { i: { title: 'Push A', folderId: folder, exercises: [{ exerciseId: 'bench-press-barbell', restSeconds: 180, notes: 'pause', sets: [{ type: 'WARMUP', weightKg: 60, reps: 10 }, { weightKg: 100, reps: 5 }] }] } });
const routine = r.body.data?.createRoutine;
ok(routine?.folder?.title === 'PPL' && routine.exercises[0].restSeconds === 180 && routine.exercises[0].sets[0].type === 'WARMUP', 'creates a routine; folder resolves');
r = await gql(`mutation { createRoutine(input: { title: "Sneaky", folderId: "${folder}" }) { folderId folder { id } } }`, undefined, { key: keyB });
ok(r.body.data.createRoutine.folderId === null && r.body.data.createRoutine.folder === null, "B can't file a routine in A's folder");
r = await gql('{ routineFolders { totalCount } }', undefined, { key: keyB }); ok(r.body.data.routineFolders.totalCount === 0, "B doesn't see A's folders");
r = await gql(`{ routine(id: "${routine.id}") { id } }`, undefined, { key: keyB }); ok(r.body.data.routine === null, "B can't read A's routine");

// ---- workouts
const input = { title: 'Push Day', description: 'felt good', startTime: '2026-12-01T17:00:00Z', endTime: '2026-12-01T18:05:00Z', routineId: routine.id, exercises: [
  { exerciseId: 'bench-press-barbell', sets: [{ type: 'WARMUP', weightKg: 60, reps: 10 }, { weightKg: 100, reps: 5, rpe: 8.5 }, { type: 'DROPSET', weightKg: 80, reps: 8 }] },
  { exerciseId: customEx, supersetId: 0, sets: [{ weightKg: 80, distanceMeters: 40 }] },
] };
const W = `id title description startTime endTime durationSeconds volumeKg setCount routineId routine { title folder { title } }
  exercises { index supersetId exercise { id title type } sets { index type weightKg reps distanceMeters rpe } }`;
r = await gql(`mutation($i: WorkoutInput!) { createWorkout(input: $i) { ${W} } }`, { i: input });
const w = r.body.data?.createWorkout;
ok(!!w, 'creates a workout ' + (r.body.errors ? JSON.stringify(r.body.errors) : ''));
ok(w.title === 'Push Day' && w.durationSeconds === 3900 && w.setCount === 4, 'workout fields, duration, set count');
ok(w.volumeKg === 100 * 5 + 80 * 8 + 80 * 0, 'volume excludes warm-ups');
ok(w.routine.title === 'Push A' && w.routine.folder.title === 'PPL', 'routine and its folder resolve');
ok(w.exercises[0].sets[1].rpe === 8.5 && w.exercises[0].sets[2].type === 'DROPSET', 'set type and rpe');
ok(w.exercises[1].sets[0].distanceMeters === 40 && w.exercises[1].exercise.title === 'Zercher Carry' && w.exercises[1].exercise.type === 'WEIGHT_DISTANCE', 'distance in meters, custom exercise resolves');
r = await gql(`{ workout(id: "${w.id}") { id } }`, undefined, { key: keyB }); ok(r.body.data.workout === null, "B can't read A's workout");
r = await gql(`mutation($i: WorkoutInput!) { updateWorkout(id: "${w.id}", input: $i) { id } }`, { i: input }, { key: keyB }); ok(code(r) === 'NOT_FOUND', "B can't overwrite A's workout");
r = await gql(`mutation { deleteWorkout(id: "${w.id}") }`, undefined, { key: keyB }); ok(code(r) === 'NOT_FOUND', "B can't delete A's workout");
r = await gql(`mutation($i: WorkoutInput!) { createWorkout(input: $i) { id } }`, { i: { ...input, routineId: null } }, { key: keyB });
ok(code(r) === 'BAD_USER_INPUT' && /unknown exercise/.test(r.body.errors[0].message), "B can't log against A's custom exercise");
// ---- filters
r = await gql(`mutation($i: WorkoutInput!) { createWorkout(input: $i) { id } }`, { i: { title: 'Legs', description: 'Knee felt 50% better', startTime: '2026-12-03T17:00:00Z', exercises: [
  { exerciseId: 'squat-barbell', notes: 'Belt on the TOP sets', sets: [{ weightKg: 140, reps: 3 }] }] } });
const legs = r.body.data?.createWorkout?.id;
ok(!!legs, 'creates a second workout ' + (r.body.errors ? JSON.stringify(r.body.errors) : ''));
const ids = async (filter, opts) => (await gql('query($f: WorkoutFilter) { workouts(filter: $f) { totalCount items { id } } }', { f: filter }, opts)).body.data?.workouts;
let found = await ids({ search: 'belt on the top' }); ok(found.totalCount === 1 && found.items[0].id === legs, 'search matches exercise notes, ignoring case');
found = await ids({ search: '50%' }); ok(found.totalCount === 1 && found.items[0].id === legs, 'search matches the description; % is a plain character');
found = await ids({ search: 'push' }); ok(found.totalCount === 1 && found.items[0].id === w.id, 'search matches the title');
found = await ids({ search: '_' }); ok(found.totalCount === 0, '_ is a plain character');
found = await ids({ search: '   ' }); ok(found.totalCount === 2, 'a blank search matches everything');
found = await ids({ fromDate: '2026-12-02T00:00:00Z' }); ok(found.totalCount === 1 && found.items[0].id === legs, 'fromDate');
found = await ids({ beforeDate: '2026-12-02T00:00:00Z' }); ok(found.totalCount === 1 && found.items[0].id === w.id, 'beforeDate');
found = await ids({ routineId: routine.id }); ok(found.totalCount === 1 && found.items[0].id === w.id, 'routineId');
found = await ids({ exerciseId: 'squat-barbell' }); ok(found.totalCount === 1 && found.items[0].id === legs, 'exerciseId');
found = await ids({ exerciseId: 'squat-barbell', search: 'push' }); ok(found.totalCount === 0, 'filters combine');
found = await ids({ search: 'belt' }, { key: keyB }); ok(found.totalCount === 0, "B's search doesn't find A's workouts");
r = await gql('{ workoutCount(filter: { search: "KNEE" }) }'); ok(r.body.data.workoutCount === 1, 'workoutCount takes a filter');
r = await gql('{ workouts(filter: { fromDate: "soon" }) { totalCount } }'); ok(code(r) === 'BAD_USER_INPUT', 'bad fromDate -> BAD_USER_INPUT');
r = await gql('{ workouts(filter: { routineId: "nope" }) { totalCount } }'); ok(code(r) === 'BAD_USER_INPUT', 'bad routineId -> BAD_USER_INPUT');
r = await gql(`{ workouts(filter: { search: "${'x'.repeat(201)}" }) { totalCount } }`); ok(code(r) === 'BAD_USER_INPUT', 'overlong search -> BAD_USER_INPUT');
r = await gql('{ workouts(filter: { fromDate: "2026-12-05T00:00:00Z", beforeDate: "2026-12-01T00:00:00Z" }) { totalCount } }'); ok(code(r) === 'BAD_USER_INPUT', 'fromDate after beforeDate -> BAD_USER_INPUT');
r = await gql('{ routines(filter: { search: "push" }) { totalCount } a: routines(filter: { search: "zzz" }) { totalCount } }');
ok(r.body.data.routines.totalCount === 1 && r.body.data.a.totalCount === 0, 'routine search');
r = await gql(`{ f: routines(filter: { folderId: "${folder}" }) { totalCount } u: routines(filter: { unfiled: true }) { totalCount } }`);
ok(r.body.data.f.totalCount === 1 && r.body.data.u.totalCount === 0, 'routine folderId and unfiled');
r = await gql('{ routineFolders(filter: { search: "ppl" }) { totalCount } }'); ok(r.body.data.routineFolders.totalCount === 1, 'folder search');
r = await gql('{ exercises(filter: { isCustom: true }) { totalCount items { title } } }');
ok(r.body.data.exercises.totalCount === 1 && r.body.data.exercises.items[0].title === 'Zercher Carry', 'exercises: only custom');
r = await gql('{ exercises(filter: { search: "bench press", equipment: BARBELL, muscleGroup: CHEST, isCustom: false }) { totalCount items { title equipment } } }');
ok(r.body.data.exercises.totalCount > 0 && r.body.data.exercises.items.every((x) => /bench press/i.test(x.title) && x.equipment === 'BARBELL'), 'exercises: search, equipment, muscle');
r = await gql('{ exercises(filter: { muscleGroup: TRICEPS, search: "bench press (barbell)" }) { items { id } } }');
ok(r.body.data.exercises.items.some((x) => x.id === 'bench-press-barbell'), 'muscleGroup matches secondary muscles too');
r = await gql(`mutation { deleteWorkout(id: "${legs}") }`); ok(r.body.data.deleteWorkout === true, 'cleans up the second workout');

r = await gql('{ workoutCount }'); ok(r.body.data.workoutCount === 1, 'workoutCount');
const before = new Date(Date.now() - 1000).toISOString();
r = await gql(`mutation($i: WorkoutInput!) { updateWorkout(id: "${w.id}", input: $i) { title exercises { index } } }`, { i: { ...input, title: 'Push Day (edited)', exercises: [input.exercises[0]] } });
ok(r.body.data.updateWorkout.title === 'Push Day (edited)' && r.body.data.updateWorkout.exercises.length === 1, 'updateWorkout replaces it');
r = await gql('{ workouts { page pageCount totalCount items { id } } }'); ok(r.body.data.workouts.totalCount === 1 && r.body.data.workouts.items.length === 1, 'lists workouts');

r = await gql(`mutation { createWorkout(input: { startTime: "2026-12-01T18:00:00Z", endTime: "2026-12-01T17:00:00Z" }) { id } }`); ok(code(r) === 'BAD_USER_INPUT', 'end before start');
r = await gql(`mutation { createWorkout(input: { startTime: "yesterday" }) { id } }`); ok(code(r) === 'BAD_USER_INPUT', 'bad date');
r = await gql(`mutation { createWorkout(input: { startTime: "2026-12-01T18:00:00Z", exercises: [{ exerciseId: "bench-press-barbell", sets: [{ rpe: 14 }] }] }) { id } }`); ok(code(r) === 'BAD_USER_INPUT', 'rpe out of range');
r = await gql('{ workout(id: "not-a-uuid") { id } }'); ok(r.body.data.workout === null, 'bad id -> null');
r = await gql(`mutation { deleteWorkout(id: "${w.id}") }`); ok(r.body.data.deleteWorkout === true, 'deletes a workout');
r = await gql(`{ workout(id: "${w.id}") { id } }`); ok(r.body.data.workout === null, 'deleted workout is gone');
r = await gql(`query($s: DateTime!) { workoutEvents(since: $s) { totalCount items { type id deletedAt workout { id } } } }`, { s: before });
const evs = r.body.data?.workoutEvents.items.filter((e) => e.id !== legs) ?? [];
const ev = evs[0];
ok(evs.length === 1 && ev.type === 'DELETED' && ev.id === w.id && ev.deletedAt, 'workoutEvents reports the deletion');
ok((await db.query('select deleted_at is not null d from workouts where id = $1', [w.id])).rows[0].d, 'delete is a soft delete, so the app syncs it away');

// ---- measurements
r = await gql(`mutation { createBodyMeasurement(input: { date: "2026-12-05", weightKg: 82.4, bodyFatPercent: 14.2, leanBodyMassKg: 70.7, waistCm: 81 }) { id date weightKg bodyFatPercent leanBodyMassKg waistCm } }`);
const m = r.body.data?.createBodyMeasurement;
ok(m?.date === '2026-12-05' && m.bodyFatPercent === 14.2 && m.leanBodyMassKg === 70.7 && m.waistCm === 81, 'creates a measurement (with lean body mass)');
r = await gql('{ bodyMeasurements { totalCount } }', undefined, { key: keyB }); ok(r.body.data.bodyMeasurements.totalCount === 0, "B can't see A's measurements");
r = await gql(`mutation { createBodyMeasurement(input: { date: "2026-12-05" }) { id } }`); ok(code(r) === 'BAD_USER_INPUT', 'measurement without values');
r = await gql(`mutation { updateBodyMeasurement(id: "${m.id}", input: { date: "2026-12-05", weightKg: 82.1 }) { weightKg bodyFatPercent } }`);
ok(r.body.data.updateBodyMeasurement.weightKg === 82.1 && r.body.data.updateBodyMeasurement.bodyFatPercent === null, 'updateBodyMeasurement replaces it');

// ---- programs and per-set rest
{
  const P = crypto.randomUUID(), R = crypto.randomUUID();
  const ex = (exercise_id, reps) => ({ id: crypto.randomUUID(), exercise_id, rest_seconds: 60, sets: [{ id: crypto.randomUUID(), type: 'normal', reps, rest_seconds: reps === 12 ? 150 : null }] });
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${A}', false);`);
  await db.query('select sync_push($1)', [{
    folders: [{ id: P, name: 'Modern Physique', position: 5, weeks: 8, current_week: 3 }],
    routines: [{ id: R, name: 'Arms', folder_id: P, exercises: [ex('bicep-curl-barbell', 12)],
      variants: [{ from_week: 5, to_week: 8, exercises: [ex('bicep-curl-dumbbell', 10)] }] }],
  }]);
  await db.exec('reset role');
  const RX = 'exercise { id } sets { reps restSeconds }';
  r = await gql(`{ routine(id: "${R}") { folder { weeks currentWeek } exercises { ${RX} } w6: exercises(week: 6) { ${RX} } w2: exercises(week: 2) { ${RX} } weekChanges { fromWeek toWeek exercises { exercise { id } } } } }`);
  const pr = r.body.data?.routine;
  ok(pr?.folder.weeks === 8 && pr.folder.currentWeek === 3, 'a program folder has weeks and a current week ' + (r.body.errors ? JSON.stringify(r.body.errors) : ''));
  ok(pr.exercises[0].exercise.id === 'bicep-curl-barbell' && pr.w2[0].exercise.id === 'bicep-curl-barbell' && pr.w6[0].exercise.id === 'bicep-curl-dumbbell', 'exercises(week:) gives that week\'s list');
  ok(pr.weekChanges.length === 1 && pr.weekChanges[0].fromWeek === 5 && pr.weekChanges[0].toWeek === 8, 'weekChanges lists the weeks that differ');
  ok(pr.exercises[0].sets[0].restSeconds === 150 && pr.w6[0].sets[0].restSeconds === null, 'routine sets carry their own rest');
  r = await gql(`{ routineFolder(id: "${folder}") { weeks currentWeek } }`); ok(r.body.data.routineFolder.weeks === null && r.body.data.routineFolder.currentWeek === null, 'a normal folder has no weeks');
  r = await gql(`mutation($i: RoutineInput!) { updateRoutine(id: "${R}", input: $i) { title weekChanges { fromWeek } } }`, { i: { title: 'Arms v2', folderId: P, exercises: [{ exerciseId: 'concentration-curl' }] } });
  ok(r.body.data?.updateRoutine.title === 'Arms v2' && r.body.data.updateRoutine.weekChanges.length === 1, 'updateRoutine keeps the week changes');
  r = await gql(`mutation { createWorkout(input: { startTime: "2026-12-04T17:00:00Z", routineId: "${R}", programWeek: 3, exercises: [{ exerciseId: "bicep-curl-barbell", sets: [{ reps: 10, restSeconds: 240 }, { reps: 8 }] }] }) { id programWeek exercises { sets { restSeconds } } } }`);
  const pw = r.body.data?.createWorkout;
  ok(pw?.programWeek === 3 && pw.exercises[0].sets[0].restSeconds === 240 && pw.exercises[0].sets[1].restSeconds === null, 'workouts take a program week and per-set rest ' + (r.body.errors ? JSON.stringify(r.body.errors) : ''));
  r = await gql(`mutation { createWorkout(input: { startTime: "2026-12-04T17:00:00Z", exercises: [{ exerciseId: "bicep-curl-barbell", sets: [{ reps: 1, restSeconds: 4000 }] }] }) { id } }`);
  ok(code(r) === 'BAD_USER_INPUT', 'restSeconds over an hour -> BAD_USER_INPUT');
  await gql(`mutation { deleteWorkout(id: "${pw.id}") }`);
}

// ---- set weight rules and myo-reps
{
  const SX = 'sets { weightKg reps load { mode value } myo { kind count reps } myoReps }';
  r = await gql(`mutation($i: RoutineInput!) { createRoutine(input: $i) { id exercises { ${SX} } } }`, { i: { title: 'Rules', exercises: [{ exerciseId: 'bench-press-barbell', sets: [
    { weightKg: 60, reps: 8, myo: { kind: 'MINI_SETS', count: 3, reps: 4 } },
    { reps: 8, load: { mode: 'PERCENT', value: 50 } },
    { reps: 8, load: { mode: 'DELTA_KG', value: -2.5 }, myo: { kind: 'EXTRA_REPS', count: 2 } },
    { reps: 8, load: { mode: 'SAME' } },
    { reps: 8, load: { mode: 'RIR', value: 2 } },
  ] }] } });
  const rid = r.body.data?.createRoutine?.id;
  const rs = r.body.data?.createRoutine?.exercises[0].sets;
  ok(rs?.[0].myo?.kind === 'MINI_SETS' && rs[0].myo.count === 3 && rs[0].myo.reps === 4 && rs[0].load === null, 'routine set myo mini-sets ' + JSON.stringify(r.body.errors ?? ''));
  ok(rs?.[1].load?.mode === 'PERCENT' && rs[1].load.value === 50 && rs[2].load.mode === 'DELTA_KG' && rs[2].load.value === -2.5, 'percent and kg rules');
  ok(rs?.[2].myo?.kind === 'EXTRA_REPS' && rs[2].myo.count === 2 && rs[2].myo.reps === null, 'extra reps');
  ok(rs?.[3].load?.mode === 'SAME' && rs[3].load.value === null && rs[4].load.mode === 'RIR' && rs[4].load.value === 2 && rs[4].myoReps === null, 'same and RIR');
  const bad = async (set, what) => {
    const x = await gql(`mutation($i: RoutineInput!) { createRoutine(input: $i) { id } }`, { i: { title: 'Bad', exercises: [{ exerciseId: 'bench-press-barbell', sets: [set] }] } });
    ok(code(x) === 'BAD_USER_INPUT', what + ' -> BAD_USER_INPUT');
  };
  await bad({ load: { mode: 'RPE', value: 11 } }, 'RPE 11');
  await bad({ load: { mode: 'PERCENT' } }, 'percent without a value');
  await bad({ myo: { kind: 'MINI_SETS', count: 0 } }, 'zero mini-sets');
  await bad({ myoReps: [3] }, 'myoReps on a routine');
  r = await gql(`mutation { createWorkout(input: { startTime: "2026-12-05T17:00:00Z", exercises: [{ exerciseId: "bench-press-barbell", sets: [{ weightKg: 60, reps: 8, myoReps: [4, 3, 2] }, { weightKg: 90, reps: 6 }] }] }) { id volumeKg exercises { ${SX} } } }`);
  const ws = r.body.data?.createWorkout;
  ok(ws?.exercises[0].sets[0].myoReps?.join() === '4,3,2' && ws.exercises[0].sets[1].myoReps === null && ws.exercises[0].sets[0].myo === null, 'workout sets keep myoReps ' + JSON.stringify(r.body.errors ?? ''));
  r = await gql(`mutation { createWorkout(input: { startTime: "2026-12-05T17:00:00Z", exercises: [{ exerciseId: "bench-press-barbell", sets: [{ reps: 8, load: { mode: SAME } }] }] }) { id } }`);
  ok(code(r) === 'BAD_USER_INPUT', 'load on a workout -> BAD_USER_INPUT');
  await gql(`mutation { deleteWorkout(id: "${ws.id}") }`);
  await gql(`mutation { deleteRoutine(id: "${rid}") }`);
}

// ---- progressive overload
{
  r = await gql(`mutation($i: RoutineInput!) { createRoutine(input: $i) { id progression exercises { sets { reps repsMax } } } }`, { i: { title: 'Prog', progression: true, exercises: [{ exerciseId: 'bench-press-barbell', sets: [{ weightKg: 60, reps: 8, repsMax: 12 }, { reps: 10 }] }] } });
  const pr = r.body.data?.createRoutine;
  ok(pr?.progression === true && pr.exercises[0].sets[0].repsMax === 12 && pr.exercises[0].sets[1].repsMax === null, 'routine progression and rep ranges ' + JSON.stringify(r.body.errors ?? ''));
  r = await gql(`mutation { updateRoutine(id: "${pr.id}", input: { title: "Prog 2" }) { progression } }`);
  ok(r.body.data?.updateRoutine.progression === true, 'an update without progression keeps it');
  r = await gql(`mutation { updateRoutine(id: "${pr.id}", input: { title: "Prog 2", progression: false }) { progression } }`);
  ok(r.body.data?.updateRoutine.progression === false, 'progression can be turned off');
  r = await gql(`mutation { createRoutine(input: { title: "Bad", exercises: [{ exerciseId: "bench-press-barbell", sets: [{ reps: 12, repsMax: 8 }] }] }) { id } }`);
  ok(code(r) === 'BAD_USER_INPUT', 'repsMax under reps -> BAD_USER_INPUT');
  r = await gql(`mutation { createWorkout(input: { startTime: "2026-12-05T17:00:00Z", exercises: [{ exerciseId: "bench-press-barbell", sets: [{ reps: 8, repsMax: 12 }] }] }) { id } }`);
  ok(code(r) === 'BAD_USER_INPUT', 'repsMax on a workout -> BAD_USER_INPUT');
  r = await gql(`{ routineFolders(pageSize: 5) { items { progression } } }`);
  ok(r.body.data?.routineFolders.items.every((f) => f.progression === false), 'folders report progression');
  await gql(`mutation { deleteRoutine(id: "${pr.id}") }`);
}

// ---- archived folders
{
  const F = crypto.randomUUID();
  await db.exec(`set role authenticated; select set_config('request.jwt.claim.sub', '${A}', false);`);
  await db.query('select sync_push($1)', [{ folders: [{ id: F, name: 'Old Split', position: 9, archived_at: '2026-12-01T10:00:00Z' }] }]);
  await db.exec('reset role');
  r = await gql(`{ routineFolder(id: "${F}") { archivedAt } }`);
  ok(r.body.data?.routineFolder.archivedAt === '2026-12-01T10:00:00.000Z', 'archivedAt ' + JSON.stringify(r.body.errors ?? ''));
  const all = (await gql('{ routineFolders(pageSize: 100) { totalCount } }')).body.data.routineFolders.totalCount;
  const arch = (await gql('{ routineFolders(pageSize: 100, filter: { archived: true }) { totalCount items { id } } }')).body.data.routineFolders;
  const used = (await gql('{ routineFolders(pageSize: 100, filter: { archived: false }) { totalCount items { id } } }')).body.data.routineFolders;
  ok(arch.totalCount === 1 && arch.items[0].id === F && used.totalCount === all - 1 && !used.items.some((x) => x.id === F), 'filter by archived');
  r = await gql(`mutation { updateRoutineFolder(id: "${F}", input: { title: "Old Split 2" }) { title archivedAt } }`);
  ok(r.body.data?.updateRoutineFolder.archivedAt != null, 'renaming over the API keeps it archived');
  r = await gql(`{ routineFolder(id: "${folder}") { archivedAt } }`); ok(r.body.data.routineFolder.archivedAt === null, 'a folder in use has no archivedAt');
}

// ---- gyms
{
  const G = `id title index unit barWeight plates { size pairs } weightSteps { equipment steps { min max tiers { step upTo } } }
    machines { id title kind startingWeight sides maxWeight steps { min max tiers { step upTo } } } exerciseMachines { exerciseId machineId }`;
  let r = await gql(`mutation { createGym(input: { title: "Main" }) { ${G} } }`);
  const g = r.body.data?.createGym;
  ok(g && g.unit === 'LB' && g.barWeight === 45 && g.plates.map((p) => p.size).join() === '45,35,25,10,5,2.5' && g.weightSteps.length === 0, 'createGym fills in the defaults ' + JSON.stringify(r.body.errors ?? ''));
  r = await gql(`mutation($i: GymInput!) { updateGym(id: "${g.id}", input: $i) { ${G} } }`, { i: {
    plates: [{ size: 2.5 }, { size: 45, pairs: 6 }],
    weightSteps: [{ equipment: 'DUMBBELL', steps: { min: 5, max: 150, tiers: [{ step: 5 }, { step: 2.5, upTo: 30 }] } }],
    machines: [{ title: 'Leg press #2', kind: 'PLATE_LOADED', startingWeight: 118 }, { title: 'Pec deck', kind: 'STACK', steps: { min: 15, max: 225, tiers: [{ step: 15 }] } }],
  } });
  const u = r.body.data?.updateGym;
  ok(u && u.title === 'Main' && u.barWeight === 45, 'updateGym keeps what it isn’t sent ' + JSON.stringify(r.body.errors ?? ''));
  ok(u && u.plates[0].size === 45 && u.plates[0].pairs === 6 && u.plates[1].pairs === null, 'plates sorted, pairs optional');
  ok(u && JSON.stringify(u.weightSteps[0]) === JSON.stringify({ equipment: 'DUMBBELL', steps: { min: 5, max: 150, tiers: [{ step: 2.5, upTo: 30 }, { step: 5, upTo: null }] } }), 'tiers sorted; the last one is open');
  const [lp, deck] = u?.machines ?? [];
  ok(lp?.kind === 'PLATE_LOADED' && lp.startingWeight === 118 && lp.sides === 2 && lp.steps === null && deck?.kind === 'STACK' && deck.steps.max === 225 && deck.startingWeight === null, 'machines both kinds');
  r = await gql(`mutation { updateGym(id: "${g.id}", input: { exerciseMachines: [{ exerciseId: "leg-press-machine", machineId: "${lp.id}" }] }) { machines { id } exerciseMachines { exerciseId machineId } } }`);
  ok(r.body.data?.updateGym.machines.length === 2 && r.body.data.updateGym.exerciseMachines[0].machineId === lp.id, 'assign a machine to an exercise');
  // Replacing the machines without the leg press drops its exercise.
  r = await gql(`mutation { updateGym(id: "${g.id}", input: { machines: [{ id: "${deck.id}", title: "Pec deck", kind: STACK, steps: { min: 15, tiers: [{ step: 15 }] } }] }) { machines { id title } exerciseMachines { exerciseId } } }`);
  ok(r.body.data?.updateGym.machines[0].id === deck.id && r.body.data.updateGym.exerciseMachines.length === 0, 'kept machines keep their ids; removed ones free their exercises');
  // The app reads the same config.
  const row = await rpc('api_gym', { uid: A, gid: g.id });
  ok(row.config.steps.dumbbell.tiers[0].upTo === 30 && row.config.machines[0].kind === 'stack' && row.config.unit === 'lbs', 'stored in the shape the app syncs');
  for (const [input, what] of [
    ['{ exerciseMachines: [{ exerciseId: "x", machineId: "00000000-0000-0000-0000-000000000000" }] }', 'unknown machine'],
    ['{ weightSteps: [{ equipment: CABLE, steps: { min: 10, max: 5, tiers: [{ step: 5 }] } }] }', 'max below min'],
    ['{ weightSteps: [{ equipment: CABLE, steps: { min: 0, tiers: [{ step: 5 }, { step: 10 }] } }] }', 'two open-ended tiers'],
    ['{ machines: [{ title: "Stack", kind: STACK }] }', 'stack without steps'],
    ['{ machines: [{ title: "Sled", kind: PLATE_LOADED, sides: 3 }] }', 'sides 3'],
    ['{ plates: [{ size: 45, pairs: 1.5 }] }', 'half a pair'],
    ['{ title: "" }', 'empty title'],
  ]) {
    r = await gql(`mutation { updateGym(id: "${g.id}", input: ${input}) { id } }`);
    ok(r.body.errors?.length && !r.body.data?.updateGym, 'rejects ' + what);
  }
  r = await gql(`mutation { createGym(input: { title: "Home", unit: KG, index: 1 }) { unit barWeight plates { size } } }`);
  ok(r.body.data?.createGym.unit === 'KG' && r.body.data.createGym.barWeight === 20 && r.body.data.createGym.plates.length === 7, 'kg defaults');
  r = await gql(`mutation { createGym(input: { index: 2 }) { id } }`); ok(code(r) === 'BAD_USER_INPUT', 'createGym needs a title');
  r = await gql('{ gyms { totalCount items { title } } }'); ok(r.body.data?.gyms.totalCount === 2 && r.body.data.gyms.items.map((x) => x.title).join() === 'Main,Home', 'gyms in order');
  r = await gql('{ gyms(filter: { search: "hom" }) { totalCount } }'); ok(r.body.data?.gyms.totalCount === 1, 'gym search');
  r = await gql('{ gyms { totalCount } }', undefined, { key: keyB }); ok(r.body.data?.gyms.totalCount === 0, "B doesn't see A's gyms");
  r = await gql(`{ gym(id: "${g.id}") { id } }`, undefined, { key: keyB }); ok(r.body.data?.gym === null, "B can't read A's gym");
  r = await gql(`mutation { updateGym(id: "${g.id}", input: { title: "Mine" }) { id } }`, undefined, { key: keyB }); ok(code(r) === 'NOT_FOUND', "B can't change A's gym");
  r = await gql(`mutation { deleteGym(id: "${g.id}") }`, undefined, { key: keyB }); ok(code(r) === 'NOT_FOUND', "B can't delete A's gym");
  r = await gql(`mutation { deleteGym(id: "${g.id}") }`); ok(r.body.data?.deleteGym === true, 'deleteGym');
  r = await gql(`{ gym(id: "${g.id}") { id } }`); ok(r.body.data?.gym === null, 'a deleted gym is gone');
}

// ---- errors never leak internals
const leaky = createHandler({ rpc: async (fn, args) => { if (fn === 'api_workouts') throw new Error('connection to 10.0.0.5 refused'); return rpc(fn, args); }, log: () => {} });
r = await (async () => { const res = await leaky(new Request('https://ironwood.test/api/graphql', { method: 'POST', headers: { 'content-type': 'application/json', 'api-key': keyA }, body: JSON.stringify({ query: '{ workoutCount }' }) })); return { body: await res.json() }; })();
ok(r.body.errors[0].message === 'internal error' && !JSON.stringify(r.body).includes('10.0.0.5'), 'unexpected errors are masked');

// ---- revoked keys and rate limit
await db.query(`update api_keys set revoked_at = now() where user_id = $1`, [B]);
r = await gql('{ me { id } }', undefined, { key: keyB }); ok(r.status === 401, 'revoked key -> 401');
await db.query(`update api_usage set hits = $1`, [RATE_LIMIT_PER_MINUTE]);
r = await gql('{ me { id } }'); ok(r.status === 429 && Number(r.headers.get('retry-after')) > 0 && code(r) === 'RATE_LIMITED', 'rate limited -> 429');

// ---- the in-app explorer signs in with the user's session instead of a key
{
  const viaSession = createHandler({ rpc, log: (e) => logged.push(e), verifySession: async (t) => (t === 'good.session.jwt' ? B : null) });
  const asSession = async (token, extra = {}) => {
    const res = await viaSession(new Request('https://ironwood.test/api/graphql', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, ...extra }, body: JSON.stringify({ query: '{ me { id } }' }),
    }));
    return { status: res.status, body: await res.json() };
  };
  let s = await asSession('good.session.jwt');
  ok(s.status === 200 && s.body.data.me.id === B, 'a valid session token acts as its user');
  s = await asSession('bad.session.jwt');
  ok(s.status === 401 && s.body.errors[0].extensions.code === 'UNAUTHENTICATED', 'an invalid session token -> 401');
  s = await asSession('good.session.jwt', { 'api-key': 'iw_' + '0'.repeat(48) });
  ok(s.status === 401, 'an api-key header always takes precedence over a session');
  r = await gql('{ me { id } }', undefined, { key: null, headers: { authorization: 'Bearer good.session.jwt' } });
  ok(r.status === 401, 'without verifySession (no Supabase), session tokens are refused');
}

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
ok(logged.length === 0, 'no unexpected server errors were logged' + (logged.length ? ': ' + logged.map(String).join('; ') : ''));

