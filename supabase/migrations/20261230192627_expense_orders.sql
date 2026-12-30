-- The order a group's members drag its expenses and payments into (Expenses tab -> Sort).
--
-- expense_orders: one row per group (id = the group's id), entry_ids = expense and settlement ids from top
-- to bottom. It syncs like any row table, last writer wins on the WHOLE row, so two orders saved at the
-- same time end as one of them and never as a mix. It is a table of its own, not a column on groups or
-- expenses, so saving an order can't collide with a rename or with an edit of an amount.
-- Ids are not foreign keys: a deleted bill just drops out of the list on the phones.
--
-- sync_pull gets a third argument, the row tables the app knows. Builds up to 30 stop syncing when they
-- receive a table they have never heard of, and they call sync_pull without it: they get the old tables only.

create table if not exists public.expense_orders (
  id          uuid primary key references public.groups(id) on delete cascade,
  entry_ids   uuid[] not null default '{}' constraint expense_orders_size_check check (cardinality(entry_ids) <= 5000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz,                               -- back to sorting by date, for everyone
  rev         integer not null default 1,
  server_seq  bigint not null default nextval('public.sync_seq'),
  server_txid xid8 not null default pg_current_xact_id()
);
create index if not exists expense_orders_server_seq_idx on public.expense_orders (server_seq);

drop trigger if exists expense_orders_seq on public.expense_orders;
create trigger expense_orders_seq before insert or update on public.expense_orders
  for each row execute function public.tg_bump_seq();

alter table public.expense_orders enable row level security;
drop policy if exists expense_orders_read on public.expense_orders;
create policy expense_orders_read on public.expense_orders for select using (public.is_group_member(id));
drop policy if exists expense_orders_insert on public.expense_orders;
create policy expense_orders_insert on public.expense_orders for insert with check (public.is_group_member(id));
drop policy if exists expense_orders_update on public.expense_orders;
create policy expense_orders_update on public.expense_orders for update
  using (public.is_group_member(id)) with check (public.is_group_member(id));
-- No DELETE policy: removing an order is a soft delete, so it reaches every phone.

-- Synced row tables in push (dependency) order: must equal ROW_TABLES in src/sync/protocol.ts.
create or replace function public.sync_row_tables() returns text[]
language sql immutable as $$
  select array['people','groups','group_members','categories','recurring_rules',
               'settlements','incomes','rules','budgets','activity_log','messages','expense_orders']
$$;

-- Dropped first: next to the new one, a call with two arguments would fit both and be refused.
-- Re-defined from 20261230165139_sync_pull_speed.sql; only `tables` is new.
drop function if exists public.sync_pull(bigint, int);
create or replace function public.sync_pull(cursor bigint, max_rows int default 500, tables text[] default null) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  c        bigint := coalesce(sync_pull.cursor, 0);
  lim      int := least(greatest(coalesce(max_rows, 500), 1), 5000);
  horizon  xid8 := pg_snapshot_xmin(pg_current_snapshot());
  picked   jsonb;
  n        int;
  eids     uuid[];
  payers   jsonb;  -- {expense id: [payer, ...]}
  splits   jsonb;  -- {expense id: [split, ...]}
  changes  jsonb;
  aliases  jsonb;
  next_c   bigint;
  q        text;
  -- What builds up to 30 know. Never add to this list: a new table is for apps that ask for it.
  asked    text[] := coalesce(sync_pull.tables, array['people','groups','group_members','categories','recurring_rules',
                              'settlements','incomes','rules','budgets','activity_log','messages']);
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;

  -- One branch per synced table (each can use its server_seq index), plus person merges.
  select string_agg(format(
           'select %L::text as tbl, x.server_seq, to_jsonb(x) - ''server_txid'' as row from public.%I x '
           'where x.server_seq > $1 and x.server_txid < $2', t, t), ' union all ')
    into q
    from unnest(public.sync_row_tables() || array['expenses']) t
   where t = 'expenses' or t = any (asked);
  q := q || ' union all select ''person_aliases'', x.server_seq, jsonb_build_object(''old_id'', x.old_id, ''new_id'', x.new_id)'
            ' from public.person_aliases x where x.server_seq > $1 and x.server_txid < $2';
  execute format(
    'select coalesce(jsonb_agg(jsonb_build_object(''t'', u.tbl, ''s'', u.server_seq, ''r'', u.row) order by u.server_seq), ''[]''::jsonb), count(*)'
    ' from (select * from (%s) all_rows order by server_seq limit $3) u', q)
    into picked, n
    using c, horizon, lim + 1;

  if n > lim then
    picked := picked - lim;  -- drop the look-ahead element
  end if;

  -- Children of every expense on this page, one pass per table.
  select coalesce(array_agg((e->'r'->>'id')::uuid), array[]::uuid[]) into eids
    from jsonb_array_elements(picked) e where e->>'t' = 'expenses';
  if cardinality(eids) > 0 then
    select jsonb_object_agg(x.expense_id, x.rows) into payers
      from (select p.expense_id, jsonb_agg(jsonb_build_object('id', p.id, 'person_id', p.person_id,
                                                              'amount_minor', p.amount_minor) order by p.id) as rows
              from public.expense_payers p where p.expense_id = any (eids) group by p.expense_id) x;
    select jsonb_object_agg(x.expense_id, x.rows) into splits
      from (select s.expense_id, jsonb_agg(jsonb_build_object('id', s.id, 'person_id', s.person_id,
                                                              'amount_minor', s.amount_minor,
                                                              'input_value', s.input_value) order by s.id) as rows
              from public.expense_splits s where s.expense_id = any (eids) group by s.expense_id) x;
  end if;

  select coalesce(jsonb_agg(
           case when e->>'t' = 'expenses' then
             jsonb_build_object('table', 'expenses', 'server_seq', (e->>'s')::bigint, 'doc', jsonb_build_object(
               'expense', e->'r',
               'payers', coalesce(payers->(e->'r'->>'id'), '[]'::jsonb),
               'splits', coalesce(splits->(e->'r'->>'id'), '[]'::jsonb)))
           else
             jsonb_build_object('table', e->>'t', 'server_seq', (e->>'s')::bigint, 'row', e->'r')
           end order by (e->>'s')::bigint), '[]'::jsonb)
    into changes
    from jsonb_array_elements(picked) e
   where e->>'t' <> 'person_aliases';

  select coalesce(jsonb_agg(jsonb_build_object('old_id', e->'r'->>'old_id', 'new_id', e->'r'->>'new_id',
                                               'server_seq', (e->>'s')::bigint) order by (e->>'s')::bigint), '[]'::jsonb)
    into aliases
    from jsonb_array_elements(picked) e
   where e->>'t' = 'person_aliases';

  select coalesce(max((e->>'s')::bigint), c) into next_c from jsonb_array_elements(picked) e;

  return jsonb_build_object('changes', changes, 'aliases', aliases, 'next_cursor', next_c, 'has_more', n > lim);
end $$;

-- ---------------------------------------------------------------------------
-- Privileges, explicit as in 20261229000000_privileges.sql. RLS above decides on rows.
-- ---------------------------------------------------------------------------
revoke all on function public.sync_pull(bigint, int, text[]) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table public.expense_orders from anon;
    revoke all on function public.sync_pull(bigint, int, text[]) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table public.expense_orders from authenticated;
    grant select, insert, update on table public.expense_orders to authenticated;
    grant execute on function public.sync_pull(bigint, int, text[]) to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant all on table public.expense_orders to service_role;
    grant execute on function public.sync_pull(bigint, int, text[]) to service_role;
  end if;
end $$;

-- The API server caches function signatures; tell it that sync_pull changed.
notify pgrst, 'reload schema';
