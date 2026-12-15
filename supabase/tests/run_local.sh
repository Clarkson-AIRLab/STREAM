#!/bin/sh
# Check the migration on a throwaway local PostgreSQL database.
# Usage: PGHOST=... PGPORT=... PGUSER=postgres sh supabase/tests/run_local.sh
set -e
here=$(dirname "$0")
dropdb --if-exists stream_check
createdb stream_check
psql -q -v ON_ERROR_STOP=1 -d stream_check -f "$here/supabase_stub.sql"
for m in "$here"/../migrations/*.sql; do
  psql -q -v ON_ERROR_STOP=1 -d stream_check -f "$m"
done
psql -q -v ON_ERROR_STOP=1 -d stream_check -f "$here/check_access.sql"
