// Run: npm run test:db
// Syncing workout time to a North habit (src/lib/northPlan.ts) and the server's North relay.
import { northDate, planNorth, resetMinutes, type SentMap } from '../../src/lib/northPlan.ts';

const ok = (c: unknown, m: string) => { console.log(c ? 'ok  ' : 'FAIL', m); if (!c) process.exitCode = 1; };
const at = (s: string) => new Date(s).getTime();
const w = (id: string, start: string, minutes: number) => ({ id, start: at(start), end: at(start) + minutes * 60_000 });

ok(resetMinutes('03:30') === 210 && resetMinutes(null) === 0 && resetMinutes('nope') === 0 && resetMinutes('25:00') === 0, 'reset time');
ok(northDate(at('2026-12-12T01:30:00'), '03:00') === '2026-12-11' && northDate(at('2026-12-12T03:30:00'), '03:00') === '2026-12-12' && northDate(at('2026-12-12T01:30:00')) === '2026-12-12', 'before the reset time it is still yesterday');

const since = at('2026-12-01T00:00:00');
let sent: SentMap = {};
let plan = planNorth([w('a', '2026-12-10T18:00:00', 62.4), w('b', '2026-12-10T07:00:00', 30), w('old', '2026-11-20T18:00:00', 60)], sent, since);
ok(plan.deltas.size === 1 && plan.deltas.get('2026-12-10') === 62 * 60 + 30 * 60, 'two workouts on a day add up (whole minutes); older ones are left alone');
sent = plan.next(new Set(['2026-12-10']));
ok(sent.a['2026-12-10'] === 3720 && sent.b['2026-12-10'] === 1800 && !sent.old, 'bookkeeping per workout');
plan = planNorth([w('a', '2026-12-10T18:00:00', 62), w('b', '2026-12-10T07:00:00', 30)], sent, since);
ok(plan.deltas.size === 0, 'nothing changed: nothing to send');
plan = planNorth([w('a', '2026-12-10T18:00:00', 75), w('b', '2026-12-10T07:00:00', 30)], sent, since);
ok(plan.deltas.get('2026-12-10') === 13 * 60, 'a longer workout adds only the difference');
sent = plan.next(new Set(['2026-12-10']));
plan = planNorth([w('a', '2026-12-10T18:00:00', 75)], sent, since);
ok(plan.deltas.get('2026-12-10') === -1800, 'a deleted workout takes its time back off');
sent = plan.next(new Set(['2026-12-10']));
ok(!sent.b, 'and is forgotten');

// moved to another day, and only one of the two writes worked
plan = planNorth([w('a', '2026-12-11T18:00:00', 75)], sent, since);
ok(plan.deltas.get('2026-12-10') === -4500 && plan.deltas.get('2026-12-11') === 4500, 'a workout moved to another day moves its time');
sent = plan.next(new Set(['2026-12-10']));
ok(!sent.a, 'only the first day written: that part is recorded');
plan = planNorth([w('a', '2026-12-11T18:00:00', 75)], sent, since);
ok(plan.deltas.size === 1 && plan.deltas.get('2026-12-11') === 4500, 'next time only the missing day is sent: never counted twice');
sent = plan.next(new Set(['2026-12-11']));
plan = planNorth([w('a', '2026-12-11T18:00:00', 75)], sent, since);
ok(plan.deltas.size === 0 && sent.a['2026-12-11'] === 4500, 'and then it is settled');
plan = planNorth([w('a', '2026-12-11T18:00:00', 75)], sent, since);
sent = plan.next(new Set());
ok(sent.a['2026-12-11'] === 4500, 'a failed sync keeps the bookkeeping as it was');
plan = planNorth([w('z', '2026-12-11T18:00:00', 0)], {}, since);
ok(plan.deltas.size === 0, 'empty workouts send nothing');

// ── the relay (api/_lib/north.js) with a stand-in for North ──
// @ts-ignore plain JS module
const { createNorthHandler } = await import('../../api/_lib/north.js');
const noRpc = async () => { throw new Error('no database here'); };
const relay = (req: Request, opt: object) => createNorthHandler({ rpc: noRpc, userOf: async () => null, ...opt })(req);
const calls: { url: string; init: RequestInit }[] = [];
let reply: unknown = { data: { habits: [], settings: { resetTime: '03:00' } } };
const fakeFetch = async (url: string, init: RequestInit) => {
  calls.push({ url, init });
  return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } });
};
const post = (body: unknown, key: string | null = 'nk_secret') =>
  relay(new Request('http://x/api/north', { method: 'POST', headers: key ? { 'x-north-key': key } : {}, body: typeof body === 'string' ? body : JSON.stringify(body) }), { fetch: fakeFetch, url: 'http://north.test/graphql' });

let r = await post({ op: 'habits' });
const sentReq = calls.at(-1)!;
const sentBody = JSON.parse(String(sentReq.init.body));
ok(r.status === 200 && (await r.json()).settings.resetTime === '03:00', 'habits are passed back');
ok(sentReq.url === 'http://north.test/graphql' && (sentReq.init.headers as Record<string, string>)['x-api-key'] === 'nk_secret', 'the key goes to North as x-api-key');
ok(/habits\(type: "duration"\)/.test(sentBody.query), 'asks only for duration habits');
const before = calls.length;
ok((await post({ op: 'habits' }, null)).status === 401, 'no key and not signed in: refused');
ok((await post({ query: '{ me { id } }' })).status === 400, 'arbitrary GraphQL is refused');
ok((await post({ op: 'toString' })).status === 400, 'only its own operations');
ok((await post({ op: 'set', vars: { habitId: 'h', date: '2026-12-1', value: 60 } })).status === 400, 'bad date refused');
ok((await post({ op: 'set', vars: { habitId: 'h', date: '2026-12-10', value: -5 } })).status === 400, 'negative time refused');
ok((await post('x'.repeat(5000))).status === 413, 'oversized body refused');
ok(calls.length === before, 'none of those reached North');
reply = { data: { upsertEntry: { date: '2026-12-10', value: 3600 } } };
r = await post({ op: 'set', vars: { habitId: 'SGFiaXQ6MQ==', date: '2026-12-10', value: 3600, extra: 'x' } });
const setBody = JSON.parse(String(calls.at(-1)!.init.body));
ok(r.status === 200 && setBody.variables.input.value === 3600 && !('extra' in setBody.variables.input) && /upsertEntry/.test(setBody.query), 'set writes the day through upsertEntry');
reply = { errors: [{ message: 'Unauthorized' }] };
r = await post({ op: 'entry', vars: { habitId: 'h', date: '2026-12-10' } });
ok(r.status === 401 && /API key/.test((await r.json()).error), 'a bad key says so');
reply = { errors: [{ message: 'Habit not found' }] };
r = await post({ op: 'clear', vars: { habitId: 'h', date: '2026-12-10' } });
ok(r.status === 502 && /Habit not found/.test((await r.json()).error), "North's errors are passed on");
const down = await relay(new Request('http://x', { method: 'POST', headers: { 'x-north-key': 'k' }, body: '{"op":"habits"}' }), { fetch: async () => { throw new Error('ECONNREFUSED'); } });
ok(down.status === 502, 'North unreachable: 502');
