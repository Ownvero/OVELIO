#!/bin/sh
# First private evaluation only. Run after verifying the archive against SHA256SUMS.
set -eu
umask 077
fail() { printf '%s\n' "$*" >&2; exit 1; }
[ "$#" -eq 2 ] || fail 'Usage: sh distribution/install-local.sh IMAGE.tar RUNTIME_GIT_SHA'
case "$1" in /*) image=$1;; *) image=$PWD/$1;; esac
[ -f "$image" ] || fail 'Image archive missing.'
case "$2" in *[!0-9a-f]*|'') fail 'Supply the full runtime revision.';; esac
[ "${#2}" -eq 40 ] || fail 'Expected a forty-character Git commit ID.'
cd "$(dirname "$0")/.."
[ ! -e .env ] && [ ! -L .env ] || fail 'Existing environment. Follow INSTALL.md for upgrades.'
[ -z "${COMPOSE_FILE:-}${COMPOSE_PROFILES:-}${SMTP_RELAY_HOST:-}" ] || fail 'Unset overrides and relay settings first.'
case "${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}" in unix://*) ;; *) fail 'A local Docker socket is required.';; esac
command -v openssl >/dev/null
docker compose version >/dev/null
arch=$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}')
case "$arch" in linux/amd64|linux/arm64) ;; *) fail 'Use a Linux AMD64 or ARM64 daemon.';; esac
tag=ovelio-local:3.1.0-internal.1
if docker image inspect "$tag" >/dev/null 2>&1; then
  fail 'Tag already present. Use an isolated clean host to preserve the earlier installation.'
fi
export OVELIO_BIND=127.0.0.1 MAILPIT_BIND=127.0.0.1
sh deploy/init-env.sh
docker compose -f compose.yaml config --quiet
project=$(docker compose -f compose.yaml config --format json | sed -n 's/^[[:space:]]*"name": "\([^"]*\)",*$/\1/p' | head -n 1)
[ -n "$project" ] || fail 'Cannot identify the Compose project.'
volumes=$(docker volume ls -q --filter "label=com.docker.compose.project=$project")
instances=$(docker ps -aq --filter "label=com.docker.compose.project=$project")
[ -z "$volumes$instances" ] || fail 'Project already exists. No services started.'
docker image load --input "$image"
[ "$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$tag")" = "$arch" ] || fail 'Image and daemon platforms differ.'
[ "$(docker image inspect --format '{{.Config.User}}' "$tag")" = node ] || fail 'Unexpected runtime user.'
docker image inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$tag" | grep -Fxq "OVELIO_COMMIT=$2" || fail 'Runtime revision mismatch.'
docker compose -f compose.yaml up --no-build -d --wait --wait-timeout 600
printf 'Check http://localhost:%s/api/health and sign in at /setup using the private .env file.\n' "${OVELIO_PORT:-3100}"
