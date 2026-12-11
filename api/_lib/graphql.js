// @ts-check
// The /api/graphql endpoint: API key auth, rate limiting, query limits and resolvers.
// Data access goes through `rpc` (Supabase in production, an in-memory Postgres in tests),
// always to api_* SQL functions that take the key owner's id.
import { createHash, randomUUID } from 'node:crypto';
import { buildSchema, execute, GraphQLError, Kind, parse, specifiedRules, validate } from 'graphql';
import { typeDefs } from './schema.js';
import {
  exerciseIn, exerciseOut, filterIn, folderIn, folderOut, gymIn, gymOut, isUuid, measurementIn, measurementOut, notFound,
  routineIn, routineOut, userError, workoutIn, workoutOut,
} from './shape.js';

/** @typedef {(fn: string, args: Record<string, unknown>) => Promise<any>} Rpc */
/** @typedef {{ uid: string, call: Rpc, load: import('./shape.js').Loaders }} Ctx */

export const RATE_LIMIT_PER_MINUTE = 120;
export const MAX_DEPTH = 8;
export const MAX_FIELDS = 1000;
const MAX_QUERY_BYTES = 20_000;
const MAX_PAGE_SIZE = 100;

export const schema = buildSchema(typeDefs);

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'api-key, authorization, content-type',
  'access-control-max-age': '86400',
};

/** @param {number} status @param {unknown} body @param {Record<string, string>} [headers] */
function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS, ...headers },
  });
}
/** @param {number} status @param {string} message @param {string} code @param {Record<string, string>} [headers] */
const fail = (status, message, code, headers) => json(status, { errors: [{ message, extensions: { code } }] }, headers);

/* ---------------- query limits ---------------- */

/**
 * Rejects queries nested deeper than MAX_DEPTH or selecting more than MAX_FIELDS fields
 * (fragments expanded), so one request can't ask for unbounded work. Introspection is exempt.
 * @param {import('graphql').DocumentNode} doc
 * @param {import('graphql').OperationDefinitionNode} op
 */
function checkLimits(doc, op) {
  /** @type {Record<string, import('graphql').FragmentDefinitionNode>} */
  const fragments = {};
  for (const d of doc.definitions) if (d.kind === Kind.FRAGMENT_DEFINITION) fragments[d.name.value] = d;
  let fields = 0;
  /** @param {import('graphql').SelectionSetNode | undefined} set @param {number} depth @param {Set<string>} seen */
  const walk = (set, depth, seen) => {
    if (!set) return;
    for (const sel of set.selections) {
      if (sel.kind === Kind.FIELD) {
        if (sel.name.value.startsWith('__')) continue;
        fields++;
        if (depth > MAX_DEPTH) throw userError(`query is nested too deeply (max ${MAX_DEPTH} levels)`, 'QUERY_TOO_COMPLEX');
        if (fields > MAX_FIELDS) throw userError(`query selects too many fields (max ${MAX_FIELDS})`, 'QUERY_TOO_COMPLEX');
        walk(sel.selectionSet, depth + 1, seen);
      } else if (sel.kind === Kind.INLINE_FRAGMENT) walk(sel.selectionSet, depth, seen);
      else if (sel.kind === Kind.FRAGMENT_SPREAD && !seen.has(sel.name.value)) {
        walk(fragments[sel.name.value]?.selectionSet, depth, new Set([...seen, sel.name.value]));
      }
    }
  };
  walk(op.selectionSet, 1, new Set());
}

/** @param {import('graphql').OperationDefinitionNode} op */
const introspectionOnly = (op) =>
  op.selectionSet.selections.every((s) => s.kind === Kind.FIELD && s.name.value.startsWith('__'));

/* ---------------- resolvers ---------------- */

/** @param {{ page?: number, pageSize?: number }} a */
function paging(a) {
  const page = a.page ?? 1;
  const size = a.pageSize ?? 10;
  if (page < 1) throw userError('page must be 1 or more');
  if (size < 1 || size > MAX_PAGE_SIZE) throw userError(`pageSize must be between 1 and ${MAX_PAGE_SIZE}`);
  return { page, size, offset: (page - 1) * size };
}

/** @param {{ page: number, size: number }} p @param {{ total: number, items: any[] }} r @param {(x: any) => unknown} fmt */
const pageOf = (p, r, fmt) => ({ page: p.page, pageCount: Math.max(1, Math.ceil(r.total / p.size)), totalCount: r.total, items: r.items.map(fmt) });

