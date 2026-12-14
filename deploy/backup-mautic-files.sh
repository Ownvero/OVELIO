#!/bin/sh
# Read the actual web container's mounts, including anonymous image-declared
# volumes on older installations. Never reconstruct these from the YAML.
set -eu
web=$(docker compose ps --all --quiet mautic)
helper=$(docker compose images --quiet listmonk)
if [ -z "$web" ] || [ -z "$helper" ]; then
  echo 'The Mautic and Listmonk containers must still exist. Back up before removing or recreating them.' >&2
  exit 1
fi
exec docker run --rm --read-only --network none --volumes-from "$web:ro" \
  --entrypoint tar "$helper" -C /var/www/html -cf - config docroot/media
