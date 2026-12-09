-- Public API support.
--
-- The API runs on the server with the secret key, which bypasses RLS. So every
-- function here takes the caller's user id explicitly and scopes every read and
-- write to it. They are callable by service_role only, never by app clients.
--
-- The write logic of save_workout / save_routine moves into private.*_as(uid, ...)
-- with explicit ownership checks, shared by the app (uid = auth.uid(), under RLS)
-- and the API (uid from the API key).

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated, service_role;

-- ---------------------------------------------------------------- writes

create or replace function private.save_workout_as(uid uuid, w jsonb)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  wid uuid := (w ->> 'id')::uuid;
  rid uuid := nullif(w ->> 'routine_id', '')::uuid;
  bad text;
  result timestamptz;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if wid is null then
    raise exception 'workout id is required' using errcode = '22023';
  end if;

  select e ->> 'exercise_id' into bad
  from jsonb_array_elements(coalesce(w -> 'exercises', '[]'::jsonb)) e
  where not exists (
    select 1 from public.exercises x
    where x.id = e ->> 'exercise_id' and (x.owner_id is null or x.owner_id = uid) and x.deleted_at is null
  )
  limit 1;
  if bad is not null then
    raise exception 'unknown exercise: %', bad using errcode = '23503';
  end if;

  if rid is not null and not exists (select 1 from public.routines r where r.id = rid and r.user_id = uid) then
    rid := null;
  end if;

  insert into public.workouts as t (id, user_id, routine_id, name, notes, started_at, ended_at, health_synced_at, deleted_at)
  values (
    wid, uid, rid,
    coalesce(nullif(w ->> 'name', ''), 'Workout'),
    coalesce(w ->> 'notes', ''),
    (w ->> 'started_at')::timestamptz,
    (w ->> 'ended_at')::timestamptz,
    (w ->> 'health_synced_at')::timestamptz,
    (w ->> 'deleted_at')::timestamptz
  )
  on conflict (id) do update set
    routine_id = excluded.routine_id,
    name = excluded.name,
    notes = excluded.notes,
    started_at = excluded.started_at,
    ended_at = excluded.ended_at,
    health_synced_at = excluded.health_synced_at,
    deleted_at = excluded.deleted_at
  where t.user_id = uid
  returning t.updated_at into result;

  if result is null then
    raise exception 'workout % belongs to another account', wid using errcode = '42501';
  end if;

  delete from public.workout_exercises where workout_id = wid and user_id = uid;

  if w ->> 'deleted_at' is null then
    insert into public.workout_exercises (id, workout_id, user_id, exercise_id, position, notes, rest_seconds, superset_id)
    select (e ->> 'id')::uuid, wid, uid, e ->> 'exercise_id', i - 1,
           coalesce(e ->> 'notes', ''), coalesce((e ->> 'rest_seconds')::int, 0), (e ->> 'superset_id')::int
    from jsonb_array_elements(coalesce(w -> 'exercises', '[]'::jsonb)) with ordinality as x (e, i);

    insert into public.workout_sets (id, workout_exercise_id, user_id, position, type, weight_kg, reps, distance_km, duration_seconds, rpe)
    select (s ->> 'id')::uuid, (e ->> 'id')::uuid, uid, j - 1, coalesce(s ->> 'type', 'normal'),
           (s ->> 'weight_kg')::numeric, (s ->> 'reps')::int, (s ->> 'distance_km')::numeric,
           (s ->> 'duration_seconds')::int, (s ->> 'rpe')::numeric
    from jsonb_array_elements(coalesce(w -> 'exercises', '[]'::jsonb)) e,
         jsonb_array_elements(coalesce(e -> 'sets', '[]'::jsonb)) with ordinality as y (s, j);
  end if;

  return result;
end;
$$;

