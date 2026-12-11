// @ts-check
// Ironwood's MCP server (Model Context Protocol), for AI assistants such as Claude and ChatGPT.
// Streamable HTTP without sessions or streaming: every POST is one JSON-RPC message and gets
// one JSON answer. Requests carry an OAuth token (an Ironwood API key, see api/_lib/oauth.js);
// tools run as that person through the GraphQL API's own resolvers (gqlAs), so they get the
// same checks and limits.
import { randomUUID } from 'node:crypto';
import { authenticateKey, gqlAs, RATE_LIMIT_PER_MINUTE } from './graphql.js';
import { BUILTIN_EXERCISES, PACK_FORMAT_GUIDE, PackError, planImport, readPack } from './packlib.gen.js';

export const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const SERVER = { name: 'ironwood', title: 'Ironwood', version: '1.0.0' };
const INSTRUCTIONS =
  'Ironwood is a workout tracker. Use these tools to read the person\'s exercise library, routines and logged workouts, ' +
  'and to add new routines to their app. Weights are in kilograms. To plan a split or routine: ask about their goal, experience, ' +
  'days, session length, equipment and injuries if you do not know them; search_exercises for exact names; then call add_routines once with the whole plan.';

/** @typedef {import('./graphql.js').Rpc} Rpc */
/** @typedef {{ uid: string, rpc: Rpc, log: (e: unknown) => void }} Who */

const lower = (/** @type {string} */ s) => s.toLowerCase();
const upper = (/** @type {string} */ s) => s.toUpperCase();
const SET_OUT = /** @type {Record<string, string>} */ ({ normal: 'NORMAL', warmup: 'WARMUP', drop: 'DROPSET', failure: 'FAILURE' });
const LOAD_OUT = /** @type {Record<string, string>} */ ({ same: 'SAME', percent: 'PERCENT', delta: 'DELTA_KG', rpe: 'RPE', rir: 'RIR' });

const SET_FIELDS = 'type weightKg reps repsMax durationSeconds distanceMeters rpe restSeconds';
const EX_FIELDS = `index notes supersetId restSeconds exercise { id title } sets { ${SET_FIELDS} }`;

/** A set as a short phrase: "8–12 reps", "60 kg × 5", "45 s". */
function setText(/** @type {any} */ s) {
  const reps = s.reps != null ? (s.repsMax != null && s.repsMax > s.reps ? `${s.reps}–${s.repsMax}` : String(s.reps)) : '';
  const parts = [
    s.weightKg != null ? `${s.weightKg} kg${reps ? ' × ' + reps : ''}` : reps ? `${reps} reps` : '',
    s.durationSeconds != null ? `${s.durationSeconds} s` : '',
    s.distanceMeters != null ? `${s.distanceMeters} m` : '',
    s.rpe != null ? `@ RPE ${s.rpe}` : '',
  ].filter(Boolean);
  return (s.type && s.type !== 'NORMAL' ? `${lower(s.type)}: ` : '') + (parts.join(' ') || 'set');
}

/** @param {any[]} exercises */
function exercisesText(exercises) {
  return exercises
    .map((e) => `- ${e.exercise.title} [${e.exercise.id}]${e.supersetId != null ? ` (superset ${e.supersetId})` : ''}${e.restSeconds ? `, rest ${e.restSeconds}s` : ''}: ${e.sets.map(setText).join('; ')}${e.notes ? `\n  notes: ${e.notes}` : ''}`)
    .join('\n');
}

/* ---------------- tools ---------------- */

