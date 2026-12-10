-- Set rules in routines: how a set's weight relates to the set before it (same, +/- percent,
-- +/- kg) or how hard it should feel (RPE, reps in reserve), and myo-reps (mini-sets or extra reps).
-- Logged sets keep the myo-reps actually done.

alter table public.routine_sets
  add column load_mode text check (load_mode in ('same', 'percent', 'delta', 'rpe', 'rir')),
  add column load_value numeric(8, 3),
  add column myo_kind text check (myo_kind in ('mini', 'extra')),
  add column myo_count smallint check (myo_count between 1 and 20),
  add column myo_reps smallint check (myo_reps between 1 and 100),
  add constraint routine_sets_load_value check (
    case load_mode
      when 'percent' then load_value between -95 and 500
      when 'delta' then load_value between -500 and 500
      when 'rpe' then load_value between 1 and 10
      when 'rir' then load_value between 0 and 10
      else true
    end
  ),
  add constraint routine_sets_myo check ((myo_kind is null) = (myo_count is null));

alter table public.workout_sets
  add column myo_reps smallint[] check (cardinality(myo_reps) <= 20);

-- ---------------------------------------------------------------- saves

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

  insert into public.workouts as t (id, user_id, routine_id, name, notes, started_at, ended_at, health_synced_at, deleted_at, program_week)
  values (
    wid, uid, rid,
    coalesce(nullif(w ->> 'name', ''), 'Workout'),
    coalesce(w ->> 'notes', ''),
    (w ->> 'started_at')::timestamptz,
    (w ->> 'ended_at')::timestamptz,
    (w ->> 'health_synced_at')::timestamptz,
    (w ->> 'deleted_at')::timestamptz,
    (w ->> 'program_week')::smallint
  )
  on conflict (id) do update set
    routine_id = excluded.routine_id,
    name = excluded.name,
    notes = excluded.notes,
    started_at = excluded.started_at,
    ended_at = excluded.ended_at,
    health_synced_at = excluded.health_synced_at,
    deleted_at = excluded.deleted_at,
    program_week = excluded.program_week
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

    insert into public.workout_sets (id, workout_exercise_id, user_id, position, type, weight_kg, reps, distance_km, duration_seconds, rpe, rest_seconds, myo_reps)
    select (s ->> 'id')::uuid, (e ->> 'id')::uuid, uid, j - 1, coalesce(s ->> 'type', 'normal'),
           (s ->> 'weight_kg')::numeric, (s ->> 'reps')::int, (s ->> 'distance_km')::numeric,
           (s ->> 'duration_seconds')::int, (s ->> 'rpe')::numeric, (s ->> 'rest_seconds')::int,
           case when jsonb_typeof(s -> 'myo_reps') = 'array' then array(select jsonb_array_elements_text(s -> 'myo_reps')::smallint) end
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
  ignored bigint;
begin
  if uid is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  if rid is null then
    raise exception 'routine id is required' using errcode = '22023';
  end if;

  select e ->> 'exercise_id' into bad
  from (
    select e from jsonb_array_elements(coalesce(r -> 'exercises', '[]'::jsonb)) e
    union all
    select e
    from jsonb_array_elements(case when jsonb_typeof(r -> 'variants') = 'array' then r -> 'variants' else '[]'::jsonb end) v,
         jsonb_array_elements(coalesce(v -> 'exercises', '[]'::jsonb)) e
  ) ex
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

  delete from public.routine_exercises
  where routine_id = rid and user_id = uid and (r ? 'variants' or week_from is null);

  if r ->> 'deleted_at' is null then
    with lists as (
      select null::smallint as week_from, null::smallint as week_to, coalesce(r -> 'exercises', '[]'::jsonb) as exercises
      union all
      select (v ->> 'from_week')::smallint, (v ->> 'to_week')::smallint, coalesce(v -> 'exercises', '[]'::jsonb)
      from jsonb_array_elements(case when jsonb_typeof(r -> 'variants') = 'array' then r -> 'variants' else '[]'::jsonb end) v
    ), rows as (
      select l.week_from, l.week_to, x.e, x.i
      from lists l, jsonb_array_elements(l.exercises) with ordinality as x (e, i)
    ), ins as (
      insert into public.routine_exercises (id, routine_id, user_id, exercise_id, position, notes, rest_seconds, superset_id, week_from, week_to)
      select (e ->> 'id')::uuid, rid, uid, e ->> 'exercise_id', i - 1,
             coalesce(e ->> 'notes', ''), coalesce((e ->> 'rest_seconds')::int, 0), (e ->> 'superset_id')::int,
             week_from, week_to
      from rows
      returning 1
    )
    select count(*) into strict ignored from ins;

    insert into public.routine_sets (id, routine_exercise_id, user_id, position, type, weight_kg, reps, distance_km, duration_seconds, rpe, rest_seconds,
                                    load_mode, load_value, myo_kind, myo_count, myo_reps)
    select (s ->> 'id')::uuid, (e ->> 'id')::uuid, uid, j - 1, coalesce(s ->> 'type', 'normal'),
           (s ->> 'weight_kg')::numeric, (s ->> 'reps')::int, (s ->> 'distance_km')::numeric,
           (s ->> 'duration_seconds')::int, (s ->> 'rpe')::numeric, (s ->> 'rest_seconds')::int,
           s ->> 'load_mode', (s ->> 'load_value')::numeric, s ->> 'myo_kind', (s ->> 'myo_count')::smallint, (s ->> 'myo_reps')::smallint
    from (
      select e from jsonb_array_elements(coalesce(r -> 'exercises', '[]'::jsonb)) e
      union all
      select e
      from jsonb_array_elements(case when jsonb_typeof(r -> 'variants') = 'array' then r -> 'variants' else '[]'::jsonb end) v,
           jsonb_array_elements(coalesce(v -> 'exercises', '[]'::jsonb)) e
    ) ex,
    jsonb_array_elements(coalesce(e -> 'sets', '[]'::jsonb)) with ordinality as y (s, j);
  end if;

  return result;
end;
$$;

-- ---------------------------------------------------------------- grants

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

grant execute on function private.save_workout_as(uuid, jsonb) to authenticated;
grant execute on function private.save_routine_as(uuid, jsonb) to authenticated;
revoke execute on function public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated;
