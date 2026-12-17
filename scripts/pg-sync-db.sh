#!/usr/bin/env bash
# (Re)creates the Postgres database used by test/sync-pg.test.ts: the same minimal
# Supabase auth stub as pg-smoke-test.sh, then every migration in supabase/migrations.
# Idempotent: drops and recreates the database on each run.
# Usage: bash scripts/pg-sync-db.sh   -> prints the connection URL for HISAAB_PG_URL.
set -euo pipefail
DB=${HISAAB_SYNC_DB:-hisaab_sync_test}
PSQL="psql -v ON_ERROR_STOP=1 -q -X"
export PGOPTIONS="${PGOPTIONS:-} -c client_min_messages=warning"
cd "$(dirname "$0")/.."

dropdb --if-exists --force "$DB" && createdb "$DB"

$PSQL -d "$DB" <<'SQL'
create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
SQL

for f in supabase/migrations/*.sql; do $PSQL -d "$DB" -f "$f" >/dev/null; done

# What Supabase grants to `authenticated` by default (RLS still decides row access).
$PSQL -d "$DB" <<'SQL'
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage on all sequences in schema public to authenticated;
revoke all on table public.invites from authenticated;
SQL

echo "postgresql:///$DB?host=/var/run/postgresql"
