-- M2: accounts & sync. Contract: src/sync/protocol.ts, rationale: docs/07-sync-protocol.md.
--
-- ===========================================================================
-- WIRE FORMAT (rows travel as JSON whose keys are the SERVER column names)
-- ===========================================================================
-- Pull returns every column below (plus owner_user_id where the table has it);
-- server_txid is never returned. Push accepts the same keys; unknown keys are
-- ignored, so the client may send its local row as-is after renaming:
--
--   people          id, display_name, phone, email, upi_vpa, user_id, created_by,
--                   created_at, updated_at, deleted_at, rev, server_seq, owner_user_id
--                   (user_id is read-only on push: only sync_register / claim_invite set it)
--   groups          id, name, type, emoji, default_currency, simplify_debts (bool),
--                   start_on, end_on, archived_at, created_by, created_at, updated_at,
--                   deleted_at, rev, server_seq, owner_user_id
--   group_members   id, group_id, person_id, role, created_at, updated_at, deleted_at, rev, server_seq
--   categories      id, name, icon, kind, color, parent_id, sort_order, is_system (bool),
--                   owner_user_id, created_at, updated_at, deleted_at, rev, server_seq
--                   (local `external` is derived: not system and owner_user_id <> me.
--                   Pushes of is_system rows are answered 'stale' and change nothing.)
--   recurring_rules id, kind, mode, template (JSON object), freq, interval, by_month_day,
--                   starts_on, ends_on, next_run_on, last_run_on, paused_at, created_by,
--                   created_at, updated_at, deleted_at, rev, server_seq, owner_user_id
--                   (local template_json <-> wire `template`. Push also accepts `template`
--                   as a JSON string, or `template_json`, and stores it as jsonb.)
--   settlements     id, group_id, from_person_id, to_person_id, amount_minor, currency,
--                   fx_rate_to_base, settled_on, method, external_ref, note, created_by,
--                   created_at, updated_at, deleted_at, rev, server_seq, owner_user_id
--   incomes         id, description, source, notes, category_id, amount_minor, currency,
--                   fx_rate_to_base, received_on, recurring_rule_id, created_by, created_at,
--                   updated_at, deleted_at, rev, server_seq, owner_user_id
--   rules           id, pattern, category_id, group_id, enabled (bool), sort_order,
--                   created_at, updated_at, deleted_at, rev, server_seq, owner_user_id
--   activity_log    id, entity_type, entity_id, group_id, action, actor_person_id, summary,
--                   before_json (JSON), after_json (JSON), created_at, server_seq, owner_user_id
--                   (append-only: push inserts if absent, else 'stale'. before/after_json may
--                   be sent as JSON strings, as stored locally; they are parsed.)
--   expenses (doc)  expense: id, group_id, description, merchant, notes, category_id,
--                   amount_minor, currency, fx_rate_to_base, base_currency, spent_on,
--                   split_type, recurring_rule_id, receipt_path, created_by, created_at,
--                   updated_at, deleted_at, rev, server_seq, owner_user_id
--                   (local receipt_uri <-> wire receipt_path: only push server paths)
--                   payers: [{id, person_id, amount_minor}]
--                   splits: [{id, person_id, amount_minor, input_value}]
--
-- Types on the wire: timestamps ISO-8601 (pull returns "+00:00" offsets), dates YYYY-MM-DD,
-- money integers, booleans true/false (push also accepts 1/0), uuids lowercase text.
-- owner_user_id and server_seq are never taken from a push.
-- Person references in pushes are resolved through person_aliases, so a client that pushes
-- before it has pulled a merge can't resurrect a merged-away person.
-- ===========================================================================

