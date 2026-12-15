-- Saved supplements ("My Supplements"): products kept for quick picking when logging what you
-- took with a workout. Synced like gyms: one row each, tombstoned on delete.

create table public.supplements (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null default 'other' check (kind in ('protein', 'preworkout', 'creatine', 'electrolytes', 'aminos', 'carbs', 'caffeine', 'other')),
  brand text not null default '' check (char_length(brand) <= 80),
  product text not null default '' check (char_length(product) <= 80),
  serving text not null default '' check (char_length(serving) <= 40),
  servings numeric not null default 1 check (servings > 0 and servings <= 100),
  -- Amounts in one serving, keyed like workouts.intake items ("protein_g", "caffeine_mg", ...).
  per jsonb not null default '{}'::jsonb check (jsonb_typeof(per) = 'object' and pg_column_size(per) < 4096),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index supplements_user_updated on public.supplements (user_id, updated_at);
create trigger supplements_updated_at before update on public.supplements
  for each row execute function public.set_updated_at();

alter table public.supplements enable row level security;
create policy "supplements: select own" on public.supplements for select to authenticated using (user_id = (select auth.uid()));
create policy "supplements: insert own" on public.supplements for insert to authenticated with check (user_id = (select auth.uid()));
create policy "supplements: update own" on public.supplements for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "supplements: delete own" on public.supplements for delete to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- sync (adds supplements)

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
revoke execute on function public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated;
