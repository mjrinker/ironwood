// @ts-check
// Ironwood ↔ North (the habit tracker). North only lets its own website send an API key from
// the browser, so the app goes through this function. Two ways in:
//
// - With the person's North key (header x-north-key): one of a few fixed calls, passed on.
//   Used on a device that isn't signed in, and to list habits while connecting.
// - Signed in (Authorization: Bearer <Supabase session>): the connection saved with the account
//   (status, habits, connect, disconnect, sync). The key stays here; `sync` adds workout time
//   from the workouts in the cloud, one run at a time per person.
//
// Only fixed operations, never arbitrary GraphQL, so this can't be used as a general proxy.
// Keys are never logged.
import { planNorth, validTimeZone } from './packlib.gen.js';

export const NORTH_API_URL = process.env.NORTH_API_URL || 'https://north-api-rho.vercel.app/graphql';
/** Days written per sync call, so a call stays well inside the function time limit. */
export const DAYS_PER_CALL = 12;

const HABIT = 'id title type unit standard target status';
const ENTRY = 'date value standardMet targetMet';

/** @type {Record<string, { query: string, vars: (v: any) => Record<string, unknown> | null }>} */
export const OPS = {
  habits: { query: `query { habits(type: "duration") { ${HABIT} } settings { resetTime } }`, vars: () => ({}) },
  entry: {
    query: `query ($habitId: ID!, $date: String!) { entry(habitId: $habitId, date: $date) { ${ENTRY} } }`,
    vars: (v) => (isId(v?.habitId) && isDate(v?.date) ? { habitId: v.habitId, date: v.date } : null),
  },
  set: {
    query: `mutation ($input: UpsertEntryInput!) { upsertEntry(input: $input) { ${ENTRY} } }`,
    vars: (v) =>
      isId(v?.habitId) && isDate(v?.date) && Number.isFinite(v?.value) && v.value >= 0 && v.value <= 86400 * 2
        ? { input: { habitId: v.habitId, date: v.date, value: v.value } }
        : null,
  },
  clear: {
    query: `mutation ($habitId: ID!, $date: String!) { deleteEntry(habitId: $habitId, date: $date) }`,
    vars: (v) => (isId(v?.habitId) && isDate(v?.date) ? { habitId: v.habitId, date: v.date } : null),
  },
};

/** @param {unknown} s */
const isId = (s) => typeof s === 'string' && s.length > 0 && s.length <= 200;
/** @param {unknown} s */
const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
/** @param {unknown} s */
const isKey = (s) => typeof s === 'string' && s.trim().length > 0 && s.length <= 500;

/** @param {number} status @param {unknown} body */
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

class NorthError extends Error {
  /** @param {string} message @param {number} status */
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/**
 * @typedef {{ fetch?: typeof fetch, url?: string, timeoutMs?: number }} NorthOpts
 * @typedef {(fn: string, args: Record<string, unknown>) => Promise<any>} Rpc
 */

/**
 * One call to North. Throws NorthError (status 401 for a key North refuses, 502 otherwise).
 * @param {string} key @param {string} name @param {Record<string, unknown>} variables @param {NorthOpts} opt
 */
async function north(key, name, variables, opt) {
  /** @type {Response} */
  let res;
  try {
    res = await (opt.fetch ?? fetch)(opt.url ?? NORTH_API_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key },
      body: JSON.stringify({ query: OPS[name].query, variables }),
      signal: AbortSignal.timeout(opt.timeoutMs ?? 10_000),
    });
  } catch {
    throw new NorthError("Couldn't reach North", 502);
  }
  /** @type {any} */
  let out;
  try {
    out = await res.json();
  } catch {
    throw new NorthError(`North answered with an error (${res.status})`, 502);
  }
  const msg = out?.errors?.[0]?.message;
  if (msg) {
    if (/unauthori[sz]ed|api key/i.test(msg)) throw new NorthError("North didn't accept that API key", 401);
    throw new NorthError(`North: ${String(msg).slice(0, 200)}`, 502);
  }
  if (!res.ok || !out?.data) throw new NorthError(`North answered with an error (${res.status})`, 502);
  return out.data;
}

/** @param {unknown} e */
const failure = (e) => (e instanceof NorthError ? json(e.status, { error: e.message }) : (console.error(e), json(500, { error: 'Something went wrong' })));

/** Change a habit's entry for one day by `delta` seconds (never below zero). @param {string} key @param {string} habitId @param {string} date @param {number} delta @param {NorthOpts} opt */
async function adjust(key, habitId, date, delta, opt) {
  const { entry } = await north(key, 'entry', { habitId, date }, opt);
  const was = entry?.value ?? 0;
  const value = Math.max(0, Math.round(was + delta));
  if (value === was) return;
  if (value === 0) await north(key, 'clear', { habitId, date }, opt);
  else await north(key, 'set', { input: { habitId, date, value } }, opt);
}

/** The person's duration habits and North's day-rollover time. @param {string} key @param {NorthOpts} opt */
async function habitsOf(key, opt) {
  const data = await north(key, 'habits', {}, opt);
  return { habits: data.habits ?? [], resetTime: data.settings?.resetTime ?? '' };
}

