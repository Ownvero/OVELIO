#!/bin/sh
# O3F-04. Requires local PostgreSQL tools and a checkout with the V2 reference.
# No TCP listener. Both databases live in a disposable cluster owned by this process.
set -eu
umask 077
base=${1:-0e6318a6498879cbf0eb2730e0ab1d1a0958f207}
root=$(pwd)
git cat-file -e "$base^{commit}"
for exe in initdb pg_ctl pg_dump pg_restore createdb psql node; do command -v "$exe" >/dev/null; done
work=$(mktemp -d /tmp/ownvero-crm-pg.XXXXXXXX)
trap 'pg_ctl -D "$work/data" -m immediate stop >/dev/null 2>&1 || :; rm -rf "$work"' EXIT
trap 'exit 1' HUP INT TERM
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGOPTIONS PGPASSWORD OWNVERO_CRM_DEV_PREVIEW OWNVERO_CRM_DEV_LOGIN OWNVERO_CRM_EMBEDDED_DB VERCEL
export PGHOST="$work" PGPORT=55432 PGUSER=ownvero_crm_test PGDATABASE=candidate
export OWNVERO_CRM_ADMIN_EMAIL=upgrade@example.test OWNVERO_CRM_ADMIN_PASSWORD="$(openssl rand -hex 24)"
export DATABASE_URL="postgresql://$PGUSER@localhost:$PGPORT/$PGDATABASE?host=$PGHOST"
initdb --no-locale -E UTF8 -U "$PGUSER" -A trust -D "$work/data" >/dev/null
pg_ctl -D "$work/data" -l "$work/server.log" -o "-h '' -k $work -p $PGPORT" start >/dev/null
createdb candidate
sql() { psql -XqAt -v ON_ERROR_STOP=1 -c "$1"; }
sql 'SELECT version()'
mkdir "$work/v2" "$work/v3"
git archive "$base" migrations scripts/migrate.ts src package.json tsconfig.json >"$work/base.tar"
tar xf "$work/base.tar" -C "$work/v2"
ln -s "$root/node_modules" "$work/v2/node_modules"
ln -s "$root/node_modules" "$work/v3/node_modules"
cp -R migrations scripts src package.json tsconfig.json "$work/v3/"
run() { (cd "$1" && node --import tsx scripts/migrate.ts); }
run "$work/v2" >"$work/base.log"
sql "INSERT INTO users(email,name,role,password_hash) VALUES('owner@example.test','Preserve this owner','marketer','unusable')"
before=$(sql 'SELECT count(*) FROM schema_migrations')
owner=$(sql "SELECT id FROM users WHERE email='owner@example.test'")
snapshot=$(sql 'SELECT md5(string_agg(name || sha256, chr(10) ORDER BY name)) FROM schema_migrations')
tables() { sql "SELECT md5(string_agg(tablename, chr(10) ORDER BY tablename)) FROM pg_tables WHERE schemaname='public'"; }
original_tables=$(tables)
pg_dump -Fc -f "$work/v2.dump"
echo "Source: $before migrations, two users. Custom-format dump created."
# Run every real upgrade followed by a deliberately failing migration in a private copy.
printf 'CREATE TABLE rollback_probe (id int); SELECT 1/0;\n' >"$work/v3/migrations/999_failure.sql"
if run "$work/v3" >"$work/failed.log" 2>&1; then echo 'Expected migration failure' >&2; exit 1; fi
grep -q 'division by zero' "$work/failed.log"
[ "$(sql "SELECT to_regclass('rollback_probe') IS NULL AND NOT EXISTS(SELECT FROM schema_migrations WHERE name='999_failure.sql')")" = t ]
echo 'Failed upgrade rolled back the failing transaction and its migration ledger entry.'
rm "$work/v3/migrations/999_failure.sql"
run "$root" >"$work/retry.log"
after=$(sql 'SELECT count(*) FROM schema_migrations')
[ "$after" -eq "$(find migrations -name '*.sql' | wc -l)" ]
[ "$after" -gt "$before" ]
printf '\n-- checksum probe\n' >>"$work/v3/migrations/$(sql 'SELECT min(name) FROM schema_migrations')"
if run "$work/v3" >"$work/drift.log" 2>&1; then echo 'Checksum drift accepted' >&2; exit 1; fi
grep -q 'An applied migration was modified:' "$work/drift.log"
sql "INSERT INTO setup_steps(key,status,updated_by) VALUES('migration-proof','confirmed','$owner')"
pg_ctl -D "$work/data" -l "$work/server.log" -m fast restart >/dev/null
[ "$(sql "SELECT updated_by FROM setup_steps WHERE key='migration-proof'")" = "$owner" ]
echo "Candidate: $after migrations. Retry, checksum rejection, restart and owner relationship passed."
psql -Xq -v ON_ERROR_STOP=1 -f test/recovery/restore-authority.sql
echo "C14/C29 PASS: restored sessions, OAuth requests, invites, visitor and portal credentials and analytics keys invalidated."
createdb rollback
pg_restore --exit-on-error --single-transaction --no-owner --no-acl -d rollback "$work/v2.dump"
export PGDATABASE=rollback DATABASE_URL="postgresql://$PGUSER@localhost:$PGPORT/rollback?host=$PGHOST"
psql -Xq -v ON_ERROR_STOP=1 -f deploy/revoke-restored-access.sql
run "$work/v2" >"$work/restored.log"
[ "$(sql 'SELECT md5(string_agg(name || sha256, chr(10) ORDER BY name)) FROM schema_migrations')" = "$snapshot" ]
[ "$(sql "SELECT id FROM users WHERE email='owner@example.test' AND role='marketer'")" = "$owner" ]
[ "$(tables)" = "$original_tables" ]
echo 'O3F-04 PASS: Source restored into a fresh database with original checksums, owner ID and role. Original table inventory matched.'
