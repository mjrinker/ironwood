// @ts-check
// OAuth for the MCP connector: /.well-known/oauth-* and /api/oauth/{register,token}
// (rewritten here in vercel.json). See api/_lib/oauth.js.
import { createOAuthHandler } from './_lib/oauth.js';
import { rpc } from './_lib/supabase.js';

const handle = createOAuthHandler({ rpc });

export const GET = handle;
export const POST = handle;
export const OPTIONS = handle;
