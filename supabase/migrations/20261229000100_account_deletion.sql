-- Account deletion (Google Play requires it once people can create accounts).
--
--   account_receipt_paths()  -> receipt files the app must remove through the Storage API first
--   delete_account()         -> removes the caller's account and personal data
--
-- What happens to each kind of data:
--   * personal (expenses outside a group, income, budgets, rules, recurring bills): deleted.
--   * groups nobody else with an account is in: deleted, with everything in them.
--   * groups shared with other accounts: the bills stay, because other people's balances depend on
--     them. Ownership moves to another member; the leaver stays as a name only (no account, phone,
--     email or UPI ID), and their chat messages are emptied.
--   * the sign-in itself (auth.users): deleted.
-- Both are SECURITY DEFINER and act on auth.uid() only: there is no parameter to point at anyone else.

-- Groups the caller owns that no other account is an active member of.
create or replace function public.my_solo_group_ids() returns setof uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select g.id from public.groups g
   where g.owner_user_id = auth.uid()
     and not exists (
       select 1 from public.group_members gm join public.people p on p.id = gm.person_id
        where gm.group_id = g.id and gm.deleted_at is null and p.deleted_at is null
          and p.user_id is not null and p.user_id <> auth.uid())
$$;

create or replace function public.account_receipt_paths() returns text[]
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(array_agg(distinct e.receipt_path), array[]::text[])
    from public.expenses e
   where e.receipt_path is not null and auth.uid() is not null
     and ((e.group_id is null and e.owner_user_id = auth.uid())
          or e.group_id in (select public.my_solo_group_ids())
          or e.receipt_path like 'personal-' || auth.uid()::text || '/%')
$$;