-- ---------------------------------------------------------------------------
-- 1. System categories (must match src/db/seed.ts exactly)
-- ---------------------------------------------------------------------------
insert into public.categories (id, name, icon, color, kind, sort_order, is_system, owner_user_id) values
  ('cat_food',          'Food & Dining',        '🍽️', '#F97316', 'expense', 0,   true, null),
  ('cat_groceries',     'Groceries',            '🛒', '#22C55E', 'expense', 1,   true, null),
  ('cat_transport',     'Transport',            '🚕', '#3B82F6', 'expense', 2,   true, null),
  ('cat_travel',        'Travel & Stay',        '✈️', '#0EA5E9', 'expense', 3,   true, null),
  ('cat_rent',          'Rent',                 '🏠', '#8B5CF6', 'expense', 4,   true, null),
  ('cat_utilities',     'Bills & Utilities',    '💡', '#EAB308', 'expense', 5,   true, null),
  ('cat_shopping',      'Shopping',             '🛍️', '#EC4899', 'expense', 6,   true, null),
  ('cat_entertainment', 'Entertainment',        '🎬', '#F43F5E', 'expense', 7,   true, null),
  ('cat_health',        'Health',               '💊', '#14B8A6', 'expense', 8,   true, null),
  ('cat_subscriptions', 'Subscriptions',        '🔁', '#6366F1', 'expense', 9,   true, null),
  ('cat_drinks',        'Drinks',               '🍻', '#D97706', 'expense', 10,  true, null),
  ('cat_gifts',         'Gifts',                '🎁', '#DB2777', 'expense', 11,  true, null),
  ('cat_other',         'Other',                '📦', '#64748B', 'expense', 12,  true, null),
  ('inc_salary',        'Salary',               '💼', '#16A34A', 'income',  100, true, null),
  ('inc_freelance',     'Freelance',            '🧑‍💻', '#0891B2', 'income',  101, true, null),
  ('inc_refund',        'Refund / Cashback',    '↩️', '#7C3AED', 'income',  102, true, null),
  ('inc_interest',      'Interest & Dividends', '📈', '#CA8A04', 'income',  103, true, null),
  ('inc_gift',          'Gifts received',       '🎁', '#DB2777', 'income',  104, true, null),
  ('inc_other',         'Other income',         '💰', '#64748B', 'income',  105, true, null)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- 2. Gap-safe cursors: every synced row records the transaction that last wrote it.
--    Pull only returns rows whose transaction is older than every in-flight one.
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['people','groups','group_members','categories','recurring_rules',
                           'expenses','settlements','incomes','rules','activity_log']
  loop
    execute format('alter table public.%I add column if not exists server_txid xid8 not null default pg_current_xact_id()', t);
    execute format('create index if not exists %I on public.%I (server_seq)', t || '_server_seq_idx', t);
  end loop;
end $$;

create or replace function public.tg_bump_seq() returns trigger
language plpgsql as $$
begin
  new.server_seq  := nextval('public.sync_seq');
  new.server_txid := pg_current_xact_id();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 3. Identity hardening
-- ---------------------------------------------------------------------------
-- One canonical (live) person per account.
create unique index if not exists people_one_canonical_idx
  on public.people(user_id) where user_id is not null and deleted_at is null;

-- Clients (PostgREST or RPC as `authenticated`/`anon`) can never set or change people.user_id;
-- only the SECURITY DEFINER functions sync_register / claim_invite do. owner_user_id is
-- immutable for clients on every table that has it.
create or replace function public.tg_guard_client_identity() returns trigger
language plpgsql as $$
begin
  if current_user not in ('authenticated', 'anon') then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.owner_user_id is distinct from old.owner_user_id then
    raise exception 'owner_user_id is immutable' using errcode = '42501';
  end if;
  if tg_table_name = 'people' then
    if tg_op = 'INSERT' and new.user_id is not null then
      raise exception 'people.user_id can only be set by sign-in or an invite' using errcode = '42501';
    elsif tg_op = 'UPDATE' and new.user_id is distinct from old.user_id then
      raise exception 'people.user_id can only be set by sign-in or an invite' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['people','groups','categories','recurring_rules','expenses',
                           'settlements','incomes','rules','activity_log']
  loop
    execute format('drop trigger if exists %I on public.%I', t || '_guard_identity', t);
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.tg_guard_client_identity()',
                   t || '_guard_identity', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 4. Person merges
-- ---------------------------------------------------------------------------
create table if not exists public.person_aliases (
  old_id      uuid primary key references public.people(id),
  new_id      uuid not null references public.people(id),
  created_at  timestamptz not null default now(),
  server_seq  bigint not null default nextval('public.sync_seq'),
  server_txid xid8 not null default pg_current_xact_id()
);
create index if not exists person_aliases_seq_idx on public.person_aliases(server_seq);
alter table public.person_aliases enable row level security;
-- Visible to whoever can see the surviving person (the claimant and their co-members).
drop policy if exists aliases_read on public.person_aliases;
create policy aliases_read on public.person_aliases for select
  using (exists (select 1 from public.people p where p.id = person_aliases.new_id));

-- Follows the alias chain. DEFINER so pushes resolve aliases the caller can't see yet.
create or replace function public.resolve_person(p uuid) returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  cur uuid := p;
  nxt uuid;
  hops int := 0;
begin
  if p is null then return null; end if;
  loop
    select a.new_id into nxt from public.person_aliases a where a.old_id = cur;
    exit when not found or hops >= 16;
    cur := nxt;
    hops := hops + 1;
  end loop;
  return cur;
end $$;

