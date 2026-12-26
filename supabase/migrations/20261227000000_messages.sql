-- M6: group chat + per-expense comments (see docs/10-chat.md).
-- messages sync like any row table (sync_row_tables), visible to every member of the group.
-- Only the author edits or deletes; deleting is a soft delete that clears the body.
-- message_reports: members file reports; only the service role (the developer) reads them.
-- Wire columns (messages): id, group_id, expense_id (null = group chat), author_person_id, body,
--   edited_at, created_at, updated_at, deleted_at, rev, server_seq, owner_user_id.

create table if not exists public.messages (
  id               uuid primary key,
  group_id         uuid not null references public.groups(id),
  expense_id       uuid,  -- soft reference: a comment can arrive before its expense
  author_person_id uuid not null references public.people(id),
  body             text not null,
  edited_at        timestamptz,
  owner_user_id    uuid not null default auth.uid() references auth.users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  rev              integer not null default 1,
  server_seq       bigint not null default nextval('public.sync_seq'),
  server_txid      xid8 not null default pg_current_xact_id(),
  constraint messages_body_check check (
    char_length(body) <= 2000
    and (deleted_at is not null or char_length(btrim(body)) > 0)
    and (deleted_at is null or body = '')
  )
);
create index if not exists messages_server_seq_idx on public.messages (server_seq);
create index if not exists messages_group_created_idx on public.messages (group_id, created_at);
create index if not exists messages_expense_idx on public.messages (expense_id) where expense_id is not null;

drop trigger if exists messages_seq on public.messages;
create trigger messages_seq before insert or update on public.messages
  for each row execute function public.tg_bump_seq();
drop trigger if exists messages_guard_identity on public.messages;
create trigger messages_guard_identity before insert or update on public.messages
  for each row execute function public.tg_guard_client_identity();

-- Author-only edits, and a message never moves group, expense, author or time.
-- (The UPDATE policy lets members reach the row so a stranger's edit fails loudly here
-- instead of silently updating nothing; sync_push reports it as 'rejected'.)
create or replace function public.tg_guard_message() returns trigger
language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if old.owner_user_id is distinct from auth.uid() then
    raise exception 'only the author can edit or delete a message' using errcode = '42501';
  end if;
  if new.group_id is distinct from old.group_id
     or new.expense_id is distinct from old.expense_id
     or new.author_person_id is distinct from old.author_person_id
     or new.created_at is distinct from old.created_at then
    raise exception 'a message''s group, expense, author and time are immutable' using errcode = '42501';
  end if;
  if old.deleted_at is not null and new.deleted_at is null then
    raise exception 'a deleted message cannot be restored' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists messages_guard on public.messages;
create trigger messages_guard before update on public.messages
  for each row execute function public.tg_guard_message();

alter table public.messages enable row level security;
drop policy if exists messages_read on public.messages;
create policy messages_read on public.messages for select
  using (public.is_group_member(group_id));
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert
  with check (public.is_group_member(group_id)
              and owner_user_id = auth.uid()
              and author_person_id in (select public.my_person_ids()));
drop policy if exists messages_update on public.messages;
create policy messages_update on public.messages for update
  using (public.is_group_member(group_id))
  with check (public.is_group_member(group_id) and owner_user_id = auth.uid());
-- No DELETE policy: messages are soft-deleted so the deletion reaches every phone.

-- A merged identity (claim_invite) takes its messages with it. claim_invite writes the alias
-- before repointing anything else, so this runs inside that transaction.
create or replace function public.tg_alias_repoint_messages() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.messages set author_person_id = new.new_id, rev = rev + 1, updated_at = now()
   where author_person_id = new.old_id;
  return new;
end $$;
drop trigger if exists person_aliases_messages on public.person_aliases;
create trigger person_aliases_messages after insert or update on public.person_aliases
  for each row execute function public.tg_alias_repoint_messages();

-- Reports (Play user-generated-content policy). Insert-only for members of the message's group;
-- no SELECT/UPDATE/DELETE policy, so only the service role (dashboard) can read them.
create table if not exists public.message_reports (
  id               uuid primary key default gen_random_uuid(),
  message_id       uuid not null references public.messages(id),
  group_id         uuid not null references public.groups(id),
  reporter_user_id uuid not null default auth.uid() references auth.users(id),
  reason           text not null check (reason in ('spam', 'abuse', 'other')),
  note             text check (note is null or char_length(note) <= 1000),
  created_at       timestamptz not null default now(),
  unique (message_id, reporter_user_id)
);
alter table public.message_reports enable row level security;
drop policy if exists message_reports_insert on public.message_reports;
create policy message_reports_insert on public.message_reports for insert
  with check (reporter_user_id = auth.uid()
              and public.is_group_member(group_id)
              and exists (select 1 from public.messages m where m.id = message_id and m.group_id = message_reports.group_id));

-- Person columns resolved through aliases on push (re-defined from 20261219000000_sync.sql).
create or replace function public.sync_person_columns(p_table text) returns text[]
language sql immutable as $$
  select case p_table
    when 'people'          then array['created_by']
    when 'groups'          then array['created_by']
    when 'group_members'   then array['person_id']
    when 'settlements'     then array['from_person_id', 'to_person_id', 'created_by']
    when 'recurring_rules' then array['created_by']
    when 'incomes'         then array['created_by']
    when 'activity_log'    then array['actor_person_id']
    when 'expenses'        then array['created_by']
    when 'messages'        then array['author_person_id']
    else array[]::text[]
  end
$$;

-- Synced row tables in push (dependency) order: must equal ROW_TABLES in src/sync/protocol.ts.
create or replace function public.sync_row_tables() returns text[]
language sql immutable as $$
  select array['people','groups','group_members','categories','recurring_rules',
               'settlements','incomes','rules','budgets','activity_log','messages']
$$;

-- Live updates while a chat is open (an optimisation: the app re-syncs on each event and never
-- depends on them). Supabase Realtime applies the SELECT policy above to every subscriber.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages') then
    alter publication supabase_realtime add table public.messages;
  end if;
end $$;

revoke all on function public.tg_alias_repoint_messages() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update on table public.messages to authenticated;
    revoke all on table public.message_reports from authenticated;
    grant insert on table public.message_reports to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table public.messages from anon;
    revoke all on table public.message_reports from anon;
  end if;
end $$;
