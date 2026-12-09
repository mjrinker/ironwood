-- GraphQL API: filters for the paginated lists.
-- Each list gets a version with a trailing p_filter jsonb. The three-argument versions stay
-- so an API deployment that predates this migration keeps working.
-- Text search is a case-insensitive substring match (strpos, so % and _ are plain characters).

create or replace function private.has_text(haystack text, needle text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select needle is null or strpos(lower(coalesce(haystack, '')), lower(needle)) > 0
$$;

-- ---------------------------------------------------------------- workouts

-- f: { search, from, before, routine_id, exercise_id }
-- search matches the workout's title, its notes, or any of its exercises' notes.
create or replace function private.workout_matches(w public.workouts, f jsonb)
returns boolean
language sql
stable
set search_path = ''
as $$
  select
    (f ->> 'search' is null
      or private.has_text(w.name || ' ' || w.notes, f ->> 'search')
      or exists (
        select 1 from public.workout_exercises e
        where e.workout_id = w.id and private.has_text(e.notes, f ->> 'search')
      ))
    and (f ->> 'from' is null or w.started_at >= (f ->> 'from')::timestamptz)
    and (f ->> 'before' is null or w.started_at < (f ->> 'before')::timestamptz)
    and (f ->> 'routine_id' is null or w.routine_id = (f ->> 'routine_id')::uuid)
    and (f ->> 'exercise_id' is null or exists (
      select 1 from public.workout_exercises e
      where e.workout_id = w.id and e.exercise_id = f ->> 'exercise_id'
    ))
$$;

create or replace function public.api_workouts(uid uuid, p_offset integer, p_limit integer, p_filter jsonb)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with matching as (
    select w.id, w.started_at from public.workouts w
    where w.user_id = uid and w.deleted_at is null and private.workout_matches(w, coalesce(p_filter, '{}'))
  )
  select jsonb_build_object(
    'total', (select count(*) from matching),
    'items', coalesce((
      select jsonb_agg(private.workout_json(uid, p.id) order by p.started_at desc, p.id)
      from (
        select id, started_at from matching
        order by started_at desc, id
        offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
      ) p
    ), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------- routines

-- f: { search, folder_id, unfiled }; search matches the title or notes.
create or replace function public.api_routines(uid uuid, p_offset integer, p_limit integer, p_filter jsonb)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with matching as (
    select r.id, r.position, r.created_at from public.routines r
    where r.user_id = uid and r.deleted_at is null
      and private.has_text(r.name || ' ' || r.notes, p_filter ->> 'search')
      and (p_filter ->> 'folder_id' is null or r.folder_id = (p_filter ->> 'folder_id')::uuid)
      and (coalesce((p_filter ->> 'unfiled')::boolean, false) = false or r.folder_id is null)
  )
  select jsonb_build_object(
    'total', (select count(*) from matching),
    'items', coalesce((
      select jsonb_agg(private.routine_json(uid, p.id) order by p.position, p.created_at, p.id)
      from (
        select * from matching
        order by position, created_at, id
        offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
      ) p
    ), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------- folders

-- f: { search }
create or replace function public.api_folders(uid uuid, p_offset integer, p_limit integer, p_filter jsonb)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with matching as (
    select * from public.folders f
    where f.user_id = uid and f.deleted_at is null and private.has_text(f.name, p_filter ->> 'search')
  )
  select jsonb_build_object(
    'total', (select count(*) from matching),
    'items', coalesce((
      select jsonb_agg(to_jsonb(p) - 'user_id' order by p.position, p.created_at, p.id)
      from (
        select * from matching
        order by position, created_at, id
        offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
      ) p
    ), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------- exercises

-- f: { search, type, equipment, muscle, custom }
-- muscle matches the primary or a secondary muscle group.
create or replace function public.api_exercises(uid uuid, p_offset integer, p_limit integer, p_filter jsonb)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with matching as (
    select * from public.exercises x
    where (x.owner_id is null or x.owner_id = uid) and x.deleted_at is null
      and private.has_text(x.name, p_filter ->> 'search')
      and (p_filter ->> 'type' is null or x.type = p_filter ->> 'type')
      and (p_filter ->> 'equipment' is null or x.equipment = p_filter ->> 'equipment')
      and (p_filter ->> 'muscle' is null or x.primary_muscle = p_filter ->> 'muscle' or (p_filter ->> 'muscle') = any (x.secondary_muscles))
      and (p_filter ->> 'custom' is null or (x.owner_id is not null) = (p_filter ->> 'custom')::boolean)
  )
  select jsonb_build_object(
    'total', (select count(*) from matching),
    'items', coalesce((
      select jsonb_agg(to_jsonb(p) order by p.name, p.id)
      from (
        select * from matching
        order by name, id
        offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
      ) p
    ), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------- measurements

-- f: { from, before }
create or replace function public.api_measurements(uid uuid, p_offset integer, p_limit integer, p_filter jsonb)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with matching as (
    select * from public.measurements m
    where m.user_id = uid and m.deleted_at is null
      and (p_filter ->> 'from' is null or m.measured_at >= (p_filter ->> 'from')::timestamptz)
      and (p_filter ->> 'before' is null or m.measured_at < (p_filter ->> 'before')::timestamptz)
  )
  select jsonb_build_object(
    'total', (select count(*) from matching),
    'items', coalesce((
      select jsonb_agg(to_jsonb(p) - 'user_id' order by p.measured_at desc, p.id)
      from (
        select * from matching
        order by measured_at desc, id
        offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 100)
      ) p
    ), '[]'::jsonb)
  )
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

-- The app's own write path still goes through private.save_*_as (as the signed-in user, under RLS).
grant execute on function private.save_workout_as(uuid, jsonb) to authenticated;
grant execute on function private.save_routine_as(uuid, jsonb) to authenticated;
