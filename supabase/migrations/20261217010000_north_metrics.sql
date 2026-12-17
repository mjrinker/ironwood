-- North: water and macros too. Each one (water, calories, protein, carbs, fat) can fill its own
-- North quantity habit, from the supplements and water logged with each workout, the same way
-- workout time fills the duration habit.
--
-- north_links.metrics: { "<metric>": { habitId, habitTitle, unit, since (ms), sent } }, where
-- sent is { workoutId: { "YYYY-MM-DD": amount } } (see src/lib/northPlan.ts).

alter table public.north_links
  add column metrics jsonb not null default '{}'::jsonb check (jsonb_typeof(metrics) = 'object');

-- Status: the metrics without their bookkeeping.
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
    'syncing', coalesce(l.lease_until > now(), false),
    'metrics', coalesce((select jsonb_object_agg(k, v - 'sent') from jsonb_each(l.metrics) e(k, v)), '{}'::jsonb)
  ) end;
$$;

-- Start a run: now with the metrics, and each workout's intake.
create or replace function public.north_lease(p_user uuid, p_secs integer default 60)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.north_links;
  from_at timestamptz;
begin
  update public.north_links set lease_until = now() + make_interval(secs => least(greatest(p_secs, 5), 300))
  where user_id = p_user and (lease_until is null or lease_until < now())
  returning * into l;
  if not found then
    return case when exists (select 1 from public.north_links where user_id = p_user) then '{"busy": true}'::jsonb end;
  end if;
  select least(l.since, min(to_timestamp((v ->> 'since')::double precision / 1000)))
  into from_at
  from jsonb_each(l.metrics) e(k, v)
  where jsonb_typeof(v -> 'since') = 'number';
  from_at := coalesce(from_at, l.since);
  return jsonb_build_object(
    'key', l.api_key,
    'habitId', l.habit_id,
    'since', (extract(epoch from l.since) * 1000)::bigint,
    'resetTime', l.reset_time,
    'timeZone', l.time_zone,
    'sent', l.sent,
    'metrics', l.metrics,
    'workouts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', w.id,
        'start', (extract(epoch from w.started_at) * 1000)::bigint,
        'end', (extract(epoch from w.ended_at) * 1000)::bigint,
        'intake', w.intake))
      from public.workouts w
      where w.user_id = p_user and w.deleted_at is null and w.started_at >= from_at
    ), '[]'::jsonb)
  );
end;
$$;

-- Finish a run, keeping each metric's bookkeeping only if it still fills the habit the run wrote to.
drop function public.north_release(uuid, text, jsonb, text, boolean);
create function public.north_release(p_user uuid, p_habit_id text, p_sent jsonb, p_error text, p_synced boolean, p_metrics jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.north_links;
begin
  if p_metrics is null or jsonb_typeof(p_metrics) <> 'object' then p_metrics := '{}'::jsonb; end if;
  update public.north_links
  set sent = case when habit_id = p_habit_id and jsonb_typeof(p_sent) = 'object' then p_sent else sent end,
      metrics = coalesce((
        select jsonb_object_agg(k, case
          when p_metrics -> k ->> 'habitId' = v ->> 'habitId' and jsonb_typeof(p_metrics -> k -> 'sent') = 'object'
            then jsonb_set(v, '{sent}', p_metrics -> k -> 'sent')
          else v end)
        from jsonb_each(metrics) e(k, v)
      ), '{}'::jsonb),
      last_error = case when habit_id = p_habit_id then left(coalesce(p_error, ''), 300) else last_error end,
      last_sync = case when habit_id = p_habit_id and p_synced then now() else last_sync end,
      lease_until = null
  where user_id = p_user
  returning * into l;
  return public.north_status_of(l);
end;
$$;

-- Choose (or stop) the habit a metric fills. p_link null stops it. The same habit and unit again
-- keeps what was sent (counting from the earlier start); a new habit or unit starts fresh from
-- p_link.since. p_merge (a device handing over its own connection): an existing link wins, and
-- for the same habit and unit the device's bookkeeping is added.
create or replace function public.north_set_metric(p_user uuid, p_metric text, p_link jsonb, p_merge boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  l public.north_links;
  had jsonb;
  sent jsonb;
begin
  if p_metric not in ('water', 'calories', 'protein', 'carbs', 'fat') then
    raise exception 'Unknown metric' using errcode = '22023';
  end if;
  select * into l from public.north_links where user_id = p_user for update;
  if not found then raise exception 'Connect North first' using errcode = '22023'; end if;
  if p_link is null or jsonb_typeof(p_link) = 'null' then
    if p_merge then return public.north_status_of(l); end if;
    update public.north_links set metrics = metrics - p_metric where user_id = p_user returning * into l;
    return public.north_status_of(l);
  end if;
  if jsonb_typeof(p_link -> 'habitId') <> 'string' or char_length(p_link ->> 'habitId') not between 1 and 200
     or jsonb_typeof(p_link -> 'unit') <> 'string' or jsonb_typeof(p_link -> 'since') <> 'number' then
    raise exception 'Bad link' using errcode = '22023';
  end if;
  had := l.metrics -> p_metric;
  sent := case when jsonb_typeof(p_link -> 'sent') = 'object' then p_link -> 'sent' else '{}'::jsonb end;
  if had is not null and p_merge and not (had ->> 'habitId' = p_link ->> 'habitId' and had ->> 'unit' = p_link ->> 'unit') then
    return public.north_status_of(l);
  end if;
  if had is not null and had ->> 'habitId' = p_link ->> 'habitId' and had ->> 'unit' = p_link ->> 'unit' then
    had := jsonb_build_object(
      'habitId', had -> 'habitId',
      'habitTitle', coalesce(p_link -> 'habitTitle', had -> 'habitTitle'),
      'unit', had -> 'unit',
      'since', to_jsonb(least((had ->> 'since')::double precision, (p_link ->> 'since')::double precision)),
      'sent', case when p_merge then sent || coalesce(had -> 'sent', '{}'::jsonb) else coalesce(had -> 'sent', '{}'::jsonb) end);
  else
    had := jsonb_build_object(
      'habitId', p_link -> 'habitId',
      'habitTitle', to_jsonb(left(coalesce(p_link ->> 'habitTitle', ''), 200)),
      'unit', p_link -> 'unit',
      'since', p_link -> 'since',
      'sent', case when p_merge then sent else '{}'::jsonb end);
  end if;
  update public.north_links set metrics = jsonb_set(metrics, array[p_metric], had), last_error = ''
  where user_id = p_user returning * into l;
  return public.north_status_of(l);
end;
$$;

revoke execute on function public.north_release(uuid, text, jsonb, text, boolean, jsonb) from public, anon, authenticated;
revoke execute on function public.north_set_metric(uuid, text, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.north_release(uuid, text, jsonb, text, boolean, jsonb) to service_role;
grant execute on function public.north_set_metric(uuid, text, jsonb, boolean) to service_role;