create or replace function public.delete_account() returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid    uuid := auth.uid();
  solo   uuid[];
  mine   uuid[];
  gone   uuid[];
  kept   int;
  n      int;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;

  select coalesce(array_agg(s), array[]::uuid[]) into solo from public.my_solo_group_ids() s;
  select coalesce(array_agg(id), array[]::uuid[]) into mine from public.people where user_id = uid;

  -- 1. Things that point at what is about to go.
  delete from public.message_reports where reporter_user_id = uid or group_id = any (solo);
  delete from public.invites where created_by_user = uid or used_by = uid or group_id = any (solo);

  -- 2. Personal data, and groups nobody else is in. (Payers and splits cascade.)
  delete from public.messages     where group_id = any (solo);
  delete from public.activity_log where group_id = any (solo) or (group_id is null and owner_user_id = uid);
  delete from public.settlements  where group_id = any (solo) or (group_id is null and owner_user_id = uid);
  delete from public.expenses     where group_id = any (solo) or (group_id is null and owner_user_id = uid);
  delete from public.incomes      where owner_user_id = uid;
  delete from public.budgets      where owner_user_id = uid;
  delete from public.rules        where owner_user_id = uid;
  update public.rules set group_id = null where group_id = any (solo);
  update public.expenses set recurring_rule_id = null
   where recurring_rule_id in (select id from public.recurring_rules where owner_user_id = uid);
  update public.incomes set recurring_rule_id = null
   where recurring_rule_id in (select id from public.recurring_rules where owner_user_id = uid);
  delete from public.recurring_rules where owner_user_id = uid;
  delete from public.group_members where group_id = any (solo);
  delete from public.groups        where id = any (solo);

  -- 3. Shared groups: hand over ownership to the longest-standing other member with an account.
  update public.groups g set owner_user_id = (
      select p.user_id from public.group_members gm join public.people p on p.id = gm.person_id
       where gm.group_id = g.id and gm.deleted_at is null and p.deleted_at is null
         and p.user_id is not null and p.user_id <> uid
       order by gm.created_at, gm.id limit 1)
   where g.owner_user_id = uid;
  get diagnostics kept = row_count;

  update public.messages m
     set body = '', deleted_at = coalesce(m.deleted_at, now()), owner_user_id = g.owner_user_id,
         rev = m.rev + 1, updated_at = now()
    from public.groups g where g.id = m.group_id and m.owner_user_id = uid;
  update public.expenses e     set owner_user_id = g.owner_user_id from public.groups g where g.id = e.group_id and e.owner_user_id = uid;
  update public.settlements s  set owner_user_id = g.owner_user_id from public.groups g where g.id = s.group_id and s.owner_user_id = uid;
  update public.activity_log a set owner_user_id = g.owner_user_id from public.groups g where g.id = a.group_id and a.owner_user_id = uid;
  update public.expenses set receipt_path = null where receipt_path like 'personal-' || uid::text || '/%';
  -- Edit history can hold old copies of the leaver's contact details.
  update public.activity_log set before_json = null, after_json = null
   where entity_type = 'person' and entity_id = any (mine::text[]);

  -- 4. Custom categories still used by someone's bills move to that person; the rest go.
  update public.categories c set owner_user_id = r.owner
    from (select category_id, (min(owner_user_id::text))::uuid as owner from (
            select category_id, owner_user_id from public.expenses
            union all select category_id, owner_user_id from public.incomes
            union all select category_id, owner_user_id from public.rules   where category_id is not null
            union all select category_id, owner_user_id from public.budgets where category_id is not null) x
          group by category_id) r
   where c.id = r.category_id and c.owner_user_id = uid;
  update public.categories set parent_id = null
   where parent_id in (select id from public.categories where owner_user_id = uid);
  delete from public.categories where owner_user_id = uid;

  -- 5. People. The leaver becomes a plain name; contact details go, also on identities merged into theirs.
  update public.people p
     set user_id = null, phone = null, email = null, upi_vpa = null, rev = p.rev + 1, updated_at = now()
   where p.id = any (mine)
      or (p.owner_user_id = uid and p.deleted_at is not null and public.resolve_person(p.id) = any (mine));
  -- People the leaver added: whoever still needs them takes over.
  update public.people set owner_user_id = user_id where owner_user_id = uid and user_id is not null;
  update public.people p set owner_user_id = r.owner
    from (select person_id, (min(owner::text))::uuid as owner from (
            select gm.person_id, g.owner_user_id as owner from public.group_members gm join public.groups g on g.id = gm.group_id
            union all select ep.person_id, e.owner_user_id from public.expense_payers ep join public.expenses e on e.id = ep.expense_id
            union all select es.person_id, e.owner_user_id from public.expense_splits es join public.expenses e on e.id = es.expense_id
            union all select from_person_id, owner_user_id from public.settlements
            union all select to_person_id, owner_user_id from public.settlements
            union all select author_person_id, owner_user_id from public.messages) x
          group by person_id) r
   where p.id = r.person_id and p.owner_user_id = uid;
  -- A merged-away identity follows the person it was merged into, so late edits still resolve.
  for i in 1..16 loop
    update public.people o set owner_user_id = nw.owner_user_id
      from public.person_aliases a join public.people nw on nw.id = a.new_id
     where a.old_id = o.id and o.owner_user_id = uid and nw.owner_user_id <> uid;
    get diagnostics n = row_count;
    exit when n = 0;
  end loop;

  select coalesce(array_agg(id), array[]::uuid[]) into gone from public.people where owner_user_id = uid;
  update public.groups       set created_by = null where created_by = any (gone);
  update public.expenses     set created_by = null where created_by = any (gone);
  update public.settlements  set created_by = null where created_by = any (gone);
  update public.people       set created_by = null where created_by = any (gone);
  update public.activity_log set actor_person_id = null where actor_person_id = any (gone);
  delete from public.invites        where person_id = any (gone);
  delete from public.person_aliases where old_id = any (gone) or new_id = any (gone);
  delete from public.people         where id = any (gone);

  -- 6. The sign-in itself. Sessions and the profile row cascade.
  delete from auth.users where id = uid;
  return jsonb_build_object('deleted', true, 'groups_deleted', cardinality(solo), 'groups_handed_over', kept);
end $$;

revoke all on function public.my_solo_group_ids(), public.account_receipt_paths(), public.delete_account() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.my_solo_group_ids(), public.account_receipt_paths(), public.delete_account() from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.my_solo_group_ids(), public.account_receipt_paths(), public.delete_account() to authenticated;
  end if;
end $$;
