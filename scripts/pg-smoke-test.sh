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
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
-- Minimal stand-in for Supabase Storage, so the receipts policies are created and exercised.
create schema storage;
create table storage.buckets (id text primary key, name text not null, public boolean not null default false);
create table storage.objects (id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id),
                              name text not null, owner uuid default auth.uid(), unique (bucket_id, name));
create function storage.foldername(name text) returns text[] language sql immutable as
  $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated;
grant select, insert, update, delete on storage.objects to authenticated;
SQL

for f in supabase/migrations/*.sql; do $PSQL -d "$DB" -f "$f"; done

$PSQL -d "$DB" <<'SQL'
-- No grants here: the migrations must bring every privilege the app needs (20261229000000_privileges.sql).
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1'), ('00000000-0000-0000-0000-0000000000b2'),
                              ('00000000-0000-0000-0000-0000000000c3');
insert into public.categories (id, name, icon, color, is_system) values ('cat_food','Food','🍽️','#F97316', true)
  on conflict (id) do nothing;

-- ===== user A =====
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select public.sync_register('{"id":"11111111-0000-7000-8000-000000000001","display_name":"Me"}') ->> 'person_id' as registered;
insert into people (id, display_name, user_id) values ('11111111-0000-7000-8000-000000000002', 'Asha', null);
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
insert into public.categories (id, name, icon, color, is_system, kind) values ('inc_salary','Salary','💼','#16A34A', true, 'income')
  on conflict (id) do nothing;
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

# ---------------------------------------------------------------------------
# M2: register, push/pull, RLS isolation, invites + merge, LWW, alias resolution, guards, storage
# ---------------------------------------------------------------------------
A=00000000-0000-0000-0000-0000000000a1
$PSQL -d "$DB" <<'SQL'
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as
  $$ begin if ok is not true then raise exception 'CHECK FAILED: %', what; end if; end $$;
create function pg_temp.eq(actual text, expected text, what text) returns void language plpgsql as
  $$ begin if actual is distinct from expected then raise exception 'CHECK FAILED: %: got % expected %', what, actual, expected; end if; end $$;
create function pg_temp.statuses(r jsonb) returns text language sql as
  $$ select string_agg(x->>'table' || ':' || (x->>'status'), ',' order by ord) from jsonb_array_elements(r->'results') with ordinality t(x, ord) $$;
create function pg_temp.pulled_ids(p jsonb) returns text[] language sql as
  $$ select coalesce(array_agg(coalesce(c->'row'->>'id', c->'doc'->'expense'->>'id')), '{}') from jsonb_array_elements(p->'changes') c $$;
set role authenticated;

-- ===== B: own identity, own group, a personal expense =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.check(public.sync_register('{"id":"bbbbbbbb-0000-7000-8000-000000000001","display_name":"Bee"}')
  = '{"person_id":"bbbbbbbb-0000-7000-8000-000000000001","remapped":false}'::jsonb, 'B register');
select pg_temp.eq(pg_temp.statuses(public.sync_push('{
  "rows": {
    "groups": [{"id":"22222222-0000-7000-8000-0000000000b1","name":"Bee flat","type":"home","simplify_debts":1,
                "created_by":"bbbbbbbb-0000-7000-8000-000000000001","rev":1,"updated_at":"2026-12-01T00:00:00Z"}],
    "group_members": [{"id":"33333333-0000-7000-8000-0000000000b1","group_id":"22222222-0000-7000-8000-0000000000b1",
                "person_id":"bbbbbbbb-0000-7000-8000-000000000001","role":"admin","rev":1,"updated_at":"2026-12-01T00:00:00Z"}]},
  "expenses": [{"expense":{"id":"44444444-0000-7000-8000-0000000000b1","group_id":null,"description":"Books","category_id":"cat_shopping",
                "amount_minor":50000,"currency":"INR","spent_on":"2026-12-01","split_type":"equal","rev":1,"updated_at":"2026-12-01T00:00:00Z",
                "receipt_uri":"file:///local/should-be-ignored.jpg"},
                "payers":[{"id":"55555555-0000-7000-8000-0000000000b1","person_id":"bbbbbbbb-0000-7000-8000-000000000001","amount_minor":50000}],
                "splits":[{"id":"66666666-0000-7000-8000-0000000000b1","person_id":"bbbbbbbb-0000-7000-8000-000000000001","amount_minor":50000,"input_value":null}]}]
}')), 'groups:applied,group_members:applied,expenses:applied', 'B push');

-- ===== A: canonical identity, a second device remaps =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.check(public.sync_register('{"id":"11111111-0000-7000-8000-000000000001","display_name":"Me"}')->>'remapped' = 'false', 'A register same id');
select pg_temp.check(public.sync_register('{"id":"11111111-0000-7000-8000-0000000000ff","display_name":"Me on phone 2"}')
  = '{"person_id":"11111111-0000-7000-8000-000000000001","remapped":true}'::jsonb, 'A second device remaps');

-- A pushes a group with placeholder Asha2 (+ a forged user_id that must be ignored), an expense,
-- one row RLS must reject (settlement in B's group), one FK failure, one integrity failure, and a system category edit.
select pg_temp.eq(pg_temp.statuses(public.sync_push('{
  "rows": {
    "people": [{"id":"11111111-0000-7000-8000-000000000003","display_name":"Asha2","user_id":"00000000-0000-0000-0000-0000000000b2","rev":1,"updated_at":"2026-12-02T00:00:00Z"},
               {"id":"11111111-0000-7000-8000-000000000004","display_name":"Ravi2","rev":1,"updated_at":"2026-12-02T00:00:00Z"}],
    "groups": [{"id":"22222222-0000-7000-8000-000000000002","name":"Kerala","type":"trip","simplify_debts":true,"start_on":"2026-12-01","end_on":"2026-12-05","rev":1,"updated_at":"2026-12-02T00:00:00Z"}],
    "group_members": [
      {"id":"33333333-0000-7000-8000-000000000003","group_id":"22222222-0000-7000-8000-000000000002","person_id":"11111111-0000-7000-8000-000000000001","rev":1,"updated_at":"2026-12-02T00:00:00Z"},
      {"id":"33333333-0000-7000-8000-000000000004","group_id":"22222222-0000-7000-8000-000000000002","person_id":"11111111-0000-7000-8000-000000000003","rev":1,"updated_at":"2026-12-02T00:00:00Z"},
      {"id":"33333333-0000-7000-8000-000000000005","group_id":"22222222-0000-7000-8000-000000000002","person_id":"11111111-0000-7000-8000-000000000004","rev":1,"updated_at":"2026-12-02T00:00:00Z"}],
    "categories": [{"id":"cat_food","name":"Hacked","icon":"x","color":"#000000","is_system":true,"rev":99,"updated_at":"2030-01-01T00:00:00Z"}],
    "recurring_rules": [{"id":"88888888-0000-7000-8000-000000000001","kind":"expense","mode":"remind","template_json":"{\"kind\":\"expense\",\"draft\":{\"description\":\"Rent\"}}",
                         "freq":"monthly","interval":1,"starts_on":"2026-12-01","next_run_on":"2027-01-01","rev":1,"updated_at":"2026-12-02T00:00:00Z"}],
    "settlements": [{"id":"99999999-0000-7000-8000-000000000001","group_id":"22222222-0000-7000-8000-0000000000b1","from_person_id":"11111111-0000-7000-8000-000000000001",
                     "to_person_id":"bbbbbbbb-0000-7000-8000-000000000001","amount_minor":100,"currency":"INR","settled_on":"2026-12-02","rev":1,"updated_at":"2026-12-02T00:00:00Z"}],
    "incomes": [{"id":"77777777-0000-7000-8000-000000000002","description":"Bad","category_id":"inc_nope","amount_minor":1,"currency":"INR","received_on":"2026-12-02","rev":1,"updated_at":"2026-12-02T00:00:00Z"}],
    "activity_log": [{"id":"aaaaaaaa-0000-7000-8000-000000000001","entity_type":"group","entity_id":"22222222-0000-7000-8000-000000000002","group_id":"22222222-0000-7000-8000-000000000002",
                      "action":"create","summary":"Created group","before_json":null,"after_json":"{\"name\":\"Kerala\"}","created_at":"2026-12-02T00:00:00Z"}]},
  "expenses": [
    {"expense":{"id":"44444444-0000-7000-8000-000000000002","group_id":"22222222-0000-7000-8000-000000000002","description":"Houseboat","category_id":"cat_travel",
                "amount_minor":200000,"currency":"INR","spent_on":"2026-12-02","split_type":"equal","rev":1,"updated_at":"2026-12-02T00:00:00Z"},
     "payers":[{"id":"55555555-0000-7000-8000-000000000002","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":200000}],
     "splits":[{"id":"66666666-0000-7000-8000-000000000012","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":100000,"input_value":null},
               {"id":"66666666-0000-7000-8000-000000000013","person_id":"11111111-0000-7000-8000-000000000003","amount_minor":100000,"input_value":null}]},
    {"expense":{"id":"44444444-0000-7000-8000-000000000003","group_id":"22222222-0000-7000-8000-000000000002","description":"Bad sums","category_id":"cat_food",
                "amount_minor":1000,"currency":"INR","spent_on":"2026-12-02","split_type":"equal","rev":1,"updated_at":"2026-12-02T00:00:00Z"},
     "payers":[{"id":"55555555-0000-7000-8000-000000000003","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":1000}],
     "splits":[{"id":"66666666-0000-7000-8000-000000000014","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":999,"input_value":null}]}]
}')), 'people:applied,people:applied,groups:applied,group_members:applied,group_members:applied,group_members:applied,categories:stale,recurring_rules:applied,settlements:rejected,incomes:rejected,activity_log:applied,expenses:applied,expenses:rejected',
  'A push: per-item statuses');

select pg_temp.check((select user_id is null from people where id = '11111111-0000-7000-8000-000000000003'), 'forged user_id ignored');
select pg_temp.check((select name = 'Food & Dining' and is_system from categories where id = 'cat_food'), 'system category untouched');
select pg_temp.check((select jsonb_typeof(template) = 'object' and template->'draft'->>'description' = 'Rent'
                        from recurring_rules where id = '88888888-0000-7000-8000-000000000001'), 'template_json string stored as jsonb');
select pg_temp.check((select after_json->>'name' = 'Kerala' from activity_log where id = 'aaaaaaaa-0000-7000-8000-000000000001'), 'activity json parsed');
select pg_temp.eq(pg_temp.statuses(public.sync_push('{"rows":{"activity_log":[{"id":"aaaaaaaa-0000-7000-8000-000000000001","entity_type":"group",
  "entity_id":"x","action":"create","summary":"dup","created_at":"2026-12-02T00:00:00Z"}]},"expenses":[]}')), 'activity_log:stale', 'activity append-only');
select pg_temp.check(not exists (select 1 from expenses where id = '44444444-0000-7000-8000-000000000003'), 'integrity reject rolled back');

-- Direct table access can't forge identity.
do $$ begin
  begin
    update people set user_id = auth.uid() where id = '11111111-0000-7000-8000-000000000004';
    raise exception 'guard missing: user_id update';
  exception when insufficient_privilege then null; end;
  begin
    insert into people (id, display_name, user_id) values (gen_random_uuid(), 'Fake', '00000000-0000-0000-0000-0000000000b2');
    raise exception 'guard missing: user_id insert';
  exception when insufficient_privilege then null; end;
  begin
    update groups set owner_user_id = '00000000-0000-0000-0000-0000000000b2' where id = '22222222-0000-7000-8000-000000000002';
    raise exception 'guard missing: owner change';
  exception when insufficient_privilege then null; end;
end $$;

-- Pull shape, pagination and stripping.
do $$
declare p jsonb; cur bigint := 0; total int := 0; pages int := 0; one jsonb := public.sync_pull(0, 5000);
begin
  perform pg_temp.check(not (one->'changes'->0->'row' ? 'server_txid'), 'server_txid stripped');
  perform pg_temp.check(one->>'has_more' = 'false', 'single page complete');
  perform pg_temp.check((select bool_and(c ? 'doc' and jsonb_array_length(c->'doc'->'splits') > 0) from jsonb_array_elements(one->'changes') c
                          where c->>'table' = 'expenses' and c->'doc'->'expense'->>'deleted_at' is null), 'expense docs carry children');
  loop
    p := public.sync_pull(cur, 3);
    total := total + jsonb_array_length(p->'changes') + jsonb_array_length(p->'aliases');
    pages := pages + 1;
    perform pg_temp.check((p->>'next_cursor')::bigint >= cur, 'cursor monotonic');
    cur := (p->>'next_cursor')::bigint;
    exit when p->>'has_more' = 'false' or pages > 100;
  end loop;
  perform pg_temp.check(total = jsonb_array_length(one->'changes') + jsonb_array_length(one->'aliases'), 'pagination sees every item exactly once');
end $$;

-- Invites
select pg_temp.check(true, 'start invites');
do $$ begin
  perform public.create_invite('22222222-0000-7000-8000-000000000002', '11111111-0000-7000-8000-000000000001');
  raise exception 'invite for a claimed person allowed';
exception when invalid_parameter_value then null; end $$;
select public.create_invite('22222222-0000-7000-8000-000000000002', '11111111-0000-7000-8000-000000000003') ->> 'token' as tok \gset
select public.create_invite('22222222-0000-7000-8000-000000000002', '11111111-0000-7000-8000-000000000004') ->> 'token' as tok_ravi \gset
select pg_temp.check(length(:'tok') >= 40 and :'tok' ~ '^[A-Za-z0-9_-]+$', 'token is base64url');
do $$ begin
  perform count(*) from invites;
  raise exception 'invites readable by clients';
exception when insufficient_privilege then null; end $$;

-- ===== B can't see A's group yet, can't invite into it =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.check(not ('22222222-0000-7000-8000-000000000002' = any (pg_temp.pulled_ids(public.sync_pull(0))))
                 and not ('44444444-0000-7000-8000-000000000002' = any (pg_temp.pulled_ids(public.sync_pull(0)))), 'B isolated before invite');
do $$ begin
  perform public.create_invite('22222222-0000-7000-8000-000000000002', '11111111-0000-7000-8000-000000000004');
  raise exception 'non-member created an invite';
exception when insufficient_privilege then null; end $$;

-- ===== C: bogus token =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
do $$ begin
  perform public.claim_invite('not-a-token');
  raise exception 'bogus token accepted';
exception when invalid_parameter_value then null; end $$;

-- ===== B claims Asha2: B's existing identity merges into the placeholder =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
select pg_temp.check(public.claim_invite(:'tok') = '{"group_id":"22222222-0000-7000-8000-000000000002","person_id":"11111111-0000-7000-8000-000000000003",
  "merged_from":"bbbbbbbb-0000-7000-8000-000000000001"}'::jsonb, 'claim merges B');
select pg_temp.check((public.claim_invite(:'tok')->>'merged_from') is null, 'claim is idempotent for the same account');
select pg_temp.check(array(select public.my_person_ids()) = array['11111111-0000-7000-8000-000000000003'::uuid], 'B has one identity');
select pg_temp.check((select person_id = '11111111-0000-7000-8000-000000000003' from expense_payers where id = '55555555-0000-7000-8000-0000000000b1'), 'B personal payer repointed');
select pg_temp.check((select person_id = '11111111-0000-7000-8000-000000000003' from expense_splits where id = '66666666-0000-7000-8000-0000000000b1'), 'B personal split repointed');
select pg_temp.check((select person_id = '11111111-0000-7000-8000-000000000003' from group_members where id = '33333333-0000-7000-8000-0000000000b1'), 'B membership repointed');
select public.sync_pull(0) as bpull \gset
select pg_temp.check('22222222-0000-7000-8000-000000000002' = any (pg_temp.pulled_ids(:'bpull')), 'B pulls the group after claiming');
select pg_temp.check('44444444-0000-7000-8000-000000000002' = any (pg_temp.pulled_ids(:'bpull')), 'B pulls the shared expense');
select pg_temp.check((:'bpull'::jsonb)->'aliases' @> '[{"old_id":"bbbbbbbb-0000-7000-8000-000000000001","new_id":"11111111-0000-7000-8000-000000000003"}]', 'B receives alias');
select pg_temp.check((select bool_and((a->>'server_seq')::bigint < (c->>'server_seq')::bigint)
                        from jsonb_array_elements((:'bpull'::jsonb)->'aliases') a,
                             jsonb_array_elements((:'bpull'::jsonb)->'changes') c
                       where c->'doc'->'expense'->>'id' = '44444444-0000-7000-8000-0000000000b1'), 'alias precedes repointed aggregates');

-- ===== C: used + expired tokens =====
select set_config('hisaab.tok', :'tok', false), set_config('hisaab.tok_ravi', :'tok_ravi', false);
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
do $$ begin
  perform public.claim_invite(current_setting('hisaab.tok'));
  raise exception 'reused token accepted';
exception when invalid_parameter_value then
  if sqlerrm <> 'invite_used' then raise; end if;
end $$;
reset role;
update invites set expires_at = now() - interval '1 minute' where person_id = '11111111-0000-7000-8000-000000000004';
set role authenticated;
do $$ begin
  perform public.claim_invite(current_setting('hisaab.tok_ravi'));
  raise exception 'expired token accepted';
exception when invalid_parameter_value then
  if sqlerrm <> 'invite_expired' then raise; end if;
end $$;
select pg_temp.check(not ('22222222-0000-7000-8000-000000000002' = any (pg_temp.pulled_ids(public.sync_pull(0)))), 'C still isolated');

-- ===== Last-writer-wins on a shared expense =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.eq(pg_temp.statuses(public.sync_push('{"rows":{},"expenses":[
  {"expense":{"id":"44444444-0000-7000-8000-000000000002","group_id":"22222222-0000-7000-8000-000000000002","description":"Houseboat (A edit)","category_id":"cat_travel",
              "amount_minor":200000,"currency":"INR","spent_on":"2026-12-02","split_type":"equal","rev":2,"updated_at":"2026-12-03T10:00:00Z"},
   "payers":[{"id":"55555555-0000-7000-8000-000000000002","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":200000}],
   "splits":[{"id":"66666666-0000-7000-8000-000000000012","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":100000,"input_value":null},
             {"id":"66666666-0000-7000-8000-000000000013","person_id":"11111111-0000-7000-8000-000000000003","amount_minor":100000,"input_value":null}]}]}')), 'expenses:applied', 'A edit applied');

set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000b2';
-- Same rev, older timestamp: loses, and is audited.
select pg_temp.eq(pg_temp.statuses(public.sync_push('{"rows":{},"expenses":[
  {"expense":{"id":"44444444-0000-7000-8000-000000000002","group_id":"22222222-0000-7000-8000-000000000002","description":"Houseboat (B edit)","category_id":"cat_travel",
              "amount_minor":200000,"currency":"INR","spent_on":"2026-12-02","split_type":"equal","rev":2,"updated_at":"2026-12-03T09:00:00Z"},
   "payers":[{"id":"55555555-0000-7000-8000-000000000002","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":200000}],
   "splits":[{"id":"66666666-0000-7000-8000-000000000012","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":100000,"input_value":null},
             {"id":"66666666-0000-7000-8000-000000000013","person_id":"11111111-0000-7000-8000-000000000003","amount_minor":100000,"input_value":null}]}]}')), 'expenses:stale', 'B older edit is stale');
select pg_temp.check((select description = 'Houseboat (A edit)' from expenses where id = '44444444-0000-7000-8000-000000000002'), 'server copy kept');
select pg_temp.check((select count(*) = 1 from activity_log where entity_id = '44444444-0000-7000-8000-000000000002' and summary like 'Concurrent edit%'), 'stale edit audited');

-- A client that hasn't pulled the merge yet pushes B's OLD person id: it's resolved, and the
-- duplicate it creates (old id + placeholder in one split) is folded into one row.
select pg_temp.eq(pg_temp.statuses(public.sync_push('{"rows":{
    "settlements":[{"id":"99999999-0000-7000-8000-000000000002","group_id":"22222222-0000-7000-8000-000000000002",
                    "from_person_id":"bbbbbbbb-0000-7000-8000-000000000001","to_person_id":"11111111-0000-7000-8000-000000000001",
                    "amount_minor":100000,"currency":"INR","settled_on":"2026-12-04","method":"upi","rev":1,"updated_at":"2026-12-04T00:00:00Z"}]},
  "expenses":[
  {"expense":{"id":"44444444-0000-7000-8000-000000000002","group_id":"22222222-0000-7000-8000-000000000002","description":"Houseboat (B v3)","category_id":"cat_travel",
              "amount_minor":200000,"currency":"INR","spent_on":"2026-12-02","split_type":"shares","rev":3,"updated_at":"2026-12-03T11:00:00Z"},
   "payers":[{"id":"55555555-0000-7000-8000-000000000002","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":200000}],
   "splits":[{"id":"66666666-0000-7000-8000-000000000012","person_id":"11111111-0000-7000-8000-000000000001","amount_minor":100000,"input_value":1},
             {"id":"66666666-0000-7000-8000-000000000013","person_id":"11111111-0000-7000-8000-000000000003","amount_minor":50000,"input_value":0.5},
             {"id":"66666666-0000-7000-8000-000000000015","person_id":"bbbbbbbb-0000-7000-8000-000000000001","amount_minor":50000,"input_value":0.5}]}]}')), 'settlements:applied,expenses:applied', 'B v3 with stale person id');
select pg_temp.check((select from_person_id = '11111111-0000-7000-8000-000000000003' from settlements where id = '99999999-0000-7000-8000-000000000002'), 'settlement person resolved');
select pg_temp.check((select count(*) = 2 and sum(amount_minor) = 200000
                        and bool_and(person_id <> 'bbbbbbbb-0000-7000-8000-000000000001')
                        and max(input_value) filter (where person_id = '11111111-0000-7000-8000-000000000003') = 1
                        from expense_splits where expense_id = '44444444-0000-7000-8000-000000000002'), 'stale id folded into placeholder split');

-- ===== Storage: receipts follow group membership =====
insert into storage.objects (bucket_id, name) values ('receipts', '22222222-0000-7000-8000-000000000002/44444444-0000-7000-8000-000000000002.jpg');
insert into storage.objects (bucket_id, name) values ('receipts', 'personal-00000000-0000-0000-0000-0000000000b2/44444444-0000-7000-8000-0000000000b1.jpg');
do $$ begin
  insert into storage.objects (bucket_id, name) values ('receipts', 'personal-00000000-0000-0000-0000-0000000000a1/x.jpg');
  raise exception 'wrote into another user''s personal folder';
exception when insufficient_privilege then null; end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.check((select count(*) = 1 from storage.objects), 'A sees the group receipt only');
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
select pg_temp.check((select count(*) = 0 from storage.objects), 'C sees no receipts');
do $$ begin
  insert into storage.objects (bucket_id, name) values ('receipts', '22222222-0000-7000-8000-000000000002/evil.jpg');
  raise exception 'non-member wrote a group receipt';
exception when insufficient_privilege then null; end $$;

-- ===== A sees the merge too =====
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.check(public.sync_pull(0)->'aliases' @> '[{"old_id":"bbbbbbbb-0000-7000-8000-000000000001"}]', 'co-member receives alias');
select pg_temp.check((select user_id = '00000000-0000-0000-0000-0000000000b2' from people where id = '11111111-0000-7000-8000-000000000003'), 'placeholder claimed');
select pg_temp.check((select count(*) = 1 from categories where id = 'cat_food'), 'categories visible');
SQL

# ---- Gap safety: a row committed by a LATER transaction must not be returned while an
#      EARLIER transaction (lower server_seq) is still open, or the cursor would skip it.
SUB="set role authenticated; set request.jwt.claim.sub = '$A';"
psql -X -q -d "$DB" -c "begin; $SUB insert into groups (id, name) values ('22222222-0000-7000-8000-00000000000a', 'Slow tx'); select pg_sleep(3); commit;" >/dev/null &
SLOW=$!
sleep 1
$PSQL -d "$DB" <<SQL
$SUB
insert into groups (id, name) values ('22222222-0000-7000-8000-00000000000b', 'Fast tx');
do \$\$
declare ids text[] := (select array_agg(c->'row'->>'id') from jsonb_array_elements(public.sync_pull(0)->'changes') c);
begin
  if '22222222-0000-7000-8000-00000000000a' = any (ids) then raise exception 'uncommitted row pulled'; end if;
  if '22222222-0000-7000-8000-00000000000b' = any (ids) then raise exception 'row past an in-flight transaction pulled (cursor gap)'; end if;
end \$\$;
SQL
wait $SLOW
$PSQL -d "$DB" <<SQL
$SUB
do \$\$
declare ids text[] := (select array_agg(c->'row'->>'id') from jsonb_array_elements(public.sync_pull(0)->'changes') c);
begin
  if not ('22222222-0000-7000-8000-00000000000a' = any (ids) and '22222222-0000-7000-8000-00000000000b' = any (ids)) then
    raise exception 'rows missing after the slow transaction committed';
  end if;
end \$\$;
select 'M2 CHECKS PASSED' as result;
SQL


# ---- M3: budgets sync owner-only; the data-driven table list matches the client protocol.
B=00000000-0000-0000-0000-0000000000b2
$PSQL -d "$DB" <<SQL
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as
  \$\$ begin if ok is not true then raise exception 'CHECK FAILED: %', what; end if; end \$\$;
select pg_temp.check(public.sync_row_tables()
  @> array['people','groups','group_members','categories','recurring_rules','settlements','incomes','rules','budgets','activity_log'],
  'sync_row_tables includes budgets');
set role authenticated;
set request.jwt.claim.sub = '$A';
select pg_temp.check(public.sync_push('{"rows":{"budgets":[
  {"id":"99999999-0000-7000-8000-000000000001","category_id":"cat_food","period":"monthly","amount_minor":500000,
   "currency":"INR","starts_on":"2026-12-01","rev":1,"updated_at":"2026-12-17T10:00:00Z","owner_user_id":"$B"}],
  "activity_log":[{"id":"99999999-0000-7000-8000-0000000000a1","entity_type":"budget","entity_id":"99999999-0000-7000-8000-000000000001",
   "action":"create","summary":"Set monthly budget","created_at":"2026-12-17T10:00:00Z"}]},"expenses":[]}')
  -> 'results' @> '[{"table":"budgets","status":"applied"},{"table":"activity_log","status":"applied"}]', 'A pushes a budget + budget activity');
select pg_temp.check((select owner_user_id = '$A' from budgets where id = '99999999-0000-7000-8000-000000000001'), 'budget owner comes from auth, not the push');
select pg_temp.check(public.sync_pull(0)->'changes' @> '[{"table":"budgets","row":{"id":"99999999-0000-7000-8000-000000000001","amount_minor":500000}}]', 'A pulls own budget');
-- stale edit (same rev, older timestamp) keeps the server copy
select pg_temp.check(public.sync_push('{"rows":{"budgets":[{"id":"99999999-0000-7000-8000-000000000001","category_id":"cat_food",
  "amount_minor":1,"currency":"INR","starts_on":"2026-12-01","rev":1,"updated_at":"2026-12-17T09:00:00Z"}]},"expenses":[]}')
  -> 'results' @> '[{"table":"budgets","status":"stale"}]', 'stale budget edit ignored');

set request.jwt.claim.sub = '$B';
select pg_temp.check(not (public.sync_pull(0)->'changes' @> '[{"table":"budgets"}]'), 'B cannot see A''s budget');
select pg_temp.check(public.sync_push('{"rows":{"budgets":[{"id":"99999999-0000-7000-8000-000000000001","category_id":"cat_food",
  "amount_minor":1,"currency":"INR","starts_on":"2026-12-01","rev":9,"updated_at":"2026-12-18T10:00:00Z"}]},"expenses":[]}')
  -> 'results' @> '[{"table":"budgets","status":"rejected"}]', 'B cannot overwrite A''s budget');
reset role;
select pg_temp.check((select amount_minor = 500000 from budgets where id = '99999999-0000-7000-8000-000000000001'), 'A''s budget intact');
select 'M3 CHECKS PASSED' as result;
SQL


# ---- M6: chat messages + reports. Group ...0002 has A (person ...01) and B (person ...03); C is outside.
C=00000000-0000-0000-0000-0000000000c3
$PSQL -d "$DB" <<SQL
create function pg_temp.check(ok boolean, what text) returns void language plpgsql as
  \$\$ begin if ok is not true then raise exception 'CHECK FAILED: %', what; end if; end \$\$;
create function pg_temp.msg(id text, author text, body text, rev int, upd text, extra text default '') returns text language sql as
  \$\$ select public.sync_push(format('{"rows":{"messages":[{"id":"%s","group_id":"22222222-0000-7000-8000-000000000002",
       "author_person_id":"%s","body":%s,"rev":%s,"updated_at":"%s"%s}]},"expenses":[]}', id, author, to_jsonb(body)::text, rev, upd, extra)::jsonb)
       -> 'results' -> 0 ->> 'status' \$\$;
select pg_temp.check(public.sync_row_tables()
  = array['people','groups','group_members','categories','recurring_rules','settlements','incomes','rules','budgets','activity_log','messages','expense_orders'],
  'sync_row_tables matches ROW_TABLES');
set role authenticated;

set request.jwt.claim.sub = '$A';
select pg_temp.check(pg_temp.msg('aaaaaaaa-0000-7000-8000-000000000001', '11111111-0000-7000-8000-000000000001', 'Dinner was great', 1,
  '2026-12-27T10:00:00Z', ',"created_at":"2026-12-27T10:00:00Z","expense_id":"44444444-0000-7000-8000-000000000002"') = 'applied', 'A posts a comment');
select pg_temp.check(pg_temp.msg('aaaaaaaa-0000-7000-8000-000000000002', '11111111-0000-7000-8000-000000000003', 'I am B', 1, '2026-12-27T10:00:00Z') = 'rejected',
  'A cannot post as B');
select pg_temp.check(pg_temp.msg('aaaaaaaa-0000-7000-8000-000000000003', '11111111-0000-7000-8000-000000000001', '   ', 1, '2026-12-27T10:00:00Z') = 'rejected',
  'blank message rejected');
select pg_temp.check(pg_temp.msg('aaaaaaaa-0000-7000-8000-000000000004', '11111111-0000-7000-8000-000000000001', repeat('x', 2001), 1, '2026-12-27T10:00:00Z') = 'rejected',
  'over-long message rejected');
select pg_temp.check((select owner_user_id = '$A' from messages where id = 'aaaaaaaa-0000-7000-8000-000000000001'), 'message owner comes from auth');

set request.jwt.claim.sub = '$B';
select pg_temp.check(public.sync_pull(0)->'changes' @> '[{"table":"messages","row":{"id":"aaaaaaaa-0000-7000-8000-000000000001","body":"Dinner was great"}}]',
  'B (a member) pulls A''s message');
select pg_temp.check(pg_temp.msg('aaaaaaaa-0000-7000-8000-000000000001', '11111111-0000-7000-8000-000000000001', 'edited by B', 5, '2026-12-28T10:00:00Z') = 'rejected',
  'B cannot edit A''s message');
select pg_temp.check(pg_temp.msg('aaaaaaaa-0000-7000-8000-0000000000b1', '11111111-0000-7000-8000-000000000003', 'Count me in', 1, '2026-12-27T11:00:00Z') = 'applied',
  'B posts as their own person');
-- the client never asks for the inserted row back (return=minimal), like supabase-js insert()
insert into message_reports (message_id, group_id, reason) values ('aaaaaaaa-0000-7000-8000-000000000001', '22222222-0000-7000-8000-000000000002', 'spam');
do \$\$ begin
  perform count(*) from message_reports;
  raise exception 'reports readable by clients';
exception when insufficient_privilege then null; end \$\$;
do \$\$ begin
  insert into message_reports (message_id, group_id, reason, reporter_user_id)
    values ('aaaaaaaa-0000-7000-8000-0000000000b1', '22222222-0000-7000-8000-000000000002', 'spam', '$A');
  raise exception 'report filed in someone else''s name';
exception when insufficient_privilege then null; end \$\$;

set request.jwt.claim.sub = '$C';
select pg_temp.check(not (public.sync_pull(0)->'changes' @> '[{"table":"messages"}]'), 'C (not a member) sees no messages');
select public.sync_register('{"id":"cccccccc-0000-7000-8000-0000000000c1","display_name":"Cee"}') is not null as c_registered;
select pg_temp.check(pg_temp.msg('aaaaaaaa-0000-7000-8000-0000000000c1', 'cccccccc-0000-7000-8000-0000000000c1', 'let me in', 1, '2026-12-27T10:00:00Z') = 'rejected',
  'C cannot post into a group they are not in');
do \$\$ begin
  insert into message_reports (message_id, group_id, reason) values ('aaaaaaaa-0000-7000-8000-000000000001', '22222222-0000-7000-8000-000000000002', 'abuse');
  raise exception 'non-member filed a report';
exception when insufficient_privilege then null; end \$\$;

set request.jwt.claim.sub = '$A';
select pg_temp.check(pg_temp.msg('aaaaaaaa-0000-7000-8000-000000000001', '11111111-0000-7000-8000-000000000001', 'Dinner was GREAT', 2, '2026-12-27T12:00:00Z',
  ',"edited_at":"2026-12-27T12:00:00Z"') = 'applied', 'author edits');
select pg_temp.check(pg_temp.msg('aaaaaaaa-0000-7000-8000-000000000001', '11111111-0000-7000-8000-000000000001', 'stale', 1, '2026-12-27T11:00:00Z') = 'stale',
  'older edit is stale');
select pg_temp.check(pg_temp.msg('aaaaaaaa-0000-7000-8000-0000000000b1', '11111111-0000-7000-8000-000000000003', '', 9, '2026-12-29T10:00:00Z',
  ',"deleted_at":"2026-12-29T10:00:00Z"') = 'rejected', 'A cannot delete B''s message');
select pg_temp.check(pg_temp.msg('aaaaaaaa-0000-7000-8000-000000000001', '11111111-0000-7000-8000-000000000001', 'still here', 3, '2026-12-27T13:00:00Z',
  ',"deleted_at":"2026-12-27T13:00:00Z"') = 'rejected', 'a deleted message must have an empty body');
select pg_temp.check(public.sync_push('{"rows":{"messages":[{"id":"aaaaaaaa-0000-7000-8000-000000000001","group_id":"22222222-0000-7000-8000-000000000001",
  "author_person_id":"11111111-0000-7000-8000-000000000001","body":"moved","rev":3,"updated_at":"2026-12-27T13:00:00Z"}]},"expenses":[]}')
  -> 'results' -> 0 ->> 'status' = 'rejected', 'a message cannot move group');
select pg_temp.check(pg_temp.msg('aaaaaaaa-0000-7000-8000-000000000001', '11111111-0000-7000-8000-000000000001', '', 3, '2026-12-27T13:00:00Z',
  ',"deleted_at":"2026-12-27T13:00:00Z"') = 'applied', 'author deletes (soft, body cleared)');
select pg_temp.check(pg_temp.msg('aaaaaaaa-0000-7000-8000-000000000001', '11111111-0000-7000-8000-000000000001', 'back', 4, '2026-12-27T14:00:00Z',
  ',"deleted_at":null') = 'rejected', 'a deleted message cannot be restored');
do \$\$ begin
  delete from messages where id = 'aaaaaaaa-0000-7000-8000-0000000000b1';
  raise exception 'hard delete allowed';
exception when insufficient_privilege then null;
end \$\$;

reset role;
select pg_temp.check((select body = '' and deleted_at is not null from messages where id = 'aaaaaaaa-0000-7000-8000-000000000001'), 'deleted body is gone server-side');
select pg_temp.check((select count(*) = 1 from message_reports), 'one report stored');
select pg_temp.check((select count(*) = 2 from messages), 'only the valid messages exist');
-- An identity merge repoints messages (alias trigger used by claim_invite).
insert into messages (id, group_id, author_person_id, body, owner_user_id)
  values ('aaaaaaaa-0000-7000-8000-0000000000e1', '22222222-0000-7000-8000-000000000002', 'bbbbbbbb-0000-7000-8000-000000000001', 'old me', '$B');
update person_aliases set new_id = new_id where old_id = 'bbbbbbbb-0000-7000-8000-000000000001';
select pg_temp.check((select author_person_id = '11111111-0000-7000-8000-000000000003' and rev = 2 from messages where id = 'aaaaaaaa-0000-7000-8000-0000000000e1'),
  'merged identity takes its messages');
select 'M6 CHECKS PASSED' as result;

-- ---------- M7: deposits ----------
set role authenticated;
set request.jwt.claim.sub = '$A';
create function pg_temp.dep(p_id text, p_extra text) returns text language sql as \$\$
  select public.sync_push(('{"expenses":[],"rows":{"settlements":[{"id":"' || p_id || '","group_id":"22222222-0000-7000-8000-000000000001",
    "from_person_id":"11111111-0000-7000-8000-000000000003","to_person_id":"11111111-0000-7000-8000-000000000001","amount_minor":500000,
    "currency":"INR","settled_on":"2026-12-25","method":"other","rev":1,"updated_at":"2026-12-28T10:00:00Z"' || p_extra || '}]}}')::jsonb) -> 'results' -> 0 ->> 'status'
\$\$;
select pg_temp.check(pg_temp.dep('dddddddd-0000-8000-8000-000000000001', ',"kind":"deposit","source_expense_id":"dddddddd-0000-7000-8000-0000000000e1"') = 'applied', 'deposit syncs');
select pg_temp.check(pg_temp.dep('dddddddd-0000-8000-8000-000000000002', '') = 'applied', 'an older app without kind still syncs');
select pg_temp.check(pg_temp.dep('dddddddd-0000-8000-8000-000000000003', ',"kind":"gift"') = 'rejected', 'unknown kind is rejected');
select pg_temp.check((select string_agg(kind, ',' order by id) from settlements where id::text like 'dddddddd%') = 'deposit,settle_up', 'kinds stored');
create function pg_temp.disc(p_id text, amt bigint, paid bigint, s1 bigint, s2 bigint) returns text language sql as \$\$
  select public.sync_push(jsonb_build_object('rows', '{}'::jsonb, 'expenses', jsonb_build_array(jsonb_build_object(
    'expense', jsonb_build_object('id', p_id, 'group_id', '22222222-0000-7000-8000-000000000001', 'description', 'Discount', 'category_id', 'cat_shopping',
      'amount_minor', amt, 'currency', 'INR', 'spent_on', '2026-12-25', 'split_type', 'exact', 'rev', 1, 'updated_at', '2026-12-28T10:00:00Z'),
    'payers', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'person_id', '11111111-0000-7000-8000-000000000001', 'amount_minor', paid)),
    'splits', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'person_id', '11111111-0000-7000-8000-000000000001', 'amount_minor', s1),
                                jsonb_build_object('id', gen_random_uuid(), 'person_id', '11111111-0000-7000-8000-000000000003', 'amount_minor', s2)))))) -> 'results' -> 0 ->> 'status'
\$\$;
select pg_temp.check(pg_temp.disc('dddddddd-0000-7000-8000-0000000000d1', -700, -700, -350, -350) = 'applied', 'discount syncs');
select pg_temp.check(pg_temp.disc('dddddddd-0000-7000-8000-0000000000d2', -700, -700, -800, 100) = 'rejected', 'mixed signs in a discount are rejected');
select pg_temp.check(pg_temp.disc('dddddddd-0000-7000-8000-0000000000d3', 700, 700, 800, -100) = 'rejected', 'a negative share in an expense is rejected');
select pg_temp.check(pg_temp.disc('dddddddd-0000-7000-8000-0000000000d4', 0, 0, 0, 0) = 'rejected', 'zero is rejected');
-- A payment's time: kept when an app that doesn't know it pushes, removed by null, checked.
create function pg_temp.at(rev int, p_extra jsonb) returns text language sql as \$\$
  select public.sync_push(jsonb_build_object('expenses', '[]'::jsonb, 'rows', jsonb_build_object('settlements', jsonb_build_array(
    jsonb_build_object('id', 'dddddddd-0000-8000-8000-000000000002', 'amount_minor', 500000 + rev, 'rev', rev, 'updated_at', '2026-12-31T10:00:00Z') || p_extra)))) -> 'results' -> 0 ->> 'status'
\$\$;
create function pg_temp.time_is(t text) returns boolean language sql as \$\$
  select settled_time is not distinct from t from settlements where id = 'dddddddd-0000-8000-8000-000000000002'
\$\$;
select pg_temp.check(pg_temp.time_is(null), 'a payment has no time until someone gives it one');
select pg_temp.check(pg_temp.at(2, '{"settled_time":"21:30"}') = 'applied' and pg_temp.time_is('21:30'), 'a payment time syncs');
select pg_temp.check(pg_temp.at(3, '{}') = 'applied' and pg_temp.time_is('21:30'), 'an app up to build 31 keeps it');
select pg_temp.check(pg_temp.at(4, '{"settled_time":"25:00"}') = 'rejected' and pg_temp.time_is('21:30'), 'only a time of day');
select pg_temp.check(public.sync_pull(0, 5000, public.sync_row_tables())->'changes' @> '[{"table":"settlements","row":{"settled_time":"21:30","amount_minor":500003}}]', 'a pull brings it');
select pg_temp.check(pg_temp.at(5, '{"settled_time":null}') = 'applied' and pg_temp.time_is(null), 'a payment time can be removed');
reset role;
select 'M7 CHECKS PASSED' as result;

-- ---------- M8: build 31's custom order of a group's expenses ----------
set role authenticated;
set request.jwt.claim.sub = '$A';
create function pg_temp.ord(gid text, ids jsonb, rev int) returns text language sql as \$\$
  select public.sync_push(jsonb_build_object('expenses', '[]'::jsonb, 'rows', jsonb_build_object('expense_orders', jsonb_build_array(
    jsonb_build_object('id', gid, 'entry_ids', ids, 'rev', rev, 'updated_at', '2026-12-31T10:00:00Z', 'deleted_at', null))))) -> 'results' -> 0 ->> 'status'
\$\$;
select pg_temp.check(pg_temp.ord('22222222-0000-7000-8000-000000000002', '["44444444-0000-7000-8000-000000000002"]', 1) = 'applied', 'order syncs');
select pg_temp.check(pg_temp.ord('22222222-0000-7000-8000-000000000002', '[]', 1) = 'stale', 'same revision again keeps the server copy');
select pg_temp.check(pg_temp.ord('22222222-0000-7000-8000-000000000002', '["nonsense"]', 2) = 'rejected', 'only ids can be ordered');
select pg_temp.check(pg_temp.ord('22222222-0000-7000-8000-000000000002', (select jsonb_agg(gen_random_uuid()) from generate_series(1, 5001)), 2) = 'rejected', 'an endless order is rejected');
select pg_temp.check(public.sync_pull(0, 5000, public.sync_row_tables())->'changes' @> '[{"table":"expense_orders","row":{"entry_ids":["44444444-0000-7000-8000-000000000002"]}}]', 'an app that asks gets the order');
select pg_temp.check(not (public.sync_pull(0, 5000)->'changes' @> '[{"table":"expense_orders"}]'), 'builds up to 30 never receive a table they do not know');
select pg_temp.check((select array_agg(distinct c->>'table') = array['expenses','groups'] from jsonb_array_elements(public.sync_pull(0, 5000, array['groups','no_such_table'])->'changes') c), 'only the asked tables, plus expenses');
set request.jwt.claim.sub = '$C';
select pg_temp.check(pg_temp.ord('22222222-0000-7000-8000-000000000002', '[]', 9) = 'rejected', 'an outsider cannot change an order');
select pg_temp.check(not (public.sync_pull(0, 5000, public.sync_row_tables())->'changes' @> '[{"table":"expense_orders"}]'), 'an outsider sees no order');
reset role;
select 'M8 CHECKS PASSED' as result;
SQL
