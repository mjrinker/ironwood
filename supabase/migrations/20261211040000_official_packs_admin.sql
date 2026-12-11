-- Admins look after the Ironwood Official packs in the app: they edit them (details and
-- routines), hide or unhide them, delete them, and publish new ones. From here on the
-- database is the source of truth for official packs: later official-pack migrations only add
-- packs that aren't there yet (see tools/official-packs.ts) and never overwrite app edits.

/**
 * Publish a pack, or update one (p.id): your own, or (admins) an official one.
 * Admins can publish a new official pack with p.official = true.
 */
create or replace function public.publish_pack(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  pid uuid := nullif(p ->> 'id', '')::uuid;
  c jsonb := p -> 'content';
  n integer;
  who text;
  admin boolean := public.is_admin();
  as_official boolean := coalesce((p ->> 'official')::boolean, false);
begin
  if uid is null then
    raise exception 'sign in to publish' using errcode = '42501';
  end if;
  if c is null or jsonb_typeof(c) <> 'object' or jsonb_typeof(c -> 'routines') <> 'array' then
    raise exception 'a pack needs routines' using errcode = '22023';
  end if;
  n := jsonb_array_length(c -> 'routines');
  if n < 1 or n > 30 then
    raise exception 'a pack has 1 to 30 routines' using errcode = '22023';
  end if;
  if as_official and not admin then
    raise exception 'only admins publish official packs' using errcode = '42501';
  end if;
  select coalesce(nullif(trim(display_name), ''), 'Ironwood member') into who from public.profiles where id = uid;

  if pid is not null then
    update public.packs pk set
      title = p ->> 'title',
      description = coalesce(p ->> 'description', ''),
      goal = p ->> 'goal',
      level = p ->> 'level',
      days_per_week = (p ->> 'days_per_week')::smallint,
      weeks = (p ->> 'weeks')::smallint,
      equipment = coalesce(array(select jsonb_array_elements_text(p -> 'equipment')), '{}'),
      routine_count = n,
      content = c,
      author_name = case when pk.official then 'Ironwood' else coalesce(who, 'Ironwood member') end
    where pk.id = pid and ((not pk.official and pk.author_id = uid) or (pk.official and admin));
    if not found then
      raise exception 'not your pack' using errcode = '42501';
    end if;
    return pid;
  end if;

  if not as_official and (select count(*) from public.packs where author_id = uid and created_at > now() - interval '1 day') >= 10 then
    raise exception 'you can publish up to 10 packs a day' using errcode = '54000';
  end if;
  insert into public.packs (author_id, official, author_name, title, description, goal, level, days_per_week, weeks, equipment, routine_count, content)
  values (
    case when as_official then null else uid end, as_official,
    case when as_official then 'Ironwood' else coalesce(who, 'Ironwood member') end,
    p ->> 'title', coalesce(p ->> 'description', ''), p ->> 'goal', p ->> 'level',
    (p ->> 'days_per_week')::smallint, (p ->> 'weeks')::smallint,
    coalesce(array(select jsonb_array_elements_text(p -> 'equipment')), '{}'), n, c
  )
  returning id into pid;
  return pid;
end;
$$;

/** Take down one of your packs; admins can delete any pack, official ones included. */
create or replace function public.delete_pack(pid uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  delete from public.packs where id = pid and ((not official and author_id = auth.uid()) or public.is_admin());
  return found;
end;
$$;

/** Admins: hide or unhide any pack. Unhiding clears its reports. */
create or replace function public.set_pack_hidden(pid uuid, hidden boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if not hidden then
    delete from public.pack_reports where pack_id = pid;
  end if;
  update public.packs set hidden_at = case when hidden then coalesce(hidden_at, now()) end,
    report_count = case when hidden then report_count else 0 end
  where id = pid;
  return found;
end;
$$;
