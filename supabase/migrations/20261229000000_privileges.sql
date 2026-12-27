-- Explicit table and function privileges. Earlier migrations leaned on Supabase's default grants
-- for the public schema; projects can be created without them, and then every sync call would fail
-- with "permission denied". Row access is still decided by RLS; this only opens the door RLS guards.
-- Signed-out clients (anon) get nothing: the app never talks to the server without an account.
do $$
declare
  has_auth    boolean := exists (select 1 from pg_roles where rolname = 'authenticated');
  has_anon    boolean := exists (select 1 from pg_roles where rolname = 'anon');
  has_service boolean := exists (select 1 from pg_roles where rolname = 'service_role');
begin
  revoke execute on all functions in schema public from public;

  if has_anon then
    revoke all on all tables    in schema public from anon;
    revoke all on all sequences in schema public from anon;
    revoke execute on all functions in schema public from anon;
  end if;

  if has_auth then
    grant usage on schema public to authenticated;
    revoke all on all tables in schema public from authenticated;
    grant select, insert, update on
      public.profiles, public.people, public.groups, public.group_members, public.categories,
      public.recurring_rules, public.expenses, public.expense_payers, public.expense_splits,
      public.settlements, public.incomes, public.rules, public.budgets, public.messages
      to authenticated;
    grant select, insert on public.activity_log to authenticated;          -- append-only
    grant delete on public.expense_payers, public.expense_splits to authenticated; -- replaced wholesale
    grant select on public.person_aliases, public.fx_rates to authenticated;
    grant insert on public.message_reports to authenticated;               -- write-only
    grant usage on all sequences in schema public to authenticated;        -- server_seq defaults
    grant execute on all functions in schema public to authenticated;
  end if;

  if has_service then
    grant usage on schema public to service_role;
    grant all on all tables    in schema public to service_role;
    grant all on all sequences in schema public to service_role;
    grant execute on all functions in schema public to service_role;
  end if;
end $$;
