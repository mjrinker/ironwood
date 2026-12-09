-- Write path used by the app's sync and the public API.
-- All functions run as the caller (security invoker) so RLS still applies,
-- except create_api_key, which has to write a row clients can't insert directly.

-- ---------------------------------------------------------------- workouts

create or replace function public.save_workout(w jsonb)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  wid uuid := (w ->> 'id')::uuid;
  rid uuid := nullif(w ->> 'routine_id', '')::uuid;
  bad text;
  result timestamptz;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  -- Every exercise must be one the caller can see (shared or their own).
  select e ->> 'exercise_id' into bad
  from jsonb_array_elements(coalesce(w -> 'exercises', '[]'::jsonb)) e
  where not exists (select 1 from public.exercises x where x.id = e ->> 'exercise_id')
  limit 1;
  if bad is not null then
    raise exception 'unknown exercise: %', bad using errcode = '23503';
  end if;

  -- Drop a routine link that doesn't point at one of the caller's routines.
  if rid is not null and not exists (select 1 from public.routines r where r.id = rid) then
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
  returning t.updated_at into result;

  -- Children are replaced wholesale; a workout is always written as a unit.
  delete from public.workout_exercises where workout_id = wid;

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

-- ---------------------------------------------------------------- routines

create or replace function public.save_routine(r jsonb)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  rid uuid := (r ->> 'id')::uuid;
  fid uuid := nullif(r ->> 'folder_id', '')::uuid;
  bad text;
  result timestamptz;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  select e ->> 'exercise_id' into bad
  from jsonb_array_elements(coalesce(r -> 'exercises', '[]'::jsonb)) e
  where not exists (select 1 from public.exercises x where x.id = e ->> 'exercise_id')
  limit 1;
  if bad is not null then
    raise exception 'unknown exercise: %', bad using errcode = '23503';
  end if;

  if fid is not null and not exists (select 1 from public.folders f where f.id = fid) then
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
  returning t.updated_at into result;

  delete from public.routine_exercises where routine_id = rid;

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

-- ---------------------------------------------------------------- batch push

-- One round trip for a device's pending changes, applied in dependency order:
-- exercises -> folders -> routines -> workouts -> measurements.
create or replace function public.sync_push(payload jsonb)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  item jsonb;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'exercises', '[]'::jsonb)) loop
    insert into public.exercises as t (id, owner_id, name, type, equipment, primary_muscle, secondary_muscles, deleted_at)
    values (
      item ->> 'id', uid, item ->> 'name', item ->> 'type', item ->> 'equipment', item ->> 'primary_muscle',
      coalesce(array(select jsonb_array_elements_text(item -> 'secondary_muscles')), '{}'),
      (item ->> 'deleted_at')::timestamptz
    )
    on conflict (id) do update set
      name = excluded.name,
      type = excluded.type,
      equipment = excluded.equipment,
      primary_muscle = excluded.primary_muscle,
      secondary_muscles = excluded.secondary_muscles,
      deleted_at = excluded.deleted_at;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'folders', '[]'::jsonb)) loop
    insert into public.folders as t (id, user_id, name, position, collapsed, deleted_at)
    values (
      (item ->> 'id')::uuid, uid, item ->> 'name', coalesce((item ->> 'position')::int, 0),
      coalesce((item ->> 'collapsed')::boolean, false), (item ->> 'deleted_at')::timestamptz
    )
    on conflict (id) do update set
      name = excluded.name,
      position = excluded.position,
      collapsed = excluded.collapsed,
      deleted_at = excluded.deleted_at;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'routines', '[]'::jsonb)) loop
    perform public.save_routine(item);
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'workouts', '[]'::jsonb)) loop
    perform public.save_workout(item);
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'measurements', '[]'::jsonb)) loop
    insert into public.measurements as t (
      id, user_id, measured_at, weight_kg, body_fat_pct, neck_cm, shoulders_cm, chest_cm,
      left_bicep_cm, right_bicep_cm, left_forearm_cm, right_forearm_cm, abdomen_cm, waist_cm, hips_cm,
      left_thigh_cm, right_thigh_cm, left_calf_cm, right_calf_cm, deleted_at
    )
    values (
      (item ->> 'id')::uuid, uid, (item ->> 'measured_at')::timestamptz,
      (item ->> 'weight_kg')::numeric, (item ->> 'body_fat_pct')::numeric, (item ->> 'neck_cm')::numeric,
      (item ->> 'shoulders_cm')::numeric, (item ->> 'chest_cm')::numeric, (item ->> 'left_bicep_cm')::numeric,
      (item ->> 'right_bicep_cm')::numeric, (item ->> 'left_forearm_cm')::numeric, (item ->> 'right_forearm_cm')::numeric,
      (item ->> 'abdomen_cm')::numeric, (item ->> 'waist_cm')::numeric, (item ->> 'hips_cm')::numeric,
      (item ->> 'left_thigh_cm')::numeric, (item ->> 'right_thigh_cm')::numeric, (item ->> 'left_calf_cm')::numeric,
      (item ->> 'right_calf_cm')::numeric, (item ->> 'deleted_at')::timestamptz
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
      deleted_at = excluded.deleted_at;
  end loop;

  return now();
end;
$$;

-- ---------------------------------------------------------------- API keys

create or replace function public.create_api_key(key_name text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  k text;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if (select count(*) from public.api_keys where user_id = uid and revoked_at is null) >= 10 then
    raise exception 'limit of 10 active API keys reached' using errcode = '54000';
  end if;
  k := 'iw_' || encode(extensions.gen_random_bytes(24), 'hex');
  insert into public.api_keys (user_id, name, prefix, key_hash)
  values (uid, coalesce(nullif(trim(key_name), ''), 'API key'), left(k, 10), encode(extensions.digest(k, 'sha256'), 'hex'));
  -- The only time the full key is ever returned.
  return k;
end;
$$;

-- ---------------------------------------------------------------- grants

revoke execute on function public.save_workout(jsonb) from public, anon;
revoke execute on function public.save_routine(jsonb) from public, anon;
revoke execute on function public.sync_push(jsonb) from public, anon;
revoke execute on function public.create_api_key(text) from public, anon;
grant execute on function public.save_workout(jsonb) to authenticated;
grant execute on function public.save_routine(jsonb) to authenticated;
grant execute on function public.sync_push(jsonb) to authenticated;
grant execute on function public.create_api_key(text) to authenticated;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.set_updated_at() from public, anon, authenticated;
