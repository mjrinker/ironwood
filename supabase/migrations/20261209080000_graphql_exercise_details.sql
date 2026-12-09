-- GraphQL API: workouts and routines carry each exercise's full library entry, so
-- `exercise { ... }` resolves without a query per exercise.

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
        'exercise', to_jsonb(x),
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
        'exercise', to_jsonb(x),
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

revoke execute on function private.workout_json(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.routine_json(uuid, uuid) from public, anon, authenticated;
grant execute on function private.workout_json(uuid, uuid) to service_role;
grant execute on function private.routine_json(uuid, uuid) to service_role;
