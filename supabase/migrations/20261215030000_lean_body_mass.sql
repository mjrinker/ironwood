-- Lean body mass as a measurement of its own (kg), like weight and body fat.
-- sync_push and api_save_measurement are the latest versions with the new column added.

alter table public.measurements
  add column lean_mass_kg numeric(6, 2) check (lean_mass_kg > 0 and lean_mass_kg < 1000);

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
    insert into public.folders as t (id, user_id, name, position, collapsed, deleted_at, weeks, current_week, archived_at, progression)
    values (
      (item ->> 'id')::uuid, uid, item ->> 'name', coalesce((item ->> 'position')::int, 0),
      coalesce((item ->> 'collapsed')::boolean, false), (item ->> 'deleted_at')::timestamptz,
      (item ->> 'weeks')::smallint, (item ->> 'current_week')::smallint,
      (item ->> 'archived_at')::timestamptz,
      coalesce((item ->> 'progression')::boolean, false)
    )
    on conflict (id) do update set
      name = excluded.name,
      position = excluded.position,
      collapsed = excluded.collapsed,
      deleted_at = excluded.deleted_at,
      weeks = excluded.weeks,
      current_week = excluded.current_week,
      archived_at = excluded.archived_at,
      progression = excluded.progression;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'gyms', '[]'::jsonb)) loop
    insert into public.gyms as t (id, user_id, name, position, config, deleted_at)
    values (
      (item ->> 'id')::uuid, uid, item ->> 'name', coalesce((item ->> 'position')::int, 0),
      coalesce(item -> 'config', '{}'::jsonb), (item ->> 'deleted_at')::timestamptz
    )
    on conflict (id) do update set
      name = excluded.name,
      position = excluded.position,
      config = excluded.config,
      deleted_at = excluded.deleted_at;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'supplements', '[]'::jsonb)) loop
    insert into public.supplements as t (id, user_id, kind, brand, product, serving, servings, per, position, deleted_at)
    values (
      (item ->> 'id')::uuid, uid, coalesce(item ->> 'kind', 'other'), coalesce(item ->> 'brand', ''), coalesce(item ->> 'product', ''),
      coalesce(item ->> 'serving', ''), coalesce((item ->> 'servings')::numeric, 1), coalesce(item -> 'per', '{}'::jsonb),
      coalesce((item ->> 'position')::int, 0), (item ->> 'deleted_at')::timestamptz
    )
    on conflict (id) do update set
      kind = excluded.kind,
      brand = excluded.brand,
      product = excluded.product,
      serving = excluded.serving,
      servings = excluded.servings,
      per = excluded.per,
      position = excluded.position,
      deleted_at = excluded.deleted_at
    where t.user_id = uid;
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'routines', '[]'::jsonb)) loop
    perform public.save_routine(item);
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'workouts', '[]'::jsonb)) loop
    perform public.save_workout(item);
  end loop;

  for item in select * from jsonb_array_elements(coalesce(payload -> 'measurements', '[]'::jsonb)) loop
    insert into public.measurements as t (
      id, user_id, measured_at, weight_kg, body_fat_pct, lean_mass_kg, neck_cm, shoulders_cm, chest_cm,
      left_bicep_cm, right_bicep_cm, left_forearm_cm, right_forearm_cm, abdomen_cm, waist_cm, hips_cm,
      left_thigh_cm, right_thigh_cm, left_calf_cm, right_calf_cm, deleted_at
    )
    values (
      (item ->> 'id')::uuid, uid, (item ->> 'measured_at')::timestamptz,
      (item ->> 'weight_kg')::numeric, (item ->> 'body_fat_pct')::numeric, (item ->> 'lean_mass_kg')::numeric, (item ->> 'neck_cm')::numeric,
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
      lean_mass_kg = excluded.lean_mass_kg,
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
revoke execute on function public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated;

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
    id, user_id, measured_at, weight_kg, body_fat_pct, lean_mass_kg, neck_cm, shoulders_cm, chest_cm,
    left_bicep_cm, right_bicep_cm, left_forearm_cm, right_forearm_cm, abdomen_cm, waist_cm, hips_cm,
    left_thigh_cm, right_thigh_cm, left_calf_cm, right_calf_cm
  )
  values (
    (m ->> 'id')::uuid, uid, (m ->> 'measured_at')::timestamptz,
    (m ->> 'weight_kg')::numeric, (m ->> 'body_fat_pct')::numeric, (m ->> 'lean_mass_kg')::numeric, (m ->> 'neck_cm')::numeric,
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
    lean_mass_kg = excluded.lean_mass_kg,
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
revoke execute on function public.api_save_measurement(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.api_save_measurement(uuid, jsonb) to service_role;
