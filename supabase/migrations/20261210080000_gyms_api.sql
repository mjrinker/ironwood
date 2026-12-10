-- Gyms in the public API: list, read, save and delete a user's gyms. The API key's owner (uid)
-- is passed in by the Vercel function, which calls these as service_role, like the other api_*.

create or replace function public.api_gyms(uid uuid, p_offset integer, p_limit integer, p_filter jsonb)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with matching as (
    select * from public.gyms g
    where g.user_id = uid and g.deleted_at is null and private.has_text(g.name, p_filter ->> 'search')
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

create or replace function public.api_gym(uid uuid, gid uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select to_jsonb(g) - 'user_id' from public.gyms g where g.id = gid and g.user_id = uid and g.deleted_at is null
$$;

create or replace function public.api_save_gym(uid uuid, g jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  gid uuid := (g ->> 'id')::uuid;
  saved public.gyms;
begin
  insert into public.gyms as t (id, user_id, name, position, config)
  values (gid, uid, g ->> 'name', coalesce((g ->> 'position')::int, 0), coalesce(g -> 'config', '{}'::jsonb))
  on conflict (id) do update set name = excluded.name, position = excluded.position, config = excluded.config, deleted_at = null
  where t.user_id = uid
  returning * into saved;
  if saved.id is null then
    raise exception 'gym % belongs to another account', gid using errcode = '42501';
  end if;
  return to_jsonb(saved) - 'user_id';
end;
$$;

create or replace function public.api_delete_gym(uid uuid, gid uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.gyms set deleted_at = now() where id = gid and user_id = uid and deleted_at is null;
  return found;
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
