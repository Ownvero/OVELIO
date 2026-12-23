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
project=${COMPOSE_PROJECT_NAME:?Choose a fresh Compose project for restore}
containers=$(docker compose ps --all --quiet)
volumes=$(docker volume ls -q --filter "label=com.docker.compose.project=$project")
if [ -n "$containers" ] || [ -n "$volumes" ]; then
  echo 'Existing containers or volumes found. Restore only into a fresh Compose project.' >&2
  exit 1
fi
docker compose up -d --wait --wait-timeout 180 ownvero-crm-db listmonk-db umami-db mautic-db
for component in ownvero_crm listmonk umami; do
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

for component in ownvero_crm listmonk umami; do
  docker compose exec -T "$component-db" sh -c 'exec pg_restore --exit-on-error --single-transaction --no-owner --no-acl -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <"$source_dir/$component.dump"
done
docker compose exec -T ownvero-crm-db sh -c 'exec psql -X -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < deploy/revoke-restored-access.sql
docker compose exec -T mautic-db sh -c 'export MYSQL_PWD="$MARIADB_ROOT_PASSWORD"; exec mariadb -u root "$MARIADB_DATABASE"' <"$source_dir/mautic.sql"
docker compose run --rm -T --no-deps snapshot-files -C /var/www/html -xf - <"$source_dir/mautic.tar"
docker compose run --rm -T --no-deps --entrypoint tar listmonk-init -C /setup -xf - <"$source_dir/listmonk-access.tar"
docker compose run --rm -T --no-deps --entrypoint tar listmonk -C /listmonk/uploads -xf - <"$source_dir/listmonk-uploads.tar"

echo 'Restored databases and engine files. Review credentials, consent and pending jobs offline before starting services.'
