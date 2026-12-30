-- Invites that say whose they are, one link for the whole group, and no merging of two people.
--
-- What went wrong (Dec 30): a member who had already joined a trip opened an invite meant for another
-- member. claim_invite merged the two: both shares were added up on every bill and one person vanished.
--
--   preview_invite(token)                 -> who and which group an invite is for, before anything changes
--   create_group_invite(group_id)         -> a link every member can use; each picks their own name
--   claim_group_invite(token, person_id)  -> join through a group link as one of the free names
--   group_invite_status(group_id)         -> is a group link on, and until when
--   revoke_group_invites(group_id)        -> switch the group's links off
--   create_invite / claim_invite          -> unchanged for the app: old builds and sent invites keep working
--
-- Rule for BOTH kinds of link: an account that is already somebody in the group, or shares another group
-- or a bill with the invited person, is a different person and is refused. Nothing is merged.
--
-- Error names start with invite_invalid where builds up to 30 may meet them: those builds only know a few
-- words, and "This invite link isn't valid" is the closest thing they can say.

-- A group link is an invite without a person. It can be used by many, so used_at/used_by stay empty.
alter table public.invites alter column person_id drop not null;
alter table public.invites add column if not exists revoked_at timestamptz;
create index if not exists invites_group_link_idx on public.invites (group_id) where person_id is null;

-- ---------------------------------------------------------------------------
-- Internal helpers. NOT executable by clients (see the end of this file): link_person trusts its arguments.
-- ---------------------------------------------------------------------------

-- Is account `uid` an active member of the group?
create or replace function public.account_in_group(uid uuid, gid uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.group_members gm join public.people p on p.id = gm.person_id
                  where gm.group_id = gid and gm.deleted_at is null and p.deleted_at is null and p.user_id = uid)
$$;