create or replace function private.save_routine_as(uid uuid, r jsonb)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  rid uuid := (r ->> 'id')::uuid;
  fid uuid := nullif(r ->> 'folder_id', '')::uuid;
  bad text;
  result timestamptz;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if rid is null then
    raise exception 'routine id is required' using errcode = '22023';
  end if;

  select e ->> 'exercise_id' into bad
  from jsonb_array_elements(coalesce(r -> 'exercises', '[]'::jsonb)) e
  where not exists (
    select 1 from public.exercises x
    where x.id = e ->> 'exercise_id' and (x.owner_id is null or x.owner_id = uid) and x.deleted_at is null
  )
  limit 1;
  if bad is not null then
    raise exception 'unknown exercise: %', bad using errcode = '23503';
  end if;

  if fid is not null and not exists (select 1 from public.folders f where f.id = fid and f.user_id = uid) then
    fid := null;
  end if;

  insert into public.routines as t (id, user_id, folder_id, name, notes, position, deleted_at)
  values (
    rid, uid, fid,
    coalesce(nullif(r ->> 'name', ''), 'Routine'),
    coalesce(r ->> 'notes', ''),
    coalesce((r ->> 'position')::int, 0),
    (r ->> 'deleted_at')::timestamptz
  )
  on conflict (id) do update set
    folder_id = excluded.folder_id,
    name = excluded.name,
    notes = excluded.notes,
    position = excluded.position,
    deleted_at = excluded.deleted_at
  where t.user_id = uid
  returning t.updated_at into result;

  if result is null then
    raise exception 'routine % belongs to another account', rid using errcode = '42501';
  end if;

  delete from public.routine_exercises where routine_id = rid and user_id = uid;

  if r ->> 'deleted_at' is null then
    insert into public.routine_exercises (id, routine_id, user_id, exercise_id, position, notes, rest_seconds, superset_id)
    select (e ->> 'id')::uuid, rid, uid, e ->> 'exercise_id', i - 1,
           coalesce(e ->> 'notes', ''), coalesce((e ->> 'rest_seconds')::int, 0), (e ->> 'superset_id')::int
    from jsonb_array_elements(coalesce(r -> 'exercises', '[]'::jsonb)) with ordinality as x (e, i);

    insert into public.routine_sets (id, routine_exercise_id, user_id, position, type, weight_kg, reps, distance_km, duration_seconds, rpe)
    select (s ->> 'id')::uuid, (e ->> 'id')::uuid, uid, j - 1, coalesce(s ->> 'type', 'normal'),
           (s ->> 'weight_kg')::numeric, (s ->> 'reps')::int, (s ->> 'distance_km')::numeric,
           (s ->> 'duration_seconds')::int, (s ->> 'rpe')::numeric
    from jsonb_array_elements(coalesce(r -> 'exercises', '[]'::jsonb)) e,
         jsonb_array_elements(coalesce(e -> 'sets', '[]'::jsonb)) with ordinality as y (s, j);
  end if;

  return result;
end;
$$;

-- The app's entry points keep their signatures and grants.
create or replace function public.save_workout(w jsonb)
returns timestamptz
language sql
security invoker
set search_path = ''
as $$ select private.save_workout_as(auth.uid(), w) $$;

create or replace function public.save_routine(r jsonb)
returns timestamptz
language sql
security invoker
set search_path = ''
as $$ select private.save_routine_as(auth.uid(), r) $$;

-- ---------------------------------------------------------------- JSON shapes