-- ---------------------------------------------------------------------------
-- 5. Invites (accessed only through the definer functions below)
-- ---------------------------------------------------------------------------
create table if not exists public.invites (
  id              uuid primary key default gen_random_uuid(),
  token_hash      bytea not null unique,
  group_id        uuid not null references public.groups(id),
  person_id       uuid not null references public.people(id),
  created_by_user uuid not null default auth.uid() references auth.users(id),
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '14 days',
  used_at         timestamptz,
  used_by         uuid references auth.users(id)
);
alter table public.invites enable row level security; -- no policies: deny all to clients

-- Custom categories pushed by a client belong to the pusher. System rows (seeded above, outside
-- any request) keep a null owner because auth.uid() is null there. sync_apply_row relies on
-- column defaults for owner_user_id, like every other owned table.
alter table public.categories alter column owner_user_id set default auth.uid();

-- ---------------------------------------------------------------------------
-- 6. Categories used by shared expenses are readable by everyone who can see the expense.
-- ---------------------------------------------------------------------------
drop policy if exists cat_read on public.categories;
create policy cat_read on public.categories for select using (
  is_system or owner_user_id = auth.uid()
  or exists (select 1 from public.expenses e
             where e.category_id = categories.id and public.can_access(e.group_id, e.owner_user_id))
);

-- ---------------------------------------------------------------------------
-- 7. sync_register(self) -> {person_id, remapped}
-- DEFINER because it sets people.user_id; it only ever touches auth.uid()'s identity.
-- ---------------------------------------------------------------------------
create or replace function public.sync_register(self jsonb) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid   uuid := auth.uid();
  sid   uuid;
  canon uuid;
  ex    public.people;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  sid := nullif(self->>'id', '')::uuid;
  if sid is null then raise exception 'self.id is required' using errcode = '22023'; end if;

  select id into canon from public.people
   where user_id = uid and deleted_at is null order by created_at, id limit 1;
  if found then
    return jsonb_build_object('person_id', canon, 'remapped', canon <> sid);
  end if;

  select * into ex from public.people where id = sid for update;
  if found then
    -- Only an unclaimed row this account created may become its identity.
    if ex.owner_user_id <> uid or ex.user_id is not null or ex.deleted_at is not null then
      raise exception 'person % cannot be registered by this account', sid using errcode = '42501';
    end if;
    update public.people set user_id = uid where id = sid;  -- rev unchanged: client edits still win LWW
  else
    insert into public.people (id, display_name, phone, email, upi_vpa, user_id, created_by,
                               owner_user_id, created_at, updated_at, rev)
    values (sid,
            coalesce(nullif(trim(self->>'display_name'), ''), 'Me'),
            self->>'phone', self->>'email', self->>'upi_vpa', uid,
            nullif(self->>'created_by', '')::uuid,
            uid,
            coalesce(nullif(self->>'created_at', '')::timestamptz, now()),
            coalesce(nullif(self->>'updated_at', '')::timestamptz, now()),
            coalesce(nullif(self->>'rev', '')::int, 1));
  end if;
  return jsonb_build_object('person_id', sid, 'remapped', false);
exception when unique_violation then
  -- Another device registered concurrently: its person is canonical.
  select id into canon from public.people
   where user_id = uid and deleted_at is null order by created_at, id limit 1;
  if canon is null then raise; end if;
  return jsonb_build_object('person_id', canon, 'remapped', canon <> sid);
end $$;

-- ---------------------------------------------------------------------------
-- 8. Push
-- ---------------------------------------------------------------------------
-- Parse a JSON string holding JSON (as stored in SQLite text columns); anything else passes through.
create or replace function public.sync_json(v jsonb) returns jsonb
language plpgsql immutable as $$
begin
  if v is null or jsonb_typeof(v) <> 'string' then return v; end if;
  begin
    return (v #>> '{}')::jsonb;
  exception when others then
    return v;
  end;
end $$;

-- Person-reference columns per table (resolved through person_aliases on push).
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
    else array[]::text[]
  end
$$;

-- Apply one row with last-writer-wins. SECURITY INVOKER: RLS decides what the caller may write.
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
  if p_table not in ('people','groups','group_members','categories','recurring_rules',
                     'settlements','incomes','rules','activity_log') then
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

-- Apply one expense aggregate (expense + all payers + all splits) with last-writer-wins.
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
         coalesce(sum(q.amt), 0), coalesce(bool_or(q.amt <= 0), false)
    into payers, paid, bad
    from (select min(p->>'id') as id, public.resolve_person((p->>'person_id')::uuid) as pid,
                 sum((p->>'amount_minor')::bigint) as amt
            from jsonb_array_elements(coalesce(doc->'payers', '[]'::jsonb)) p group by 2) q;
  if bad then raise exception 'expense %: payer amounts must be positive', eid using errcode = '23514'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'person_id', q.pid, 'amount_minor', q.amt, 'input_value', q.iv)), '[]'::jsonb),
         coalesce(sum(q.amt), 0), coalesce(bool_or(q.amt < 0), false)
    into splits, owed, bad
    from (select min(s->>'id') as id, public.resolve_person((s->>'person_id')::uuid) as pid,
                 sum((s->>'amount_minor')::bigint) as amt,
                 case when bool_and(s->>'input_value' is not null) then sum((s->>'input_value')::numeric) end as iv
            from jsonb_array_elements(coalesce(doc->'splits', '[]'::jsonb)) s group by 2) q;
  if bad then raise exception 'expense %: split amounts must not be negative', eid using errcode = '23514'; end if;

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

