// @ts-check
// Ironwood public API. vercel.json rewrites /api/v1/* here; see api/_lib/handler.js.
import { createHandler } from './_lib/handler.js';
import { rpc } from './_lib/supabase.js';

const handle = createHandler({ rpc });

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const DELETE = handle;
export const OPTIONS = handle;
