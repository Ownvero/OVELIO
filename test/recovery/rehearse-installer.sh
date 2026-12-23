#!/usr/bin/env bash
# C17. A clean, native installation on a disposable GitHub-hosted runner only.
# Requires npm ci in the candidate checkout. No installed image or archive gets published.
set -euo pipefail
umask 077
[[ ${CI:-} == true && ${GITHUB_ACTIONS:-} == true && ${RUNNER_ENVIRONMENT:-} == github-hosted && ${RUNNER_OS:-} == Linux ]] ||
  { echo 'A disposable GitHub-hosted Linux runner is required.' >&2; exit 1; }
[[ ${GITHUB_SHA:-} =~ ^[a-f0-9]{40}$ && "$GITHUB_SHA" == "$(git rev-parse HEAD)" ]]
[[ -x node_modules/.bin/tsx && ! -e .env && ! -L .env ]]
case "${RUNNER_ARCH:-}/$(uname -m)" in
  X64/x86_64) arch=amd64 ;;
  ARM64/aarch64) arch=arm64 ;;
  *) echo 'Runner and host architecture must match.' >&2; exit 1 ;;
esac
clean() { env -i HOME="$HOME" PATH="$PATH" "$@"; }
[[ "$(clean docker context inspect --format '{{.Endpoints.docker.Host}}')" == unix:///var/run/docker.sock ]]
[[ "$(clean docker version --format '{{.Server.Os}}/{{.Server.Arch}}')" == "linux/$arch" ]]
root=$(pwd -P)
scratch=$(mktemp -d "${RUNNER_TEMP:?}/ownvero-crm-install.XXXXXXXX")
project="ov-installer-$(openssl rand -hex 8)"
target="$scratch/$project"
tag=ownvero-crm-local:3.1.0-internal.2
installed=false
builder=false
cleanup() {
  local rc=$?
  if [[ "$builder" == true ]]; then clean docker buildx rm "$project" >/dev/null || rc=1; fi
  if [[ "$installed" == true ]]; then
    (cd "$target" && clean docker compose -p "$project" down --volumes >/dev/null) || rc=1
  fi
  rm -rf "$scratch"
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
mkdir "$target"
# Exclude any shipping receipts from the temporary source tree. The checkout stays untouched.
git archive "$GITHUB_SHA" -- . ':(exclude)docs/release/evidence/remediation/assembled-*.json' |
  tar -xf - -C "$target"
cd "$target"
archive="$scratch/application.tar"
metadata="$scratch/build.json"
# Classic Docker storage does not support an explicit Docker tar destination.
# A dedicated native BuildKit builder exports to disk without importing the runtime tag.
clean docker buildx create --driver docker-container --name "$project" \
  --driver-opt image=moby/buildkit:v0.35.2@sha256:806a47f64ca083ba5729962932a9a5221cce2caf09948e20e671161835091f0c
builder=true
clean docker buildx build --builder "$project" --platform "linux/$arch" --provenance=false --tag "$tag" \
  --build-arg "OWNVERO_CRM_COMMIT=$GITHUB_SHA" --output "type=docker,dest=$archive" --metadata-file "$metadata" .
clean docker buildx rm "$project"
builder=false
# Bind this test-only receipt to actual bytes and image metadata. Never copy it back to the repository.
clean python3 -I -B - "$archive" "$metadata" "$arch" "$tag" "$GITHUB_SHA" <<'PY'
import hashlib, json, pathlib, re, sys, tarfile

archive, metadata, arch, tag, revision = sys.argv[1:]
build = json.loads(pathlib.Path(metadata).read_bytes())

def digest(data):
    return "sha256:" + hashlib.sha256(data).hexdigest()

with tarfile.open(archive, "r:") as image:
    def read(name):
        item = image.getmember(name)
        if not item.isfile() or item.size > 4 * 1024 * 1024:
            sys.exit("Invalid image metadata member.")
        return image.extractfile(item).read()

    [entry] = json.loads(read("manifest.json"))
    if entry["RepoTags"] not in ([tag], ["docker.io/library/" + tag]):
        sys.exit("Unexpected Docker archive tags.")
    config = read(entry["Config"])
    runtime = json.loads(config)
    config_id = digest(config)
    if (runtime["os"], runtime["architecture"], runtime["config"]["User"]) != ("linux", arch, "node"):
        sys.exit("Unexpected runtime platform or user.")
    if "OWNVERO_CRM_COMMIT=" + revision not in runtime["config"]["Env"]:
        sys.exit("Incorrect build revision.")
    if build.get("containerimage.config.digest", config_id) != config_id:
        sys.exit("Build metadata and archive configuration disagree.")
    manifest_id = build.get("containerimage.digest")
    if "index.json" in image.getnames():
        [manifest] = json.loads(read("index.json"))["manifests"]
        blob = read("blobs/" + manifest["digest"].replace(":", "/"))
        if digest(blob) != manifest["digest"] or json.loads(blob)["config"]["digest"] != config_id:
            sys.exit("Incorrect image manifest or configuration reference.")
        if manifest_id is not None and manifest_id != manifest["digest"]:
            sys.exit("Build metadata and archive manifest disagree.")
        manifest_id = manifest["digest"]
    if not re.fullmatch("sha256:[0-9a-f]{64}", manifest_id or ""):
        sys.exit("Missing native build manifest digest.")

with open(archive, "rb") as source:
    checksum = "sha256:" + hashlib.file_digest(source, "sha256").hexdigest()
record = dict(revision=revision, platform=dict(os="linux", architecture=arch), tag=tag,
              size=pathlib.Path(archive).stat().st_size, sha256=checksum,
              applicationConfig=config_id, applicationManifest=manifest_id)
folder = pathlib.Path("docs/release/evidence/remediation")
folder.mkdir(parents=True, exist_ok=True)
with (folder / ("assembled-" + arch + ".json")).open("x") as output:
    json.dump(record, output)
print("Native installer rehearsal", arch, revision, checksum, config_id, manifest_id)
PY
clean sh distribution/install-local.sh "$archive" "$GITHUB_SHA"
installed=true
clean "$root/node_modules/.bin/tsx" "$root/test/recovery/verify-installer.ts" "$GITHUB_SHA" "$project"
