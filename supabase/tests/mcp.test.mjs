// The MCP connector end to end: OAuth (discovery, registration, consent, PKCE token exchange)
// and every tool, with the real handlers against every migration in an in-memory Postgres.
// Run: npm run test:db
import fs from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { createDb } from './setup.mjs';
import { createMcpHandler } from '../../api/_lib/mcp.js';
import { createOAuthHandler, redirectOk } from '../../api/_lib/oauth.js';
import { bundle } from '../../tools/bundle-api-lib.mjs';

const ok = (c, m) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
ok((await bundle()) === fs.readFileSync(new URL('../../api/_lib/packlib.gen.js', import.meta.url), 'utf8'), 'api/_lib/packlib.gen.js is up to date (if not: node tools/bundle-api-lib.mjs)');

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
const as = async (uid, sql, params) => {
  await db.exec(uid ? `set role authenticated; select set_config('request.jwt.claim.sub', '${uid}', false);` : 'set role anon');
  try { return (await db.query(sql, params)).rows[0]; } finally { await db.exec('reset role;'); }
};
const fails = async (uid, sql, params) => { try { await as(uid, sql, params); return null; } catch (e) { return e.message; } };
const logged = [];
const oauth = createOAuthHandler({ rpc, log: (e) => logged.push(e) });
const mcp = createMcpHandler({ rpc, log: (e) => logged.push(e) });
const ORIGIN = 'https://ironwood.test';
const res = async (p) => { const r = await p; const t = await r.text(); return { status: r.status, headers: r.headers, body: t ? JSON.parse(t) : null }; };

// ---- discovery
let r = await res(oauth(new Request(`${ORIGIN}/.well-known/oauth-protected-resource`)));
ok(r.status === 200 && r.body.resource === `${ORIGIN}/api/mcp` && r.body.authorization_servers[0] === ORIGIN, 'protected resource metadata');
r = await res(oauth(new Request(`${ORIGIN}/api/oauth?r=metadata`)));
ok(r.body.authorization_endpoint === `${ORIGIN}/connect` && r.body.token_endpoint === `${ORIGIN}/api/oauth/token` && r.body.code_challenge_methods_supported.includes('S256'), 'authorization server metadata (via ?r=)');
r = await res(mcp(new Request(`${ORIGIN}/api/mcp`, { method: 'POST', body: '{}' })));
ok(r.status === 401 && r.headers.get('www-authenticate')?.includes(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`), 'no token: 401 pointing at the metadata');

// ---- registration
ok(redirectOk('https://claude.ai/api/mcp/auth_callback') && redirectOk('http://localhost:6274/cb') && redirectOk('cursor://anysphere/cb'), 'https, localhost and app redirects are fine');
ok(!redirectOk('http://evil.example/cb') && !redirectOk('javascript:alert(1)') && !redirectOk('https://x.test/#frag'), 'plain http, javascript: and fragments are not');
const register = (body) => res(oauth(new Request(`${ORIGIN}/api/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })));
r = await register({ client_name: 'Bad', redirect_uris: ['http://evil.example/cb'] });
ok(r.status === 400 && r.body.error === 'invalid_redirect_uri', 'bad redirect refused');
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
r = await register({ client_name: 'Claude', redirect_uris: [REDIRECT] });
ok(r.status === 201 && r.body.client_id.startsWith('iwc_') && r.body.token_endpoint_auth_method === 'none', 'client registered');
const CID = r.body.client_id;

// ---- consent (the app, as the signed-in person)
ok(!!(await fails(null, 'select oauth_client_info($1, $2)', [CID, REDIRECT])), 'anon cannot look up clients');
let row = await as(A, 'select oauth_client_info($1, $2) i', [CID, REDIRECT]);
ok(row.i.name === 'Claude' && row.i.redirect_ok === true, 'the consent screen gets the client name');
row = await as(A, 'select oauth_client_info($1, $2) i', [CID, 'https://evil.example/cb']);
ok(row.i.redirect_ok === false, 'and knows an unregistered redirect');
ok(!!(await fails(A, 'select oauth_take_code($1, $2, $3)', ['x', CID, REDIRECT])), 'the app cannot redeem codes itself');
ok(!!(await fails(A, 'select oauth_issue_key($1, $2)', [A, CID])), 'or mint connector keys');
const pkce = () => {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
};
const authorize = async (uid, challenge, redirect = REDIRECT) => (await as(uid, 'select oauth_authorize($1, $2, $3) c', [CID, redirect, challenge])).c;
ok((await fails(A, 'select oauth_authorize($1, $2, $3)', [CID, 'https://evil.example/cb', pkce().challenge]))?.includes('unknown client or redirect'), 'authorize refuses other redirects');
ok((await fails(A, 'select oauth_authorize($1, $2, $3)', [CID, REDIRECT, 'short']))?.includes('PKCE'), 'authorize needs a PKCE challenge');
ok(!!(await fails(null, 'select oauth_authorize($1, $2, $3)', [CID, REDIRECT, pkce().challenge])), 'anon cannot authorize');

