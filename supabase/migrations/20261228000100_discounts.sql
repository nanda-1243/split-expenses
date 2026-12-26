-- Discounts and refunds are expenses with a negative amount: the payers got money back and every
-- split lowers that person's cost. Allow them, but never mix signs inside one expense.
alter table public.expenses       drop constraint if exists expenses_amount_minor_check;
alter table public.expenses       add  constraint expenses_amount_minor_check check (amount_minor <> 0);
alter table public.expense_payers drop constraint if exists expense_payers_amount_minor_check;
alter table public.expense_payers add  constraint expense_payers_amount_minor_check check (amount_minor <> 0);
alter table public.expense_splits drop constraint if exists expense_splits_amount_minor_check;

-- Re-defined from 20261219000000_sync.sql; only the two sign checks changed.
create or replace function public.sync_apply_expense(doc jsonb) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  ex       jsonb := doc->'expense';
  eid      uuid := nullif(doc->'expense'->>'id', '')::uuid;
  cur      public.expenses;
  incoming public.expenses;
  payers   jsonb;
  splits   jsonb;
  paid     bigint;
  owed     bigint;
  bad      boolean;
  seq      bigint;
begin
  if eid is null then raise exception 'expense.id is required' using errcode = '22023'; end if;
  if jsonb_typeof(ex->'created_by') = 'string' then
    ex := jsonb_set(ex, '{created_by}', to_jsonb(public.resolve_person((ex->>'created_by')::uuid)));
  end if;
  incoming := jsonb_populate_record(null::public.expenses, ex);

  -- Children: resolve merged people, fold duplicates (a merge can leave one person twice).
  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'person_id', q.pid, 'amount_minor', q.amt)), '[]'::jsonb),
         coalesce(sum(q.amt), 0), coalesce(bool_or(sign(q.amt) <> sign(incoming.amount_minor)), false)
    into payers, paid, bad
    from (select min(p->>'id') as id, public.resolve_person((p->>'person_id')::uuid) as pid,
                 sum((p->>'amount_minor')::bigint) as amt
            from jsonb_array_elements(coalesce(doc->'payers', '[]'::jsonb)) p group by 2) q;
  if bad then raise exception 'expense %: payer amounts must have the sign of the total', eid using errcode = '23514'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'person_id', q.pid, 'amount_minor', q.amt, 'input_value', q.iv)), '[]'::jsonb),
         coalesce(sum(q.amt), 0), coalesce(bool_or(q.amt <> 0 and sign(q.amt) <> sign(incoming.amount_minor)), false)
    into splits, owed, bad
    from (select min(s->>'id') as id, public.resolve_person((s->>'person_id')::uuid) as pid,
                 sum((s->>'amount_minor')::bigint) as amt,
                 case when bool_and(s->>'input_value' is not null) then sum((s->>'input_value')::numeric) end as iv
            from jsonb_array_elements(coalesce(doc->'splits', '[]'::jsonb)) s group by 2) q;
  if bad then raise exception 'expense %: split amounts must have the sign of the total', eid using errcode = '23514'; end if;

  select * into cur from public.expenses where id = eid for update;

  if found and (cur.rev, cur.updated_at)
             >= (coalesce(incoming.rev, 1), coalesce(incoming.updated_at, '-infinity'::timestamptz)) then
    -- Server copy wins; record the rejected client version for the audit trail.
    insert into public.activity_log (id, entity_type, entity_id, group_id, action, summary, before_json, after_json)
    values (gen_random_uuid(), 'expense', eid::text, cur.group_id, 'update',
            'Concurrent edit discarded (server version newer)', to_jsonb(cur) - 'server_txid', doc);
    return jsonb_build_object('table', 'expenses', 'id', eid, 'status', 'stale', 'server_seq', cur.server_seq);
  end if;

  if incoming.deleted_at is null and (paid <> incoming.amount_minor or owed <> incoming.amount_minor) then
    raise exception 'expense %: payers (%) and splits (%) must both equal amount (%)', eid, paid, owed, incoming.amount_minor
      using errcode = 'check_violation';
  end if;

  if cur.id is not null then
    update public.expenses set
      group_id = incoming.group_id, description = incoming.description, merchant = incoming.merchant,
      notes = incoming.notes, category_id = incoming.category_id, amount_minor = incoming.amount_minor,
      currency = incoming.currency, fx_rate_to_base = coalesce(incoming.fx_rate_to_base, 1),
      base_currency = coalesce(incoming.base_currency, 'INR'), spent_on = incoming.spent_on,
      split_type = incoming.split_type, recurring_rule_id = incoming.recurring_rule_id,
      receipt_path = incoming.receipt_path, created_by = incoming.created_by,
      updated_at = coalesce(incoming.updated_at, now()), deleted_at = incoming.deleted_at,
      rev = coalesce(incoming.rev, 1)
    where id = eid;
  else
    insert into public.expenses (id, group_id, description, merchant, notes, category_id, amount_minor, currency,
      fx_rate_to_base, base_currency, spent_on, split_type, recurring_rule_id, receipt_path, created_by,
      created_at, updated_at, deleted_at, rev)
    values (incoming.id, incoming.group_id, incoming.description, incoming.merchant, incoming.notes, incoming.category_id,
      incoming.amount_minor, incoming.currency, coalesce(incoming.fx_rate_to_base, 1), coalesce(incoming.base_currency, 'INR'),
      incoming.spent_on, incoming.split_type, incoming.recurring_rule_id, incoming.receipt_path, incoming.created_by,
      coalesce(incoming.created_at, now()), coalesce(incoming.updated_at, now()), incoming.deleted_at, coalesce(incoming.rev, 1));
  end if;
  seq := currval('public.sync_seq');

  delete from public.expense_payers where expense_id = eid;
  delete from public.expense_splits where expense_id = eid;
  insert into public.expense_payers (id, expense_id, person_id, amount_minor)
    select (p->>'id')::uuid, eid, (p->>'person_id')::uuid, (p->>'amount_minor')::bigint
      from jsonb_array_elements(payers) p;
  insert into public.expense_splits (id, expense_id, person_id, amount_minor, input_value)
    select (s->>'id')::uuid, eid, (s->>'person_id')::uuid, (s->>'amount_minor')::bigint, (s->>'input_value')::numeric
      from jsonb_array_elements(splits) s;

  return jsonb_build_object('table', 'expenses', 'id', eid, 'status', 'applied', 'server_seq', seq);
end $$;