-- M1 single-expense RPC, kept for compatibility (same semantics, older result shape).
create or replace function public.sync_upsert_expense(doc jsonb) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $$
declare r jsonb := public.sync_apply_expense(doc);
begin
  return jsonb_build_object('status', r->'status', 'server_seq', r->'server_seq');
end $$;

-- sync_push(changes) -> {results}. Each item runs in its own savepoint (BEGIN … EXCEPTION),
-- so one bad row is reported as 'rejected' and never fails the batch. The money-integrity
-- constraint triggers are flushed per expense so their failures land on that expense.
create or replace function public.sync_push(changes jsonb) returns jsonb
language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  t       text;
  r       jsonb;
  item    jsonb;
  results jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;

  foreach t in array array['people','groups','group_members','categories','recurring_rules',
                           'settlements','incomes','rules','activity_log']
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

-- ---------------------------------------------------------------------------
-- 9. Pull
-- ---------------------------------------------------------------------------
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
begin
  if auth.uid() is null then raise exception 'not authenticated' using errcode = '28000'; end if;

  select coalesce(jsonb_agg(jsonb_build_object('t', u.tbl, 's', u.server_seq, 'r', u.row) order by u.server_seq), '[]'::jsonb),
         count(*)
    into picked, n
    from (
      select * from (
        select 'people'::text as tbl, x.server_seq, to_jsonb(x) - 'server_txid' as row from public.people x
         where x.server_seq > c and x.server_txid < horizon
        union all
        select 'groups', x.server_seq, to_jsonb(x) - 'server_txid' from public.groups x
         where x.server_seq > c and x.server_txid < horizon
        union all
        select 'group_members', x.server_seq, to_jsonb(x) - 'server_txid' from public.group_members x
         where x.server_seq > c and x.server_txid < horizon
        union all
        select 'categories', x.server_seq, to_jsonb(x) - 'server_txid' from public.categories x
         where x.server_seq > c and x.server_txid < horizon
        union all
        select 'recurring_rules', x.server_seq, to_jsonb(x) - 'server_txid' from public.recurring_rules x
         where x.server_seq > c and x.server_txid < horizon
        union all
        select 'settlements', x.server_seq, to_jsonb(x) - 'server_txid' from public.settlements x
         where x.server_seq > c and x.server_txid < horizon
        union all
        select 'incomes', x.server_seq, to_jsonb(x) - 'server_txid' from public.incomes x
         where x.server_seq > c and x.server_txid < horizon
        union all
        select 'rules', x.server_seq, to_jsonb(x) - 'server_txid' from public.rules x
         where x.server_seq > c and x.server_txid < horizon
        union all
        select 'activity_log', x.server_seq, to_jsonb(x) - 'server_txid' from public.activity_log x
         where x.server_seq > c and x.server_txid < horizon
        union all
        select 'expenses', x.server_seq, to_jsonb(x) - 'server_txid' from public.expenses x
         where x.server_seq > c and x.server_txid < horizon
        union all
        select 'person_aliases', x.server_seq, jsonb_build_object('old_id', x.old_id, 'new_id', x.new_id) from public.person_aliases x
         where x.server_seq > c and x.server_txid < horizon
      ) all_rows
      order by server_seq
      limit lim + 1
    ) u;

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

