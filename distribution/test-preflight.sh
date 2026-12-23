#!/bin/sh
# Exercise a simulated CLI in a private copy. The socket has no listening server.
set -eu
umask 077
unset CDPATH
case "$#" in
  0) arch=amd64; hash=0123456789abcdef0123456789abcdef01234567; image=example.tar ;;
  3)
    case "$1" in /*) image=$1;; *) image=$PWD/$1;; esac
    case "$2" in amd64|arm64) arch=$2;; *) exit 2;; esac
    hash=$3 ;;
  *) echo 'Usage: sh distribution/test-preflight.sh [IMAGE.tar amd64|arm64 RUNTIME_GIT_SHA]' >&2; exit 2 ;;
esac
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
tmp=$(cd "$tmp" && pwd -P)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/distribution" "$tmp/bin"
cp distribution/install-local.sh "$tmp/distribution"
cp -r deploy compose.yaml "$tmp"
record=docs/release/evidence/remediation/assembled-$arch.json
mkdir -p "$tmp/docs/release/evidence/remediation"
if [ "$#" -eq 3 ]; then cp "$record" "$tmp/$record"; fi
cd "$tmp"
echo "linux/$arch" >platform
printf '%s\n' "$hash" >runtime
if [ "$#" -eq 0 ]; then
  # A fixed, test-only byte string and digests. Never import it into Docker.
  printf 'test-only' >example.tar
  python3 -I -B - "$record" "$hash" <<'PY'
import hashlib, json, sys
with open(sys.argv[1], "x") as target:
    json.dump({"size": 9, "sha256": "sha256:" + hashlib.sha256(b"test-only").hexdigest(),
               "revision": sys.argv[2], "platform": {"architecture": "amd64", "os": "linux"},
               "tag": "ownvero-crm-local:3.1.0-internal.2", "applicationConfig": "sha256:" + "a"*64,
               "applicationManifest": "sha256:" + "b"*64}, target)
PY
fi
python3 -I -B - "$record" <<'PY'
import json, pathlib, sys
record = json.loads(pathlib.Path(sys.argv[1]).read_text())
pathlib.Path("expected-id").write_text(record["applicationConfig"])
pathlib.Path("expected-sha").write_text(record["sha256"])
PY
python3 -I -B -c 'import socket; socket.socket(socket.AF_UNIX).bind("probe.sock")'
cat >bin/docker <<'MOCK'
#!/bin/sh
set -eu
probe=$(cat scenario)
bad() { echo "$*" >unexpected; exit 1; }
[ -z "${DOCKER_CONTEXT:-}${DOCKER_CONFIG:-}${COMPOSE_ENV_FILES:-}${COMPOSE_DISABLE_ENV_FILE:-}${COMPOSE_PROJECT_NAME:-}" ] || bad 'CLI override leaked'
[ -z "${OWNVERO_CRM_PORT:-}${MAILPIT_PORT:-}${OWNVERO_CRM_ADMIN_PASSWORD:-}${STRIPE_SECRET_KEY:-}${APP_ORIGIN:-}" ] || bad 'Application override leaked'
if [ "$1 $2" = 'context inspect' ]; then
  if [ "$probe" = remote ]; then echo ssh://example.invalid; else echo "unix://$PWD/probe.sock"; fi
  exit 0
fi
[ "$DOCKER_HOST" = "unix://$PWD/probe.sock" ] || bad 'Wrong daemon'
case "$1 $2" in
  'compose version') ;;
  'version --format') cat platform ;;
  'image ls')
    case "$probe:$5" in
      tag:ownvero-crm-local:*|engine-tag:ownvero-crm-mautic-local:*) echo "$5" ;;
    esac ;;
  'compose --env-file')
    [ "$3 $4 $5" = '.env -f compose.yaml' ] || bad 'Wrong configuration'
    case "$6 $7" in
      'config --quiet') ;;
      'config --format')
        if [ "$probe" = missing-project ]; then
          echo '{"volumes":{"sample":{"name":"wrong-project"}}}'
        else
          echo '{"volumes":{"sample":{"name":"wrong-project"}},"name":"private-rehearsal"}'
        fi ;;
      'config --networks') echo edge ;;
      'config --volumes') echo ownvero-crm-data ;;
      'config --services') echo app ;;
      'build mautic-init')
        [ -f loaded ] || bad 'Engine build before application checks'
        if [ "$probe" = build ]; then echo 'Build failed' >&2; exit 1; fi
        [ "$probe" = valid ] || bad 'Unexpected engine build'
        echo simulated >built ;;
      'up --no-build')
        [ -f built ] || bad 'Mautic build missing'
        [ "$probe" = valid ] && [ "$8" = --no-recreate ] || bad 'Unexpected startup'
        echo simulated >ready ;;
      *) bad 'Unexpected Compose call' ;;
    esac ;;
  'volume ls'|'network ls'|'ps -aq')
    if [ "$probe" = "label-$1" ]; then echo existing; fi
    if [ "$3" = --format ]; then
      case "$1:$probe" in
        volume:volume) echo private-rehearsal_ownvero-crm-data ;;
        network:network) echo private-rehearsal_edge ;;
        network:failed) echo 'Inventory failed' >&2; exit 1 ;;
        *) echo private-rehearsal_unrelated ;;
      esac
    fi ;;
  'ps --all') if [ "$probe" = container ]; then echo private-rehearsal-app-1; fi ;;
  'image load')
    case "$probe" in valid|wrong-id|build) ;; *) bad 'Unexpected image load';; esac
    [ "$3" = --input ] && [ -f "$4" ] || bad 'Missing checked archive'
    actual=$(sha256sum <"$4")
    [ "sha256:${actual%% *}" = "$(cat expected-sha)" ] || bad 'Wrong loaded bytes'
    echo simulated >loaded ;;
  'image inspect')
    case "$4" in
      *Architecture*) cat platform ;;
      '{{.Id}}') if [ "$probe" = wrong-id ]; then echo 'sha256:0000000000000000000000000000000000000000000000000000000000000000'; else cat expected-id; fi ;;
      *User*) echo node ;;
      *Config.Env*) echo "OWNVERO_CRM_COMMIT=$(cat runtime)" ;;
      *) bad 'Unexpected inspection' ;;
    esac ;;
  *) bad 'Disallowed call' ;;
esac
MOCK
chmod +x bin/docker
export PATH="$tmp/bin:$PATH" DOCKER_HOST="unix://$PWD/probe.sock"
[ "$(command -v docker)" = "$tmp/bin/docker" ] || exit 1
unset COMPOSE_FILE COMPOSE_PROFILES SMTP_RELAY_HOST DOCKER_CONTEXT DOCKER_CONFIG
# These must neither reach Docker nor replace the operator's private file.
export COMPOSE_ENV_FILES=foreign.env COMPOSE_DISABLE_ENV_FILE=true COMPOSE_PROJECT_NAME=other
export OWNVERO_CRM_PORT=7000 MAILPIT_PORT=7000 APP_ORIGIN=https://example.invalid
export OWNVERO_CRM_ADMIN_PASSWORD=inherited STRIPE_SECRET_KEY=inherited
count=0
probe() {
  echo "$1" >scenario
  if sh distribution/install-local.sh "$image" "${3:-$hash}" >output 2>&1; then exit 1; fi
  grep -Fq "$2" output || { echo "Wrong refusal for $1" >&2; exit 1; }
  test ! -e unexpected && test ! -e ready || exit 1
  case "$1" in
    revision-*|archive-*|record-*) test ! -e .env && test ! -e loaded || exit 1 ;;
    wrong-id|build) test -f loaded && test ! -e built; mv loaded "$1.loaded" ;;
  esac
  if [ -e .env ]; then mv .env "$1.env"; fi
  count=$((count + 1))
}
if [ "$#" -eq 0 ]; then
  probe revision 'full runtime revision' HEAD
  probe revision-different 'Runtime revision differs' ffffffffffffffffffffffffffffffffffffffff
  printf 'same-size' >example.tar
  probe archive-different 'archive SHA-256 mismatch'
  printf 'other' >example.tar
  probe archive-size 'archive size differs'
  printf 'test-only' >example.tar
  mv "$record" trusted-record
  probe record-missing 'Missing trusted image record'
  printf '{"tag":"duplicate","tag":"unexpected"}' >"$record"
  probe record-invalid 'Invalid trusted image record'
  sed 's/amd64/arm64/g' trusted-record >"$record"
  probe record-arch 'Platform or tag differs'
  mv trusted-record "$record"
  probe wrong-id 'Loaded image ID mismatch'
  DOCKER_HOST=tcp://example.invalid probe tcp 'local Docker socket'
  DOCKER_HOST="unix://$PWD/example.tar" probe regular 'local Docker socket'
  DOCKER_CONTEXT=remote probe context 'Unset Docker context'
  DOCKER_CONFIG=/tmp/other probe config 'Unset Docker context'
  DOCKER_HOST='' probe remote 'local Docker socket'
  SMTP_RELAY_HOST=example.invalid probe relay 'Unset overrides'
  probe tag 'Tag already present'
  probe engine-tag 'Mautic tag already present'
  probe build 'Build failed'
  probe missing-project 'Cannot identify the Compose project.'
  for resource in volume network ps; do probe "label-$resource" 'Project already exists'; done
  for resource in volume network container; do probe "$resource" "Existing $resource name"; done
  probe failed 'Inventory failed'
  echo sentinel >.env
  probe existing 'Existing environment'
  grep -Fxq sentinel existing.env
fi
echo valid >scenario
DOCKER_HOST='' sh distribution/install-local.sh "$image" "$hash" >output 2>&1 || { cat output >&2; exit 1; }
test ! -e unexpected && test -f loaded && test -f built && test -f ready || exit 1
grep -Fxq 'OWNVERO_CRM_PORT=3100' .env
grep -Fxq 'MAILPIT_PORT=8025' .env
grep -Fxq 'APP_ORIGIN=http://localhost:3100' .env
grep -Eq '^OWNVERO_CRM_ADMIN_PASSWORD=[0-9a-f]{32}$' .env
if grep -Fq inherited .env; then exit 1; fi
if [ "$#" -eq 3 ]; then
  printf 'Checked %s %s %s with simulated Docker. No image was loaded.\n' "$arch" "$hash" "$(cat expected-sha)"
else
  printf '%s refusal checks and one isolated simulated installation passed. No Docker resources used.\n' "$count"
fi
