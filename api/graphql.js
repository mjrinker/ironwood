// @ts-check
// Ironwood's public GraphQL API at /api/graphql. See api/_lib/graphql.js.
import { createHandler } from './_lib/graphql.js';
import { rpc } from './_lib/supabase.js';

const handle = createHandler({ rpc });

export const GET = handle;
export const POST = handle;
export const OPTIONS = handle;
