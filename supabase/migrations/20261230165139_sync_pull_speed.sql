-- sync_pull timed out ("canceling statement due to statement timeout") on a full pull, e.g. after a
-- reinstall, once an account could see about 100 expenses. It looked up payers and splits with one
-- subquery per expense, and each subquery ran the row-level-security membership check on EVERY row of
-- expense_payers / expense_splits: the cost grew with expenses x splits (144 expenses: 115,000 checks,
-- about 30 s against Supabase's 8 s limit). Now each child table is read once for the whole page, so a
-- row is checked once. Same result, same security invoker + RLS; only the lookup of children changed.
create or replace function public.sync_pull(cursor bigint, max_rows int default 500) returns jsonb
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