/** Plain-language errors for what the database refuses. @param {any} e */
function dbError(e) {
  if (e instanceof GraphQLError) return e;
  const code = e?.code;
  const msg = String(e?.message ?? e);
  if (code === '23503' || msg.includes('unknown exercise')) return userError(msg.replace(/^.*?(unknown exercise)/, '$1'));
  if (code === '42501') return notFound('item');
  if (['23514', '22P02', '22007', '22008', '22003', '23502'].includes(code)) return userError('invalid value: ' + msg);
  return e;
}

/** @type {Record<string, (args: any, ctx: Ctx) => unknown>} */
const root = {
  me: async (_, { uid, call }) => {
    const u = await call('api_user', { uid });
    return { id: u.id, name: u.name ?? '', createdAt: u.created_at };
  },

  // ---- workouts
  workouts: async (a, { uid, call, load }) => {
    const p = paging(a);
    return pageOf(p, await call('api_workouts', { uid, p_offset: p.offset, p_limit: p.size, p_filter: filterIn(a.filter) }), (w) => workoutOut(w, load));
  },
  workout: async ({ id }, { uid, call, load }) => {
    if (!isUuid(id)) return null;
    const w = await call('api_workout', { uid, wid: id });
    return w && workoutOut(w, load);
  },
  workoutCount: async (a, { uid, call }) => (await call('api_workouts', { uid, p_offset: 0, p_limit: 1, p_filter: filterIn(a.filter) })).total,
  workoutEvents: async (a, { uid, call, load }) => {
    const p = paging(a);
    const since = new Date(a.since);
    if (Number.isNaN(since.getTime())) throw userError('since must be an ISO 8601 date and time');
    const r = await call('api_workout_events', { uid, p_since: since.toISOString(), p_offset: p.offset, p_limit: p.size });
    return pageOf(p, r, (ev) =>
      ev.type === 'updated'
        ? { type: 'UPDATED', id: ev.workout.id, workout: workoutOut(ev.workout, load), deletedAt: null }
        : { type: 'DELETED', id: ev.id, workout: null, deletedAt: new Date(ev.deleted_at).toISOString() },
    );
  },
  createWorkout: async ({ input }, { uid, call, load }) =>
    workoutOut(await call('api_save_workout', { uid, w: workoutIn(input, randomUUID(), randomUUID) }), load),
  updateWorkout: async ({ id, input }, { uid, call, load }) => {
    if (!isUuid(id) || !(await call('api_workout', { uid, wid: id }))) throw notFound('workout');
    return workoutOut(await call('api_save_workout', { uid, w: workoutIn(input, id, randomUUID) }), load);
  },
  deleteWorkout: async ({ id }, { uid, call }) => {
    if (!isUuid(id) || !(await call('api_delete_workout', { uid, wid: id }))) throw notFound('workout');
    return true;
  },

  // ---- routines
  routines: async (a, { uid, call, load }) => {
    const p = paging(a);
    return pageOf(p, await call('api_routines', { uid, p_offset: p.offset, p_limit: p.size, p_filter: filterIn(a.filter) }), (r) => routineOut(r, load));
  },
  routine: async ({ id }, { load }) => (isUuid(id) ? load.routine(id) : null),
  createRoutine: async ({ input }, { uid, call, load }) =>
    routineOut(await call('api_save_routine', { uid, r: routineIn(input, randomUUID(), randomUUID) }), load),
  updateRoutine: async ({ id, input }, { uid, call, load }) => {
    if (!isUuid(id) || !(await call('api_routine', { uid, rid: id }))) throw notFound('routine');
    return routineOut(await call('api_save_routine', { uid, r: routineIn(input, id, randomUUID) }), load);
  },
  deleteRoutine: async ({ id }, { uid, call }) => {
    if (!isUuid(id) || !(await call('api_delete_routine', { uid, rid: id }))) throw notFound('routine');
    return true;
  },

  // ---- folders
  routineFolders: async (a, { uid, call }) => {
    const p = paging(a);
    return pageOf(p, await call('api_folders', { uid, p_offset: p.offset, p_limit: p.size, p_filter: filterIn(a.filter) }), folderOut);
  },
  routineFolder: async ({ id }, { load }) => (isUuid(id) ? load.folder(id) : null),
  createRoutineFolder: async ({ input }, { uid, call }) => folderOut(await call('api_save_folder', { uid, f: folderIn(input, randomUUID()) })),
  updateRoutineFolder: async ({ id, input }, { uid, call }) => {
    if (!isUuid(id) || !(await call('api_folder', { uid, fid: id }))) throw notFound('routine folder');
    return folderOut(await call('api_save_folder', { uid, f: folderIn(input, id) }));
  },
  deleteRoutineFolder: async ({ id }, { uid, call }) => {
    if (!isUuid(id) || !(await call('api_delete_folder', { uid, fid: id }))) throw notFound('routine folder');
    return true;
  },

  // ---- exercises
  exercises: async (a, { uid, call }) => {
    const p = paging(a);
    return pageOf(p, await call('api_exercises', { uid, p_offset: p.offset, p_limit: p.size, p_filter: filterIn(a.filter) }), exerciseOut);
  },
  exercise: async ({ id }, { uid, call }) => {
    if (typeof id !== 'string' || id.length > 80) return null;
    const x = await call('api_exercise', { uid, eid: id });
    return x && exerciseOut(x);
  },
  createExercise: async ({ input }, { uid, call }) => exerciseOut(await call('api_save_exercise', { uid, e: exerciseIn(input, randomUUID()) })),
  updateExercise: async ({ id, input }, { uid, call }) => {
    const current = id.length <= 80 ? await call('api_exercise', { uid, eid: id }) : null;
    if (!current) throw notFound('exercise');
    if (current.owner_id == null) throw userError('built-in exercises cannot be changed', 'FORBIDDEN');
    return exerciseOut(await call('api_save_exercise', { uid, e: exerciseIn(input, id) }));
  },

  // ---- gyms
  gyms: async (a, { uid, call }) => {
    const p = paging(a);
    return pageOf(p, await call('api_gyms', { uid, p_offset: p.offset, p_limit: p.size, p_filter: filterIn(a.filter) }), gymOut);
  },
  gym: async ({ id }, { uid, call }) => {
    if (!isUuid(id)) return null;
    const g = await call('api_gym', { uid, gid: id });
    return g && gymOut(g);
  },
  createGym: async ({ input }, { uid, call }) => {
    if (input.title == null) throw userError('title is required');
    return gymOut(await call('api_save_gym', { uid, g: gymIn(input, randomUUID(), null, randomUUID) }));
  },
  updateGym: async ({ id, input }, { uid, call }) => {
    const current = isUuid(id) ? await call('api_gym', { uid, gid: id }) : null;
    if (!current) throw notFound('gym');
    return gymOut(await call('api_save_gym', { uid, g: gymIn(input, id, current, randomUUID) }));
  },
  deleteGym: async ({ id }, { uid, call }) => {
    if (!isUuid(id) || !(await call('api_delete_gym', { uid, gid: id }))) throw notFound('gym');
    return true;
  },

  // ---- measurements
  bodyMeasurements: async (a, { uid, call }) => {
    const p = paging(a);
    return pageOf(p, await call('api_measurements', { uid, p_offset: p.offset, p_limit: p.size, p_filter: filterIn(a.filter) }), measurementOut);
  },
  bodyMeasurement: async ({ id }, { uid, call }) => {
    if (!isUuid(id)) return null;
    const m = await call('api_measurement', { uid, mid: id });
    return m && measurementOut(m);
  },
  createBodyMeasurement: async ({ input }, { uid, call }) =>
    measurementOut(await call('api_save_measurement', { uid, m: measurementIn(input, randomUUID()) })),
  updateBodyMeasurement: async ({ id, input }, { uid, call }) => {
    if (!isUuid(id) || !(await call('api_measurement', { uid, mid: id }))) throw notFound('body measurement');
    return measurementOut(await call('api_save_measurement', { uid, m: measurementIn(input, id) }));
  },
  deleteBodyMeasurement: async ({ id }, { uid, call }) => {
    if (!isUuid(id) || !(await call('api_delete_measurement', { uid, mid: id }))) throw notFound('body measurement');
    return true;
  },
};

