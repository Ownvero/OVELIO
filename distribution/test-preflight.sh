#!/bin/sh
# Check local installation refusal paths in a temporary copy. No containers are started.
set -eu
umask 077
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/distribution" "$tmp/bin"
cp distribution/install-local.sh "$tmp/distribution"
cp -r deploy compose.yaml "$tmp"
cd "$tmp"
touch example.tar
cat >bin/docker <<'SH'
#!/bin/sh
case "$1 $2" in
  'compose version') exit 0 ;;
  'version --format') echo linux/amd64 ;;
  'image inspect') [ "$PROBE" = tag ] ;;
  'compose -f') echo '  "name": "private-rehearsal",' ;;
  'volume ls') if [ "$PROBE" = existing ]; then echo old-data; fi ;;
  'ps -aq') exit 0 ;;
  *) echo 'Disallowed call' >unexpected; exit 1 ;;
esac
SH
chmod +x bin/docker
export PATH="$tmp/bin:$PATH" DOCKER_HOST=unix:///tmp/unused.sock
unset COMPOSE_FILE COMPOSE_PROFILES SMTP_RELAY_HOST
probe() {
  if sh distribution/install-local.sh example.tar "$1" >output 2>&1; then exit 1; fi
  grep -Fq "$2" output
  test ! -e unexpected
}
hash=0123456789abcdef0123456789abcdef01234567
probe HEAD 'full runtime revision'
DOCKER_HOST=tcp://example.invalid probe "$hash" 'local Docker socket'
SMTP_RELAY_HOST=example.invalid probe "$hash" 'Unset overrides'
PROBE=tag probe "$hash" 'Tag already present'
PROBE=existing probe "$hash" 'Project already exists'
probe "$hash" 'Existing environment'
echo 'Six preflight refusal checks passed using a simulated CLI. No services launched.'
