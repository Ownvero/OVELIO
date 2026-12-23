#!/usr/bin/env bash
# C19. Run on a clean CI host after building both native local images.
set -euo pipefail
umask 077
out=${1:?Supply a new output directory}
mkdir "$out"
scratch=$(mktemp -d "${RUNNER_TEMP:-/tmp}/ownvero-crm-trivy.XXXXXXXX")
trap 'rm -rf "$scratch"' EXIT
case "$(uname -m)" in
  x86_64) arch=amd64; suffix=64bit; digest=c9504e6ff8184b91e8e7266c84ad8538f76347f1e5488e07cb083855883cd9a6 ;;
  aarch64) arch=arm64; suffix=ARM64; digest=fd74c0251b136a68532f1cdbe38c3a52c2da1b4f11b0b81f643babfbc36ca595 ;;
  *) echo 'A native Linux AMD64 or ARM64 host is required.' >&2; exit 1 ;;
esac
curl --proto '=https' --proto-redir '=https' --fail --location --silent --show-error --retry 3 \
  "https://github.com/aquasecurity/trivy/releases/download/v0.77.0/trivy_0.77.0_Linux-$suffix.tar.gz" -o "$scratch/trivy.tar.gz"
printf '%s  %s\n' "$digest" "$scratch/trivy.tar.gz" | sha256sum -c -
tar -xzf "$scratch/trivy.tar.gz" -C "$scratch" trivy
scan() { "$scratch/trivy" --cache-dir "$scratch/cache" "$@"; }
: >"$scratch/empty.ignore"
scan image --download-db-only
scan --version | tee "$out/database.txt"
sha256sum "$scratch/cache/db/trivy.db" | cut -d ' ' -f 1 >"$out/database.sha256"
# Keep only public image references. Never write interpolated environment variables to a report.
docker compose config --format json | jq -e '.services | map_values(.image)' >"$scratch/images.json"
printf 'Service\tArchitecture\tCritical\tHigh\tMedium\tLow\tUnknown\tImage ID\n' >"$out/findings.tsv"
for service in app mautic ownvero-crm-db mautic-db listmonk umami gateway mailpit; do
  image=$(jq -er --arg name "$service" '.[$name]' "$scratch/images.json")
  case "$service" in
    app) [[ "$image" == ownvero-crm-local:* ]] ;;
    mautic) [[ "$image" == ownvero-crm-mautic-local:7.2.4-apache-2.4.72-deb12u1 ]] ;;
    *)
      [[ "$image" =~ @sha256:[a-f0-9]{64}$ ]]
      docker pull "$image" ;;
  esac
  [[ "$(docker image inspect --format '{{.Architecture}}' "$image")" == "$arch" ]]
  id=$(docker image inspect --format '{{.Id}}' "$image")
  report="$out/$service.json"
  scan image --image-src docker --scanners vuln --offline-scan --skip-db-update --ignorefile "$scratch/empty.ignore" \
    --list-all-pkgs --parallel 2 --timeout 15m --format json --output "$report" "$image"
  jq -e --arg id "$id" '.Metadata.ImageID==$id and ([.Results[]?.Packages[]?] | length > 0)' "$report" >/dev/null
  scan convert --format cyclonedx --output "$out/$service.cdx.json" "$report"
  jq -e '.bomFormat=="CycloneDX" and (.components | length > 0)' "$out/$service.cdx.json" >/dev/null
  jq -r --arg service "$service" --arg arch "$arch" '
    [.Results[]?.Vulnerabilities[]?.Severity] as $rows |
    [$service, $arch, (["CRITICAL","HIGH","MEDIUM","LOW","UNKNOWN"][] as $s | [$rows[] | select(.==$s)] | length), .Metadata.ImageID] |
    @tsv' "$report" >>"$out/findings.tsv"
  tail -n 1 "$out/findings.tsv"
done
if [[ -n "${GITHUB_STEP_SUMMARY:-}" ]]; then
  { echo '### Native Trivy findings'; echo '~~~'; cat "$out/findings.tsv"; echo '~~~'; } >> "$GITHUB_STEP_SUMMARY"
fi
if awk 'NR>1 && ($3>0 || $4>0) {block=1} END{exit !block}' "$out/findings.tsv"; then
  echo '::warning::High or critical findings are unresolved. Release remains blocked.'
  if [[ "${GITHUB_REF:-}" == refs/tags/v* ]]; then exit 1; fi
fi
