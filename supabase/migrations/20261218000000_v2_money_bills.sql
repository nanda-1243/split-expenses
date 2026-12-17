-- v2: incomes, auto-tracking rules, trip dates, category kinds, recurring mode.
-- (Drafts are device-local by design: raw SMS text never leaves the phone.)

alter table public.groups add column start_on date, add column end_on date,
  add constraint groups_dates_chk check (end_on is null or start_on is null or end_on >= start_on);

alter table public.categories add column kind text not null default 'expense' check (kind in ('expense','income'));

alter table public.recurring_rules
  add column kind text not null default 'expense' check (kind in ('expense','income')),
  add column mode text not null default 'auto' check (mode in ('auto','remind')),
  add column last_run_on date;

alter table public.activity_log drop constraint activity_log_entity_type_check;
alter table public.activity_log add constraint activity_log_entity_type_check
  check (entity_type in ('expense','settlement','group','person','category','income','recurring','rule'));

create table public.incomes (
  id                uuid primary key,
  description       text not null check (length(trim(description)) > 0),
  source            text,
  notes             text,
  category_id       text not null references public.categories(id),
  amount_minor      bigint not null check (amount_minor > 0),
  currency          char(3) not null,
  fx_rate_to_base   numeric(20,10) not null default 1 check (fx_rate_to_base > 0),
  received_on       date not null,
  recurring_rule_id uuid references public.recurring_rules(id),
  created_by        uuid references public.people(id),
  owner_user_id     uuid not null default auth.uid() references auth.users(id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  rev               integer not null default 1,
  server_seq        bigint not null default nextval('public.sync_seq')
);
create index incomes_owner_date_idx on public.incomes(owner_user_id, received_on) where deleted_at is null;

create table public.rules (
  id            uuid primary key,
  pattern       text not null check (length(trim(pattern)) > 0),
  category_id   text references public.categories(id),
  group_id      uuid references public.groups(id),
  enabled       boolean not null default true,
  sort_order    integer not null default 0,
  owner_user_id uuid not null default auth.uid() references auth.users(id),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  rev           integer not null default 1,
  server_seq    bigint not null default nextval('public.sync_seq')
);

create trigger incomes_seq before insert or update on public.incomes for each row execute function public.tg_bump_seq();
create trigger rules_seq   before insert or update on public.rules   for each row execute function public.tg_bump_seq();

-- Income and rules are strictly personal.
alter table public.incomes enable row level security;
alter table public.rules   enable row level security;
create policy incomes_own on public.incomes for all using (owner_user_id = auth.uid()) with check (owner_user_id = auth.uid());
create policy rules_own   on public.rules   for all using (owner_user_id = auth.uid()) with check (owner_user_id = auth.uid());
