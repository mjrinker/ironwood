// @ts-check
// Routing, auth and paging for /api/v1. Data access goes through `rpc`, so the same
// handler runs against Supabase in production and an in-memory Postgres in tests.
import { createHash, randomUUID } from 'node:crypto';
import {
  ApiError, exerciseIn, exerciseOut, folderIn, folderOut, measurementIn, measurementOut,
  routineIn, routineOut, workoutIn, workoutOut,
} from './format.js';
import { openapi } from './openapi.js';

/** @typedef {(fn: string, args: Record<string, unknown>) => Promise<any>} Rpc */

export const RATE_LIMIT_PER_MINUTE = 120;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
  'access-control-allow-headers': 'api-key, authorization, content-type',
  'access-control-max-age': '86400',
};

/** @param {number} status @param {unknown} body @param {Record<string, string>} [headers] */
function json(status, body, headers = {}) {
  return new Response(status === 204 ? null : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...CORS, ...headers },
  });
}

/** @param {URL} url @param {number} max */
function paging(url, max) {
  const page = Number(url.searchParams.get('page') ?? 1);
  const size = Number(url.searchParams.get('pageSize') ?? url.searchParams.get('page_size') ?? 10);
  if (!Number.isInteger(page) || page < 1) throw new ApiError(400, 'page must be a whole number, 1 or more');
  if (!Number.isInteger(size) || size < 1 || size > max) throw new ApiError(400, `pageSize must be between 1 and ${max}`);
  return { page, size, offset: (page - 1) * size };
}

/** @param {{ page: number, size: number }} p @param {number} total */
const pageCount = (p, total) => Math.max(1, Math.ceil(total / p.size));

/** @param {Request} req */
async function body(req) {
  const text = await req.text();
  if (text.length > 1_000_000) throw new ApiError(413, 'request body is too large');
  if (!text) throw new ApiError(400, 'request body is required');
  try {
    return JSON.parse(text);
  } catch {
    throw new ApiError(400, 'request body is not valid JSON');
  }
}

/** @param {string} id @param {string} what */
function uuid(id, what) {
  if (!UUID.test(id)) throw new ApiError(404, `${what} not found`);
  return id.toLowerCase();
}

/** Turns a Postgres error from the RPC into an API error. @param {any} e */
function dbError(e) {
  if (e instanceof ApiError) return e;
  const code = e?.code;
  const msg = String(e?.message ?? e);
  if (code === '23503' || msg.includes('unknown exercise')) return new ApiError(400, msg.replace(/^.*?(unknown exercise)/, '$1'));
  if (code === '42501') return new ApiError(404, 'not found');
  if (code === '23514' || code === '22P02' || code === '22007' || code === '22008' || code === '22003' || code === '23502')
    return new ApiError(400, 'invalid value: ' + msg);
  return e;
}

/**
 * @param {{ rpc: Rpc, now?: () => Date, log?: (e: unknown) => void }} deps
 * @returns {(req: Request) => Promise<Response>}
 */
