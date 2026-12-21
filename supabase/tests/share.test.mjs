// Share links: make, refresh, read by link, turn off; who can do what.
// Run: npm run test:db
import { createDb } from './setup.mjs';
const db = await createDb({ quiet: true });
const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
await db.exec(`insert into auth.users values ('${A}','a@x'),('${B}','b@x');
  update profiles set display_name = 'Alex' where id = '${A}';`);
const as = async (uid, sql, params) => {
  await db.exec(uid ? `set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);`
    : `set role anon; select set_config('request.jwt.claim.sub', '', false);`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role;'); }
};
const fails = async (uid, sql, params) => { try { await as(uid, sql, params); return null; } catch (e) { return e.message; } };
const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };

const pack = (title, n = 1) => ({ format: 'ironwood-pack', version: 1, title, weeks: 4, routines: Array.from({ length: n }, (_, i) => ({ title: 'R' + i, exercises: [] })) });

const id = (await as(A, "select share_link('folder', 'f1', $1) id", [pack('Block')])).rows[0].id;
ok(/^[A-Za-z0-9_-]{12}$/.test(id), 'a 12-character link id: ' + id);
let r = (await as(null, 'select get_share_link($1) l', [id])).rows[0].l;
ok(r.title === 'Block' && r.kind === 'folder' && r.from === 'Alex' && r.content.weeks === 4 && r.mine === false, 'anyone with the link reads it, with who shared it');
r = (await as(A, 'select get_share_link($1) l', [id])).rows[0].l;
ok(r.mine === true, 'the sharer sees it is theirs');
ok((await as(B, "select get_share_link('nope-nope-12') l")).rows[0].l === null, 'an unknown link: nothing');

const again = (await as(A, "select share_link('folder', 'f1', $1) id", [pack('Block v2', 3)])).rows[0].id;
r = (await as(B, 'select get_share_link($1) l', [id])).rows[0].l;
ok(again === id && r.title === 'Block v2' && r.content.routines.length === 3, 'sharing again keeps the link and updates it');
const other = (await as(B, "select share_link('folder', 'f1', $1) id", [pack('Mine')])).rows[0].id;
ok(other !== id, "someone else's folder with the same id gets its own link");
r = (await as(null, 'select get_share_link($1) l', [id])).rows[0].l;
ok(r.title === 'Block v2', "and doesn't touch A's");

ok(!!(await fails(null, "select share_link('routine', 'r1', $1)", [pack('x')])), 'signed out: cannot share');
ok((await fails(A, "select share_link('routine', 'r1', $1)", [{ routines: [] }]))?.includes('1 to 30'), 'needs a routine');
ok((await fails(A, "select share_link('workout', 'r1', $1)", [pack('x')]))?.includes('routine or a folder'), 'kind is checked');
ok(!!(await fails(B, 'select * from share_links')), 'the table is not readable');
ok(!!(await fails(A, "insert into share_links (id, owner_id, kind, source_id, title, content) values ('abcdefghijkl', $1, 'routine', 'x', 'x', '{}')", [A])), 'or writable');
r = (await as(A, "select share_link('routine', 'r9', $1) id", [{ title: '  ', routines: [{ title: 'Push', exercises: [] }] }])).rows[0].id;
ok((await as(null, 'select get_share_link($1) l', [r])).rows[0].l.title === 'Routines', 'a blank title gets a default');

ok((await as(B, "select unshare_link('f1') x")).rows[0].x === true && (await as(null, 'select get_share_link($1) l', [id])).rows[0].l !== null, "B turning off B's link leaves A's");
ok((await as(A, "select unshare_link('f1') x")).rows[0].x === true, 'A turns off their link');
ok((await as(null, 'select get_share_link($1) l', [id])).rows[0].l === null, 'then it reads as gone');
ok((await as(A, "select unshare_link('f1') x")).rows[0].x === false, 'turning it off twice: false');
