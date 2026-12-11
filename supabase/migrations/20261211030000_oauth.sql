-- Sign-in for AI connectors (Claude, ChatGPT and other MCP clients) with OAuth 2.1:
-- clients register themselves, the person approves in the app, and the client swaps a
-- one-time code (with PKCE) for a token. The token is an ordinary API key, marked with the
-- client it was issued to, so it shows (and can be revoked) on the API Keys screen.
--
-- Only the server (service_role) touches these tables, except oauth_authorize and
-- oauth_client_info, which the app calls as the signed-in person on the consent screen.

create table public.oauth_clients (
  id text primary key,
  name text not null check (char_length(name) between 1 and 100),
  redirect_uris text[] not null check (cardinality(redirect_uris) between 1 and 10),
  created_at timestamptz not null default now()
);
alter table public.oauth_clients enable row level security;
revoke all on public.oauth_clients from anon, authenticated;

create table public.oauth_codes (
  code_hash text primary key,
  client_id text not null references public.oauth_clients (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  redirect_uri text not null,
  code_challenge text not null,
  expires_at timestamptz not null,
  used_at timestamptz
);
alter table public.oauth_codes enable row level security;
revoke all on public.oauth_codes from anon, authenticated;

alter table public.api_keys add column oauth_client_id text references public.oauth_clients (id) on delete set null;

/** Server: register a client (dynamic client registration). */
create or replace function public.oauth_register(p_name text, p_redirect_uris text[])
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid text := 'iwc_' || encode(extensions.gen_random_bytes(16), 'hex');
begin
  insert into public.oauth_clients (id, name, redirect_uris)
  values (cid, left(coalesce(nullif(trim(p_name), ''), 'AI assistant'), 100), p_redirect_uris);
  return cid;
end;
$$;

/** App: what the consent screen shows, and whether the redirect is one the client registered. */
create or replace function public.oauth_client_info(p_client_id text, p_redirect_uri text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('name', c.name, 'redirect_ok', p_redirect_uri = any (c.redirect_uris))
  from public.oauth_clients c where c.id = p_client_id
$$;

/** App: the signed-in person approves; returns a one-time code (valid for 5 minutes). */
create or replace function public.oauth_authorize(p_client_id text, p_redirect_uri text, p_code_challenge text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  code text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  if uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if not exists (select 1 from public.oauth_clients where id = p_client_id and p_redirect_uri = any (redirect_uris)) then
    raise exception 'unknown client or redirect' using errcode = '22023';
  end if;
  if p_code_challenge !~ '^[A-Za-z0-9_-]{43,128}$' then
    raise exception 'a PKCE code challenge (S256) is required' using errcode = '22023';
  end if;
  insert into public.oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, expires_at)
  values (encode(extensions.digest(code, 'sha256'), 'hex'), p_client_id, uid, p_redirect_uri, p_code_challenge, now() + interval '5 minutes');
  delete from public.oauth_codes where expires_at < now() - interval '1 day';
  return code;
end;
$$;

/**
 * Server: use up a code. Returns the user and the PKCE challenge to check, or null when the
 * code is unknown, expired, already used, or was issued to another client or redirect.
 */
create or replace function public.oauth_take_code(p_code_hash text, p_client_id text, p_redirect_uri text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.oauth_codes;
begin
  update public.oauth_codes set used_at = now()
  where code_hash = p_code_hash and used_at is null and expires_at > now()
  returning * into c;
  if not found or c.client_id <> p_client_id or c.redirect_uri <> p_redirect_uri then
    return null;
  end if;
  return jsonb_build_object('user_id', c.user_id, 'code_challenge', c.code_challenge);
end;
$$;

/** Server: the token for a client, as an API key. Replaces any earlier key for the same client. */
create or replace function public.oauth_issue_key(p_user_id uuid, p_client_id text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text := 'iw_' || encode(extensions.gen_random_bytes(24), 'hex');
  who text;
begin
  select name into who from public.oauth_clients where id = p_client_id;
  if who is null then
    raise exception 'unknown client' using errcode = '22023';
  end if;
  update public.api_keys set revoked_at = now() where user_id = p_user_id and oauth_client_id = p_client_id and revoked_at is null;
  if (select count(*) from public.api_keys where user_id = p_user_id and revoked_at is null) >= 10 then
    raise exception 'limit of 10 active API keys reached' using errcode = '54000';
  end if;
  insert into public.api_keys (user_id, name, prefix, key_hash, oauth_client_id)
  values (p_user_id, left(who, 48) || ' (connector)', left(k, 10), encode(extensions.digest(k, 'sha256'), 'hex'), p_client_id);
  return k;
end;
$$;

revoke execute on function public.oauth_register(text, text[]) from public, anon, authenticated;
revoke execute on function public.oauth_take_code(text, text, text) from public, anon, authenticated;
revoke execute on function public.oauth_issue_key(uuid, text) from public, anon, authenticated;
grant execute on function public.oauth_register(text, text[]) to service_role;
grant execute on function public.oauth_take_code(text, text, text) to service_role;
grant execute on function public.oauth_issue_key(uuid, text) to service_role;
revoke execute on function public.oauth_client_info(text, text) from public, anon;
revoke execute on function public.oauth_authorize(text, text, text) from public, anon;
grant execute on function public.oauth_client_info(text, text) to authenticated;
grant execute on function public.oauth_authorize(text, text, text) to authenticated;