-- Two entries that were ever side by side (in one group, on one bill, or paying each other) are two
-- people, whatever a link says. Deleted groups and bills don't count.
create or replace function public.are_two_people(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select a is distinct from b and (
    exists (select 1 from public.group_members x
              join public.group_members y on y.group_id = x.group_id
              join public.groups g on g.id = x.group_id
             where x.person_id = a and y.person_id = b
               and x.deleted_at is null and y.deleted_at is null and g.deleted_at is null)
    or exists (select 1 from public.expenses e
                left join public.groups g on g.id = e.group_id
                where e.deleted_at is null and g.deleted_at is null
                  and e.id in (select expense_id from public.expense_splits where person_id = a
                               union select expense_id from public.expense_payers where person_id = a)
                  and e.id in (select expense_id from public.expense_splits where person_id = b
                               union select expense_id from public.expense_payers where person_id = b))
    or exists (select 1 from public.settlements s
                left join public.groups g on g.id = s.group_id
                where s.deleted_at is null and g.deleted_at is null
                  and ((s.from_person_id = a and s.to_person_id = b) or (s.from_person_id = b and s.to_person_id = a)))
  )
$$;

-- Gives person `pid` of group `gid` to account `uid`. If the account already was somebody, that identity is
-- merged INTO pid (this is the body of the old claim_invite). Returns the merged-away id, or null.
create or replace function public.link_person(uid uuid, gid uuid, pid uuid) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  ph     public.people;
  v_old  uuid;
  eids   uuid[];
begin
  -- One claim at a time per account: two links opened at once can't both see "not in the group yet".
  perform pg_advisory_xact_lock(hashtextextended('hisaab.link_person:' || uid::text, 0));

  select * into ph from public.people where id = pid for update;
  if not found or ph.deleted_at is not null
     or not exists (select 1 from public.group_members gm join public.groups g on g.id = gm.group_id
                     where gm.group_id = gid and gm.person_id = pid and gm.deleted_at is null and g.deleted_at is null) then
    raise exception 'invite_invalid' using errcode = '22023';
  end if;
  if ph.user_id = uid then return null; end if;  -- already them
  if ph.user_id is not null then raise exception 'invite_taken' using errcode = '22023'; end if;
  if public.account_in_group(uid, gid) then
    raise exception 'invite_invalid_already_member' using errcode = '22023';
  end if;

  select id into v_old from public.people
   where user_id = uid and deleted_at is null and id <> ph.id order by created_at, id limit 1;

  if v_old is null then
    update public.people set user_id = uid, rev = rev + 1, updated_at = now() where id = ph.id;
    return null;
  end if;
  if public.are_two_people(v_old, ph.id) then
    raise exception 'invite_invalid_someone_else' using errcode = '22023';
  end if;

  -- Alias first, so every repointed row below gets a later server_seq than the alias:
  -- a client applying aliases before rows never re-introduces v_old.
  insert into public.person_aliases (old_id, new_id) values (v_old, ph.id)
    on conflict (old_id) do update set new_id = excluded.new_id;

  -- Memberships: where both identities are in a group (one of them removed, or the group deleted) the
  -- placeholder's row survives, revived if it had been removed; everywhere else v_old's row is repointed.
  update public.group_members g2 set deleted_at = null, rev = g2.rev + 1, updated_at = now()
   where g2.person_id = ph.id and g2.deleted_at is not null
     and exists (select 1 from public.group_members gm
                  where gm.group_id = g2.group_id and gm.person_id = v_old and gm.deleted_at is null);
  update public.group_members gm set deleted_at = coalesce(gm.deleted_at, now()), rev = gm.rev + 1, updated_at = now()
   where gm.person_id = v_old
     and exists (select 1 from public.group_members g2 where g2.group_id = gm.group_id and g2.person_id = ph.id);
  update public.group_members gm set person_id = ph.id, rev = gm.rev + 1, updated_at = now()
   where gm.person_id = v_old
     and not exists (select 1 from public.group_members g2 where g2.group_id = gm.group_id and g2.person_id = ph.id);

  -- Expense children: fold duplicates (only possible on deleted bills), then repoint.
  select array_agg(distinct expense_id) into eids from (
    select expense_id from public.expense_payers where person_id = v_old
    union select expense_id from public.expense_splits where person_id = v_old) x;
  update public.expense_payers p set amount_minor = p.amount_minor + o.amount_minor
    from public.expense_payers o
   where p.person_id = ph.id and o.person_id = v_old and o.expense_id = p.expense_id;
  delete from public.expense_payers o
   where o.person_id = v_old
     and exists (select 1 from public.expense_payers p where p.expense_id = o.expense_id and p.person_id = ph.id);
  update public.expense_payers set person_id = ph.id where person_id = v_old;
  update public.expense_splits s set amount_minor = s.amount_minor + o.amount_minor,
         input_value = case when s.input_value is not null and o.input_value is not null then s.input_value + o.input_value end
    from public.expense_splits o
   where s.person_id = ph.id and o.person_id = v_old and o.expense_id = s.expense_id;
  delete from public.expense_splits o
   where o.person_id = v_old
     and exists (select 1 from public.expense_splits s where s.expense_id = o.expense_id and s.person_id = ph.id);
  update public.expense_splits set person_id = ph.id where person_id = v_old;
  -- Re-publish affected aggregates (a no-op update fires the seq trigger).
  if eids is not null then
    update public.expenses set rev = rev where id = any (eids);
  end if;

  -- Settlements between the two identities are meaningless after the merge.
  update public.settlements set deleted_at = coalesce(deleted_at, now()), rev = rev + 1, updated_at = now()
   where (from_person_id = v_old and to_person_id = ph.id) or (from_person_id = ph.id and to_person_id = v_old);
  update public.settlements set from_person_id = ph.id, rev = rev + 1, updated_at = now()
   where from_person_id = v_old and to_person_id <> ph.id;
  update public.settlements set to_person_id = ph.id, rev = rev + 1, updated_at = now()
   where to_person_id = v_old and from_person_id <> ph.id;

  update public.settlements     set created_by = ph.id where created_by = v_old;
  update public.expenses        set created_by = ph.id where created_by = v_old;
  update public.groups          set created_by = ph.id where created_by = v_old;
  update public.people          set created_by = ph.id where created_by = v_old and id <> v_old;
  update public.recurring_rules set created_by = ph.id where created_by = v_old;
  update public.incomes         set created_by = ph.id where created_by = v_old;

  -- Retire the old identity (frees the one-canonical-person index), then claim.
  update public.people set user_id = null, deleted_at = now(), rev = rev + 1, updated_at = now() where id = v_old;
  update public.people
     set user_id = uid,
         upi_vpa = coalesce(upi_vpa, (select o.upi_vpa from public.people o where o.id = v_old)),
         phone   = coalesce(phone,   (select o.phone   from public.people o where o.id = v_old)),
         email   = coalesce(email,   (select o.email   from public.people o where o.id = v_old)),
         rev = rev + 1, updated_at = now()
   where id = ph.id;
  return v_old;
end $$;

-- Why a group link can't be used right now, or null. It ends after its time, when someone in the group
-- switches it off, and when the person who shared it is no longer in the group.
create or replace function public.group_link_problem(inv public.invites) returns text
language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when inv.revoked_at is not null or not public.account_in_group(inv.created_by_user, inv.group_id) then 'invite_revoked'
    when inv.expires_at < now() then 'invite_expired'
  end
$$;

-- ---------------------------------------------------------------------------
-- One person's invite (same names, arguments and results as before)
-- ---------------------------------------------------------------------------
create or replace function public.claim_invite(token text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid    uuid := auth.uid();
  inv    public.invites;
  merged uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into inv from public.invites where token_hash = sha256(convert_to(coalesce(claim_invite.token, ''), 'UTF8')) for update;
  if not found then raise exception 'invite_invalid' using errcode = '22023'; end if;
  -- Only builds from before group links send one here: they can't ask which member you are.
  if inv.person_id is null then raise exception 'invite_invalid_group_link' using errcode = '22023'; end if;

  if inv.used_at is not null then
    -- Idempotent retry by the same account, as long as it still is that person.
    if inv.used_by = uid and exists (select 1 from public.people p where p.id = public.resolve_person(inv.person_id) and p.user_id = uid) then
      return jsonb_build_object('group_id', inv.group_id, 'person_id', public.resolve_person(inv.person_id), 'merged_from', null);
    end if;
    raise exception 'invite_used' using errcode = '22023';
  end if;
  if inv.expires_at < now() then raise exception 'invite_expired' using errcode = '22023'; end if;

  merged := public.link_person(uid, inv.group_id, inv.person_id);
  update public.invites set used_at = now(), used_by = uid where id = inv.id;
  return jsonb_build_object('group_id', inv.group_id, 'person_id', inv.person_id, 'merged_from', merged);
end $$;

-- ---------------------------------------------------------------------------
-- The group's link
-- ---------------------------------------------------------------------------
create or replace function public.create_group_invite(group_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  -- As in create_invite: 32 bytes from two CSPRNG uuids (244 random bits), base64url.
  tok text := translate(rtrim(encode(decode(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 'hex'),
                                     'base64'), '='), '+/', '-_');
  exp timestamptz;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if not public.account_in_group(uid, create_group_invite.group_id) then
    raise exception 'not a member of this group' using errcode = '42501';
  end if;
  if not exists (select 1 from public.groups g where g.id = create_group_invite.group_id and g.deleted_at is null and g.type <> 'direct') then
    raise exception 'invite_not_allowed: not a shared group' using errcode = '22023';
  end if;
  insert into public.invites (token_hash, group_id, person_id, created_by_user, expires_at)
  values (sha256(convert_to(tok, 'UTF8')), create_group_invite.group_id, null, uid, now() + interval '7 days')
  returning expires_at into exp;
  return jsonb_build_object('token', tok, 'expires_at', exp);
end $$;

create or replace function public.claim_group_invite(token text, person_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid     uuid := auth.uid();
  inv     public.invites;
  problem text;
  merged  uuid;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  -- FOR SHARE: friends join side by side, and switching the link off waits for joins under way.
  select * into inv from public.invites
   where token_hash = sha256(convert_to(coalesce(claim_group_invite.token, ''), 'UTF8')) for share;
  if not found or inv.person_id is not null then raise exception 'invite_invalid' using errcode = '22023'; end if;

  problem := public.group_link_problem(inv);
  if problem is not null
     -- A retry after joining is harmless, also once the link has ended.
     and not exists (select 1 from public.people p join public.group_members gm on gm.person_id = p.id
                      where p.id = claim_group_invite.person_id and p.user_id = uid and p.deleted_at is null
                        and gm.group_id = inv.group_id and gm.deleted_at is null) then
    raise exception '%', problem using errcode = '22023';
  end if;
  if not exists (select 1 from public.group_members gm join public.people p on p.id = gm.person_id
                  where gm.group_id = inv.group_id and gm.person_id = claim_group_invite.person_id
                    and gm.deleted_at is null and p.deleted_at is null) then
    raise exception 'invite_name_gone' using errcode = '22023';
  end if;

  merged := public.link_person(uid, inv.group_id, claim_group_invite.person_id);
  return jsonb_build_object('group_id', inv.group_id, 'person_id', claim_group_invite.person_id, 'merged_from', merged);
end $$;

create or replace function public.group_invite_status(group_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if not public.account_in_group(auth.uid(), group_invite_status.group_id) then
    raise exception 'not a member of this group' using errcode = '42501';
  end if;
  return jsonb_build_object('expires_at', (
    select max(i.expires_at) from public.invites i
     where i.group_id = group_invite_status.group_id and i.person_id is null and public.group_link_problem(i) is null));
end $$;

-- Any member can switch the group's links off, not only the one who shared them.
create or replace function public.revoke_group_invites(group_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if not public.account_in_group(auth.uid(), revoke_group_invites.group_id) then
    raise exception 'not a member of this group' using errcode = '42501';
  end if;
  update public.invites i set revoked_at = now()
   where i.group_id = revoke_group_invites.group_id and i.person_id is null and i.revoked_at is null;
  get diagnostics n = row_count;
  return jsonb_build_object('revoked', n);
end $$;

-- ---------------------------------------------------------------------------
-- preview_invite(token): what the join screen shows before anyone joins. Changes nothing.
--   { kind: 'person' | 'group', group_id, group_name, from_name, expires_at,
--     you:     {id, name} | null            the caller is already in this group, as this member
--     members: [{id, name, status}] }       the invited person, or every member for a group link
--   status: 'free'     can be joined as
--           'joined'   somebody (maybe the caller) already did
--           'not_you'  shares another group or a bill with the caller, so it is someone else
-- Names only: no amounts, phone numbers, emails or UPI IDs. Fails with the same errors as a claim, except
-- for a caller who is already in the group: they get the preview, so the app can say so.
-- ---------------------------------------------------------------------------
create or replace function public.preview_invite(token text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  uid     uuid := auth.uid();
  inv     public.invites;
  g       public.groups;
  self_id uuid;
  you     jsonb;
  people_ jsonb;
  problem text;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into inv from public.invites where token_hash = sha256(convert_to(coalesce(preview_invite.token, ''), 'UTF8'));
  if not found then raise exception 'invite_invalid' using errcode = '22023'; end if;
  select * into g from public.groups where id = inv.group_id and deleted_at is null;
  if not found then raise exception 'invite_invalid' using errcode = '22023'; end if;

  select p.id into self_id from public.people p where p.user_id = uid and p.deleted_at is null;
  select jsonb_build_object('id', p.id, 'name', p.display_name) into you
    from public.people p join public.group_members gm on gm.person_id = p.id
   where p.id = self_id and gm.group_id = inv.group_id and gm.deleted_at is null;

  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.display_name, 'status',
           case when p.user_id is not null then 'joined'
                when you is null and self_id is not null and public.are_two_people(self_id, p.id) then 'not_you'
                else 'free' end) order by gm.created_at, gm.id), '[]'::jsonb)
    into people_
    from public.group_members gm join public.people p on p.id = gm.person_id
   where gm.group_id = inv.group_id and gm.deleted_at is null and p.deleted_at is null
     and (inv.person_id is null or p.id = inv.person_id);

  if you is null then
    problem := case
      when inv.person_id is null      then public.group_link_problem(inv)
      when inv.used_at is not null    then 'invite_used'
      when inv.expires_at < now()     then 'invite_expired'
      when people_ = '[]'::jsonb      then 'invite_invalid'
      when people_ @> '[{"status":"joined"}]' then 'invite_taken'
    end;
    if problem is not null then raise exception '%', problem using errcode = '22023'; end if;
  end if;

  return jsonb_build_object(
    'kind', case when inv.person_id is null then 'group' else 'person' end,
    'group_id', g.id, 'group_name', g.name, 'expires_at', inv.expires_at,
    'from_name', (select p.display_name from public.people p where p.user_id = inv.created_by_user and p.deleted_at is null),
    'you', you, 'members', people_);
end $$;

-- ---------------------------------------------------------------------------
-- Privileges. Supabase grants new functions to anon and authenticated by default, so the internal
-- helpers must be closed explicitly: link_person would otherwise let anyone become anyone.
-- ---------------------------------------------------------------------------
revoke all on function public.account_in_group(uuid, uuid), public.are_two_people(uuid, uuid),
  public.link_person(uuid, uuid, uuid), public.group_link_problem(public.invites),
  public.claim_invite(text), public.create_group_invite(uuid), public.claim_group_invite(text, uuid),
  public.group_invite_status(uuid), public.revoke_group_invites(uuid), public.preview_invite(text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.account_in_group(uuid, uuid), public.are_two_people(uuid, uuid),
      public.link_person(uuid, uuid, uuid), public.group_link_problem(public.invites),
      public.claim_invite(text), public.create_group_invite(uuid), public.claim_group_invite(text, uuid),
      public.group_invite_status(uuid), public.revoke_group_invites(uuid), public.preview_invite(text) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function public.account_in_group(uuid, uuid), public.are_two_people(uuid, uuid),
      public.link_person(uuid, uuid, uuid), public.group_link_problem(public.invites) from authenticated;
    grant execute on function public.claim_invite(text), public.create_group_invite(uuid), public.claim_group_invite(text, uuid),
      public.group_invite_status(uuid), public.revoke_group_invites(uuid), public.preview_invite(text) to authenticated;
  end if;
end $$;
