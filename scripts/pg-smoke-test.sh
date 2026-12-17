#!/usr/bin/env bash
# Runs the Supabase migrations against a throwaway local Postgres with minimal
# stubs for Supabase's auth schema, then exercises RLS, integrity and sync.
# Usage: scripts/pg-smoke-test.sh   (needs psql + a local server; uses DB hisaab_smoke)
set -euo pipefail
DB=hisaab_smoke
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
dropdb --if-exists "$DB" && createdb "$DB"

$PSQL -d "$DB" <<'SQL'
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
SQL

for f in supabase/migrations/*.sql; do $PSQL -d "$DB" -f "$f"; done

$PSQL -d "$DB" <<'SQL'
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b2');
insert into public.categories (id, name, icon, color, is_system) values ('cat_food','Food','🍽️','#F97316', true);

-- ===== user A =====
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into people (id, display_name, user_id) values
  ('11111111-0000-7000-8000-000000000001', 'Me', auth.uid()),
  ('11111111-0000-7000-8000-000000000002', 'Asha', null);
insert into groups (id, name, type) values ('22222222-0000-7000-8000-000000000001', 'Goa', 'trip');
insert into group_members (id, group_id, person_id) values
  ('33333333-0000-7000-8000-000000000001', '22222222-0000-7000-8000-000000000001', '11111111-0000-7000-8000-000000000001'),
  ('33333333-0000-7000-8000-000000000002', '22222222-0000-7000-8000-000000000001', '11111111-0000-7000-8000-000000000002');

select public.sync_upsert_expense('{
  "expense": {"id":"44444444-0000-7000-8000-000000000001","group_id":"22222222-0000-7000-8000-000000000001",
    "description":"Dinner","category_id":"cat_food","amount_minor":100000,"currency":"INR","spent_on":"2026-12-02",
    "split_type":"equal","rev":1,"updated_at":"2026-12-02T10:00:00Z"},
  "payers":[{"id":"55555555-0000-7000-8000-000000000001","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":100000}],
  "splits":[{"id":"66666666-0000-7000-8000-000000000001","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":50000},
            {"id":"66666666-0000-7000-8000-000000000002","person_id":"11111111-0000-7000-8000-000000000002","amount_minor":50000}]
}'::jsonb) ->> 'status' as first_push;

-- stale edit (older rev) is rejected but audited
select public.sync_upsert_expense('{
  "expense": {"id":"44444444-0000-7000-8000-000000000001","group_id":"22222222-0000-7000-8000-000000000001",
    "description":"Dinner (old)","category_id":"cat_food","amount_minor":100000,"currency":"INR","spent_on":"2026-12-02",
    "split_type":"equal","rev":1,"updated_at":"2026-12-01T10:00:00Z"},
  "payers":[], "splits":[]}'::jsonb) ->> 'status' as stale_push;

do $$ begin
  if (select count(*) from activity_log where summary like 'Concurrent edit%') <> 1 then raise exception 'stale edit not audited'; end if;
end $$;

-- integrity: splits not matching amount must fail at commit
do $$ begin
  begin
    perform public.sync_upsert_expense('{
      "expense": {"id":"44444444-0000-7000-8000-000000000009","group_id":"22222222-0000-7000-8000-000000000001",
        "description":"Bad","category_id":"cat_food","amount_minor":1000,"currency":"INR","spent_on":"2026-12-02","split_type":"equal","rev":1},
      "payers":[{"id":"55555555-0000-7000-8000-000000000009","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":1000}],
      "splits":[{"id":"66666666-0000-7000-8000-000000000009","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":999}]}'::jsonb);
    set constraints all immediate;
    raise exception 'integrity check did not fire';
  exception when check_violation then raise notice 'integrity check OK: %', sqlerrm;
  end;
end $$;

select * from an_period_summary('2026-12-01', '2026-12-31');
select category_id, total from an_category_breakdown('2026-12-01', '2026-12-31');
select month, my_share from an_monthly_trend('2026-11-01', '2026-12-31');
select count(*) as pulled from expenses_since(0);

-- ===== user B: sees nothing of A's group =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
do $$ begin
  if (select count(*) from groups) <> 0 or (select count(*) from expenses) <> 0 or (select count(*) from expenses_since(0)) <> 0 then
    raise exception 'RLS leak';
  end if;
  begin
    insert into expenses (id, group_id, description, category_id, amount_minor, currency, spent_on, split_type)
    values (gen_random_uuid(), '22222222-0000-7000-8000-000000000001', 'x', 'cat_food', 1, 'INR', '2026-12-01', 'equal');
    raise exception 'RLS allowed insert into foreign group';
  exception when insufficient_privilege then raise notice 'RLS insert block OK';
  end;
end $$;
select 'ALL SMOKE CHECKS PASSED' as result;
SQL

# v2 checks: income is private to its owner
$PSQL -d "$DB" <<'SQL'
insert into public.categories (id, name, icon, color, is_system, kind) values ('inc_salary','Salary','💼','#16A34A', true, 'income');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
insert into incomes (id, description, category_id, amount_minor, currency, received_on)
values ('77777777-0000-7000-8000-000000000001', 'Salary', 'inc_salary', 9000000, 'INR', '2026-12-01');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
do $$ begin
  if (select count(*) from incomes) <> 0 then raise exception 'income RLS leak'; end if;
end $$;
select 'V2 CHECKS PASSED' as result;
SQL