-- ---------------------------------------------------------------------------
-- 10. Invites
-- ---------------------------------------------------------------------------
create or replace function public.create_invite(group_id uuid, person_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid   uuid := auth.uid();
  tok   text;
  exp   timestamptz;
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  if not public.is_group_member(create_invite.group_id) then
    raise exception 'not a member of this group' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.group_members gm join public.people p on p.id = gm.person_id
     where gm.group_id = create_invite.group_id and gm.person_id = create_invite.person_id
       and gm.deleted_at is null and p.deleted_at is null and p.user_id is null
  ) then
    raise exception 'invite_not_allowed: person is not an unclaimed member of this group' using errcode = '22023';
  end if;
  -- 32 bytes from two CSPRNG uuids (244 random bits), base64url, no padding. No pgcrypto needed.
  tok := translate(rtrim(encode(decode(replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), 'hex'),
                                'base64'), '='), '+/', '-_');
  insert into public.invites (token_hash, group_id, person_id, created_by_user)
  values (sha256(convert_to(tok, 'UTF8')), create_invite.group_id, create_invite.person_id, uid)
  returning expires_at into exp;
  return jsonb_build_object('token', tok, 'expires_at', exp);
end $$;

create or replace function public.claim_invite(token text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid    uuid := auth.uid();
  inv    public.invites;
  ph     public.people;
  v_old uuid;
  eids   uuid[];
begin
  if uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  select * into inv from public.invites where token_hash = sha256(convert_to(coalesce(claim_invite.token, ''), 'UTF8')) for update;
  if not found then raise exception 'invite_invalid' using errcode = '22023'; end if;

  if inv.used_at is not null then
    if inv.used_by = uid then  -- idempotent retry by the same account
      return jsonb_build_object('group_id', inv.group_id, 'person_id', inv.person_id, 'merged_from', null);
    end if;
    raise exception 'invite_used' using errcode = '22023';
  end if;
  if inv.expires_at < now() then raise exception 'invite_expired' using errcode = '22023'; end if;

  select * into ph from public.people where id = inv.person_id for update;
  if not found or ph.deleted_at is not null
     or not exists (select 1 from public.group_members gm
                     where gm.group_id = inv.group_id and gm.person_id = inv.person_id and gm.deleted_at is null) then
    raise exception 'invite_invalid' using errcode = '22023';
  end if;
  if ph.user_id is not null and ph.user_id <> uid then raise exception 'invite_taken' using errcode = '22023'; end if;

  update public.invites set used_at = now(), used_by = uid where id = inv.id;
  if ph.user_id = uid then
    return jsonb_build_object('group_id', inv.group_id, 'person_id', ph.id, 'merged_from', null);
  end if;

  select id into v_old from public.people
   where user_id = uid and deleted_at is null and id <> ph.id order by created_at, id limit 1;

  if v_old is not null then
    -- Alias first, so every repointed row below gets a later server_seq than the alias:
    -- a client applying aliases before rows never re-introduces v_old.
    insert into public.person_aliases (old_id, new_id) values (v_old, ph.id)
      on conflict (old_id) do update set new_id = excluded.new_id;

    -- Memberships: where both identities are in a group the placeholder's row survives
    -- (revived if it had been removed); everywhere else v_old's row is repointed.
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

    -- Expense children: fold duplicates, then repoint.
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
  else
    update public.people set user_id = uid, rev = rev + 1, updated_at = now() where id = ph.id;
  end if;

  return jsonb_build_object('group_id', inv.group_id, 'person_id', ph.id, 'merged_from', v_old);
end $$;

-- ---------------------------------------------------------------------------
-- 11. Privileges
-- ---------------------------------------------------------------------------
revoke all on function public.sync_register(jsonb)            from public;
revoke all on function public.sync_push(jsonb)                from public;
revoke all on function public.sync_pull(bigint, int)          from public;
revoke all on function public.create_invite(uuid, uuid)       from public;
revoke all on function public.claim_invite(text)              from public;
revoke all on function public.sync_apply_row(text, jsonb)     from public;
revoke all on function public.sync_apply_expense(jsonb)       from public;
revoke all on function public.sync_upsert_expense(jsonb)      from public;
revoke all on function public.resolve_person(uuid)            from public;
revoke all on table public.invites from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.sync_register(jsonb), public.sync_push(jsonb), public.sync_pull(bigint, int),
      public.create_invite(uuid, uuid), public.claim_invite(text), public.sync_apply_row(text, jsonb),
      public.sync_apply_expense(jsonb), public.sync_upsert_expense(jsonb), public.resolve_person(uuid) from anon;
    revoke all on table public.invites, public.person_aliases from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function public.sync_register(jsonb), public.sync_push(jsonb), public.sync_pull(bigint, int),
      public.create_invite(uuid, uuid), public.claim_invite(text), public.sync_apply_row(text, jsonb),
      public.sync_apply_expense(jsonb), public.sync_upsert_expense(jsonb), public.resolve_person(uuid) to authenticated;
    grant select on table public.person_aliases to authenticated;
    revoke all on table public.invites from authenticated;
  end if;
end $$;
