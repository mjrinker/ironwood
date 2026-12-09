// @ts-check
// Ironwood's public GraphQL API at /api/graphql. See api/_lib/graphql.js.
import { createHandler } from './_lib/graphql.js';
import { admin, rpc } from './_lib/supabase.js';

/** @param {string} token */
async function verifySession(token) {
  const { data, error } = await admin().auth.getUser(token);
  return error ? null : (data.user?.id ?? null);
}

const handle = createHandler({ rpc, verifySession });

export const GET = handle;
export const POST = handle;
export const OPTIONS = handle;
