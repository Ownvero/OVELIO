#!/usr/bin/env bash
# C17 / C29. Only on a disposable runner with empty workspaces and a fresh Docker daemon.
# Run from the candidate checkout. The only argument is the pinned earlier checkout.
set -euo pipefail
umask 077
previous=$(cd "${1:?Supply the previous checkout}" && pwd -P)
candidate=$(pwd -P)
old_sha=$(git -C "$previous" rev-parse HEAD)
new_sha=$(git rev-parse HEAD)
[[ "$old_sha" = 2118da80659f546c5af88ad0ddd8a5e803c1d027 && "$new_sha" != "$old_sha" ]]
[[ ! -e .env && ! -e "$previous/.env" && ! -e test-results ]]
[[ -z "${GITHUB_SHA:-}" || "$GITHUB_SHA" = "$new_sha" ]]
[[ -z "${OWNVERO_CRM_TEST_ORIGIN:-}${OWNVERO_CRM_TEST_PSQL:-}${OWNVERO_CRM_TEST_DOCKER:-}${OWNVERO_CRM_TEST_ASSET:-}${OWNVERO_CRM_TEST_HOOK:-}" ]]
command -v age-keygen >/dev/null
command -v age >/dev/null
scratch=$(mktemp -d "${RUNNER_TEMP:-/tmp}/ownvero-crm-rehearsal.XXXXXXXX")
export OWNVERO_CRM_RECOVERY_SCRATCH="$scratch"
export OWNVERO_CRM_TEST_ENV_FILE="$scratch/instance.env"
export COMPOSE_ENV_FILES="$OWNVERO_CRM_TEST_ENV_FILE"
export TMPDIR="$scratch"
project="ov-rehearsal-$(openssl rand -hex 8)"
export COMPOSE_PROJECT_NAME="$project"
export COMPOSE_FILE="$previous/compose.yaml"
cleanup() {
  local rc=$?
  if ((rc != 0)); then docker compose ps --all --format '{{.Service}} {{.Status}}' || true; fi
  # Only the randomly named disposable projects created below. Never prune a shared daemon.
  if [[ -f "$OWNVERO_CRM_TEST_ENV_FILE" ]]; then
    for instance in "$project" "$project-recovered" "$project-rollback"; do
      docker compose -p "$instance" down --volumes >/dev/null || rc=1
    done
  fi
  rm -rf "$scratch"
  if [[ -L test-results && "$(readlink test-results)" = "$scratch/receipts" ]]; then unlink test-results; fi
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
sh "$previous/deploy/init-env.sh" "$OWNVERO_CRM_TEST_ENV_FILE"
age-keygen -o "$scratch/identity" 2>/dev/null
recipient=$(age-keygen -y "$scratch/identity")
select_image() {
  export COMPOSE_FILE="$1/compose.yaml"
  export OWNVERO_CRM_COMMIT="$2"
  # Resolve and check the actual Compose settings before starting any service.
  docker compose config --format json | jq -e '
    .services as $s |
    ($s.gateway.ports[0].host_ip=="127.0.0.1" and $s.gateway.ports[0].published=="3100") and
    ($s.mailpit.ports[0].host_ip=="127.0.0.1" and $s.mailpit.ports[0].published=="8025") and
    ([$s.app.environment, $s.worker.environment, $s["smtp-policy"].environment] |
     all(.APP_ORIGIN=="http://localhost:3100" and .SMTP_GATEWAY_HOST=="smtp-policy" and
         .SMTP_RELAY_HOST=="mailpit" and .SMTP_RELAY_PORT=="1025" and .SMTP_RELAY_TLS=="local" and
         .SMTP_RELAY_USERNAME=="" and .SMTP_RELAY_PASSWORD=="" and
         (.STRIPE_SECRET_KEY // "")=="" and (.OWNVERO_CRM_MAUTIC_HOOKS // "")=="" and (.OWNVERO_CRM_MAUTIC_ASSETS // "")==""))' >/dev/null
}
build_image() {
  local image
  image=$(docker compose config --format json | jq -er '.services.app.image')
  if docker image inspect "$image" >/dev/null 2>&1; then
    echo 'Rehearsal requires unused application image tags.' >&2
    exit 1
  fi
  docker compose build app "$@"
}
start_stack() {
  docker compose up -d --no-build --wait --wait-timeout 600
  curl --fail --silent --show-error http://localhost:3100/api/health |
    jq -e --arg sha "$OWNVERO_CRM_COMMIT" '.status=="ready" and .mode=="deployment" and .storage=="postgresql" and .commit==$sha' >/dev/null
}
persisted() { node --import tsx test/integration/verify-state.ts persisted; }
snapshot() {
  node --import tsx test/recovery/verify-handoff.ts snapshot "$1" "$2" "$OWNVERO_CRM_COMMIT"
  (cd "$2" && sh deploy/encrypted-backup.sh backup "$scratch/$1" "$recipient")
  sh deploy/encrypted-backup.sh verify "$scratch/$1" "$scratch/identity"
  # The backup script restarts the writers. Verify that restart before taking the stack down.
  curl --fail --silent --show-error --retry-all-errors --retry 20 --retry-delay 2 http://localhost:3100/api/health >/dev/null
  persisted
  docker compose down
}
restore() {
  export COMPOSE_PROJECT_NAME="$project-$3"
  (cd "$2" && sh deploy/encrypted-backup.sh restore "$scratch/$1" "$scratch/identity")
  start_stack
  node --import tsx test/recovery/verify-handoff.ts restored "$1" "$2" "$OWNVERO_CRM_COMMIT"
  persisted
  docker compose down
}

echo 'C17 building the two distinct native images before creating any fixture records'
select_image "$previous" "$old_sha"
build_image
select_image "$candidate" "$new_sha"
build_image mautic-init
mkdir "$scratch/receipts"
ln -s "$scratch/receipts" test-results

echo 'C17 previous installation and pre-upgrade encrypted snapshot'
select_image "$previous" "$old_sha"
start_stack
node --import tsx --test --test-concurrency=1 test/integration/records.test.ts "$previous/test/integration/services.test.ts"
node_modules/.bin/playwright test test/e2e/console.spec.ts --grep 'tracking snippet' --trace off
snapshot previous "$previous"

echo 'C17 in-place upgrade using the existing project and database volumes'
select_image "$candidate" "$new_sha"
start_stack
persisted
snapshot candidate "$candidate"

echo 'C29 candidate recovery into a fresh project'
restore candidate "$candidate" recovered
echo 'C17 rollback using the previous checkout, previous images and pre-upgrade data only'
select_image "$previous" "$old_sha"
restore previous "$previous" rollback
echo 'C17 C29 clean install, in-place upgrade, encrypted recovery and previous-image rollback passed.'
