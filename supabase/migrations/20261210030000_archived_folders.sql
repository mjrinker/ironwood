-- Archived folders: hidden from the routine list, kept (with their routines) until you
-- unarchive or delete them. Folder order already lives in folders.position.

alter table public.folders add column archived_at timestamptz;

-- ---------------------------------------------------------------- sync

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
    insert into public.folders as t (id, user_id, name, position, collapsed, deleted_at, weeks, current_week, archived_at)
    values (
      (item ->> 'id')::uuid, uid, item ->> 'name', coalesce((item ->> 'position')::int, 0),
      coalesce((item ->> 'collapsed')::boolean, false), (item ->> 'deleted_at')::timestamptz,
      (item ->> 'weeks')::smallint, (item ->> 'current_week')::smallint,
      (item ->> 'archived_at')::timestamptz
    )
    on conflict (id) do update set
      name = excluded.name,
      position = excluded.position,
      collapsed = excluded.collapsed,
      deleted_at = excluded.deleted_at,
      weeks = excluded.weeks,
      current_week = excluded.current_week,
      archived_at = excluded.archived_at;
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

-- ---------------------------------------------------------------- API

-- f: { search, archived }; archived omitted = all folders.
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
      and (p_filter ->> 'archived' is null or (f.archived_at is not null) = (p_filter ->> 'archived')::boolean)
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
