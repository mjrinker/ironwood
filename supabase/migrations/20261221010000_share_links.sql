-- Share links: a private link to one routine or a folder (a program too). Whoever opens the link
-- sees what's in it and can copy it into their own routines. Links aren't listed anywhere and
-- can't be browsed: they're read one at a time by their id, which is random and hard to guess.
--
-- Sharing the same routine or folder again updates its link (same id) to what it is now.
-- Clients never touch the table; the functions below do.

create table public.share_links (
  id text primary key check (id ~ '^[A-Za-z0-9_-]{12}$'),
  owner_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('routine', 'folder')),
  -- The routine's or folder's id on the sharer's devices, so sharing it again keeps the link.
  source_id text not null check (char_length(source_id) between 1 and 64),
  title text not null check (char_length(title) between 1 and 120),
  content jsonb not null check (jsonb_typeof(content) = 'object' and pg_column_size(content) < 262144),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (owner_id, source_id)
);
create trigger share_links_updated_at before update on public.share_links
  for each row execute function public.set_updated_at();
alter table public.share_links enable row level security;
revoke all on public.share_links from anon, authenticated;

/** Make (or refresh) the link for a routine or folder. Returns the link's id. */
create or replace function public.share_link(p_kind text, p_source text, p_content jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  t text := left(trim(coalesce(p_content ->> 'title', '')), 120);
  n integer;
  sid text;
begin
  if uid is null then
    raise exception 'sign in to share a link' using errcode = '42501';
  end if;
  if p_kind is null or p_kind not in ('routine', 'folder') then
    raise exception 'share a routine or a folder' using errcode = '22023';
  end if;
  if p_content is null or jsonb_typeof(p_content) <> 'object' or jsonb_typeof(p_content -> 'routines') <> 'array' then
    raise exception 'nothing to share' using errcode = '22023';
  end if;
  n := jsonb_array_length(p_content -> 'routines');
  if n < 1 or n > 30 then
    raise exception 'a link holds 1 to 30 routines' using errcode = '22023';
  end if;
  if t = '' then
    t := 'Routines';
  end if;
  update public.share_links set kind = p_kind, title = t, content = p_content
  where owner_id = uid and source_id = p_source
  returning id into sid;
  if sid is not null then
    return sid;
  end if;
  if (select count(*) from public.share_links where owner_id = uid and created_at > now() - interval '1 day') >= 50 then
    raise exception 'you can make up to 50 share links a day' using errcode = '54000';
  end if;
  loop
    sid := translate(encode(extensions.gen_random_bytes(9), 'base64'), '+/', '-_');
    exit when not exists (select 1 from public.share_links where id = sid);
  end loop;
  insert into public.share_links (id, owner_id, kind, source_id, title, content)
  values (sid, uid, p_kind, p_source, t, p_content);
  return sid;
end
$$;

/** What a link holds, for anyone with it (signed in or not). Null if there's no such link. */
create or replace function public.get_share_link(sid text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'kind', l.kind,
    'title', l.title,
    'content', l.content,
    'from', coalesce(nullif(trim(p.display_name), ''), 'An Ironwood member'),
    'updated_at', l.updated_at,
    'mine', coalesce(l.owner_id = auth.uid(), false)
  )
  from public.share_links l
  left join public.profiles p on p.id = l.owner_id
  where l.id = sid
$$;

/** Turn off the link for a routine or folder. True if there was one. */
create or replace function public.unshare_link(p_source text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.share_links where owner_id = auth.uid() and source_id = p_source;
  return found;
end
$$;

revoke all on function public.share_link(text, text, jsonb) from public, anon;
revoke all on function public.unshare_link(text) from public, anon;
revoke all on function public.get_share_link(text) from public;
grant execute on function public.share_link(text, text, jsonb) to authenticated;
grant execute on function public.unshare_link(text) to authenticated;
grant execute on function public.get_share_link(text) to anon, authenticated;
