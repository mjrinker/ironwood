-- Programs: each routine moves through the weeks on its own. A routine's current_week is the
-- week it starts on next (null: the folder's current_week, as before).

alter table public.routines
  add column current_week smallint check (current_week between 1 and 104);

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

  insert into public.routines as t (id, user_id, folder_id, name, notes, position, deleted_at, progression, current_week)
  values (
    rid, uid, fid,
    coalesce(nullif(r ->> 'name', ''), 'Routine'),
    coalesce(r ->> 'notes', ''),
    coalesce((r ->> 'position')::int, 0),
    (r ->> 'deleted_at')::timestamptz,
    coalesce((r ->> 'progression')::boolean, false),
    (r ->> 'current_week')::smallint
  )
  on conflict (id) do update set
    folder_id = excluded.folder_id,
    name = excluded.name,
    notes = excluded.notes,
    position = excluded.position,
    deleted_at = excluded.deleted_at,
    -- A save that doesn't mention it (the public API) keeps it.
    progression = case when r ? 'progression' then excluded.progression else t.progression end,
    current_week = case when r ? 'current_week' then excluded.current_week else t.current_week end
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
                                    load_mode, load_value, myo_kind, myo_count, myo_reps, reps_max)
    select (s ->> 'id')::uuid, (e ->> 'id')::uuid, uid, j - 1, coalesce(s ->> 'type', 'normal'),
           (s ->> 'weight_kg')::numeric, (s ->> 'reps')::int, (s ->> 'distance_km')::numeric,
           (s ->> 'duration_seconds')::int, (s ->> 'rpe')::numeric, (s ->> 'rest_seconds')::int,
           s ->> 'load_mode', (s ->> 'load_value')::numeric, s ->> 'myo_kind', (s ->> 'myo_count')::smallint, (s ->> 'myo_reps')::smallint,
           (s ->> 'reps_max')::int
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

grant execute on function private.save_routine_as(uuid, jsonb) to authenticated;