// ---- token exchange
const token = (f) => res(oauth(new Request(`${ORIGIN}/api/oauth?r=token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(f).toString() })));
let p1 = pkce();
let code = await authorize(A, p1.challenge);
r = await token({ grant_type: 'authorization_code', code, code_verifier: pkce().verifier, client_id: CID, redirect_uri: REDIRECT });
ok(r.status === 400 && r.body.error === 'invalid_grant', 'wrong PKCE verifier refused');
r = await token({ grant_type: 'authorization_code', code, code_verifier: p1.verifier, client_id: CID, redirect_uri: REDIRECT });
ok(r.status === 400 && r.body.error === 'invalid_grant', 'and the code is spent after a failed try');
p1 = pkce();
code = await authorize(A, p1.challenge);
r = await token({ grant_type: 'authorization_code', code, code_verifier: p1.verifier, client_id: 'iwc_other', redirect_uri: REDIRECT });
ok(r.body.error === 'invalid_grant', 'a code only works for its own client');
code = await authorize(A, p1.challenge);
r = await token({ grant_type: 'authorization_code', code, code_verifier: p1.verifier, client_id: CID, redirect_uri: REDIRECT });
ok(r.status === 200 && /^iw_[0-9a-f]{48}$/.test(r.body.access_token) && r.body.token_type === 'Bearer', 'code + verifier → token');
const tokA1 = r.body.access_token;
r = await token({ grant_type: 'authorization_code', code, code_verifier: p1.verifier, client_id: CID, redirect_uri: REDIRECT });
ok(r.body.error === 'invalid_grant', 'codes work once');
r = await token({ grant_type: 'refresh_token', refresh_token: 'x' });
ok(r.body.error === 'unsupported_grant_type', 'no refresh tokens (tokens do not expire)');
await db.exec(`update oauth_codes set expires_at = now() - interval '1 minute'`);
const p2 = pkce();
code = await authorize(A, p2.challenge);
await db.exec(`update oauth_codes set expires_at = now() - interval '1 second' where used_at is null`);
r = await token({ grant_type: 'authorization_code', code, code_verifier: p2.verifier, client_id: CID, redirect_uri: REDIRECT });
ok(r.body.error === 'invalid_grant', 'expired codes are refused');
code = await authorize(A, p2.challenge);
r = await token({ grant_type: 'authorization_code', code, code_verifier: p2.verifier, client_id: CID, redirect_uri: REDIRECT });
const tokA = r.body.access_token;
ok(tokA && tokA !== tokA1, 'connecting again gives a new token');
row = await as(A, `select count(*) filter (where revoked_at is null)::int live, count(*)::int total, max(name) filter (where revoked_at is null) name from api_keys`);
ok(row.live === 1 && row.total === 2 && row.name === 'Claude (connector)', 'and revokes the old one; the key is named after the app');
const pB = pkce();
code = await authorize(B, pB.challenge);
const tokB = (await token({ grant_type: 'authorization_code', code, code_verifier: pB.verifier, client_id: CID, redirect_uri: REDIRECT })).body.access_token;

// ---- MCP
let n = 0;
const call = async (method, params, tok = tokA, extra = {}) => res(mcp(new Request(`${ORIGIN}/api/mcp`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${tok}` },
  body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, ...(params ? { params } : {}), ...extra }),
})));
const tool = async (name, args, tok) => {
  const x = await call('tools/call', { name, arguments: args }, tok);
  return { text: x.body.result?.content?.[0]?.text ?? '', isError: !!x.body.result?.isError, error: x.body.error };
};
r = await call('tools/list', null, tokA1);
ok(r.status === 401 && r.headers.get('www-authenticate')?.includes('invalid_token'), 'a revoked token is refused');
r = await call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
ok(r.status === 200 && r.body.result.protocolVersion === '2025-06-18' && r.body.result.serverInfo.name === 'ironwood' && r.body.result.capabilities.tools, 'initialize');
r = await call('initialize', { protocolVersion: '1999-01-01' });
ok(r.body.result.protocolVersion === '2025-06-18', 'unknown protocol version: offers the latest');
r = await res(mcp(new Request(`${ORIGIN}/api/mcp`, { method: 'POST', headers: { authorization: `Bearer ${tokA}` }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) })));
ok(r.status === 202 && r.body === null, 'notifications get 202, no body');
r = await call('ping'); ok(r.body.result && Object.keys(r.body.result).length === 0, 'ping');
r = await res(mcp(new Request(`${ORIGIN}/api/mcp`, { headers: { authorization: `Bearer ${tokA}` } })));
ok(r.status === 405, 'GET: no event stream');
r = await call('tools/list');
const names = r.body.result.tools.map((t) => t.name);
ok(['search_exercises', 'list_routines', 'get_routine', 'recent_workouts', 'get_pack_format', 'add_routines'].every((x) => names.includes(x)), 'tools/list: ' + names.join(', '));
ok(r.body.result.tools.every((t) => t.inputSchema?.type === 'object' && t.description && t.annotations), 'every tool has a schema, description and annotations');
ok(r.body.result.tools.find((t) => t.name === 'add_routines').annotations.readOnlyHint === false && r.body.result.tools.find((t) => t.name === 'list_routines').annotations.readOnlyHint === true, 'read-only hints');
r = await call('nope/nope'); ok(r.body.error?.code === -32601, 'unknown method');
let t = await tool('nope', {}); ok(t.error?.code === -32602, 'unknown tool');

