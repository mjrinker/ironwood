-- Discover: routine packs anyone can browse and add. Ironwood Official packs (no author) come
-- from migrations; signed-in users publish their own. The only social parts are 1–5 star
-- ratings and reports: no comments, no pictures. Reported packs are hidden automatically after
-- a few reports, and admins can hide or unhide any pack.
--
-- Clients only read these tables. Every write goes through a function below, so counts,
-- ratings, authorship and hiding can't be set by hand.

-- ---------------------------------------------------------------- admins

create table public.app_admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.app_admins enable row level security;
revoke all on public.app_admins from anon, authenticated;
grant select on public.app_admins to authenticated;
create policy "app_admins: see yourself" on public.app_admins for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.app_admins where user_id = auth.uid())
$$;

-- ---------------------------------------------------------------- packs

create table public.packs (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references auth.users (id) on delete cascade,
  official boolean not null default false,
  author_name text not null default '' check (char_length(author_name) <= 80),
  title text not null check (char_length(title) between 1 and 120),
  description text not null default '' check (char_length(description) <= 2000),
  goal text check (goal in ('strength', 'hypertrophy', 'general', 'endurance')),
  level text check (level in ('beginner', 'intermediate', 'advanced')),
  days_per_week smallint check (days_per_week between 1 and 7),
  weeks smallint check (weeks between 1 and 52),
  equipment text[] not null default '{}',
  routine_count smallint not null check (routine_count between 1 and 30),
  content jsonb not null check (jsonb_typeof(content) = 'object' and pg_column_size(content) < 262144),
  rating_sum integer not null default 0,
  rating_count integer not null default 0,
  rating_avg numeric generated always as (case when rating_count > 0 then round(rating_sum::numeric / rating_count, 2) end) stored,
  add_count integer not null default 0,
  report_count integer not null default 0,
  hidden_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint packs_official_has_no_author check (official = (author_id is null))
);

create index packs_listing on public.packs (official desc, rating_avg desc nulls last, add_count desc) where hidden_at is null;
create index packs_author on public.packs (author_id, created_at desc);
create trigger packs_updated_at before update on public.packs
  for each row execute function public.set_updated_at();

alter table public.packs enable row level security;
revoke all on public.packs from anon, authenticated;
grant select on public.packs to anon, authenticated;
create policy "packs: visible" on public.packs for select to anon, authenticated
  using (hidden_at is null or author_id = (select auth.uid()) or (select public.is_admin()));

create table public.pack_ratings (
  pack_id uuid not null references public.packs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  created_at timestamptz not null default now(),
  primary key (pack_id, user_id)
);
alter table public.pack_ratings enable row level security;
revoke all on public.pack_ratings from anon, authenticated;
grant select on public.pack_ratings to authenticated;
create policy "pack_ratings: your own" on public.pack_ratings for select to authenticated using (user_id = (select auth.uid()));

