// @ts-check
// Ironwood's MCP connector at /api/mcp. See api/_lib/mcp.js.
import { createMcpHandler } from './_lib/mcp.js';
import { rpc } from './_lib/supabase.js';

const handle = createMcpHandler({ rpc });

export const GET = handle;
export const POST = handle;
export const OPTIONS = handle;
export const DELETE = handle;
