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
command -v python3 >/dev/null || fail 'Python 3 is required to read the release record.'
clean sha256sum --version | grep -Fq 'GNU coreutils' || fail 'GNU coreutils sha256sum is required.'
local_docker compose version >/dev/null
arch=$(local_docker version --format '{{.Server.Os}}/{{.Server.Arch}}')
case "$arch" in linux/amd64|linux/arm64) ;; *) fail 'Use a Linux AMD64 or ARM64 daemon.';; esac
tag=ownvero-crm-local:3.1.0-internal.2
tags=$(local_docker image ls --format '{{.Repository}}:{{.Tag}}' "$tag")
[ -z "$tags" ] || fail 'Tag already present. Use an isolated clean host to preserve the earlier installation.'

mautic_tag=ownvero-crm-mautic-local:7.2.4-apache-2.4.72-deb12u1
mautic_tags=$(local_docker image ls --format '{{.Repository}}:{{.Tag}}' "$mautic_tag")
[ -z "$mautic_tags" ] || fail 'Mautic tag already present. Preserve the earlier installation.'

# The authenticated source package supplies the trust anchor. Refuse other
# tarballs before Docker can import any additional names from an archive.
record=docs/release/evidence/remediation/assembled-${arch#linux/}.json
[ -f "$record" ] && [ ! -L "$record" ] || fail 'Missing trusted image record.'
trusted=$(clean python3 -I -B - "$record" "$arch" "$tag" "$2" "$image" <<'PY'
import json, os, re, sys

def unique(pairs):
    if len(dict(pairs)) != len(pairs):
        raise ValueError("duplicate key")
    return dict(pairs)

path, platform, tag, revision, image = sys.argv[1:]
try:
    with open(path, encoding="utf-8") as source:
        data = json.load(source, object_pairs_hook=unique)
    if data["revision"] != revision:
        sys.exit("Runtime revision differs from the release record.")
    target = data["platform"]
    if (target["os"], target["architecture"]) != tuple(platform.split("/")) or data["tag"] != tag:
        sys.exit("Platform or tag differs from the release record.")
    if type(data["size"]) is not int or data["size"] <= 0 or os.stat(image).st_size != data["size"]:
        sys.exit("Image archive size differs from the release record.")
    fields = [data[key] for key in ("sha256", "applicationConfig", "applicationManifest")]
    if not all(re.fullmatch(r"sha256:[0-9a-f]{64}", value) for value in fields):
        raise ValueError("digest")
    print(*fields)
except (ValueError, OSError, KeyError, TypeError):
    sys.exit("Invalid trusted image record.")
PY
)
# Load exactly the bytes checked, even if the supplied path is replaced while
# preflight runs. A private copy needs one archive's worth of free space.
stage=$(clean mktemp -d)
trap 'rm -f "$stage/image.tar"; rmdir "$stage"' EXIT
trap 'exit 1' HUP INT TERM
clean cp --reflink=auto -- "$image" "$stage/image.tar"
actual=$(clean sha256sum <"$stage/image.tar")
[ "sha256:${actual%% *}" = "${trusted%% *}" ] || fail 'Image archive SHA-256 mismatch.'

# No caller-supplied application settings or ports override the generated file.
clean sh deploy/init-env.sh
compose config --quiet
project=$(compose config --format json | clean python3 -I -B -c '
import json, re, sys
try:
    value = json.load(sys.stdin)["name"]
    if isinstance(value, str) and re.fullmatch("[a-z0-9][a-z0-9_-]*", value):
        print(value)
except (KeyError, TypeError, ValueError):
    pass
')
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
local_docker image load --input "$stage/image.tar"
# Classic and containerd-backed stores can expose different image identities.
ids=${trusted#* }
loaded=$(local_docker image inspect --format '{{.Id}}' "$tag")
[ "$loaded" = "${ids%% *}" ] || [ "$loaded" = "${ids#* }" ] || fail 'Loaded image ID mismatch.'
[ "$(local_docker image inspect --format '{{.Os}}/{{.Architecture}}' "$tag")" = "$arch" ] || fail 'Image and daemon platforms differ.'
[ "$(local_docker image inspect --format '{{.Config.User}}' "$tag")" = node ] || fail 'Unexpected runtime user.'
local_docker image inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$tag" | grep -Fxq "OWNVERO_CRM_COMMIT=$2" || fail 'Runtime revision mismatch.'
# The private tar covers the application. Build the shared Mautic image from
# its pinned base and verified Debian packages before starting any service.
compose build mautic-init
[ "$(local_docker image inspect --format '{{.Os}}/{{.Architecture}}' "$mautic_tag")" = "$arch" ] || fail 'Mautic and daemon platforms differ.'
compose up --no-build --no-recreate -d --wait --wait-timeout 600
printf 'Check http://localhost:3100/api/health and sign in at /setup using the private .env file.\n'