/** @type {{ name: string, title: string, description: string, inputSchema: any, annotations: any, run: (who: Who, args: any) => Promise<string> }[]} */
export const TOOLS = [
  {
    name: 'search_exercises',
    title: 'Search exercises',
    description: "Search Ironwood's exercise library and the person's custom exercises by name or muscle. Use the exact titles (or ids) in add_routines.",
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Words in the name, e.g. "row" or "lateral raise". Leave out to list by muscle.' },
        muscle: { type: 'string', description: 'A muscle group, e.g. chest, lats, upper_back, shoulders, biceps, triceps, quadriceps, hamstrings, glutes, calves, abdominals.' },
        custom_only: { type: 'boolean', description: "Only the person's own custom exercises." },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 30 },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(who, a) {
      const filter = {
        ...(a.query ? { search: String(a.query).slice(0, 100) } : {}),
        ...(a.muscle ? { muscleGroup: upper(String(a.muscle).replace(/[\s-]+/g, '_')) } : {}),
        ...(a.custom_only ? { isCustom: true } : {}),
      };
      const d = await gqlAs(who, 'query($f: ExerciseFilter, $n: Int) { exercises(pageSize: $n, filter: $f) { totalCount items { id title type equipment primaryMuscleGroup isCustom } } }', {
        f: filter,
        n: Math.min(100, Math.max(1, Number(a.limit) || 30)),
      });
      const { totalCount, items } = d.exercises;
      if (!items.length) return 'No exercises match. Try fewer words, or another muscle.';
      return [
        `${totalCount} match${totalCount === 1 ? '' : 'es'}${totalCount > items.length ? ` (first ${items.length})` : ''}:`,
        ...items.map((/** @type {any} */ x) => `- ${x.title} [${x.id}] · ${lower(x.equipment)} · ${lower(x.primaryMuscleGroup)} · ${lower(x.type)}${x.isCustom ? ' · custom' : ''}`),
      ].join('\n');
    },
  },
  {
    name: 'list_routines',
    title: 'List routines',
    description: "The person's routines and folders, with each routine's exercises.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(who) {
      const d = await gqlAs(who, '{ routineFolders(pageSize: 100) { items { id title weeks archivedAt } } routines(pageSize: 100) { totalCount items { id title folderId exercises { exercise { title } sets { type } } } } }');
      const folders = d.routineFolders.items;
      const routines = d.routines.items;
      if (!routines.length) return 'No routines yet.';
      /** @param {any} r */
      const line = (r) => `  - ${r.title} [${r.id}]: ${r.exercises.map((/** @type {any} */ e) => `${e.exercise.title} ×${e.sets.filter((/** @type {any} */ s) => s.type !== 'WARMUP').length}`).join(', ') || 'empty'}`;
      const out = [];
      for (const f of folders) {
        const inside = routines.filter((/** @type {any} */ r) => r.folderId === f.id);
        if (!inside.length) continue;
        out.push(`${f.title}${f.weeks ? ` (${f.weeks}-week program)` : ''}${f.archivedAt ? ' (archived)' : ''}:`, ...inside.map(line));
      }
      const loose = routines.filter((/** @type {any} */ r) => !r.folderId || !folders.some((/** @type {any} */ f) => f.id === r.folderId));
      if (loose.length) out.push('Not in a folder:', ...loose.map(line));
      return out.join('\n');
    },
  },
  {
    name: 'get_routine',
    title: 'Get a routine',
    description: 'One routine in full: every exercise and set, with targets and rest.',
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'The routine id from list_routines.' } }, required: ['id'], additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(who, a) {
      const d = await gqlAs(who, `query($id: ID!) { routine(id: $id) { id title notes progression folder { title } exercises { ${EX_FIELDS} } } }`, { id: String(a.id ?? '') });
      const r = d.routine;
      if (!r) return 'No routine with that id.';
      return [`${r.title} [${r.id}]${r.folder ? ` in ${r.folder.title}` : ''}${r.progression ? ' (progressive overload on)' : ''}`, r.notes ? `Notes: ${r.notes}` : '', exercisesText(r.exercises)].filter(Boolean).join('\n');
    },
  },
  {
    name: 'recent_workouts',
    title: 'Recent workouts',
    description: 'Logged workouts, newest first, with every set (weights in kg). Use to see what the person has been doing and lifting.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'integer', minimum: 1, maximum: 20, default: 5 },
        since: { type: 'string', description: 'Only workouts from this date on (YYYY-MM-DD).' },
        exercise_id: { type: 'string', description: 'Only workouts with this exercise.' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run(who, a) {
      const since = typeof a.since === 'string' && /^\d{4}-\d{2}-\d{2}/.test(a.since) ? new Date(a.since).toISOString() : undefined;
      const d = await gqlAs(who, `query($n: Int, $f: WorkoutFilter) { workouts(pageSize: $n, filter: $f) { totalCount items { id title startTime durationSeconds volumeKg description exercises { ${EX_FIELDS} } } } }`, {
        n: Math.min(20, Math.max(1, Number(a.limit) || 5)),
        f: { ...(since ? { fromDate: since } : {}), ...(a.exercise_id ? { exerciseId: String(a.exercise_id) } : {}) },
      });
      const { totalCount, items } = d.workouts;
      if (!items.length) return 'No workouts logged' + (since || a.exercise_id ? ' that match.' : ' yet.');
      return [
        `${totalCount} workout${totalCount === 1 ? '' : 's'}${totalCount > items.length ? `, newest ${items.length}` : ''}:`,
        ...items.map(
          (/** @type {any} */ w) =>
            `\n## ${w.title} · ${w.startTime.slice(0, 10)} · ${Math.round(w.durationSeconds / 60)} min · ${Math.round(w.volumeKg)} kg volume${w.description ? `\n${w.description}` : ''}\n${exercisesText(w.exercises)}`,
        ),
      ].join('\n');
    },
  },
  {
    name: 'get_pack_format',
    title: 'Routine format',
    description: 'How to write routines for add_routines: the Ironwood routine pack format, with an example.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
    async run() {
      return PACK_FORMAT_GUIDE;
    },
  },
  {
    name: 'add_routines',
    title: 'Add routines',
    description:
      "Add one or more routines to the person's Ironwood app, in a new folder. Pass a routine pack (call get_pack_format for the format): " +
      'title, routines with exercises and sets (reps or rep ranges, warm-ups, rest, supersets), and customExercises for anything not in the library. ' +
      'Use exact names from search_exercises; close names are matched, and unknown ones become custom exercises. Leave out weights. ' +
      'Show the plan to the person and get their OK before calling this.',
    inputSchema: {
      type: 'object',
      properties: {
        pack: {
          type: 'object',
          description: 'The routine pack: { "title", "description"?, "routines": [{ "title", "notes"?, "exercises": [{ "exercise", "restSeconds"?, "superset"?, "sets": [{ "type"?, "reps"?, "repsMax"?, "durationSeconds"? }] }] }], "customExercises"? }',
          properties: { title: { type: 'string' }, routines: { type: 'array', items: { type: 'object' } } },
          required: ['routines'],
        },
      },
      required: ['pack'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    run: addRoutines,
  },
];

/** @param {Who} who @param {any} a */
async function addRoutines(who, a) {
  let read;
  try {
    read = readPack(a.pack ?? a);
  } catch (e) {
    if (e instanceof PackError) return `Couldn't read the pack: ${e.message}`;
    throw e;
  }
  const { pack, warnings } = read;

  // Everything to match against: the person's custom exercises, then the library.
  /** @type {any[]} */
  const custom = [];
  for (let page = 1; page <= 10; page++) {
    const d = await gqlAs(who, 'query($p: Int) { exercises(page: $p, pageSize: 100, filter: { isCustom: true }) { pageCount items { id title type equipment primaryMuscleGroup secondaryMuscleGroups } } }', { p: page });
    custom.push(...d.exercises.items);
    if (page >= d.exercises.pageCount) break;
  }
  const mine = custom.map((x) => ({ id: x.id, name: x.title, type: lower(x.type), equipment: lower(x.equipment), primary: lower(x.primaryMuscleGroup), secondary: x.secondaryMuscleGroups.map(lower), custom: true }));
  const plan = planImport(pack, [...mine, ...BUILTIN_EXERCISES], { id: randomUUID });

  // New custom exercises first: the routines need their ids.
  /** @type {Map<string, string>} */
  const ids = new Map();
  for (const x of plan.newExercises) {
    const d = await gqlAs(who, 'mutation($i: ExerciseInput!) { createExercise(input: $i) { id } }', {
      i: { title: x.name, type: upper(x.type), equipment: upper(x.equipment), primaryMuscleGroup: upper(x.primary), secondaryMuscleGroups: x.secondary.map(upper) },
    });
    ids.set(x.id, d.createExercise.id);
  }

  const taken = new Set((await gqlAs(who, '{ routineFolders(pageSize: 100) { items { title } } }')).routineFolders.items.map((/** @type {any} */ f) => f.title.toLowerCase()));
  const base = plan.title.trim() || 'From your AI';
  let title = base;
  for (let i = 2; taken.has(title.toLowerCase()); i++) title = `${base} (${i})`;
  const folder = (await gqlAs(who, 'mutation($i: RoutineFolderInput!) { createRoutineFolder(input: $i) { id } }', { i: { title } })).createRoutineFolder;

  const made = [];
  for (const r of plan.routines) {
    const input = {
      title: r.name,
      notes: r.notes || null,
      folderId: folder.id,
      ...(pack.progression ? { progression: true } : {}),
      exercises: r.exercises.map((/** @type {any} */ e) => ({
        exerciseId: ids.get(e.exerciseId) ?? e.exerciseId,
        notes: e.notes || null,
        supersetId: e.supersetId,
        restSeconds: e.restSec,
        sets: e.sets.map((/** @type {any} */ s) => ({
          type: SET_OUT[s.type] ?? 'NORMAL',
          ...(s.weight != null ? { weightKg: s.weight } : {}),
          ...(s.reps != null ? { reps: s.reps } : {}),
          ...(s.repsMax != null ? { repsMax: s.repsMax } : {}),
          ...(s.duration != null ? { durationSeconds: Math.round(s.duration) } : {}),
          ...(s.distance != null ? { distanceMeters: s.distance * 1000 } : {}),
          ...(s.rest != null ? { restSeconds: s.rest } : {}),
          ...(s.load ? { load: { mode: LOAD_OUT[s.load.mode], ...(s.load.value != null ? { value: s.load.value } : {}) } } : {}),
          ...(s.myo ? { myo: { kind: s.myo.kind === 'mini' ? 'MINI_SETS' : 'EXTRA_REPS', count: s.myo.count, ...(s.myo.reps != null ? { reps: s.myo.reps } : {}) } } : {}),
        })),
      })),
    };
    const d = await gqlAs(who, 'mutation($i: RoutineInput!) { createRoutine(input: $i) { id title } }', { i: input });
    made.push(d.createRoutine);
  }

  const notes = [...plan.warnings, ...warnings];
  if (plan.weeks) notes.push(`This was a ${plan.weeks}-week program: the routines were added as they are in week 1. Week-by-week changes can be set up in the app.`);
  return [
    `Added ${made.length} routine${made.length === 1 ? '' : 's'} to the folder "${title}" in Ironwood. They show up in the app's Workout tab after it syncs.`,
    ...made.map((r) => `- ${r.title} [${r.id}]`),
    plan.newExercises.length ? `New custom exercises: ${plan.newExercises.map((/** @type {any} */ x) => x.name).join(', ')}.` : '',
    plan.renamed.length ? `Matched to library names: ${plan.renamed.map((/** @type {any} */ r) => `${r.from} → ${r.to}`).join('; ')}.` : '',
    notes.length ? `Notes: ${notes.join(' ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/* ---------------- protocol ---------------- */

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, GET, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id',
  'access-control-expose-headers': 'www-authenticate, mcp-session-id',
};
/** @param {number} status @param {unknown} body @param {Record<string, string>} [headers] */
const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS, ...headers } });
/** @param {unknown} id @param {number} code @param {string} message */
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id: id ?? null, error: { code, message } });

/**
 * @param {{ rpc: Rpc, log?: (e: unknown) => void }} deps
 * @returns {(req: Request) => Promise<Response>}
 */
export function createMcpHandler({ rpc, log = console.error }) {
  return async function handle(req) {
    const url = new URL(req.url);
    const origin = `${url.protocol}//${url.host}`;
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (req.method !== 'POST') return json(405, rpcError(null, -32000, 'This server answers POST requests only (no event stream).'), { allow: 'POST, OPTIONS' });

    // ---- who is asking
    const unauthorized = (/** @type {string} */ why) =>
      json(401, rpcError(null, -32001, why), {
        'www-authenticate': `Bearer realm="ironwood", resource_metadata="${origin}/.well-known/oauth-protected-resource"${why.includes('invalid') ? ', error="invalid_token"' : ''}`,
      });
    const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? '';
    if (!token) return unauthorized('Sign in to Ironwood to use this connector.');
    if (!/^iw_[0-9a-f]{48}$/.test(token)) return unauthorized('invalid token');
    const auth = await authenticateKey(token, rpc, log);
    if (auth === 'error') return json(500, rpcError(null, -32603, 'internal error'));
    if (!auth) return unauthorized('invalid or revoked token');
    if (auth.hits > RATE_LIMIT_PER_MINUTE) return json(429, rpcError(null, -32000, `rate limit is ${RATE_LIMIT_PER_MINUTE} requests a minute`), { 'retry-after': String(60 - new Date().getUTCSeconds()) });
    /** @type {Who} */
    const who = { uid: auth.user_id, rpc, log };

    // ---- the message
    const text = await req.text();
    if (text.length > 1_000_000) return json(413, rpcError(null, -32600, 'request is too large'));
    let msg;
    try {
      msg = JSON.parse(text);
    } catch {
      return json(400, rpcError(null, -32700, 'parse error'));
    }
    if (Array.isArray(msg)) {
      const out = (await Promise.all(msg.map((m) => answer(m, who)))).filter(Boolean);
      return out.length ? json(200, out) : new Response(null, { status: 202, headers: CORS });
    }
    const out = await answer(msg, who);
    return out ? json(200, out) : new Response(null, { status: 202, headers: CORS });
  };
}

/** One JSON-RPC message → its response (null for notifications and responses). @param {any} m @param {Who} who */
async function answer(m, who) {
  if (!m || typeof m !== 'object' || m.jsonrpc !== '2.0') return rpcError(m?.id, -32600, 'invalid request');
  if (typeof m.method !== 'string') return null; // a response to us, or junk: nothing to say
  const isNote = !('id' in m);
  const ok = (/** @type {unknown} */ result) => (isNote ? null : { jsonrpc: '2.0', id: m.id, result });
  const p = m.params ?? {};
  switch (m.method) {
    case 'initialize': {
      const asked = typeof p.protocolVersion === 'string' ? p.protocolVersion : '';
      return ok({
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER,
        instructions: INSTRUCTIONS,
      });
    }
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOLS.map(({ run: _run, ...t }) => t) });
    case 'tools/call': {
      const tool = TOOLS.find((t) => t.name === p.name);
      if (!tool) return isNote ? null : rpcError(m.id, -32602, `unknown tool: ${String(p.name)}`);
      try {
        const text = await tool.run(who, p.arguments && typeof p.arguments === 'object' ? p.arguments : {});
        return ok({ content: [{ type: 'text', text }] });
      } catch (e) {
        const err = /** @type {any} */ (e);
        // GraphQL user errors carry a code and a safe message; anything else is masked.
        if (err?.code && err.code !== 'INTERNAL_SERVER_ERROR') return ok({ content: [{ type: 'text', text: err.message }], isError: true });
        who.log(e);
        return ok({ content: [{ type: 'text', text: 'Something went wrong in Ironwood. Try again in a moment.' }], isError: true });
      }
    }
    case 'resources/list':
      return ok({ resources: [] });
    case 'prompts/list':
      return ok({ prompts: [] });
    default:
      if (m.method.startsWith('notifications/')) return null;
      return isNote ? null : rpcError(m.id, -32601, `method not found: ${m.method}`);
  }
}
