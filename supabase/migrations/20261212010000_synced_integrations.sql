-- Integrations follow the account instead of staying on one device.
--
-- 1. profiles.prefs: app settings that sync (for now the Apple Health ones: on/off, Shortcut
--    names, run automatically, body weight for calories). The newest change wins, by prefs_updated_at.
-- 2. north_links: the North connection (API key, habit, and what each workout has added to it).
--    Only Ironwood's server reads it: it does the adding from the workouts in the cloud, one run
--    at a time (lease_until), so several devices can't add the same workout twice.

alter table public.profiles
  add column prefs jsonb not null default '{}'::jsonb check (jsonb_typeof(prefs) = 'object' and pg_column_size(prefs) <= 8192),
  add column prefs_updated_at timestamptz;

create table public.north_links (
  user_id uuid primary key references auth.users (id) on delete cascade,
  api_key text not null check (char_length(api_key) between 1 and 500),
  habit_id text not null check (char_length(habit_id) between 1 and 200),
  habit_title text not null default '' check (char_length(habit_title) <= 200),
  since timestamptz not null,
  reset_time text not null default '' check (char_length(reset_time) <= 10),
  time_zone text not null default 'UTC' check (char_length(time_zone) between 1 and 64),
  -- { workoutId: { "YYYY-MM-DD": seconds } }, see src/lib/northPlan.ts
  sent jsonb not null default '{}'::jsonb check (jsonb_typeof(sent) = 'object'),
  last_sync timestamptz,
  last_error text not null default '' check (char_length(last_error) <= 300),
  lease_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger north_links_updated_at before update on public.north_links
  for each row execute function public.set_updated_at();

alter table public.north_links enable row level security;
-- No policies: the app never reads this table (the key stays on the server).
revoke all on public.north_links from anon, authenticated;

create or replace function public.north_status_of(l public.north_links)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case when l.user_id is null then null else jsonb_build_object(
    'habitId', l.habit_id,
    'habitTitle', l.habit_title,
    'since', (extract(epoch from l.since) * 1000)::bigint,
    'resetTime', l.reset_time,
    'timeZone', l.time_zone,
    'lastSync', (extract(epoch from l.last_sync) * 1000)::bigint,
    'lastError', l.last_error,
    'syncing', coalesce(l.lease_until > now(), false)
  ) end;
$$;

create or replace function public.north_status(p_user uuid)
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select public.north_status_of(l) from public.north_links l where l.user_id = p_user;
$$;

create or replace function public.north_key(p_user uuid)
returns text
language sql
security definer
set search_path = ''
as $$
  select api_key from public.north_links where user_id = p_user;
$$;

-- Connect, or choose another habit. p_key null keeps the saved key.
-- Choosing the same habit again keeps what was sent (and counts from the earlier start);
-- another habit starts fresh. p_merge (a device that was connected before signing in hands
-- over its connection): an existing link wins, except that for the same habit the device's
-- bookkeeping is added so its workouts aren't sent twice.
create or replace function public.north_connect(
  p_user uuid, p_key text, p_habit_id text, p_habit_title text, p_since timestamptz,
  p_reset_time text, p_time_zone text, p_sent jsonb default '{}'::jsonb, p_merge boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.north_links;
begin
  select * into l from public.north_links where user_id = p_user for update;
  if p_sent is null or jsonb_typeof(p_sent) <> 'object' then p_sent := '{}'::jsonb; end if;
  if not found then
    if p_key is null then raise exception 'Add your North API key first' using errcode = '22023'; end if;
    insert into public.north_links (user_id, api_key, habit_id, habit_title, since, reset_time, time_zone, sent)
    values (p_user, p_key, p_habit_id, coalesce(p_habit_title, ''), p_since, coalesce(p_reset_time, ''), coalesce(p_time_zone, 'UTC'), p_sent)
    returning * into l;
  elsif p_merge then
    if l.habit_id = p_habit_id then
      update public.north_links set sent = p_sent || sent, since = least(since, p_since)
      where user_id = p_user returning * into l;
    end if;
  elsif l.habit_id = p_habit_id then
    update public.north_links
    set api_key = coalesce(p_key, api_key), habit_title = coalesce(p_habit_title, habit_title), since = least(since, p_since),
        reset_time = coalesce(p_reset_time, reset_time), time_zone = coalesce(p_time_zone, time_zone), last_error = ''
    where user_id = p_user returning * into l;
  else
    update public.north_links
    set api_key = coalesce(p_key, api_key), habit_id = p_habit_id, habit_title = coalesce(p_habit_title, ''), since = p_since,
        reset_time = coalesce(p_reset_time, reset_time), time_zone = coalesce(p_time_zone, time_zone),
        sent = '{}'::jsonb, last_sync = null, last_error = ''
    where user_id = p_user returning * into l;
  end if;
  return public.north_status_of(l);
end;
$$;

create or replace function public.north_disconnect(p_user uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  with d as (delete from public.north_links where user_id = p_user returning 1) select exists (select 1 from d);
$$;

-- Start a run: null when not connected, {"busy": true} while another run holds the lease,
-- else everything the run needs, the workouts (from the cloud) included.
create or replace function public.north_lease(p_user uuid, p_secs integer default 60)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.north_links;
begin
  update public.north_links set lease_until = now() + make_interval(secs => least(greatest(p_secs, 5), 300))
  where user_id = p_user and (lease_until is null or lease_until < now())
  returning * into l;
  if not found then
    return case when exists (select 1 from public.north_links where user_id = p_user) then '{"busy": true}'::jsonb end;
  end if;
  return jsonb_build_object(
    'key', l.api_key,
    'habitId', l.habit_id,
    'since', (extract(epoch from l.since) * 1000)::bigint,
    'resetTime', l.reset_time,
    'timeZone', l.time_zone,
    'sent', l.sent,
    'workouts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id,
        'start', (extract(epoch from w.started_at) * 1000)::bigint,
        'end', (extract(epoch from w.ended_at) * 1000)::bigint))
      from public.workouts w
      where w.user_id = p_user and w.deleted_at is null and w.started_at >= l.since
    ), '[]'::jsonb)
  );
