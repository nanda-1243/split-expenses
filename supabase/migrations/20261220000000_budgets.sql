-- M3: budgets (monthly spending limits; personal, owner-only, synced like rules).
-- Also makes the synced-table list data-driven (public.sync_row_tables()), so the next synced
-- table needs one line here instead of re-copying sync_apply_row / sync_push / sync_pull.
-- Wire columns (budgets): id, category_id (null = all spending), period ('monthly'), amount_minor,
--   currency (the owner's base currency), starts_on, created_at, updated_at, deleted_at, rev,
--   server_seq, owner_user_id.

create table if not exists public.budgets (
  id            uuid primary key,
  category_id   text references public.categories(id),
  period        text not null default 'monthly' check (period in ('monthly')),
  amount_minor  bigint not null check (amount_minor > 0),
  currency      char(3) not null,
  starts_on     date not null,
  owner_user_id uuid not null default auth.uid() references auth.users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  rev           integer not null default 1,
  server_seq    bigint not null default nextval('public.sync_seq'),
  server_txid   xid8 not null default pg_current_xact_id()
);
create index if not exists budgets_server_seq_idx on public.budgets (server_seq);
create index if not exists budgets_owner_idx on public.budgets (owner_user_id) where deleted_at is null;

drop trigger if exists budgets_seq on public.budgets;
create trigger budgets_seq before insert or update on public.budgets
  for each row execute function public.tg_bump_seq();
drop trigger if exists budgets_guard_identity on public.budgets;
create trigger budgets_guard_identity before insert or update on public.budgets
  for each row execute function public.tg_guard_client_identity();

alter table public.budgets enable row level security;
drop policy if exists budgets_own on public.budgets;
create policy budgets_own on public.budgets for all
  using (owner_user_id = auth.uid()) with check (owner_user_id = auth.uid());

alter table public.activity_log drop constraint if exists activity_log_entity_type_check;
alter table public.activity_log add constraint activity_log_entity_type_check
  check (entity_type in ('expense','settlement','group','person','category','income','recurring','rule','budget'));

-- Synced row tables in push (dependency) order: must equal ROW_TABLES in src/sync/protocol.ts.
create or replace function public.sync_row_tables() returns text[]
language sql immutable as $$
  select array['people','groups','group_members','categories','recurring_rules',
               'settlements','incomes','rules','budgets','activity_log']
$$;

-- Re-defined from 20261219000000_sync.sql with the table list read from sync_row_tables().
create or replace function public.sync_apply_row(p_table text, r jsonb) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  rid       text := r->>'id';
  cols      text[];
  col       text;
  set_list  text;
  cur_rev   int;
  cur_upd   timestamptz;
  cur_seq   bigint;
  cur_grp   uuid;
  inc_rev   int;
  inc_upd   timestamptz;
  seq       bigint;
  protected text[] := array['owner_user_id', 'server_seq', 'server_txid'];
begin
  if p_table <> all (public.sync_row_tables()) then
    raise exception 'unknown table %', p_table using errcode = '22023';
  end if;
  if rid is null or rid = '' then raise exception 'id is required' using errcode = '22023'; end if;

  -- Normalise client representations.
  if p_table = 'recurring_rules' then
    if not r ? 'template' and r ? 'template_json' then
      r := r || jsonb_build_object('template', r->'template_json');
    end if;
    if r ? 'template' then r := jsonb_set(r, '{template}', coalesce(public.sync_json(r->'template'), 'null'::jsonb)); end if;
  elsif p_table = 'activity_log' then
    if r ? 'before_json' then r := jsonb_set(r, '{before_json}', coalesce(public.sync_json(r->'before_json'), 'null'::jsonb)); end if;
    if r ? 'after_json'  then r := jsonb_set(r, '{after_json}',  coalesce(public.sync_json(r->'after_json'),  'null'::jsonb)); end if;
  end if;
  foreach col in array public.sync_person_columns(p_table) loop
    if r ? col and jsonb_typeof(r->col) = 'string' then
      r := jsonb_set(r, array[col], to_jsonb(public.resolve_person((r->>col)::uuid)));
    end if;
  end loop;

  if p_table = 'people' then protected := protected || array['user_id']; end if;
  if p_table = 'categories' then
    protected := protected || array['is_system'];
    -- System categories are server-seeded and immutable: answer 'stale', change nothing.
    if coalesce((r->>'is_system')::boolean, false)
       or exists (select 1 from public.categories c where c.id = rid and c.is_system) then
      select c.server_seq into cur_seq from public.categories c where c.id = rid;
      return jsonb_build_object('table', p_table, 'id', rid, 'status', 'stale', 'server_seq', cur_seq);
    end if;
  end if;

  select array_agg(a.attname::text order by a.attnum) into cols
    from pg_attribute a
   where a.attrelid = format('public.%I', p_table)::regclass
     and a.attnum > 0 and not a.attisdropped
     and r ? a.attname::text
     and a.attname::text <> all (protected);

  -- Append-only audit log: insert if absent. (No ON CONFLICT / RETURNING: both make Postgres
  -- apply the SELECT policy to the new row, which can't see a row that doesn't exist yet.)
  if p_table = 'activity_log' then
    select a.server_seq into cur_seq from public.activity_log a where a.id = rid::uuid;
    if cur_seq is not null then
      return jsonb_build_object('table', p_table, 'id', rid, 'status', 'stale', 'server_seq', cur_seq);
    end if;
    execute format(
      'insert into public.activity_log (%1$s) select %1$s from jsonb_populate_record(null::public.activity_log, $1)',
      (select string_agg(quote_ident(c), ', ') from unnest(cols) c))
    using r;
    return jsonb_build_object('table', p_table, 'id', rid, 'status', 'applied', 'server_seq', currval('public.sync_seq'));
  end if;

  inc_rev := coalesce(nullif(r->>'rev', '')::int, 1);
  inc_upd := coalesce(nullif(r->>'updated_at', '')::timestamptz, '-infinity'::timestamptz);

  execute format('select t.rev, t.updated_at, t.server_seq from public.%I t
                   where t.id = (jsonb_populate_record(null::public.%I, $1)).id for update', p_table, p_table)
    into cur_rev, cur_upd, cur_seq using r;

  if cur_seq is not null and (cur_rev, cur_upd) >= (inc_rev, inc_upd) then
    if p_table = 'settlements' then
      select s.group_id into cur_grp from public.settlements s where s.id = rid::uuid;
      insert into public.activity_log (id, entity_type, entity_id, group_id, action, summary, before_json, after_json)
      values (gen_random_uuid(), 'settlement', rid, cur_grp, 'update',
              'Concurrent edit discarded (server version newer)',
              (select to_jsonb(s) - 'server_txid' from public.settlements s where s.id = rid::uuid), r);
    end if;
    return jsonb_build_object('table', p_table, 'id', rid, 'status', 'stale', 'server_seq', cur_seq);
  end if;

  if cur_seq is not null then
    select string_agg(format('%1$I = r.%1$I', c), ', ') into set_list
      from unnest(cols) c where c not in ('id', 'created_at');
    execute format(
      'update public.%1$I as t set %2$s from jsonb_populate_record(null::public.%1$I, $1) as r where t.id = r.id',
      p_table, coalesce(set_list, 'id = r.id'))
    using r;
  else
    execute format(
      'insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1)',
      p_table, (select string_agg(quote_ident(c), ', ') from unnest(cols) c))
    using r;
  end if;
  seq := currval('public.sync_seq');  -- assigned by tg_bump_seq in this statement

  return jsonb_build_object('table', p_table, 'id', rid, 'status', 'applied', 'server_seq', seq);
end $$;

create or replace function public.sync_push(changes jsonb) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  t       text;
  r       jsonb;
  item    jsonb;
  results jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;

  foreach t in array public.sync_row_tables()
  loop
    for r in select value from jsonb_array_elements(coalesce(changes->'rows'->t, '[]'::jsonb)) loop
      begin
        item := public.sync_apply_row(t, r);
      exception when others then
        item := jsonb_build_object('table', t, 'id', r->>'id', 'status', 'rejected', 'error', sqlstate || ': ' || sqlerrm);
      end;
      results := results || jsonb_build_array(item);
    end loop;
  end loop;

  for r in select value from jsonb_array_elements(coalesce(changes->'expenses', '[]'::jsonb)) loop
    begin
      item := public.sync_apply_expense(r);
      set constraints all immediate;  -- fire the deferred sum checks inside this savepoint
    exception when others then
      item := jsonb_build_object('table', 'expenses', 'id', r->'expense'->>'id', 'status', 'rejected',
                                 'error', sqlstate || ': ' || sqlerrm);
    end;
    set constraints all deferred;
    results := results || jsonb_build_array(item);
  end loop;

  return jsonb_build_object('results', results);
end $$;

create or replace function public.sync_pull(cursor bigint, max_rows int default 500) returns jsonb
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  c        bigint := coalesce(sync_pull.cursor, 0);
  lim      int := least(greatest(coalesce(max_rows, 500), 1), 5000);
  horizon  xid8 := pg_snapshot_xmin(pg_current_snapshot());
  picked   jsonb;
  n        int;
  changes  jsonb;
  aliases  jsonb;
  next_c   bigint;
  q        text;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;

  -- One branch per synced table (each can use its server_seq index), plus person merges.
  select string_agg(format(
           'select %L::text as tbl, x.server_seq, to_jsonb(x) - ''server_txid'' as row from public.%I x '
           'where x.server_seq > $1 and x.server_txid < $2', t, t), ' union all ')
    into q
    from unnest(public.sync_row_tables() || array['expenses']) t;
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

  select coalesce(jsonb_agg(
           case when e->>'t' = 'expenses' then
             jsonb_build_object('table', 'expenses', 'server_seq', (e->>'s')::bigint, 'doc', jsonb_build_object(
               'expense', e->'r',
               'payers', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'person_id', p.person_id,
                                                                       'amount_minor', p.amount_minor) order by p.id)
                                     from public.expense_payers p where p.expense_id = (e->'r'->>'id')::uuid), '[]'::jsonb),
               'splits', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'person_id', s.person_id,
                                                                       'amount_minor', s.amount_minor,
                                                                       'input_value', s.input_value) order by s.id)
                                     from public.expense_splits s where s.expense_id = (e->'r'->>'id')::uuid), '[]'::jsonb)))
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

-- Privileges (create or replace keeps existing grants; the new helper needs its own).
revoke all on function public.sync_row_tables() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.sync_row_tables() from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.sync_row_tables() to authenticated;
  end if;
end $$;
