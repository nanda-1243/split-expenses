-- Push: which phones belong to which account. The Edge Function `notify` (supabase/functions/notify)
-- reads this to wake the other members' phones after a change. A push carries no content.
create table if not exists public.device_tokens (
  token      text primary key check (char_length(token) between 20 and 4096),
  user_id    uuid not null references auth.users(id) on delete cascade,
  platform   text not null check (platform in ('android', 'ios')),
  updated_at timestamptz not null default now()
);
create index if not exists device_tokens_user_idx on public.device_tokens (user_id);
alter table public.device_tokens enable row level security; -- no policies: only the functions below

-- A phone belongs to whoever signed in on it last.
create or replace function public.register_device(token text, platform text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  insert into public.device_tokens as d (token, user_id, platform)
  values (register_device.token, auth.uid(), register_device.platform)
  on conflict on constraint device_tokens_pkey do update
    set user_id = excluded.user_id, platform = excluded.platform, updated_at = now();
end $$;

create or replace function public.unregister_device(token text) returns void
language sql security definer set search_path = public, pg_temp as $$
  delete from public.device_tokens d where d.token = unregister_device.token and d.user_id = auth.uid()
$$;

-- For the Edge Function only (service_role): phones of the OTHER active members of those of
-- `group_ids` that `sender` is an active member of. Asking about someone else's group yields nothing.
create or replace function public.push_targets(sender uuid, group_ids uuid[]) returns setof text
language sql stable security definer set search_path = public, pg_temp as $$
  select distinct d.token
    from public.group_members mine
    join public.people me on me.id = mine.person_id and me.user_id = sender and me.deleted_at is null
    join public.groups g on g.id = mine.group_id
    join public.group_members gm on gm.group_id = mine.group_id and gm.deleted_at is null
    join public.people p on p.id = gm.person_id and p.deleted_at is null and p.user_id is not null and p.user_id <> sender
    join public.device_tokens d on d.user_id = p.user_id
   where mine.deleted_at is null and mine.group_id = any (group_ids)
$$;

revoke all on table public.device_tokens from public;
revoke all on function public.register_device(text, text), public.unregister_device(text), public.push_targets(uuid, uuid[]) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table public.device_tokens from anon;
    revoke all on function public.register_device(text, text), public.unregister_device(text), public.push_targets(uuid, uuid[]) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table public.device_tokens from authenticated;
    revoke all on function public.push_targets(uuid, uuid[]) from authenticated;
    grant execute on function public.register_device(text, text), public.unregister_device(text) to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select, delete on table public.device_tokens to service_role;
    grant execute on function public.push_targets(uuid, uuid[]) to service_role;
  end if;
end $$;