create table public.pack_reports (
  pack_id uuid not null references public.packs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  reason text not null default '' check (char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  primary key (pack_id, user_id)
);
alter table public.pack_reports enable row level security;
revoke all on public.pack_reports from anon, authenticated;

create table public.pack_adds (
  pack_id uuid not null references public.packs (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (pack_id, user_id)
);
alter table public.pack_adds enable row level security;
revoke all on public.pack_adds from anon, authenticated;

-- ---------------------------------------------------------------- functions

/** Publish a pack, or update one of yours (p.id). Returns its id. */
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
  select coalesce(nullif(trim(display_name), ''), 'Ironwood member') into who from public.profiles where id = uid;
  if pid is not null then
    update public.packs set
      title = p ->> 'title',
      description = coalesce(p ->> 'description', ''),
      goal = p ->> 'goal',
      level = p ->> 'level',
      days_per_week = (p ->> 'days_per_week')::smallint,
      weeks = (p ->> 'weeks')::smallint,
      equipment = coalesce(array(select jsonb_array_elements_text(p -> 'equipment')), '{}'),
      routine_count = n,
      content = c,
      author_name = coalesce(who, 'Ironwood member')
    where id = pid and author_id = uid;
    if not found then
      raise exception 'not your pack' using errcode = '42501';
    end if;
    return pid;
  end if;
  if (select count(*) from public.packs where author_id = uid and created_at > now() - interval '1 day') >= 10 then
    raise exception 'you can publish up to 10 packs a day' using errcode = '54000';
  end if;
  insert into public.packs (author_id, official, author_name, title, description, goal, level, days_per_week, weeks, equipment, routine_count, content)
  values (
    uid, false, coalesce(who, 'Ironwood member'), p ->> 'title', coalesce(p ->> 'description', ''), p ->> 'goal', p ->> 'level',
    (p ->> 'days_per_week')::smallint, (p ->> 'weeks')::smallint,
    coalesce(array(select jsonb_array_elements_text(p -> 'equipment')), '{}'), n, c
  )
  returning id into pid;
  return pid;
end;
$$;

/** Take down one of your packs (admins: any community pack). */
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
  delete from public.packs where id = pid and not official and (author_id = auth.uid() or public.is_admin());
  return found;
end;
$$;

/** Rate a pack 1–5, or clear your rating with null. Returns the new average. */
create or replace function public.rate_pack(pid uuid, stars integer)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  result numeric;
begin
  if uid is null then
    raise exception 'sign in to rate' using errcode = '42501';
  end if;
  if not exists (select 1 from public.packs where id = pid and hidden_at is null) then
    raise exception 'pack not found' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.packs where id = pid and author_id = uid) then
    raise exception 'you can''t rate your own pack' using errcode = '42501';
  end if;
  if stars is null then
    delete from public.pack_ratings where pack_id = pid and user_id = uid;
  elsif stars between 1 and 5 then
    insert into public.pack_ratings (pack_id, user_id, stars) values (pid, uid, stars)
    on conflict (pack_id, user_id) do update set stars = excluded.stars, created_at = now();
  else
    raise exception 'stars are 1 to 5' using errcode = '22023';
  end if;
  update public.packs p set
    rating_sum = coalesce((select sum(r.stars) from public.pack_ratings r where r.pack_id = pid), 0),
    rating_count = (select count(*) from public.pack_ratings r where r.pack_id = pid)
  where p.id = pid
  returning rating_avg into result;
  return result;
end;
$$;

/** Report a pack. Three reports from different people hide it until an admin looks. */
create or replace function public.report_pack(pid uuid, reason text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  n integer;
begin
  if uid is null then
    raise exception 'sign in to report' using errcode = '42501';
  end if;
  if not exists (select 1 from public.packs where id = pid and not official) then
    raise exception 'pack not found' using errcode = 'P0002';
  end if;
  insert into public.pack_reports (pack_id, user_id, reason) values (pid, uid, left(coalesce(reason, ''), 500))
  on conflict (pack_id, user_id) do nothing;
  select count(*) into n from public.pack_reports where pack_id = pid;
  update public.packs set report_count = n, hidden_at = case when n >= 3 and hidden_at is null then now() else hidden_at end
  where id = pid;
  return true;
end;
$$;

/** Count an add (once per person). */
create or replace function public.pack_added(pid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return;
  end if;
  insert into public.pack_adds (pack_id, user_id) values (pid, auth.uid()) on conflict do nothing;
  if found then
    update public.packs set add_count = add_count + 1 where id = pid;
  end if;
end;
$$;

/** Admins: hide or unhide a community pack. Unhiding clears its reports. */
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
  where id = pid and not official;
  return found;
end;
$$;

/** Admins: reported packs, most reported first, with the reasons. */
create or replace function public.reported_packs()
returns table (id uuid, title text, author_name text, report_count integer, hidden_at timestamptz, reasons text[])
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
    select p.id, p.title, p.author_name, p.report_count, p.hidden_at,
      array(select r.reason from public.pack_reports r where r.pack_id = p.id and r.reason <> '' order by r.created_at desc limit 20)
    from public.packs p where p.report_count > 0 or p.hidden_at is not null
    order by p.report_count desc, p.updated_at desc;
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array['publish_pack(jsonb)', 'delete_pack(uuid)', 'rate_pack(uuid, integer)', 'report_pack(uuid, text)', 'set_pack_hidden(uuid, boolean)', 'reported_packs()']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end;
$$;
revoke execute on function public.pack_added(uuid) from public;
grant execute on function public.pack_added(uuid) to anon, authenticated;
revoke execute on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;
