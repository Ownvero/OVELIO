#!/bin/sh
# C29. Reproduce the old nested anonymous mount layout with disposable volumes.
# Only the existing Listmonk image is needed for its shell and tar utilities.
set -eu
umask 077
dir=$(mktemp -d "${TMPDIR:-/tmp}/ownvero-crm-media.XXXXXXXX")
project="ownvero-crm-media-$(openssl rand -hex 8)"
export COMPOSE_PROJECT_NAME="$project"
export COMPOSE_FILE="$PWD/compose.yaml:$dir/probe.yaml"
export COMPOSE_ENV_FILES="$dir/probe.env"
sh deploy/init-env.sh "$dir/probe.env" >/dev/null
cleanup() {
  docker compose -p "$project-restore" down --volumes >/dev/null
  docker compose -p "$project" down --volumes >/dev/null
  rm -rf "$dir"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
touch "$dir/probe.yaml"
image=$(docker compose config --images listmonk | grep '^listmonk/listmonk:' | head -1)
[ -n "$image" ]
cat >"$dir/probe.yaml" <<YAML
services:
  mautic:
    image: $image
    restart: 'no'
    volumes: !override
      - mautic-config:/var/www/html/config
      - mautic-media:/var/www/html/docroot/media
      - /var/www/html/docroot/media/files
      - /var/www/html/docroot/media/images
    entrypoint: [sh, -ec]
    command:
      - |
        cd /var/www/html
        echo config >config/local.php
        echo image >docroot/media/images/probe.png
        echo attachment >docroot/media/files/probe.txt
        chown 33:33 docroot/media/files/probe.txt
YAML
docker compose up --no-deps --no-start listmonk
docker compose up --no-deps --exit-code-from mautic mautic
sh deploy/backup-mautic-files.sh >"$dir/mautic.tar"
# Restore into different, fresh named volumes. No original mount is reused.
export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME}-restore"
docker compose run --rm -T --no-deps snapshot-files -C /var/www/html -xf - <"$dir/mautic.tar"
docker compose run --rm -T --no-deps --entrypoint sh snapshot-files -ec '
  cd /var/www/html
  test "$(cat config/local.php)" = config
  test "$(cat docroot/media/images/probe.png)" = image
  test "$(cat docroot/media/files/probe.txt)" = attachment
  test "$(stat -c "%u:%g" docroot/media/files/probe.txt)" = 33:33
'
echo 'C29 PASS: media from anonymous child mounts restored to separate named volumes with matching owner.'
