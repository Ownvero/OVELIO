#!/bin/sh
# Local packaging test. No customer data, Compose daemon or live service required.
set -eu
umask 077
temp=$(mktemp -d "${TMPDIR:-/tmp}/ownvero-crm-age-test.XXXXXXXX")
trap 'rm -rf "$temp"' EXIT
trap 'exit 1' HUP INT TERM
export TMPDIR="$temp"
fail_if_accepted() {
  if "$@" >/dev/null 2>&1; then echo 'Unexpected success' >&2; exit 1; fi
}
mkdir "$temp/input"
for f in ownvero_crm.dump listmonk.dump umami.dump mautic.sql mautic.tar listmonk-access.tar listmonk-uploads.tar; do
  printf '%s\n' "Ownvero-CRM-SYNTHETIC-$f" >"$temp/input/$f"
done
(cd "$temp/input" && (if command -v sha256sum >/dev/null; then sha256sum ./*; else shasum -a 256 ./*; fi) | sed 's|  \./|  |' >../SHA256SUMS && mv ../SHA256SUMS .)
# No extra manifest record is allowed, even when the final newline is missing.
cp "$temp/input/SHA256SUMS" "$temp/original"
(
  cd "$temp/input"
  cp ownvero_crm.dump unlisted
  sed -n '/  ownvero_crm.dump$/s/ownvero-crm.dump$/unlisted/p' "$temp/original" | tr -d '\n' >>SHA256SUMS
)
fail_if_accepted sh deploy/check-snapshot.sh "$temp/input"
mv "$temp/original" "$temp/input/SHA256SUMS"
age-keygen -o "$temp/id" 2>/dev/null
age-keygen -o "$temp/wrong" 2>/dev/null
recipient=$(age-keygen -y "$temp/id")
run() { sh deploy/encrypted-backup.sh "$@"; }
run seal "$temp/output" "$recipient" "$temp/input"
run verify "$temp/output" "$temp/id"
fail_if_accepted run seal "$temp/output" "$recipient" "$temp/input"
fail_if_accepted run verify "$temp/output" "$temp/wrong"
[ "$(ls -1 "$temp/output" | wc -l)" -eq 8 ]
! grep -a -q Ownvero-CRM-SYNTHETIC "$temp/output/"*.age || exit 1
cp "$temp/output/ownvero-crm.dump.age" "$temp/output/umami.dump.age"
fail_if_accepted run verify "$temp/output" "$temp/id"
printf 'broken' >"$temp/output/ownvero-crm.dump.age"
fail_if_accepted run verify "$temp/output" "$temp/id"
rm "$temp/output/SHA256SUMS.age"
fail_if_accepted run verify "$temp/output" "$temp/id"
[ -z "$(find "$temp" -name 'ownvero-crm-snapshot.*')" ]
echo 'O3F-02 PASS: round trip, overwrite refusal, unlisted manifest entry, wrong key, swapped payload, corruption, incomplete copy and scratch cleanup'
