#!/bin/sh
set -eu

if [ "$#" != 1 ]; then
  echo 'Usage: sh deploy/restore.sh BACKUP_DIRECTORY' >&2
  exit 2
fi
source_dir=$1

sh deploy/check-snapshot.sh "$source_dir"

# A fresh Compose project isolates this restore from any current installation.
# Source credentials and encryption keys must match the backup.
docker compose up -d --wait --wait-timeout 180 ovelio-db listmonk-db umami-db mautic-db
for component in ovelio listmonk umami; do
  exists=$(docker compose exec -T "$component-db" sh -c 'exec psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "SELECT count(*) FROM pg_tables WHERE schemaname = current_schema()"')
  if [ "$exists" != 0 ]; then
    echo "The $component database contains data. Select a fresh Compose project." >&2
    exit 1
  fi
done
exists=$(docker compose exec -T mautic-db sh -c 'export MYSQL_PWD="$MARIADB_ROOT_PASSWORD"; exec mariadb -u root "$MARIADB_DATABASE" -sNe "SELECT count(*) FROM information_schema.tables WHERE table_schema = database()"')
if [ "$exists" != 0 ]; then
  echo 'The journey database contains data. Select a fresh Compose project.' >&2
  exit 1
fi

for component in ovelio listmonk umami; do
  docker compose exec -T "$component-db" sh -c 'exec pg_restore --exit-on-error --single-transaction --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <"$source_dir/$component.dump"
done
docker compose exec -T mautic-db sh -c 'export MYSQL_PWD="$MARIADB_ROOT_PASSWORD"; exec mariadb -u root "$MARIADB_DATABASE"' <"$source_dir/mautic.sql"
docker compose run --rm -T --no-deps --entrypoint tar mautic-init -C /var/www/html -xf - <"$source_dir/mautic.tar"
docker compose run --rm -T --no-deps --entrypoint tar listmonk-init -C /setup -xf - <"$source_dir/listmonk-access.tar"
docker compose run --rm -T --no-deps --entrypoint tar listmonk -C /listmonk/uploads -xf - <"$source_dir/listmonk-uploads.tar"

# Restoring a snapshot can otherwise revive previously valid browser sessions.
docker compose exec -T ovelio-db sh -c 'exec psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "DELETE FROM sessions"' >/dev/null
# Pre-096 snapshots have no portal credentials. Only run the update after confirming the table exists.
docker compose exec -T ovelio-db sh -c 'exec psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
SELECT to_regclass('public.workspace_invitations') IS NOT NULL AS has_invites \gset
\if :has_invites
UPDATE workspace_invitations SET revoked_at=now() WHERE consumed_at IS NULL AND revoked_at IS NULL;
\endif
SELECT to_regclass('public.rev_members') IS NOT NULL AS has_portal \gset
\if :has_portal
UPDATE rev_members SET code_hash = NULL, code_expires = NULL, session_hash = NULL, session_expires = NULL;
\endif
SQL
echo 'Restored the databases and engine files. Start Compose and sign in again to verify the restored installation.'