/**
 * Add the account's workout time to North (as much as fits in one call).
 * @param {string} uid @param {Rpc} rpc @param {NorthOpts} opt
 * @returns {Promise<{ connected: boolean, busy?: boolean, more?: boolean, status?: unknown }>}
 */
export async function syncAccount(uid, rpc, opt = {}) {
  const lease = await rpc('north_lease', { p_user: uid, p_secs: 60 });
  if (!lease) return { connected: false };
  if (lease.busy) return { connected: true, busy: true, status: await rpc('north_status', { p_user: uid }) };
  let sent = lease.sent;
  let error = '';
  let synced = false;
  let more = false;
  /** @type {unknown} */
  let status;
  try {
    const plan = planNorth(lease.workouts, lease.sent, lease.since, lease.resetTime, lease.timeZone);
    const dates = [...plan.deltas.keys()].sort();
    const done = new Set();
    for (const date of dates.slice(0, DAYS_PER_CALL)) {
      try {
        await adjust(lease.key, lease.habitId, date, /** @type {number} */ (plan.deltas.get(date)), opt);
        done.add(date);
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        if (!(e instanceof NorthError) || e.status === 401) break;
      }
    }
    sent = plan.next(done);
    synced = done.size > 0;
    more = !error && dates.length > done.size;
  } finally {
    // Always let go of the lease, keeping whatever was written.
    status = await rpc('north_release', { p_user: uid, p_habit_id: lease.habitId, p_sent: sent, p_error: error, p_synced: synced });
  }
  return { connected: true, more, status };
}

/**
 * @param {{ rpc: Rpc, userOf: (token: string) => Promise<string | null> } & NorthOpts} deps
 * @returns {(req: Request) => Promise<Response>}
 */
export function createNorthHandler({ rpc, userOf, ...opt }) {
  return async (req) => {
    const text = await req.text();
    const key = req.headers.get('x-north-key')?.trim();
    if (text.length > (key ? 4000 : 64_000)) return json(413, { error: 'Request too large' });
    /** @type {any} */
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      return json(400, { error: 'Bad request' });
    }
    const op = typeof body?.op === 'string' ? body.op : '';

    // ---- with the person's own key: pass one call on
    if (key) {
      if (!isKey(key)) return json(401, { error: 'Add your North API key first' });
      if (!Object.hasOwn(OPS, op)) return json(400, { error: 'Unknown operation' });
      const variables = OPS[op].vars(body.vars);
      if (!variables) return json(400, { error: 'Bad request' });
      try {
        return json(200, await north(key, op, variables, opt));
      } catch (e) {
        return failure(e);
      }
    }

    // ---- signed in: the connection saved with the account
    const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
    if (!token) return json(401, { error: 'Add your North API key first' });
    const uid = await userOf(token).catch(() => null);
    if (!uid) return json(401, { error: 'Your session has expired; sign in again' });
    const v = body.vars ?? {};
    try {
      switch (op) {
        case 'status':
          return json(200, { status: await rpc('north_status', { p_user: uid }) });
        case 'habits': {
          const saved = await rpc('north_key', { p_user: uid });
          if (!saved) return json(404, { error: 'North isn\'t connected' });
          return json(200, await habitsOf(saved, opt));
        }
        case 'connect': {
          const newKey = v.key == null ? null : String(v.key).trim();
          if (newKey != null && !isKey(newKey)) return json(400, { error: 'That API key looks wrong' });
          if (!isId(v.habitId) || !Number.isFinite(v.since) || !validTimeZone(v.timeZone)) return json(400, { error: 'Bad request' });
          const sent = v.sent && typeof v.sent === 'object' && !Array.isArray(v.sent) ? v.sent : {};
          // Check the habit with the key that will be used, and take its title and the reset time from North.
          const useKey = newKey ?? (await rpc('north_key', { p_user: uid }));
          if (!useKey) return json(400, { error: 'Add your North API key first' });
          const { habits, resetTime } = await habitsOf(useKey, opt);
          const habit = habits.find((/** @type {any} */ h) => h.id === v.habitId && h.type === 'duration');
          if (!habit) return json(400, { error: "That habit isn't one of your North duration habits" });
          const status = await rpc('north_connect', {
            p_user: uid,
            p_key: newKey,
            p_habit_id: habit.id,
            p_habit_title: String(habit.title).slice(0, 200),
            p_since: new Date(v.since).toISOString(),
            p_reset_time: String(resetTime ?? '').slice(0, 10),
            p_time_zone: v.timeZone,
            p_sent: sent,
            p_merge: v.merge === true,
          });
          return json(200, { status });
        }
        case 'disconnect':
          await rpc('north_disconnect', { p_user: uid });
          return json(200, { status: null });
        case 'sync':
          return json(200, await syncAccount(uid, rpc, opt));
        default:
          return json(400, { error: 'Unknown operation' });
      }
    } catch (e) {
      return failure(e);
    }
  };
}
