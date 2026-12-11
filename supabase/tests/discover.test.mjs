// Discover: publishing, ratings, reports, adds and admin hiding, and who can see what.
// Run: npm run test:db
import { createDb } from './setup.mjs';
const db = await createDb({ quiet: true });
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
const C = '33333333-3333-3333-3333-333333333333', D = '44444444-4444-4444-4444-444444444444';
const ADMIN = '55555555-5555-5555-5555-555555555555';
await db.exec(`insert into auth.users values ('${A}','a@x'),('${B}','b@x'),('${C}','c@x'),('${D}','d@x'),('${ADMIN}','e@x');
  insert into app_admins values ('${ADMIN}');
  update profiles set display_name = 'Alex' where id = '${A}';`);
const as = async (uid, sql, params) => {
  await db.exec(uid ? `set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`
    : `set role anon; select set_config('request.jwt.claim.sub', '', false);`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role;'); }
};
const fails = async (uid, sql, params) => { try { await as(uid, sql, params); return null; } catch (e) { return e.message; } };
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };

const content = { format: 'ironwood-pack', version: 1, title: 'My PPL', routines: [{ title: 'Push', exercises: [{ exercise: 'Bench Press (Barbell)', sets: [{ reps: 8 }] }] }] };
const pack = { title: 'My PPL', description: 'Push pull legs', goal: 'hypertrophy', level: 'intermediate', days_per_week: 6, equipment: ['barbell', 'dumbbell'], content };

// official packs exist and anyone can read them
let r = await as(null, 'select count(*)::int n from packs where official');
ok(r.rows[0].n >= 6, `anon sees the official packs (${r.rows[0].n})`);

// publish
const pid = (await as(A, 'select publish_pack($1) id', [pack])).rows[0].id;
r = await as(B, 'select title, author_name, author_id, routine_count, equipment, official from packs where id = $1', [pid]);
ok(r.rows[0]?.author_name === 'Alex' && r.rows[0].author_id === A && r.rows[0].routine_count === 1 && !r.rows[0].official, 'A publishes; B sees it with the author name');
ok(r.rows[0]?.equipment.join() === 'barbell,dumbbell', 'equipment kept');
r = await as(null, 'select count(*)::int n from packs where id = $1', [pid]); ok(r.rows[0].n === 1, 'anon can browse community packs');
ok(!!(await fails(null, 'select publish_pack($1)', [pack])), 'anon cannot publish');
ok((await fails(A, 'select publish_pack($1)', [{ ...pack, content: { routines: [] } }]))?.includes('1 to 30'), 'a pack needs routines');
ok(!!(await fails(A, `insert into packs (title, routine_count, content) values ('x', 1, '{}')`)), 'clients cannot insert packs directly');
ok(!!(await fails(A, 'update packs set add_count = 999 where id = $1', [pid])), 'clients cannot edit counts');

// update own; not someone else's
await as(A, 'select publish_pack($1)', [{ ...pack, id: pid, title: 'PPL v2' }]);
r = await db.query('select title from packs where id = $1', [pid]); ok(r.rows[0].title === 'PPL v2', 'author can update their pack');
ok((await fails(B, 'select publish_pack($1)', [{ ...pack, id: pid, title: 'hacked' }]))?.includes('not your pack'), 'B cannot overwrite A pack');

// ratings
ok((await fails(A, 'select rate_pack($1, 5)', [pid]))?.includes('own pack'), 'cannot rate your own pack');
await as(B, 'select rate_pack($1, 5)', [pid]);
r = await as(C, 'select rate_pack($1, 2) avg', [pid]); ok(Number(r.rows[0].avg) === 3.5, 'average of 5 and 2 is 3.5');
await as(C, 'select rate_pack($1, 4)', [pid]);
r = await db.query('select rating_count, rating_avg from packs where id = $1', [pid]);
ok(r.rows[0].rating_count === 2 && Number(r.rows[0].rating_avg) === 4.5, 're-rating replaces, not adds');
await as(C, 'select rate_pack($1, null)', [pid]);
r = await db.query('select rating_count, rating_avg from packs where id = $1', [pid]);
ok(r.rows[0].rating_count === 1 && Number(r.rows[0].rating_avg) === 5, 'clearing a rating');
ok(!!(await fails(B, 'select rate_pack($1, 6)', [pid])), 'stars are 1 to 5');
r = await as(B, 'select stars from pack_ratings'); ok(r.rows.length === 1 && r.rows[0].stars === 5, 'you see your own rating');
r = await as(C, 'select count(*)::int n from pack_ratings'); ok(r.rows[0].n === 0, 'and only yours');

// adds
await as(B, 'select pack_added($1)', [pid]); await as(B, 'select pack_added($1)', [pid]); await as(C, 'select pack_added($1)', [pid]);
await as(null, 'select pack_added($1)', [pid]);
r = await db.query('select add_count from packs where id = $1', [pid]); ok(r.rows[0].add_count === 2, 'adds count once per person; anon adds are not counted');

