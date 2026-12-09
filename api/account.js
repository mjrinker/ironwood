// @ts-check
// DELETE /api/account: permanently deletes the signed-in user and all their data.
// Called by the app with the user's own session token (not an API key).
import { admin } from './_lib/supabase.js';

/** @param {number} status @param {unknown} body */
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** @param {Request} req */
export async function DELETE(req) {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!token) return json(401, { error: 'sign in first' });
  try {
    const sb = admin();
    const { data, error } = await sb.auth.getUser(token);
    if (error || !data.user) return json(401, { error: 'your session has expired; sign in again' });
    // Every table references auth.users with on delete cascade, so this removes all of their data too.
    const del = await sb.auth.admin.deleteUser(data.user.id);
    if (del.error) throw del.error;
    return json(200, { deleted: true });
  } catch (e) {
    console.error(e);
    return json(500, { error: 'could not delete the account' });
  }
}