export function createHandler({ rpc, log = console.error }) {
  return async function handle(req) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    const url = new URL(req.url);
    // Path after /api/v1/. Vercel's rewrite passes it as ?path=, a direct hit keeps it in the URL.
    const raw = url.searchParams.get('path') ?? url.pathname.replace(/^\/api\/v1\/?/, '');
    const parts = raw.split('/').filter(Boolean).map(decodeURIComponent);
    try {
      if (parts.length === 0) return json(200, { name: 'Ironwood API', version: 'v1', docs: '/api/v1/docs', openapi: '/api/v1/openapi.json' });
      if (parts[0] === 'openapi.json' && parts.length === 1) return json(200, openapi);
      if (parts[0] === 'docs' && parts.length === 1) return docsPage();

      // ---- auth
      const header = req.headers.get('api-key') ?? req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
      const key = header.trim();
      if (!/^iw_[0-9a-f]{48}$/.test(key)) throw new ApiError(401, 'missing or malformed api-key header');
      const auth = await rpc('api_authenticate', { p_key_hash: createHash('sha256').update(key).digest('hex') });
      if (!auth) throw new ApiError(401, 'invalid or revoked API key');
      if (auth.hits > RATE_LIMIT_PER_MINUTE) {
        const retry = String(60 - new Date().getUTCSeconds());
        return json(429, { error: `rate limit is ${RATE_LIMIT_PER_MINUTE} requests a minute` }, { 'retry-after': retry });
      }
      const uid = auth.user_id;
      const limitHeaders = { 'x-ratelimit-limit': String(RATE_LIMIT_PER_MINUTE), 'x-ratelimit-remaining': String(Math.max(0, RATE_LIMIT_PER_MINUTE - auth.hits)) };
      const res = await route(req, url, parts, uid);
      for (const [k, v] of Object.entries(limitHeaders)) res.headers.set(k, v);
      return res;
    } catch (e) {
      const err = dbError(e);
      if (err instanceof ApiError) return json(err.status, { error: err.message });
      log(e);
      return json(500, { error: 'internal error' });
    }
  };

  /** @param {Request} req @param {URL} url @param {string[]} parts @param {string} uid @returns {Promise<Response>} */
  async function route(req, url, parts, uid) {
    const [resource, id, extra] = parts;
    const m = req.method;
    const notAllowed = () => json(405, { error: `${m} is not supported on /${parts.join('/')}` });
    if (extra != null) throw new ApiError(404, 'not found');

    switch (resource) {
      case 'user': {
        if (id !== 'info' || m !== 'GET') throw new ApiError(404, 'not found');
        return json(200, { data: await rpc('api_user', { uid }) });
      }

      case 'workouts': {
        if (id === 'count' && m === 'GET') {
          const r = await rpc('api_workouts', { uid, p_offset: 0, p_limit: 1 });
          return json(200, { workout_count: r.total });
        }
        if (id === 'events' && m === 'GET') {
          const p = paging(url, 100);
          const sinceRaw = url.searchParams.get('since') ?? '1970-01-01T00:00:00Z';
          const since = new Date(sinceRaw);
          if (Number.isNaN(since.getTime())) throw new ApiError(400, 'since must be an ISO 8601 date');
          const r = await rpc('api_workout_events', { uid, p_since: since.toISOString(), p_offset: p.offset, p_limit: p.size });
          return json(200, {
            page: p.page,
            page_count: pageCount(p, r.total),
            events: r.items.map((/** @type {any} */ ev) => (ev.type === 'updated' ? { type: 'updated', workout: workoutOut(ev.workout) } : ev)),
          });
        }
        if (id == null) {
          if (m === 'GET') {
            const p = paging(url, 100);
            const r = await rpc('api_workouts', { uid, p_offset: p.offset, p_limit: p.size });
            return json(200, { page: p.page, page_count: pageCount(p, r.total), workouts: r.items.map(workoutOut) });
          }
          if (m === 'POST') {
            const w = workoutIn(await body(req), randomUUID(), randomUUID);
            return json(201, { workout: workoutOut(await rpc('api_save_workout', { uid, w })) });
          }
          return notAllowed();
        }
        const wid = uuid(id, 'workout');
        if (m === 'GET') return found(await rpc('api_workout', { uid, wid }), 'workout', workoutOut);
        if (m === 'PUT') {
          if (!(await rpc('api_workout', { uid, wid }))) throw new ApiError(404, 'workout not found');
          const w = workoutIn(await body(req), wid, randomUUID);
          return json(200, { workout: workoutOut(await rpc('api_save_workout', { uid, w })) });
        }
        if (m === 'DELETE') return deleted(await rpc('api_delete_workout', { uid, wid }), 'workout');
        return notAllowed();
      }

      case 'routines': {
        if (id == null) {
          if (m === 'GET') {
            const p = paging(url, 100);
            const r = await rpc('api_routines', { uid, p_offset: p.offset, p_limit: p.size });
            return json(200, { page: p.page, page_count: pageCount(p, r.total), routines: r.items.map(routineOut) });
          }
          if (m === 'POST') {
            const r = routineIn(await body(req), randomUUID(), randomUUID);
            if (r.folder_id) uuid(r.folder_id, 'routine folder');
            return json(201, { routine: routineOut(await rpc('api_save_routine', { uid, r })) });
          }
          return notAllowed();
        }
        const rid = uuid(id, 'routine');
        if (m === 'GET') return found(await rpc('api_routine', { uid, rid }), 'routine', routineOut);
        if (m === 'PUT') {
          if (!(await rpc('api_routine', { uid, rid }))) throw new ApiError(404, 'routine not found');
          const r = routineIn(await body(req), rid, randomUUID);
          if (r.folder_id) uuid(r.folder_id, 'routine folder');
          return json(200, { routine: routineOut(await rpc('api_save_routine', { uid, r })) });
        }
        if (m === 'DELETE') return deleted(await rpc('api_delete_routine', { uid, rid }), 'routine');
        return notAllowed();
      }

      case 'routine_folders': {
        if (id == null) {
          if (m === 'GET') {
            const p = paging(url, 100);
            const r = await rpc('api_folders', { uid, p_offset: p.offset, p_limit: p.size });
            return json(200, { page: p.page, page_count: pageCount(p, r.total), routine_folders: r.items.map(folderOut) });
          }
          if (m === 'POST') {
            const f = folderIn(await body(req), randomUUID());
            return json(201, { routine_folder: folderOut(await rpc('api_save_folder', { uid, f })) });
          }
          return notAllowed();
        }
        const fid = uuid(id, 'routine folder');
        if (m === 'GET') return found(await rpc('api_folder', { uid, fid }), 'routine folder', folderOut);
        if (m === 'PUT') {
          if (!(await rpc('api_folder', { uid, fid }))) throw new ApiError(404, 'routine folder not found');
          const f = folderIn(await body(req), fid);
          return json(200, { routine_folder: folderOut(await rpc('api_save_folder', { uid, f })) });
        }
        if (m === 'DELETE') return deleted(await rpc('api_delete_folder', { uid, fid }), 'routine folder');
        return notAllowed();
      }

      case 'exercise_templates': {
        if (id == null) {
          if (m === 'GET') {
            const p = paging(url, 100);
            const r = await rpc('api_exercises', { uid, p_offset: p.offset, p_limit: p.size });
            return json(200, { page: p.page, page_count: pageCount(p, r.total), exercise_templates: r.items.map(exerciseOut) });
          }
          if (m === 'POST') {
            const e = exerciseIn(await body(req), randomUUID());
            const saved = await rpc('api_save_exercise', { uid, e });
            return json(201, { id: saved.id, exercise_template: exerciseOut(saved) });
          }
          return notAllowed();
        }
        if (id.length > 80) throw new ApiError(404, 'exercise template not found');
        if (m === 'GET') return found(await rpc('api_exercise', { uid, eid: id }), 'exercise template', exerciseOut);
        if (m === 'PUT') {
          const current = await rpc('api_exercise', { uid, eid: id });
          if (!current) throw new ApiError(404, 'exercise template not found');
          if (current.owner_id == null) throw new ApiError(403, 'built-in exercises cannot be changed');
          const e = exerciseIn(await body(req), id);
          const saved = await rpc('api_save_exercise', { uid, e });
          return json(200, { id: saved.id, exercise_template: exerciseOut(saved) });
        }
        return notAllowed();
      }

      case 'body_measurements': {
        if (id == null) {
          if (m === 'GET') {
            const p = paging(url, 100);
            const r = await rpc('api_measurements', { uid, p_offset: p.offset, p_limit: p.size });
            return json(200, { page: p.page, page_count: pageCount(p, r.total), body_measurements: r.items.map(measurementOut) });
          }
          if (m === 'POST') {
            const mm = measurementIn(await body(req), randomUUID());
            return json(201, { body_measurement: measurementOut(await rpc('api_save_measurement', { uid, m: mm })) });
          }
          return notAllowed();
        }
        const mid = uuid(id, 'body measurement');
        if (m === 'GET') return found(await rpc('api_measurement', { uid, mid }), 'body measurement', measurementOut);
        if (m === 'PUT') {
          if (!(await rpc('api_measurement', { uid, mid }))) throw new ApiError(404, 'body measurement not found');
          const mm = measurementIn(await body(req), mid);
          return json(200, { body_measurement: measurementOut(await rpc('api_save_measurement', { uid, m: mm })) });
        }
        if (m === 'DELETE') return deleted(await rpc('api_delete_measurement', { uid, mid }), 'body measurement');
        return notAllowed();
      }

      default:
        throw new ApiError(404, 'not found');
    }
  }
}

/** @template T @param {T | null} row @param {string} what @param {(r: T) => unknown} fmt */
function found(row, what, fmt) {
  if (!row) throw new ApiError(404, `${what} not found`);
  return json(200, fmt(row));
}

/** @param {boolean} ok @param {string} what */
function deleted(ok, what) {
  if (!ok) throw new ApiError(404, `${what} not found`);
  return json(204, null);
}

function docsPage() {
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ironwood API</title>
<style>body{margin:0}</style>
</head>
<body>
<redoc spec-url="/api/v1/openapi.json"></redoc>
<script src="https://cdn.redoc.ly/redoc/v2.5.0/bundles/redoc.standalone.js"></script>
</body>
</html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });
}
