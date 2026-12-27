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
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
grant usage on schema auth to authenticated;
grant execute on function auth.uid() to authenticated;
SQL

for f in supabase/migrations/*.sql; do $PSQL -d "$DB" -f "$f" >/dev/null; done

echo "postgresql:///$DB?host=/var/run/postgresql"
