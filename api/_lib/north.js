// @ts-check
// Ironwood's relay to North (the habit tracker). North only lets its own website send an API key
// from the browser, so the app asks this function instead. It accepts a fixed set of operations,
// not arbitrary GraphQL, so it can't be used as a general proxy. The key is never logged or kept.

export const NORTH_API_URL = process.env.NORTH_API_URL || 'https://north-api-rho.vercel.app/graphql';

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

/** @param {number} status @param {unknown} body */
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * @param {Request} req
 * @param {{ fetch?: typeof fetch, url?: string, timeoutMs?: number }} [opt]
 */
export async function relay(req, opt = {}) {
  const key = req.headers.get('x-north-key')?.trim();
  if (!key || key.length > 500) return json(401, { error: 'Add your North API key first' });
  const text = await req.text();
  if (text.length > 4000) return json(413, { error: 'Request too large' });
  /** @type {any} */
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return json(400, { error: 'Bad request' });
  }
  const op = typeof body?.op === 'string' && Object.hasOwn(OPS, body.op) ? OPS[body.op] : null;
  if (!op) return json(400, { error: 'Unknown operation' });
  const variables = op.vars(body.vars);
  if (!variables) return json(400, { error: 'Bad request' });

  /** @type {Response} */
  let res;
  try {
    res = await (opt.fetch ?? fetch)(opt.url ?? NORTH_API_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': key },
      body: JSON.stringify({ query: op.query, variables }),
      signal: AbortSignal.timeout(opt.timeoutMs ?? 10_000),
    });
  } catch {
    return json(502, { error: "Couldn't reach North" });
  }
  /** @type {any} */
  let out;
  try {
    out = await res.json();
  } catch {
    return json(502, { error: `North answered with an error (${res.status})` });
  }
  const msg = out?.errors?.[0]?.message;
  if (msg) {
    const auth = /unauthori[sz]ed|api key/i.test(msg);
    return json(auth ? 401 : 502, { error: auth ? 'North didn\'t accept that API key' : `North: ${String(msg).slice(0, 200)}` });
  }
  if (!res.ok || !out?.data) return json(502, { error: `North answered with an error (${res.status})` });
  return json(200, out.data);
}
