-- Supplements and water logged with a workout (taken before, during and right after it).
-- One JSON value per workout, shaped by the app (src/lib/intake.ts):
--   { "water_ml": 750, "items": [{ "timing": "before", "kind": "preworkout", "brand": "…", "product": "…",
--     "serving": "1 scoop", "servings": 1, "per": { "caffeine_mg": 200, "calories_kcal": 10 } }] }

alter table public.workouts
  add column intake jsonb check (intake is null or (jsonb_typeof(intake) = 'object' and pg_column_size(intake) <= 16384));

-- Saving keeps the existing logic and adds the intake. A save without an "intake" key (the public
-- API, which doesn't know about it) leaves what was logged alone; "intake": null clears it.
alter function private.save_workout_as(uuid, jsonb) rename to save_workout_core;

create or replace function private.save_workout_as(uid uuid, w jsonb)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  result timestamptz := private.save_workout_core(uid, w);
begin
  if w ? 'intake' then
    if w -> 'intake' is not null and jsonb_typeof(w -> 'intake') not in ('object', 'null') then
      raise exception 'intake must be an object' using errcode = '22023';
    end if;
    update public.workouts set intake = nullif(w -> 'intake', 'null'::jsonb)
    where id = (w ->> 'id')::uuid and user_id = uid;
  end if;
  return result;
end;
$$;

-- Same access as before (the private schema itself is only open to signed-in users and the server).
grant execute on function private.save_workout_core(uuid, jsonb) to authenticated, service_role;
grant execute on function private.save_workout_as(uuid, jsonb) to authenticated, service_role;