/* ---------------- HTTP ---------------- */

/**
 * @param {{ rpc: Rpc, log?: (e: unknown) => void, verifySession?: (token: string) => Promise<string | null> }} deps
 *   verifySession turns an app sign-in token into a user id (null if invalid), for the in-app explorer.
 * @returns {(req: Request) => Promise<Response>}
 */
export function createHandler({ rpc, log = console.error, verifySession }) {
  return async function handle(req) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);

    // ---- read the request
    /** @type {{ query?: unknown, variables?: unknown, operationName?: unknown }} */
    let params;
    if (req.method === 'GET') {
      if (url.searchParams.has('sdl')) return new Response(typeDefs, { headers: { 'content-type': 'text/plain; charset=utf-8', ...CORS } });
      if (!url.searchParams.has('query')) return explorer();
      try {
        const vars = url.searchParams.get('variables');
        params = { query: url.searchParams.get('query'), variables: vars ? JSON.parse(vars) : undefined, operationName: url.searchParams.get('operationName') ?? undefined };
      } catch {
        return fail(400, 'variables must be JSON', 'BAD_REQUEST');
      }
    } else if (req.method === 'POST') {
      const text = await req.text();
      if (text.length > 1_000_000) return fail(413, 'request body is too large', 'BAD_REQUEST');
      try {
        params = JSON.parse(text);
      } catch {
        return fail(400, 'request body must be JSON: { "query": "...", "variables": { ... } }', 'BAD_REQUEST');
      }
      if (Array.isArray(params)) return fail(400, 'batched requests are not supported', 'BAD_REQUEST');
    } else {
      return fail(405, 'use GET or POST', 'BAD_REQUEST', { allow: 'GET, POST, OPTIONS' });
    }

    const { query, variables, operationName } = params ?? {};
    if (typeof query !== 'string' || !query.trim()) return fail(400, 'query is required', 'BAD_REQUEST');
    if (query.length > MAX_QUERY_BYTES) return fail(400, `query is too long (max ${MAX_QUERY_BYTES} characters)`, 'QUERY_TOO_COMPLEX');
    if (variables != null && (typeof variables !== 'object' || Array.isArray(variables))) return fail(400, 'variables must be an object', 'BAD_REQUEST');

    // ---- parse and validate
    /** @type {import('graphql').DocumentNode} */
    let doc;
    try {
      doc = parse(query, { maxTokens: 5000 });
    } catch (e) {
      return json(400, { errors: [/** @type {GraphQLError} */ (e).toJSON()] });
    }
    const invalid = validate(schema, doc, specifiedRules);
    if (invalid.length) return json(400, { errors: invalid.map((e) => e.toJSON()) });
    const ops = doc.definitions.filter((d) => d.kind === Kind.OPERATION_DEFINITION);
    const op = /** @type {import('graphql').OperationDefinitionNode | undefined} */ (
      operationName ? ops.find((d) => d.kind === Kind.OPERATION_DEFINITION && d.name?.value === operationName) : ops.length === 1 ? ops[0] : undefined
    );
    if (!op) return fail(400, operationName ? `no operation named ${operationName}` : 'operationName is required when the query has several operations', 'BAD_REQUEST');
    if (req.method === 'GET' && op.operation !== 'query') return fail(405, 'mutations must be sent with POST', 'BAD_REQUEST');
    try {
      checkLimits(doc, op);
    } catch (e) {
      return json(400, { errors: [/** @type {GraphQLError} */ (e).toJSON()] });
    }

    // ---- auth (schema introspection alone is public, so tools can load the schema)
    /** @type {Record<string, string>} */
    let headers = {};
    let uid = '';
    if (!introspectionOnly(op)) {
      const key = (req.headers.get('api-key') ?? req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '').trim();
      if (verifySession && !req.headers.get('api-key') && key.split('.').length === 3) {
        // The app's own explorer signs requests with the user's sign-in session (a JWT) instead of a key.
        // That session already has full access to the user's data, so this grants nothing new.
        let id;
        try {
          id = await verifySession(key);
        } catch (e) {
          log(e);
          return fail(500, 'internal error', 'INTERNAL_SERVER_ERROR');
        }
        if (!id) return fail(401, 'your session has expired; sign in again', 'UNAUTHENTICATED');
        uid = id;
      } else {
        if (!/^iw_[0-9a-f]{48}$/.test(key)) return fail(401, 'send your API key in the api-key header', 'UNAUTHENTICATED');
        const auth = await authenticateKey(key, rpc, log);
        if (auth === 'error') return fail(500, 'internal error', 'INTERNAL_SERVER_ERROR');
        if (!auth) return fail(401, 'invalid or revoked API key', 'UNAUTHENTICATED');
        if (auth.hits > RATE_LIMIT_PER_MINUTE) {
          return fail(429, `rate limit is ${RATE_LIMIT_PER_MINUTE} requests a minute`, 'RATE_LIMITED', { 'retry-after': String(60 - new Date().getUTCSeconds()) });
        }
        uid = auth.user_id;
        headers = { 'x-ratelimit-limit': String(RATE_LIMIT_PER_MINUTE), 'x-ratelimit-remaining': String(Math.max(0, RATE_LIMIT_PER_MINUTE - auth.hits)) };
      }
    }

    // ---- execute
    const result = await run({ uid, rpc, log }, doc, variables, op.name?.value);
    return json(200, result.errors ? { errors: result.errors, data: result.data ?? null } : { data: result.data }, headers);
  };
}

