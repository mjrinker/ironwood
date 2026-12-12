// @ts-check
// POST /api/north: Ironwood ↔ North. See _lib/north.js.
import { createNorthHandler } from './_lib/north.js';
import { admin, rpc } from './_lib/supabase.js';

const handler = createNorthHandler({
  rpc,
  userOf: async (token) => {
    const { data, error } = await admin().auth.getUser(token);
    return error || !data.user ? null : data.user.id;
  },
});

/** @param {Request} req */
export function POST(req) {
  return handler(req);
}
