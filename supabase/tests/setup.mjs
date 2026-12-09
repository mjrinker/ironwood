// Shared by the database tests: an in-memory Postgres (PGlite) with stand-ins for
// Supabase's roles and auth schema, with every migration applied.
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import fs from 'fs';
const dir = new URL('../migrations', import.meta.url).pathname;
export async function createDb({ quiet = false } = {}) {
const db = new PGlite({ extensions: { pgcrypto } });
// --- Supabase stand-ins
await db.exec(`
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create schema extensions; create extension pgcrypto schema extensions;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, extensions, public to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated;
grant execute on all functions in schema extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
`);
for (const f of fs.readdirSync(dir).sort()) {
  try { await db.exec(fs.readFileSync(dir + '/' + f, 'utf8')); if (!quiet) console.log('applied', f); }
  catch (e) { console.log('FAILED', f, e.message); process.exit(1); }
}
return db;
}