/**
 * Checks an API key (and counts the call for rate limiting).
 * @param {string} key @param {Rpc} rpc @param {(e: unknown) => void} log
 * @returns {Promise<{ user_id: string, hits: number } | null | 'error'>}
 */
export async function authenticateKey(key, rpc, log) {
  try {
    return await rpc('api_authenticate', { p_key_hash: createHash('sha256').update(key).digest('hex') });
  } catch (e) {
    log(e);
    return 'error';
  }
}

/**
 * Runs a parsed, validated operation as a user. Unexpected errors are logged and masked.
 * @param {{ uid: string, rpc: Rpc, log: (e: unknown) => void }} who
 * @param {import('graphql').DocumentNode} doc
 * @param {unknown} variables
 * @param {string} [operationName]
 * @returns {Promise<{ data?: any, errors?: any[] }>}
 */
async function run({ uid, rpc, log }, doc, variables, operationName) {
  /** @type {Rpc} */
  const call = async (fn, args) => {
    try {
      return await rpc(fn, args);
    } catch (e) {
      throw dbError(e);
    }
  };
  /** @type {Map<string, Promise<any>>} */
  const cache = new Map();
  /** @param {string} key @param {() => Promise<any>} get */
  const once = (key, get) => {
    if (!cache.has(key)) cache.set(key, get());
    return /** @type {Promise<any>} */ (cache.get(key));
  };
  /** @type {Ctx} */
  const ctx = {
    uid,
    call,
    load: {
      routine: (id) => once('r:' + id, async () => {
        const r = await call('api_routine', { uid, rid: id });
        return r && routineOut(r, ctx.load);
      }),
      folder: (id) => once('f:' + id, async () => {
        const f = await call('api_folder', { uid, fid: id });
        return f && folderOut(f);
      }),
    },
  };
  const result = await execute({
    schema,
    document: doc,
    rootValue: root,
    contextValue: ctx,
    variableValues: /** @type {Record<string, unknown> | undefined} */ (variables ?? undefined),
    operationName,
  });
  const errors = result.errors?.map((e) => {
    if (e.originalError && !(e.originalError instanceof GraphQLError)) {
      log(e.originalError);
      return { message: 'internal error', path: e.path, extensions: { code: 'INTERNAL_SERVER_ERROR' } };
    }
    return e.toJSON();
  });
  return errors ? { errors, data: result.data } : { data: result.data };
}