// reports and auto-hide
await as(B, `select report_pack($1, 'spam')`, [pid]); await as(B, `select report_pack($1, 'spam again')`, [pid]);
await as(C, `select report_pack($1, '')`, [pid]);
r = await db.query('select report_count, hidden_at from packs where id = $1', [pid]); ok(r.rows[0].report_count === 2 && !r.rows[0].hidden_at, 'two reports: still visible');
ok(!!(await fails(B, 'select * from pack_reports')), 'clients cannot read reports');
await as(D, `select report_pack($1, 'bad')`, [pid]);
r = await db.query('select hidden_at from packs where id = $1', [pid]); ok(!!r.rows[0].hidden_at, 'three reports hide it');
r = await as(B, 'select count(*)::int n from packs where id = $1', [pid]); ok(r.rows[0].n === 0, 'hidden from others');
r = await as(A, 'select count(*)::int n from packs where id = $1', [pid]); ok(r.rows[0].n === 1, 'the author still sees it');
r = await as(ADMIN, 'select count(*)::int n from packs where id = $1', [pid]); ok(r.rows[0].n === 1, 'admins still see it');
ok(!!(await fails(D, 'select rate_pack($1, 1)', [pid])), 'hidden packs cannot be rated');
const off = (await db.query('select id from packs where official limit 1')).rows[0].id;
ok(!!(await fails(B, `select report_pack($1, 'x')`, [off])), 'official packs cannot be reported');

// admin
ok((await fails(B, 'select * from reported_packs()'))?.includes('admins only'), 'only admins list reports');
r = await as(ADMIN, 'select * from reported_packs()');
ok(r.rows.length === 1 && r.rows[0].report_count === 3 && r.rows[0].reasons.includes('bad') && r.rows[0].reasons.includes('spam'), 'admin sees the reasons');
r = await as(ADMIN, 'select is_admin() a'); ok(r.rows[0].a === true, 'is_admin for an admin');
r = await as(B, 'select is_admin() a'); ok(r.rows[0].a === false, 'and not for others');
ok(!!(await fails(B, 'select set_pack_hidden($1, false)', [pid])), 'B cannot unhide');
await as(ADMIN, 'select set_pack_hidden($1, false)', [pid]);
r = await as(B, 'select report_count from packs where id = $1', [pid]); ok(r.rows[0]?.report_count === 0, 'admin unhides; reports cleared');
await as(ADMIN, 'select set_pack_hidden($1, true)', [pid]);
r = await as(B, 'select count(*)::int n from packs where id = $1', [pid]); ok(r.rows[0].n === 0, 'admin hides');
r = await as(B, 'select delete_pack($1) d', [off]); ok(r.rows[0].d === false, 'others cannot delete official packs');

// delete
r = await as(B, 'select delete_pack($1) d', [pid]); ok(r.rows[0].d === false, 'B cannot delete A pack');
r = await as(A, 'select delete_pack($1) d', [pid]); ok(r.rows[0].d === true, 'author deletes their pack');
r = await db.query('select count(*)::int n from pack_ratings'); ok(r.rows[0].n === 0, 'ratings go with it');

// admins look after the official packs
const offContent = { ...content, title: 'Better PPL' };
ok((await fails(B, 'select publish_pack($1)', [{ ...pack, id: off, title: 'hijack' }]))?.includes('not your pack'), 'others cannot edit official packs');
await as(ADMIN, 'select publish_pack($1)', [{ ...pack, id: off, title: 'Better PPL', content: offContent }]);
r = await db.query('select title, official, author_id, author_name, content from packs where id = $1', [off]);
ok(r.rows[0].title === 'Better PPL' && r.rows[0].official && r.rows[0].author_id === null && r.rows[0].author_name === 'Ironwood' && r.rows[0].content.title === 'Better PPL', 'an admin edits an official pack; it stays official, by Ironwood');
ok((await fails(B, 'select publish_pack($1)', [{ ...pack, official: true }]))?.includes('only admins'), 'others cannot publish official packs');
const newOff = (await as(ADMIN, 'select publish_pack($1) id', [{ ...pack, title: 'Kettlebell Basics', official: true }])).rows[0].id;
r = await as(null, 'select official, author_id, author_name from packs where id = $1', [newOff]);
ok(r.rows[0]?.official && r.rows[0].author_id === null && r.rows[0].author_name === 'Ironwood', 'an admin publishes a new official pack');
await as(ADMIN, 'select set_pack_hidden($1, true)', [off]);
r = await as(B, 'select count(*)::int n from packs where id = $1', [off]); ok(r.rows[0].n === 0, 'an admin hides an official pack');
r = await as(ADMIN, 'select count(*)::int n from reported_packs() where id = $1', [off]); ok(r.rows[0].n === 1, 'and finds it again in the reported & hidden list');
await as(ADMIN, 'select set_pack_hidden($1, false)', [off]);
r = await as(B, 'select count(*)::int n from packs where id = $1', [off]); ok(r.rows[0].n === 1, 'and unhides it');
r = await as(ADMIN, 'select delete_pack($1) d', [newOff]); ok(r.rows[0].d === true, 'an admin deletes an official pack');
const { execFileSync } = await import('node:child_process');
const tmp = `${process.env.TMPDIR ?? '/tmp'}/official-packs-rerun.sql`;
execFileSync('node', [new URL('../../tools/official-packs.ts', import.meta.url).pathname, tmp]);
await db.exec((await import('node:fs')).readFileSync(tmp, 'utf8'));
r = await db.query('select title from packs where id = $1', [off]); ok(r.rows[0].title === 'Better PPL', 'a later official-packs migration leaves app edits alone');

// rate limit
for (let i = 0; i < 10; i++) await as(B, 'select publish_pack($1)', [{ ...pack, title: 'P' + i }]);
ok((await fails(B, 'select publish_pack($1)', [pack]))?.includes('10 packs a day'), 'up to 10 packs a day');
