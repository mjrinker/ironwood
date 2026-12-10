-- Programs and per-set rest.
--
-- A program is a routine folder with a number of weeks. Each routine in it has its usual
-- exercise list (week_from/week_to null) and may have variants: the list to use instead for
-- weeks week_from..week_to. Workouts started from a program remember the week.
-- Any set can carry its own rest time, which replaces the exercise's rest after that set.

alter table public.folders
  add column weeks smallint check (weeks between 1 and 104),
  add column current_week smallint check (current_week >= 1);

alter table public.routine_exercises
  add column week_from smallint,
  add column week_to smallint,
  add constraint routine_exercises_weeks check (
    (week_from is null and week_to is null)
    or (week_from between 1 and 104 and week_to between week_from and 104)
  );

alter table public.routine_sets add column rest_seconds integer check (rest_seconds between 0 and 3600);
alter table public.workout_sets add column rest_seconds integer check (rest_seconds between 0 and 3600);
alter table public.workouts add column program_week smallint check (program_week between 1 and 104);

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

    insert into public.workout_sets (id, workout_exercise_id, user_id, position, type, weight_kg, reps, distance_km, duration_seconds, rpe, rest_seconds)
    select (s ->> 'id')::uuid, (e ->> 'id')::uuid, uid, j - 1, coalesce(s ->> 'type', 'normal'),
           (s ->> 'weight_kg')::numeric, (s ->> 'reps')::int, (s ->> 'distance_km')::numeric,
           (s ->> 'duration_seconds')::int, (s ->> 'rpe')::numeric, (s ->> 'rest_seconds')::int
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

    insert into public.routine_sets (id, routine_exercise_id, user_id, position, type, weight_kg, reps, distance_km, duration_seconds, rpe, rest_seconds)
    select (s ->> 'id')::uuid, (e ->> 'id')::uuid, uid, j - 1, coalesce(s ->> 'type', 'normal'),
           (s ->> 'weight_kg')::numeric, (s ->> 'reps')::int, (s ->> 'distance_km')::numeric,
           (s ->> 'duration_seconds')::int, (s ->> 'rpe')::numeric, (s ->> 'rest_seconds')::int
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
    insert into public.folders as t (id, user_id, name, position, collapsed, deleted_at, weeks, current_week)
    values (
      (item ->> 'id')::uuid, uid, item ->> 'name', coalesce((item ->> 'position')::int, 0),
      coalesce((item ->> 'collapsed')::boolean, false), (item ->> 'deleted_at')::timestamptz,
      (item ->> 'weeks')::smallint, (item ->> 'current_week')::smallint
    )
    on conflict (id) do update set
      name = excluded.name,
      position = excluded.position,
      collapsed = excluded.collapsed,
      deleted_at = excluded.deleted_at,
      weeks = excluded.weeks,
      current_week = excluded.current_week;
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

-- API shape: `exercises` is the usual list; `variants` lists the week ranges that differ.
create or replace function private.routine_exercises_json(rid uuid, p_from smallint, p_to smallint)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select coalesce(jsonb_agg(
    to_jsonb(e) - 'user_id' - 'routine_id' - 'week_from' - 'week_to' || jsonb_build_object(
      'exercise_name', x.name,
      'exercise', to_jsonb(x),
      'sets', coalesce((
        select jsonb_agg(to_jsonb(s) - 'user_id' - 'routine_exercise_id' order by s.position)
        from public.routine_sets s where s.routine_exercise_id = e.id
      ), '[]'::jsonb)
    ) order by e.position), '[]'::jsonb)
  from public.routine_exercises e join public.exercises x on x.id = e.exercise_id
  where e.routine_id = rid and e.week_from is not distinct from p_from and e.week_to is not distinct from p_to
$$;

create or replace function private.routine_json(uid uuid, rid uuid)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select to_jsonb(r) - 'user_id' || jsonb_build_object(
    'exercises', private.routine_exercises_json(r.id, null, null),
    'variants', coalesce((
      select jsonb_agg(jsonb_build_object('from_week', v.week_from, 'to_week', v.week_to,
               'exercises', private.routine_exercises_json(r.id, v.week_from, v.week_to)) order by v.week_from)
      from (select distinct week_from, week_to from public.routine_exercises
            where routine_id = r.id and week_from is not null) v
    ), '[]'::jsonb)
  )
  from public.routines r
  where r.id = rid and r.user_id = uid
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
