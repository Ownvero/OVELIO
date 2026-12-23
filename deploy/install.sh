#!/bin/sh
# Local, first installation only. Never point a rehearsal at existing data.
set -eu
umask 077
cd "$(dirname "$0")/.."
command -v openssl >/dev/null
docker compose version >/dev/null
docker info >/dev/null
if [ -e .env ] || [ -L .env ]; then
  echo 'An environment file already exists. Use the documented upgrade or resume procedure in docs/release/INSTALL.md.' >&2
  exit 1
fi
daemon=${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}
case "$daemon" in unix://*) ;; *) echo 'Use a local Docker socket.' >&2; exit 1;; esac
if [ -n "${COMPOSE_FILE:-}" ] || [ -n "${COMPOSE_PROFILES:-}" ] || [ -n "${SMTP_RELAY_HOST:-}" ]; then
  echo 'Choose a local Docker daemon and the repository Compose configuration.' >&2
  exit 1
fi
sh deploy/init-env.sh
docker compose -f compose.yaml config --quiet
project=$(docker compose -f compose.yaml config --format json | sed -n 's/^[[:space:]]*"name": "\([^"]*\)",*$/\1/p' | head -n 1)
if [ -z "$project" ] || [ -n "$(docker volume ls -q --filter "label=com.docker.compose.project=$project")" ]; then
  echo 'Check the project name and existing volumes before resuming. No services started.' >&2
  exit 1
fi
if command -v git >/dev/null && git rev-parse --verify HEAD >/dev/null 2>&1; then
  OWNVERO_CRM_COMMIT=$(git rev-parse HEAD)
  export OWNVERO_CRM_COMMIT
fi
docker compose -f compose.yaml build app mautic-init
docker compose -f compose.yaml up -d --wait --wait-timeout 600
printf 'Open http://localhost:%s/setup and sign in with the private credentials in .env. Local mail goes to Mailpit.\n' "${OWNVERO_CRM_PORT:-3100}"
