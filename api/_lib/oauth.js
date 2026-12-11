// @ts-check
// OAuth 2.1 for the MCP connector: discovery documents, dynamic client registration and the
// token endpoint. The person approves on the app's /connect page (see src/pages/Connect.tsx),
// which asks the database for a one-time code; the client swaps it here, with its PKCE
// verifier, for an access token. Tokens are Ironwood API keys (no expiry, revocable in the app).
import { createHash } from 'node:crypto';

/** @typedef {import('./graphql.js').Rpc} Rpc */

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'authorization, content-type, mcp-protocol-version' };
/** @param {number} status @param {unknown} body */
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });
/** @param {string} error @param {string} description @param {number} [status] */
const oauthError = (error, description, status = 400) => json(status, { error, error_description: description });

/** @param {string} origin */
export const resourceMetadata = (origin) => ({
  resource: `${origin}/api/mcp`,
  authorization_servers: [origin],
  bearer_methods_supported: ['header'],
  resource_name: 'Ironwood',
  resource_documentation: `${origin}/discover/ai`,
});

/** @param {string} origin */
export const serverMetadata = (origin) => ({
  issuer: origin,
  authorization_endpoint: `${origin}/connect`,
  token_endpoint: `${origin}/api/oauth/token`,
  registration_endpoint: `${origin}/api/oauth/register`,
  response_types_supported: ['code'],
  response_modes_supported: ['query'],
  grant_types_supported: ['authorization_code'],
  code_challenge_methods_supported: ['S256'],
  token_endpoint_auth_methods_supported: ['none'],
  scopes_supported: ['ironwood'],
});

/** Redirects a client may register: https anywhere, or http on this machine (desktop apps). @param {unknown} u */
export function redirectOk(u) {
  if (typeof u !== 'string' || u.length > 500) return false;
  try {
    const x = new URL(u);
    if (x.hash) return false;
    if (x.protocol === 'https:') return true;
    if (x.protocol === 'http:') return ['localhost', '127.0.0.1', '[::1]'].includes(x.hostname);
    // Native apps' own schemes (e.g. cursor://), but never script-like ones.
    return /^[a-z][a-z0-9+.-]*:$/.test(x.protocol) && !['javascript:', 'data:', 'file:', 'vbscript:', 'blob:'].includes(x.protocol);
  } catch {
    return false;
  }
}

const b64url = (/** @type {Buffer} */ b) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** @param {Request} req @returns {Promise<Record<string, string>>} */
async function formOf(req) {
  const text = await req.text();
  if (text.length > 20_000) return {};
  if (req.headers.get('content-type')?.includes('application/json')) {
    try {
      const o = JSON.parse(text);
      return o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, String(v)])) : {};
    } catch {
      return {};
    }
  }
  return Object.fromEntries(new URLSearchParams(text));
}

/**
 * @param {{ rpc: Rpc, log?: (e: unknown) => void }} deps
 * @returns {(req: Request) => Promise<Response>}
 */
export function createOAuthHandler({ rpc, log = console.error }) {
  return async function handle(req) {
    const url = new URL(req.url);
    const origin = `${url.protocol}//${url.host}`;
    const route = url.searchParams.get('r') ?? (url.pathname.includes('oauth-protected-resource') ? 'resource' : url.pathname.includes('/.well-known/') ? 'metadata' : url.pathname.split('/').pop());
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

    if (route === 'resource' || route === 'metadata') {
      if (req.method !== 'GET') return oauthError('invalid_request', 'use GET', 405);
      return json(200, route === 'resource' ? resourceMetadata(origin) : serverMetadata(origin));
    }
    if (req.method !== 'POST') return oauthError('invalid_request', 'use POST', 405);

    try {
      if (route === 'register') {
        /** @type {any} */
        let body;
        try {
          body = JSON.parse(await req.text());
        } catch {
          return oauthError('invalid_client_metadata', 'send JSON');
        }
        const uris = body?.redirect_uris;
        if (!Array.isArray(uris) || !uris.length || uris.length > 10 || !uris.every(redirectOk)) {
          return oauthError('invalid_redirect_uri', 'redirect_uris must be 1–10 https URLs (or http on localhost)');
        }
        const name = typeof body.client_name === 'string' ? body.client_name.slice(0, 100) : 'AI assistant';
        const id = await rpc('oauth_register', { p_name: name, p_redirect_uris: uris });
        return json(201, {
          client_id: id,
          client_id_issued_at: Math.floor(Date.now() / 1000),
          client_name: name,
          redirect_uris: uris,
          grant_types: ['authorization_code'],
          response_types: ['code'],
          token_endpoint_auth_method: 'none',
        });
      }

      if (route === 'token') {
        const f = await formOf(req);
        if (f.grant_type !== 'authorization_code') return oauthError('unsupported_grant_type', 'only authorization_code is supported; tokens do not expire');
        if (!f.code || !f.code_verifier || !f.client_id || !f.redirect_uri) return oauthError('invalid_request', 'code, code_verifier, client_id and redirect_uri are required');
        if (!/^[A-Za-z0-9._~-]{43,128}$/.test(f.code_verifier)) return oauthError('invalid_request', 'code_verifier must be 43–128 characters');
        const taken = await rpc('oauth_take_code', {
          p_code_hash: createHash('sha256').update(f.code).digest('hex'),
          p_client_id: f.client_id,
          p_redirect_uri: f.redirect_uri,
        });
        if (!taken) return oauthError('invalid_grant', 'the code is invalid, expired or already used');
        if (b64url(createHash('sha256').update(f.code_verifier).digest()) !== taken.code_challenge) return oauthError('invalid_grant', 'PKCE verification failed');
        let key;
        try {
          key = await rpc('oauth_issue_key', { p_user_id: taken.user_id, p_client_id: f.client_id });
        } catch (e) {
          if (/** @type {any} */ (e)?.code === '54000') return oauthError('invalid_request', 'You have 10 active API keys. Revoke one in Ironwood (Settings, API Keys) and connect again.');
          throw e;
        }
        return json(200, { access_token: key, token_type: 'Bearer', scope: 'ironwood' });
      }
    } catch (e) {
      log(e);
      return oauthError('server_error', 'internal error', 500);
    }
    return oauthError('invalid_request', 'not found', 404);
  };
}
