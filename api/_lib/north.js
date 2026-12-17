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
import { planNorth, planMetric, intakeIn, isMetric, unitOf, nextValue, validTimeZone } from './packlib.gen.js';

export const NORTH_API_URL = process.env.NORTH_API_URL || 'https://north-api-rho.vercel.app/graphql';
/** Days written per sync call, so a call stays well inside the function time limit. */
export const DAYS_PER_CALL = 12;

const HABIT = 'id title type unit standard target status';
const ENTRY = 'date value standardMet targetMet';

/** @type {Record<string, { query: string, vars: (v: any) => Record<string, unknown> | null }>} */
export const OPS = {
  // Duration habits (workout time) unless asked for quantity habits (water, macros).
  habits: { query: `query ($type: String) { habits(type: $type) { ${HABIT} } settings { resetTime } }`, vars: (v) => ({ type: habitType(v?.type) }) },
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

/** @param {unknown} t */
const habitType = (t) => (t === 'quantity' ? 'quantity' : 'duration');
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

/** Change a habit's entry for one day by `delta` (never below zero). @param {string} key @param {string} habitId @param {string} date @param {number} delta @param {NorthOpts} opt @param {number} [decimals] */
async function adjust(key, habitId, date, delta, opt, decimals = 0) {
  const { entry } = await north(key, 'entry', { habitId, date }, opt);
  const was = entry?.value ?? 0;
  const value = nextValue(was, delta, decimals);
  if (value === was) return;
  if (value === 0) await north(key, 'clear', { habitId, date }, opt);
  else await north(key, 'set', { input: { habitId, date, value } }, opt);
}

/** The person's duration (or quantity) habits and North's day-rollover time. @param {string} key @param {NorthOpts} opt @param {unknown} [type] */
async function habitsOf(key, opt, type) {
  const data = await north(key, 'habits', { type: habitType(type) }, opt);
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
  /** @type {Record<string, { habitId: string, sent: unknown }>} */
  const metricsSent = {};
  let error = '';
  let synced = false;
  let more = false;
  /** @type {unknown} */
  let status;
  try {
    // One list of writes: workout time to the duration habit, then each metric to its habit.
    /** @type {{ link: string, habitId: string, date: string, delta: number, decimals: number }[]} */
    const writes = [];
    const plan = planNorth(lease.workouts, lease.sent, lease.since, lease.resetTime, lease.timeZone);
    for (const [date, delta] of plan.deltas) writes.push({ link: '', habitId: lease.habitId, date, delta, decimals: 0 });
    /** @type {Record<string, any>} */
    const plans = {};
    const withIntake = lease.workouts.map((/** @type {any} */ w) => ({ id: w.id, start: w.start, intake: intakeIn(w.intake) }));
    for (const [metric, link] of Object.entries(lease.metrics ?? {})) {
      const unit = isMetric(metric) ? unitOf(metric, link?.unit) : undefined;
      if (!unit || !link?.habitId) continue;
      const p = planMetric(withIntake, metric, { unit: link.unit, since: Number(link.since) || 0, sent: link.sent ?? {} }, lease.resetTime, lease.timeZone);
      plans[metric] = { p, link };
      for (const [date, delta] of p.deltas) writes.push({ link: metric, habitId: link.habitId, date, delta, decimals: unit.decimals });
    }
    writes.sort((x, y) => x.date.localeCompare(y.date) || x.link.localeCompare(y.link));
    /** @type {Map<string, Set<string>>} */
    const done = new Map();
    let written = 0;
    for (const w of writes.slice(0, DAYS_PER_CALL)) {
      try {
        await adjust(lease.key, w.habitId, w.date, w.delta, opt, w.decimals);
        if (!done.has(w.link)) done.set(w.link, new Set());
        /** @type {Set<string>} */ (done.get(w.link)).add(w.date);
        written++;
      } catch (e) {
        error = e instanceof Error ? e.message : String(e);
        if (!(e instanceof NorthError) || e.status === 401) break;
      }
    }
    sent = plan.next(done.get('') ?? new Set());
    for (const [metric, { p, link }] of Object.entries(plans)) metricsSent[metric] = { habitId: link.habitId, sent: p.next(done.get(metric) ?? new Set()) };
    synced = written > 0;
    more = !error && writes.length > written;
  } finally {
    // Always let go of the lease, keeping whatever was written.
    status = await rpc('north_release', { p_user: uid, p_habit_id: lease.habitId, p_sent: sent, p_error: error, p_synced: synced, p_metrics: metricsSent });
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
          return json(200, await habitsOf(saved, opt, v.type));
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
        case 'metric': {
          // Choose the quantity habit a metric (water, calories…) fills, or stop it (habitId null).
          if (!isMetric(v.metric)) return json(400, { error: 'Bad request' });
          if (v.habitId == null) return json(200, { status: await rpc('north_set_metric', { p_user: uid, p_metric: v.metric, p_link: null, p_merge: false }) });
          if (!isId(v.habitId) || !unitOf(v.metric, v.unit) || !Number.isFinite(v.since)) return json(400, { error: 'Bad request' });
          const saved = await rpc('north_key', { p_user: uid });
          if (!saved) return json(400, { error: 'Connect North first' });
          const { habits } = await habitsOf(saved, opt, 'quantity');
          const habit = habits.find((/** @type {any} */ h) => h.id === v.habitId && h.type === 'quantity');
          if (!habit) return json(400, { error: "That habit isn't one of your North quantity habits" });
          const sent = v.sent && typeof v.sent === 'object' && !Array.isArray(v.sent) ? v.sent : {};
          const status = await rpc('north_set_metric', {
            p_user: uid,
            p_metric: v.metric,
            p_link: { habitId: habit.id, habitTitle: String(habit.title).slice(0, 200), unit: v.unit, since: v.since, sent },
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