/**
 * Runs a GraphQL query as a user, for server code (the MCP connector). Throws with the first
 * error's message when the query has errors.
 * @param {{ uid: string, rpc: Rpc, log?: (e: unknown) => void }} who
 * @param {string} query
 * @param {Record<string, unknown>} [variables]
 */
export async function gqlAs({ uid, rpc, log = console.error }, query, variables) {
  const doc = parse(query);
  const invalid = validate(schema, doc, specifiedRules);
  if (invalid.length) throw new Error(invalid[0].message);
  const r = await run({ uid, rpc, log }, doc, variables);
  // Errors without a code are about the input (bad variables); internal ones are already masked.
  if (r.errors?.length) throw Object.assign(new Error(r.errors[0].message), { code: r.errors[0].extensions?.code ?? 'BAD_USER_INPUT' });
  return r.data;
}

/** GraphiQL, for trying queries in the browser. The key goes in the Headers tab. */
function explorer() {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ironwood GraphQL</title>
<link rel="stylesheet" href="https://unpkg.com/graphiql@3.8.3/graphiql.min.css">
<style>html,body,#app{height:100%;margin:0}</style>
</head>
<body>
<div id="app"></div>
<script crossorigin src="https://unpkg.com/react@18.3.1/umd/react.production.min.js"></script>
<script crossorigin src="https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js"></script>
<script crossorigin src="https://unpkg.com/graphiql@3.8.3/graphiql.min.js"></script>
<script>
  const fetcher = GraphiQL.createFetcher({ url: location.pathname });
  const query = '# Add your key in Headers below: { "api-key": "iw_..." }\\n\\nquery {\\n  me { name }\\n  workouts(pageSize: 3) {\\n    totalCount\\n    items {\\n      title\\n      startTime\\n      volumeKg\\n      exercises { exercise { title } sets { weightKg reps } }\\n    }\\n  }\\n}\\n';
  ReactDOM.createRoot(document.getElementById('app')).render(
    React.createElement(GraphiQL, { fetcher, defaultQuery: query, defaultHeaders: '{ "api-key": "" }', shouldPersistHeaders: false }),
  );
</script>
</body>
</html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
}