end;
$$;

-- Finish a run. The bookkeeping is kept only if the habit is still the one the run wrote to.
create or replace function public.north_release(p_user uuid, p_habit_id text, p_sent jsonb, p_error text, p_synced boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.north_links;
begin
  update public.north_links
  set sent = case when habit_id = p_habit_id and jsonb_typeof(p_sent) = 'object' then p_sent else sent end,
      last_error = case when habit_id = p_habit_id then left(coalesce(p_error, ''), 300) else last_error end,
      last_sync = case when habit_id = p_habit_id and p_synced then now() else last_sync end,
      lease_until = null
  where user_id = p_user
  returning * into l;
  return public.north_status_of(l);
end;
$$;

revoke execute on function public.north_status_of(public.north_links) from public, anon, authenticated;
revoke execute on function public.north_status(uuid) from public, anon, authenticated;
revoke execute on function public.north_key(uuid) from public, anon, authenticated;
revoke execute on function public.north_connect(uuid, text, text, text, timestamptz, text, text, jsonb, boolean) from public, anon, authenticated;
revoke execute on function public.north_disconnect(uuid) from public, anon, authenticated;
revoke execute on function public.north_lease(uuid, integer) from public, anon, authenticated;
revoke execute on function public.north_release(uuid, text, jsonb, text, boolean) from public, anon, authenticated;
grant execute on function public.north_status_of(public.north_links) to service_role;
grant execute on function public.north_status(uuid) to service_role;
grant execute on function public.north_key(uuid) to service_role;
grant execute on function public.north_connect(uuid, text, text, text, timestamptz, text, text, jsonb, boolean) to service_role;
grant execute on function public.north_disconnect(uuid) to service_role;
grant execute on function public.north_lease(uuid, integer) to service_role;
grant execute on function public.north_release(uuid, text, jsonb, text, boolean) to service_role;