-- A workout with its exercises (plus the exercise's name) and sets, in order.
create or replace function private.workout_json(uid uuid, wid uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select to_jsonb(w) - 'user_id' || jsonb_build_object('exercises', coalesce((
    select jsonb_agg(
      to_jsonb(e) - 'user_id' - 'workout_id' || jsonb_build_object(
        'exercise_name', x.name,
        'sets', coalesce((
          select jsonb_agg(to_jsonb(s) - 'user_id' - 'workout_exercise_id' order by s.position)
          from public.workout_sets s where s.workout_exercise_id = e.id
        ), '[]'::jsonb)
      ) order by e.position)
    from public.workout_exercises e join public.exercises x on x.id = e.exercise_id
    where e.workout_id = w.id
  ), '[]'::jsonb))
  from public.workouts w
  where w.id = wid and w.user_id = uid
$$;

create or replace function private.routine_json(uid uuid, rid uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select to_jsonb(r) - 'user_id' || jsonb_build_object('exercises', coalesce((
    select jsonb_agg(
      to_jsonb(e) - 'user_id' - 'routine_id' || jsonb_build_object(
        'exercise_name', x.name,
        'sets', coalesce((
          select jsonb_agg(to_jsonb(s) - 'user_id' - 'routine_exercise_id' order by s.position)
          from public.routine_sets s where s.routine_exercise_id = e.id
        ), '[]'::jsonb)
      ) order by e.position)
    from public.routine_exercises e join public.exercises x on x.id = e.exercise_id
    where e.routine_id = r.id
  ), '[]'::jsonb))
  from public.routines r
  where r.id = rid and r.user_id = uid
$$;

-- ---------------------------------------------------------------- API keys + rate limiting

create table public.api_usage (
  key_id uuid not null references public.api_keys (id) on delete cascade,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key_id, window_start)
);
alter table public.api_usage enable row level security;
revoke all on public.api_usage from anon, authenticated;

-- Resolves a key (by its sha256 hash) to its owner and counts the request against
-- the current minute. Returns null for unknown or revoked keys.
create or replace function public.api_authenticate(p_key_hash text)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  k public.api_keys;
  n integer;
begin
  select * into k from public.api_keys where key_hash = p_key_hash and revoked_at is null;
  if not found then
    return null;
  end if;

  insert into public.api_usage as u (key_id, window_start, hits)
  values (k.id, date_trunc('minute', now()), 1)
  on conflict (key_id, window_start) do update set hits = u.hits + 1
  returning u.hits into n;

  update public.api_keys set last_used_at = now()
  where id = k.id and (last_used_at is null or last_used_at < now() - interval '1 minute');

  if random() < 0.01 then
    delete from public.api_usage where window_start < now() - interval '1 hour';
  end if;

  return jsonb_build_object('user_id', k.user_id, 'key_id', k.id, 'hits', n);
end;
$$;

-- ---------------------------------------------------------------- user

create or replace function public.api_user(uid uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object('id', p.id, 'name', p.display_name, 'created_at', p.created_at)
  from public.profiles p where p.id = uid
$$;

-- ---------------------------------------------------------------- workouts

create or replace function public.api_workouts(uid uuid, p_offset integer, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.workouts where user_id = uid and deleted_at is null),
    'items', coalesce((
      select jsonb_agg(private.workout_json(uid, w.id) order by w.started_at desc, w.id)
      from (
        select id, started_at from public.workouts
        where user_id = uid and deleted_at is null
        order by started_at desc, id
        offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
      ) w
    ), '[]'::jsonb)
  )
$$;

create or replace function public.api_workout(uid uuid, wid uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select private.workout_json(uid, w.id)
  from public.workouts w where w.id = wid and w.user_id = uid and w.deleted_at is null
$$;

-- Everything that changed since a time, newest first: updates carry the workout, deletions just the id.
create or replace function public.api_workout_events(uid uuid, p_since timestamptz, p_offset integer, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.workouts where user_id = uid and updated_at > p_since),
    'items', coalesce((
      select jsonb_agg(
        case when w.deleted_at is null
          then jsonb_build_object('type', 'updated', 'workout', private.workout_json(uid, w.id))
          else jsonb_build_object('type', 'deleted', 'id', w.id, 'deleted_at', w.deleted_at)
        end
        order by w.updated_at desc, w.id)
      from (
        select id, updated_at, deleted_at from public.workouts
        where user_id = uid and updated_at > p_since
        order by updated_at desc, id
        offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
      ) w
    ), '[]'::jsonb)
  )
$$;

create or replace function public.api_save_workout(uid uuid, w jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform private.save_workout_as(uid, w - 'deleted_at' - 'health_synced_at');
  return private.workout_json(uid, (w ->> 'id')::uuid);
end;
$$;

create or replace function public.api_delete_workout(uid uuid, wid uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.workouts set deleted_at = now() where id = wid and user_id = uid and deleted_at is null;
  if not found then
    return false;
  end if;
  delete from public.workout_exercises where workout_id = wid and user_id = uid;
  return true;
end;
$$;

-- ---------------------------------------------------------------- routines

create or replace function public.api_routines(uid uuid, p_offset integer, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.routines where user_id = uid and deleted_at is null),
    'items', coalesce((
      select jsonb_agg(private.routine_json(uid, r.id) order by r.position, r.created_at, r.id)
      from (
        select id, position, created_at from public.routines
        where user_id = uid and deleted_at is null
        order by position, created_at, id
        offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
      ) r
    ), '[]'::jsonb)
  )
$$;

create or replace function public.api_routine(uid uuid, rid uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select private.routine_json(uid, r.id)
  from public.routines r where r.id = rid and r.user_id = uid and r.deleted_at is null
$$;

create or replace function public.api_save_routine(uid uuid, r jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform private.save_routine_as(uid, r - 'deleted_at');
  return private.routine_json(uid, (r ->> 'id')::uuid);
end;
$$;

create or replace function public.api_delete_routine(uid uuid, rid uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.routines set deleted_at = now() where id = rid and user_id = uid and deleted_at is null;
  if not found then
    return false;
  end if;
  delete from public.routine_exercises where routine_id = rid and user_id = uid;
  return true;
end;
$$;

-- ---------------------------------------------------------------- routine folders

create or replace function public.api_folders(uid uuid, p_offset integer, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.folders where user_id = uid and deleted_at is null),
    'items', coalesce((
      select jsonb_agg(to_jsonb(f) - 'user_id' order by f.position, f.created_at, f.id)
      from (
        select * from public.folders
        where user_id = uid and deleted_at is null
        order by position, created_at, id
        offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
      ) f
    ), '[]'::jsonb)
  )
$$;

create or replace function public.api_folder(uid uuid, fid uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select to_jsonb(f) - 'user_id' from public.folders f where f.id = fid and f.user_id = uid and f.deleted_at is null
$$;

create or replace function public.api_save_folder(uid uuid, f jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  fid uuid := (f ->> 'id')::uuid;
  saved public.folders;
begin
  insert into public.folders as t (id, user_id, name, position)
  values (fid, uid, f ->> 'name', coalesce((f ->> 'position')::int, 0))
  on conflict (id) do update set name = excluded.name, position = excluded.position, deleted_at = null
  where t.user_id = uid
  returning * into saved;
  if saved.id is null then
    raise exception 'folder % belongs to another account', fid using errcode = '42501';
  end if;
  return to_jsonb(saved) - 'user_id';
end;
$$;

create or replace function public.api_delete_folder(uid uuid, fid uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.folders set deleted_at = now() where id = fid and user_id = uid and deleted_at is null;
  return found;
end;
$$;

-- ---------------------------------------------------------------- exercises

create or replace function public.api_exercises(uid uuid, p_offset integer, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.exercises where (owner_id is null or owner_id = uid) and deleted_at is null),
    'items', coalesce((
      select jsonb_agg(to_jsonb(x) order by x.name, x.id)
      from (
        select * from public.exercises
        where (owner_id is null or owner_id = uid) and deleted_at is null
        order by name, id
        offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
      ) x
    ), '[]'::jsonb)
  )
$$;

create or replace function public.api_exercise(uid uuid, eid text)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select to_jsonb(x) from public.exercises x
  where x.id = eid and (x.owner_id is null or x.owner_id = uid) and x.deleted_at is null
$$;

create or replace function public.api_save_exercise(uid uuid, e jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  saved public.exercises;
begin
  insert into public.exercises as t (id, owner_id, name, type, equipment, primary_muscle, secondary_muscles)
  values (
    e ->> 'id', uid, e ->> 'name', e ->> 'type', e ->> 'equipment', e ->> 'primary_muscle',
    coalesce(array(select jsonb_array_elements_text(e -> 'secondary_muscles')), '{}')
  )
  on conflict (id) do update set
    name = excluded.name,
    type = excluded.type,
    equipment = excluded.equipment,
    primary_muscle = excluded.primary_muscle,
    secondary_muscles = excluded.secondary_muscles,
    deleted_at = null
  where t.owner_id = uid
  returning * into saved;
  if saved.id is null then
    raise exception 'exercise % is not yours to change', e ->> 'id' using errcode = '42501';
  end if;
  return to_jsonb(saved);
end;
$$;

-- ---------------------------------------------------------------- measurements

create or replace function public.api_measurements(uid uuid, p_offset integer, p_limit integer)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.measurements where user_id = uid and deleted_at is null),
    'items', coalesce((
      select jsonb_agg(to_jsonb(m) - 'user_id' order by m.measured_at desc, m.id)
      from (
        select * from public.measurements
        where user_id = uid and deleted_at is null
        order by measured_at desc, id
        offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
      ) m
    ), '[]'::jsonb)
  )
$$;

create or replace function public.api_measurement(uid uuid, mid uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select to_jsonb(m) - 'user_id' from public.measurements m where m.id = mid and m.user_id = uid and m.deleted_at is null
$$;

create or replace function public.api_save_measurement(uid uuid, m jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  saved public.measurements;
begin
  insert into public.measurements as t (
    id, user_id, measured_at, weight_kg, body_fat_pct, neck_cm, shoulders_cm, chest_cm,
    left_bicep_cm, right_bicep_cm, left_forearm_cm, right_forearm_cm, abdomen_cm, waist_cm, hips_cm,
    left_thigh_cm, right_thigh_cm, left_calf_cm, right_calf_cm
  )
  values (
    (m ->> 'id')::uuid, uid, (m ->> 'measured_at')::timestamptz,
    (m ->> 'weight_kg')::numeric, (m ->> 'body_fat_pct')::numeric, (m ->> 'neck_cm')::numeric,
    (m ->> 'shoulders_cm')::numeric, (m ->> 'chest_cm')::numeric, (m ->> 'left_bicep_cm')::numeric,
    (m ->> 'right_bicep_cm')::numeric, (m ->> 'left_forearm_cm')::numeric, (m ->> 'right_forearm_cm')::numeric,
    (m ->> 'abdomen_cm')::numeric, (m ->> 'waist_cm')::numeric, (m ->> 'hips_cm')::numeric,
    (m ->> 'left_thigh_cm')::numeric, (m ->> 'right_thigh_cm')::numeric, (m ->> 'left_calf_cm')::numeric,
    (m ->> 'right_calf_cm')::numeric
  )
  on conflict (id) do update set
    measured_at = excluded.measured_at,
    weight_kg = excluded.weight_kg,
    body_fat_pct = excluded.body_fat_pct,
    neck_cm = excluded.neck_cm,
    shoulders_cm = excluded.shoulders_cm,
    chest_cm = excluded.chest_cm,
    left_bicep_cm = excluded.left_bicep_cm,
    right_bicep_cm = excluded.right_bicep_cm,
    left_forearm_cm = excluded.left_forearm_cm,
    right_forearm_cm = excluded.right_forearm_cm,
    abdomen_cm = excluded.abdomen_cm,
    waist_cm = excluded.waist_cm,
    hips_cm = excluded.hips_cm,
    left_thigh_cm = excluded.left_thigh_cm,
    right_thigh_cm = excluded.right_thigh_cm,
    left_calf_cm = excluded.left_calf_cm,
    right_calf_cm = excluded.right_calf_cm,
    deleted_at = null
  where t.user_id = uid
  returning * into saved;
  if saved.id is null then
    raise exception 'measurement belongs to another account' using errcode = '42501';
  end if;
  return to_jsonb(saved) - 'user_id';
end;
$$;

create or replace function public.api_delete_measurement(uid uuid, mid uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.measurements set deleted_at = now() where id = mid and user_id = uid and deleted_at is null;
  return found;
end;
$$;

-- ---------------------------------------------------------------- grants

-- Supabase grants execute on new functions to anon and authenticated by default.
-- Take that back: the api_* functions trust the uid they are given.
do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where (n.nspname = 'public' and p.proname like 'api\_%') or n.nspname = 'private'
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end;
$$;

-- The app's own write path still goes through private.save_*_as (as the signed-in user, under RLS).
grant execute on function private.save_workout_as(uuid, jsonb) to authenticated;
grant execute on function private.save_routine_as(uuid, jsonb) to authenticated;
