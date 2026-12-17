-- Hisaab: server schema (Supabase / Postgres 15+)
-- Mirrors src/db/schema.ts. Clients create rows offline with UUIDv7 ids;
-- the server enforces membership (RLS), money integrity (deferred triggers)
-- and assigns server_seq for incremental pull sync.

-- ---------------------------------------------------------------------------
-- Sync plumbing
-- ---------------------------------------------------------------------------
create sequence if not exists public.sync_seq;

-- Every synced table: assign a fresh server_seq on insert/update so clients
-- can pull "everything after cursor N".
create or replace function public.tg_bump_seq() returns trigger
language plpgsql as $$
begin
  new.server_seq := nextval('public.sync_seq');
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.profiles (
  id               uuid primary key references auth.users(id) on delete cascade,
  display_name     text not null,
  email            text,
  phone            text,
  upi_vpa          text check (upi_vpa is null or upi_vpa ~ '^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.-]{1,63}$'),
  default_currency char(3) not null default 'INR',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- A person is anyone who can be in a split. Placeholder people (no account)
-- are created by a group member; user_id is set when someone claims them.
create table public.people (
  id            uuid primary key,
  display_name  text not null check (length(trim(display_name)) > 0),
  phone         text,
  email         text,
  upi_vpa       text,
  user_id       uuid references auth.users(id) on delete set null,
  created_by    uuid,                                   -- person id of creator
  owner_user_id uuid not null default auth.uid() references auth.users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  rev           integer not null default 1,
  server_seq    bigint not null default nextval('public.sync_seq')
);
create index people_user_idx on public.people(user_id);

create table public.groups (
  id               uuid primary key,
  name             text not null check (length(trim(name)) > 0),
  type             text not null default 'other' check (type in ('trip','home','couple','event','other','direct')),
  emoji            text,
  default_currency char(3) not null default 'INR',
  simplify_debts   boolean not null default true,
  archived_at      timestamptz,
  created_by       uuid references public.people(id),
  owner_user_id    uuid not null default auth.uid() references auth.users(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  deleted_at       timestamptz,
  rev              integer not null default 1,
  server_seq       bigint not null default nextval('public.sync_seq')
);

create table public.group_members (
  id         uuid primary key,
  group_id   uuid not null references public.groups(id),
  person_id  uuid not null references public.people(id),
  role       text not null default 'member' check (role in ('admin','member')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,                                -- left the group
  rev        integer not null default 1,
  server_seq bigint not null default nextval('public.sync_seq'),
  unique (group_id, person_id)
);
create index group_members_person_idx on public.group_members(person_id);

create table public.categories (
  id            text primary key,                        -- 'cat_food' (system) or uuid text
  name          text not null,
  icon          text not null,
  color         text not null,
  parent_id     text references public.categories(id),
  sort_order    integer not null default 0,
  is_system     boolean not null default false,
  owner_user_id uuid references auth.users(id),          -- null for system categories
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  rev           integer not null default 1,
  server_seq    bigint not null default nextval('public.sync_seq')
);

create table public.recurring_rules (
  id            uuid primary key,
  template      jsonb not null,
  freq          text not null check (freq in ('daily','weekly','monthly','yearly')),
  "interval"    integer not null default 1 check ("interval" > 0),
  by_month_day  smallint check (by_month_day between 1 and 31),
  starts_on     date not null,
  ends_on       date,
  next_run_on   date not null,
  paused_at     timestamptz,
  created_by    uuid references public.people(id),
  owner_user_id uuid not null default auth.uid() references auth.users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  rev           integer not null default 1,
  server_seq    bigint not null default nextval('public.sync_seq')
);

create table public.expenses (
  id                uuid primary key,
  group_id          uuid references public.groups(id),   -- null = personal
  description       text not null check (length(trim(description)) > 0),
  merchant          text,
  notes             text,
  category_id       text not null references public.categories(id),
  amount_minor      bigint not null check (amount_minor > 0),
  currency          char(3) not null,
  fx_rate_to_base   numeric(20,10) not null default 1 check (fx_rate_to_base > 0),
  base_currency     char(3) not null default 'INR',
  spent_on          date not null,
  split_type        text not null check (split_type in ('equal','exact','percent','shares','adjustment')),
  recurring_rule_id uuid references public.recurring_rules(id),
  receipt_path      text,                                 -- storage: receipts/<group>/<id>.jpg
  created_by        uuid references public.people(id),
  owner_user_id     uuid not null default auth.uid() references auth.users(id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  rev               integer not null default 1,
  server_seq        bigint not null default nextval('public.sync_seq')
);
create index expenses_group_date_idx on public.expenses(group_id, spent_on) where deleted_at is null;
create index expenses_owner_date_idx on public.expenses(owner_user_id, spent_on) where deleted_at is null;
create index expenses_seq_idx on public.expenses(server_seq);

-- Children are replaced wholesale on each expense revision (aggregate sync).
create table public.expense_payers (
  id           uuid primary key,
  expense_id   uuid not null references public.expenses(id) on delete cascade,
  person_id    uuid not null references public.people(id),
  amount_minor bigint not null check (amount_minor > 0),
  unique (expense_id, person_id)
);
create index expense_payers_person_idx on public.expense_payers(person_id);

create table public.expense_splits (
  id           uuid primary key,
  expense_id   uuid not null references public.expenses(id) on delete cascade,
  person_id    uuid not null references public.people(id),
  amount_minor bigint not null check (amount_minor >= 0),
  input_value  numeric,
  unique (expense_id, person_id)
);
create index expense_splits_person_idx on public.expense_splits(person_id);

create table public.settlements (
  id              uuid primary key,
  group_id        uuid references public.groups(id),
  from_person_id  uuid not null references public.people(id),
  to_person_id    uuid not null references public.people(id),
  amount_minor    bigint not null check (amount_minor > 0),
  currency        char(3) not null,
  fx_rate_to_base numeric(20,10) not null default 1,
  settled_on      date not null,
  method          text not null default 'cash' check (method in ('cash','upi','bank','other')),
  external_ref    text,
  note            text,
  created_by      uuid references public.people(id),
  owner_user_id   uuid not null default auth.uid() references auth.users(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  rev             integer not null default 1,
  server_seq      bigint not null default nextval('public.sync_seq'),
  check (from_person_id <> to_person_id)
);
create index settlements_group_idx on public.settlements(group_id) where deleted_at is null;

-- Append-only audit log (no UPDATE/DELETE policies => immutable for clients).
create table public.activity_log (
  id              uuid primary key,
  entity_type     text not null check (entity_type in ('expense','settlement','group','person','category')),
  entity_id       text not null,
  group_id        uuid references public.groups(id),
  action          text not null check (action in ('create','update','delete','restore')),
  actor_person_id uuid references public.people(id),
  summary         text not null,
  before_json     jsonb,
  after_json      jsonb,
  owner_user_id   uuid not null default auth.uid() references auth.users(id),
  created_at      timestamptz not null default now(),
  server_seq      bigint not null default nextval('public.sync_seq')
);
create index activity_group_idx on public.activity_log(group_id, created_at desc);

create table public.fx_rates (
  base  char(3) not null,
  quote char(3) not null,
  as_of date not null,
  rate  numeric(20,10) not null check (rate > 0),
  primary key (base, quote, as_of)
);

-- server_seq triggers
do $$
declare t text;
begin
  foreach t in array array['people','groups','group_members','categories','recurring_rules','expenses','settlements','activity_log']
  loop
    execute format('create trigger %I before insert or update on public.%I for each row execute function public.tg_bump_seq()', t || '_seq', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Money integrity: sum(payers) = sum(splits) = amount for every live expense.
-- DEFERRABLE so a transaction can replace children before the check runs.
-- ---------------------------------------------------------------------------
create or replace function public.tg_check_expense_sums() returns trigger
language plpgsql as $$
declare
  eid uuid;
  e   record;
  paid bigint;
  owed bigint;
begin
  if tg_table_name = 'expenses' then
    eid := new.id;
  elsif tg_op = 'DELETE' then
    eid := old.expense_id;
  else
    eid := new.expense_id;
  end if;
  select amount_minor, deleted_at into e from public.expenses where id = eid;
  if not found or e.deleted_at is not null then return null; end if;
  select coalesce(sum(amount_minor),0) into paid from public.expense_payers where expense_id = eid;
  select coalesce(sum(amount_minor),0) into owed from public.expense_splits where expense_id = eid;
  if paid <> e.amount_minor or owed <> e.amount_minor then
    raise exception 'expense %: payers (%) and splits (%) must both equal amount (%)', eid, paid, owed, e.amount_minor
      using errcode = 'check_violation';
  end if;
  return null;
end $$;

create constraint trigger expenses_sum_check after insert or update on public.expenses
  deferrable initially deferred for each row execute function public.tg_check_expense_sums();
create constraint trigger payers_sum_check after insert or update or delete on public.expense_payers
  deferrable initially deferred for each row execute function public.tg_check_expense_sums();
create constraint trigger splits_sum_check after insert or update or delete on public.expense_splits
  deferrable initially deferred for each row execute function public.tg_check_expense_sums();

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
-- All person rows the caller has claimed (a user may have been added as a
-- placeholder in several groups before signing up).
create or replace function public.my_person_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from public.people where user_id = auth.uid()
$$;

create or replace function public.is_group_member(gid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.group_members gm
    where gm.group_id = gid and gm.deleted_at is null
      and gm.person_id in (select public.my_person_ids())
  ) or exists (select 1 from public.groups g where g.id = gid and g.owner_user_id = auth.uid())
$$;

-- Personal rows (group_id null) are visible to their owner; group rows to members.
create or replace function public.can_access(gid uuid, owner uuid) returns boolean
language sql stable as $$
  select case when gid is null then owner = auth.uid() else public.is_group_member(gid) end
$$;

alter table public.profiles        enable row level security;
alter table public.people          enable row level security;
alter table public.groups          enable row level security;
alter table public.group_members   enable row level security;
alter table public.categories      enable row level security;
alter table public.recurring_rules enable row level security;
alter table public.expenses        enable row level security;
alter table public.expense_payers  enable row level security;
alter table public.expense_splits  enable row level security;
alter table public.settlements     enable row level security;
alter table public.activity_log    enable row level security;
alter table public.fx_rates        enable row level security;

create policy profiles_self on public.profiles for all using (id = auth.uid()) with check (id = auth.uid());

create policy people_read on public.people for select using (
  user_id = auth.uid() or owner_user_id = auth.uid()
  or exists (select 1 from public.group_members gm where gm.person_id = people.id and public.is_group_member(gm.group_id))
);
create policy people_insert on public.people for insert with check (owner_user_id = auth.uid());
create policy people_update on public.people for update using (
  user_id = auth.uid() or (user_id is null and (owner_user_id = auth.uid()
    or exists (select 1 from public.group_members gm where gm.person_id = people.id and public.is_group_member(gm.group_id)))));

create policy groups_read   on public.groups for select using (public.is_group_member(id));
create policy groups_insert on public.groups for insert with check (owner_user_id = auth.uid());
create policy groups_update on public.groups for update using (public.is_group_member(id));

create policy gm_read  on public.group_members for select using (public.is_group_member(group_id));
create policy gm_write on public.group_members for insert with check (public.is_group_member(group_id));
create policy gm_upd   on public.group_members for update using (public.is_group_member(group_id));

create policy cat_read  on public.categories for select using (is_system or owner_user_id = auth.uid());
create policy cat_write on public.categories for insert with check (not is_system and owner_user_id = auth.uid());
create policy cat_upd   on public.categories for update using (not is_system and owner_user_id = auth.uid());

create policy rr_all on public.recurring_rules for all using (owner_user_id = auth.uid()) with check (owner_user_id = auth.uid());

create policy exp_read   on public.expenses for select using (public.can_access(group_id, owner_user_id));
create policy exp_insert on public.expenses for insert with check (public.can_access(group_id, owner_user_id));
create policy exp_update on public.expenses for update using (public.can_access(group_id, owner_user_id));

create policy payers_all on public.expense_payers for all using (
  exists (select 1 from public.expenses e where e.id = expense_id and public.can_access(e.group_id, e.owner_user_id)));
create policy splits_all on public.expense_splits for all using (
  exists (select 1 from public.expenses e where e.id = expense_id and public.can_access(e.group_id, e.owner_user_id)));

create policy st_read   on public.settlements for select using (public.can_access(group_id, owner_user_id));
create policy st_insert on public.settlements for insert with check (public.can_access(group_id, owner_user_id));
create policy st_update on public.settlements for update using (public.can_access(group_id, owner_user_id));

create policy act_read   on public.activity_log for select using (public.can_access(group_id, owner_user_id));
create policy act_insert on public.activity_log for insert with check (public.can_access(group_id, owner_user_id));

create policy fx_read on public.fx_rates for select using (true);

-- ---------------------------------------------------------------------------
-- Sync RPC: upsert one expense aggregate with last-writer-wins.
-- doc = { expense: {...}, payers: [...], splits: [...] }
-- Returns { status: 'applied' | 'stale', server_seq }.
-- The losing version is kept in activity_log, so concurrent edits are never lost.
-- ---------------------------------------------------------------------------
create or replace function public.sync_upsert_expense(doc jsonb) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  ex       jsonb := doc->'expense';
  eid      uuid := (ex->>'id')::uuid;
  cur      public.expenses;
  incoming public.expenses;
begin
  incoming := jsonb_populate_record(null::public.expenses, ex);
  select * into cur from public.expenses where id = eid for update;

  if found and (cur.rev, cur.updated_at) >= (incoming.rev, incoming.updated_at) then
    -- Server copy wins; record the rejected client version for the audit trail.
    insert into public.activity_log (id, entity_type, entity_id, group_id, action, summary, before_json, after_json)
    values (gen_random_uuid(), 'expense', eid::text, cur.group_id, 'update',
            'Concurrent edit discarded (server version newer)', to_jsonb(cur), doc);
    return jsonb_build_object('status', 'stale', 'server_seq', cur.server_seq);
  end if;

  insert into public.expenses as e (id, group_id, description, merchant, notes, category_id, amount_minor, currency,
    fx_rate_to_base, base_currency, spent_on, split_type, recurring_rule_id, receipt_path, created_by,
    created_at, updated_at, deleted_at, rev)
  values (incoming.id, incoming.group_id, incoming.description, incoming.merchant, incoming.notes, incoming.category_id,
    incoming.amount_minor, incoming.currency, coalesce(incoming.fx_rate_to_base, 1), coalesce(incoming.base_currency, 'INR'),
    incoming.spent_on, incoming.split_type, incoming.recurring_rule_id, incoming.receipt_path, incoming.created_by,
    coalesce(incoming.created_at, now()), coalesce(incoming.updated_at, now()), incoming.deleted_at, coalesce(incoming.rev, 1))
  on conflict (id) do update set
    group_id = excluded.group_id, description = excluded.description, merchant = excluded.merchant,
    notes = excluded.notes, category_id = excluded.category_id, amount_minor = excluded.amount_minor,
    currency = excluded.currency, fx_rate_to_base = excluded.fx_rate_to_base, base_currency = excluded.base_currency,
    spent_on = excluded.spent_on, split_type = excluded.split_type, recurring_rule_id = excluded.recurring_rule_id,
    receipt_path = excluded.receipt_path, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at,
    rev = excluded.rev;

  delete from public.expense_payers where expense_id = eid;
  delete from public.expense_splits where expense_id = eid;
  insert into public.expense_payers (id, expense_id, person_id, amount_minor)
    select (p->>'id')::uuid, eid, (p->>'person_id')::uuid, (p->>'amount_minor')::bigint
    from jsonb_array_elements(doc->'payers') p;
  insert into public.expense_splits (id, expense_id, person_id, amount_minor, input_value)
    select (s->>'id')::uuid, eid, (s->>'person_id')::uuid, (s->>'amount_minor')::bigint, (s->>'input_value')::numeric
    from jsonb_array_elements(doc->'splits') s;

  return jsonb_build_object('status', 'applied', 'server_seq', (select server_seq from public.expenses where id = eid));
end $$;

-- Pull: expense aggregates changed after the client's cursor (RLS applies).
create or replace function public.expenses_since(cursor bigint, max_rows int default 500)
returns table (server_seq bigint, doc jsonb)
language sql stable security invoker set search_path = public as $$
  select e.server_seq,
         jsonb_build_object(
           'expense', to_jsonb(e) - 'owner_user_id',
           'payers', coalesce((select jsonb_agg(to_jsonb(p)) from public.expense_payers p where p.expense_id = e.id), '[]'::jsonb),
           'splits', coalesce((select jsonb_agg(to_jsonb(s)) from public.expense_splits s where s.expense_id = e.id), '[]'::jsonb))
  from public.expenses e
  where e.server_seq > cursor
  order by e.server_seq
  limit max_rows
$$;
