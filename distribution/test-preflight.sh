#!/bin/sh
# Exercise a simulated CLI in a private copy. The socket has no listening server.
set -eu
umask 077
unset CDPATH
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
tmp=$(cd "$tmp" && pwd -P)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/distribution" "$tmp/bin"
cp distribution/install-local.sh "$tmp/distribution"
cp -r deploy compose.yaml "$tmp"
cd "$tmp"
touch example.tar
python3 -I -B -c 'import socket; socket.socket(socket.AF_UNIX).bind("probe.sock")'
cat >bin/docker <<'MOCK'
#!/bin/sh
set -eu
probe=$(cat scenario)
bad() { echo "$*" >unexpected; exit 1; }
[ -z "${DOCKER_CONTEXT:-}${DOCKER_CONFIG:-}${COMPOSE_ENV_FILES:-}${COMPOSE_DISABLE_ENV_FILE:-}${COMPOSE_PROJECT_NAME:-}" ] || bad 'CLI override leaked'
[ -z "${OVELIO_PORT:-}${MAILPIT_PORT:-}${OVELIO_ADMIN_PASSWORD:-}${STRIPE_SECRET_KEY:-}${APP_ORIGIN:-}" ] || bad 'Application override leaked'
if [ "$1 $2" = 'context inspect' ]; then
  if [ "$probe" = remote ]; then echo ssh://example.invalid; else echo "unix://$PWD/probe.sock"; fi
  exit 0
fi
[ "$DOCKER_HOST" = "unix://$PWD/probe.sock" ] || bad 'Wrong daemon'
case "$1 $2" in
  'compose version') ;;
  'version --format') echo linux/amd64 ;;
  'image ls') if [ "$probe" = tag ]; then echo 'ovelio-local:3.1.0-internal.1'; fi ;;
  'compose --env-file')
    [ "$3 $4 $5" = '.env -f compose.yaml' ] || bad 'Wrong configuration'
    case "$6 $7" in
      'config --quiet') ;;
      'config --format') echo '  "name": "private-rehearsal",' ;;
      'config --networks') echo edge ;;
      'config --volumes') echo ovelio-data ;;
      'config --services') echo app ;;
      'up --no-build')
        [ "$probe" = valid ] && [ "$8" = --no-recreate ] || bad 'Unexpected startup'
        echo simulated >ready ;;
      *) bad 'Unexpected Compose call' ;;
    esac ;;
  'volume ls'|'network ls'|'ps -aq')
    if [ "$probe" = "label-$1" ]; then echo existing; fi
    if [ "$3" = --format ]; then
      case "$1:$probe" in
        volume:volume) echo private-rehearsal_ovelio-data ;;
        network:network) echo private-rehearsal_edge ;;
        network:failed) echo 'Inventory failed' >&2; exit 1 ;;
        *) echo private-rehearsal_unrelated ;;
      esac
    fi ;;
  'ps --all') if [ "$probe" = container ]; then echo private-rehearsal-app-1; fi ;;
  'image load') [ "$probe" = valid ] || bad 'Unexpected image load' ;;
  'image inspect')
    case "$4" in
      *Architecture*) echo linux/amd64 ;;
      *User*) echo node ;;
      *Config.Env*) echo 'OVELIO_COMMIT=0123456789abcdef0123456789abcdef01234567' ;;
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
export OVELIO_PORT=7000 MAILPIT_PORT=7000 APP_ORIGIN=https://example.invalid
export OVELIO_ADMIN_PASSWORD=inherited STRIPE_SECRET_KEY=inherited
hash=0123456789abcdef0123456789abcdef01234567
count=0
probe() {
  echo "$1" >scenario
  if sh distribution/install-local.sh example.tar "${3:-$hash}" >output 2>&1; then exit 1; fi
  grep -Fq "$2" output || { echo "Wrong refusal for $1" >&2; exit 1; }
  test ! -e unexpected && test ! -e ready || exit 1
  if [ -e .env ]; then mv .env "$1.env"; fi
  count=$((count + 1))
}
probe revision 'full runtime revision' HEAD
DOCKER_HOST=tcp://example.invalid probe tcp 'local Docker socket'
DOCKER_HOST="unix://$PWD/example.tar" probe regular 'local Docker socket'
DOCKER_CONTEXT=remote probe context 'Unset Docker context'
DOCKER_CONFIG=/tmp/other probe config 'Unset Docker context'
DOCKER_HOST='' probe remote 'local Docker socket'
SMTP_RELAY_HOST=example.invalid probe relay 'Unset overrides'
probe tag 'Tag already present'
for resource in volume network ps; do probe "label-$resource" 'Project already exists'; done
for resource in volume network container; do probe "$resource" "Existing $resource name"; done
probe failed 'Inventory failed'
echo sentinel >.env
probe existing 'Existing environment'
grep -Fxq sentinel existing.env
echo valid >scenario
DOCKER_HOST='' sh distribution/install-local.sh example.tar "$hash" >output 2>&1
test ! -e unexpected && test -f ready || exit 1
grep -Fxq 'OVELIO_PORT=3100' .env
grep -Fxq 'MAILPIT_PORT=8025' .env
grep -Fxq 'APP_ORIGIN=http://localhost:3100' .env
grep -Eq '^OVELIO_ADMIN_PASSWORD=[0-9a-f]{32}$' .env
if grep -Fq inherited .env; then exit 1; fi
printf '%s refusal checks and one isolated simulated installation passed. No Docker resources used.\n' "$count"