t = await tool('search_exercises', { query: 'lateral raise' });
ok(t.text.includes('Lateral Raise (Dumbbell) [') && !t.isError, 'search_exercises by name');
t = await tool('search_exercises', { muscle: 'hamstrings', limit: 5 });
ok(t.text.split('\n').length === 6, 'search_exercises by muscle, limited');
t = await tool('search_exercises', { muscle: 'wings' });
ok(t.isError, 'a bad muscle is an error message, not a crash: ' + t.text.slice(0, 60));
t = await tool('get_pack_format', {}); ok(t.text.includes('"format": "ironwood-pack"'), 'get_pack_format');
t = await tool('list_routines', {}); ok(t.text === 'No routines yet.', 'list_routines when empty');
t = await tool('recent_workouts', {}); ok(t.text.startsWith('No workouts'), 'recent_workouts when empty');

const pack = {
  title: 'AI Push Pull',
  routines: [
    { title: 'Push', notes: 'Chest focus', exercises: [
      { exercise: 'Barbell Bench Press', sets: [{ type: 'warmup', reps: 10 }, { reps: 6, repsMax: 8 }, { reps: 6, repsMax: 8 }], restSeconds: 150 },
      { exercise: 'Lateral Raise (Dumbbell)', superset: 'A', sets: 3, reps: '12-15' },
      { exercise: 'Triceps Rope Pushdown', superset: 'A', sets: 3, reps: 12 },
      { exercise: 'Zercher Hold Press', sets: 3, reps: 10 },
    ] },
    { title: 'Pull', exercises: [{ exercise: 'Pull-ups', sets: 3, reps: '6-10' }, { exercise: 'Plank', sets: [{ durationSeconds: 45 }] }] },
  ],
  customExercises: [{ name: 'Zercher Hold Press', type: 'weight_reps', equipment: 'barbell', primaryMuscle: 'shoulders' }],
};
t = await tool('add_routines', { pack });
ok(!t.isError && t.text.includes('Added 2 routines to the folder "AI Push Pull"') && t.text.includes('New custom exercises: Zercher Hold Press') && t.text.includes('Barbell Bench Press → Bench Press (Barbell)'), 'add_routines: ' + t.text.split('\n')[0]);
t = await tool('add_routines', { pack });
ok(t.text.includes('"AI Push Pull (2)"') && !t.text.includes('New custom exercises'), 'adding again: a new folder, and the custom exercise is reused');
t = await tool('list_routines', {});
ok(t.text.includes('AI Push Pull:') && t.text.includes('AI Push Pull (2):') && t.text.includes('Bench Press (Barbell) ×2'), 'list_routines shows them by folder');
const rid = t.text.match(/- Push \[([0-9a-f-]{36})\]/)?.[1];
t = await tool('get_routine', { id: rid });
ok(t.text.includes('Notes: Chest focus') && t.text.includes('warmup: 10 reps') && t.text.includes('6–8 reps') && t.text.includes('(superset') && t.text.includes('Zercher Hold Press'), 'get_routine has sets, warm-ups, ranges and supersets');
row = await db.query(`select count(*)::int n from exercises where owner_id = $1`, [A]);
ok(row.rows[0].n === 1, 'one custom exercise was created');
t = await tool('get_routine', { id: rid }, tokB);
ok(t.text === 'No routine with that id.', "B's connector can't read A's routine");
t = await tool('list_routines', {}, tokB); ok(t.text === 'No routines yet.', "nor list A's routines");
t = await tool('add_routines', { pack: { routines: [] } });
ok(t.text.startsWith("Couldn't read the pack"), 'a bad pack is explained');
t = await tool('get_routine', { id: 'not-a-uuid' });
ok(t.isError || t.text.includes('No routine'), 'a bad id is handled');

// a logged workout shows up
const ex = (await db.query(`select id from exercises where name = 'Bench Press (Barbell)'`)).rows[0].id;
await as(A, 'select save_workout($1)', [{ id: crypto.randomUUID(), name: 'Push day', notes: '', started_at: '2026-12-10T10:00:00Z', ended_at: '2026-12-10T11:00:00Z',
  exercises: [{ id: crypto.randomUUID(), exercise_id: ex, notes: '', rest_seconds: 120, superset_id: null, sets: [{ id: crypto.randomUUID(), type: 'normal', weight_kg: 100, reps: 5 }] }] }]);
t = await tool('recent_workouts', { limit: 3 });
ok(t.text.includes('Push day · 2026-12-10') && t.text.includes('100 kg × 5'), 'recent_workouts shows the sets');
t = await tool('recent_workouts', { since: '2026-12-11' }); ok(t.text.startsWith('No workouts'), 'recent_workouts since a date');
ok(!logged.length, 'no unexpected server errors were logged' + (logged.length ? ': ' + logged.map((e) => e?.message ?? e).join('; ') : ''));
