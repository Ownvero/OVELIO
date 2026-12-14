#!/bin/sh
# First private evaluation only. Run after verifying the archive against SHA256SUMS.
set -eu
umask 077
unset CDPATH
fail() { printf '%s\n' "$*" >&2; exit 1; }
[ "$#" -eq 2 ] || fail 'Usage: sh distribution/install-local.sh IMAGE.tar RUNTIME_GIT_SHA'
case "$1" in /*) image=$1;; *) image=$PWD/$1;; esac
[ -f "$image" ] || fail 'Image archive missing.'
case "$2" in *[!0-9a-f]*|'') fail 'Supply the full runtime revision.';; esac
[ "${#2}" -eq 40 ] || fail 'Expected a forty-character Git commit ID.'
cd "$(dirname "$0")/.."
[ ! -e .env ] && [ ! -L .env ] || fail 'Existing environment. Follow INSTALL.md for upgrades.'
[ -z "${COMPOSE_FILE:-}${COMPOSE_PROFILES:-}${SMTP_RELAY_HOST:-}" ] || fail 'Unset overrides and relay settings first.'
[ -z "${DOCKER_CONTEXT:-}${DOCKER_CONFIG:-}" ] || fail 'Unset Docker context and config overrides first.'
# Docker contexts can take precedence over DOCKER_HOST. Resolve once and pin
# every subsequent operation to the same local socket in a clean environment.
clean() { env -i HOME="$HOME" PATH="$PATH" "$@"; }
daemon=${DOCKER_HOST:-$(clean docker context inspect --format '{{.Endpoints.docker.Host}}')}
case "$daemon" in unix:///*) ;; *) fail 'A local Docker socket is required.';; esac
socket=${daemon#unix://}
[ -S "$socket" ] && [ ! -L "$socket" ] || fail 'A local Docker socket is required.'
local_docker() { clean DOCKER_HOST="$daemon" docker "$@"; }
compose() { local_docker compose --env-file .env -f compose.yaml "$@"; }

command -v openssl >/dev/null
local_docker compose version >/dev/null
arch=$(local_docker version --format '{{.Server.Os}}/{{.Server.Arch}}')
case "$arch" in linux/amd64|linux/arm64) ;; *) fail 'Use a Linux AMD64 or ARM64 daemon.';; esac
tag=ovelio-local:3.1.0-internal.1
tags=$(local_docker image ls --format '{{.Repository}}:{{.Tag}}' "$tag")
[ -z "$tags" ] || fail 'Tag already present. Use an isolated clean host to preserve the earlier installation.'

# No caller-supplied application settings or ports override the generated file.
clean sh deploy/init-env.sh
compose config --quiet
project=$(compose config --format json | sed -n 's/^[[:space:]]*"name": "\([^"]*\)",*$/\1/p' | head -n 1)
case "$project" in ''|*[!a-z0-9_-]*|-*|_*) fail 'Cannot identify the Compose project.';; esac
label="label=com.docker.compose.project=$project"
volumes=$(local_docker volume ls -q --filter "$label")
networks=$(local_docker network ls -q --filter "$label")
instances=$(local_docker ps -aq --filter "$label")
[ -z "$volumes$networks$instances" ] || fail 'Project already exists. No services started.'

# Docker permits pre-existing volumes without Compose labels. Check exact
# generated names too. A failed inventory command must stop the installation.
check_names() {
  [ -n "$2" ] || fail 'Missing Compose resource inventory.'
  for resource in $2; do
    case "$resource" in *[!a-z0-9_-]*) fail 'Unexpected Compose resource name.';; esac
    case "$1" in
      container) name=$project-$resource-1 ;;
      *) name=${project}_$resource ;;
    esac
    if printf '%s\n' "$3" | grep -Fxq "$name"; then
      fail "Existing $1 name. No services started."
    fi
  done
}
set -f
for kind in volume network container; do
  case "$kind" in
    volume) keys=$(compose config --volumes); names=$(local_docker volume ls --format '{{.Name}}') ;;
    network) keys=$(compose config --networks); names=$(local_docker network ls --format '{{.Name}}') ;;
    container) keys=$(compose config --services); names=$(local_docker ps --all --format '{{.Names}}') ;;
  esac
  check_names "$kind" "$keys" "$names"
done
local_docker image load --input "$image"
[ "$(local_docker image inspect --format '{{.Os}}/{{.Architecture}}' "$tag")" = "$arch" ] || fail 'Image and daemon platforms differ.'
[ "$(local_docker image inspect --format '{{.Config.User}}' "$tag")" = node ] || fail 'Unexpected runtime user.'
local_docker image inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$tag" | grep -Fxq "OVELIO_COMMIT=$2" || fail 'Runtime revision mismatch.'
compose up --no-build --no-recreate -d --wait --wait-timeout 600
printf 'Check http://localhost:3100/api/health and sign in at /setup using the private .env file.\n'
