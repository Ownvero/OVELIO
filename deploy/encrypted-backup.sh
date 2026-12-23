#!/bin/sh
# Use the same seven-file snapshot format as backup.sh and restore.sh.
# Only use snapshots obtained over a trusted channel. An age recipient is public.
set -eu
umask 077
usage() {
  echo 'Usage: sh deploy/encrypted-backup.sh backup NEW_DIR AGE_RECIPIENT' >&2
  echo '       sh deploy/encrypted-backup.sh seal NEW_DIR AGE_RECIPIENT EXISTING_BACKUP' >&2
  echo '       sh deploy/encrypted-backup.sh verify|restore ENCRYPTED_DIR AGE_IDENTITY_FILE' >&2
  exit 2
}
[ "$#" -ge 3 ] || usage
mode=$1
dir=$2
key=$3
[ -n "$dir" ] && [ -n "$key" ] || usage
command -v age >/dev/null || { echo 'Install age for encrypted snapshots.' >&2; exit 1; }
case "$dir" in -*) dir=./$dir;; esac
scratch=$(mktemp -d "${TMPDIR:-/tmp}/ownvero-crm-snapshot.XXXXXXXX")
trap 'rm -rf "$scratch"' EXIT
trap 'exit 1' HUP INT TERM
plain=$scratch/backup
files='ownvero_crm.dump listmonk.dump umami.dump mautic.sql mautic.tar listmonk-access.tar listmonk-uploads.tar SHA256SUMS'
case "$mode" in
  backup|seal)
    if [ "$mode" = backup ]; then [ "$#" = 3 ] || usage; else [ "$#" = 4 ] || usage; plain=$4; fi
    # Reject a bad recipient or a reused path before pausing any services.
    age -r "$key" </dev/null >/dev/null
    mkdir "$dir"
    if [ "$mode" = backup ]; then sh deploy/backup.sh "$plain" >&2; fi
    sh deploy/check-snapshot.sh "$plain" >&2
    # Publish the encrypted manifest last, so a partial write cannot pass verification.
    for file in $files; do
      age -r "$key" <"$plain/$file" >"$dir/$file.age"
    done
    echo 'Snapshot encrypted. Verify it with the offline identity before relying on this copy.'
    ;;
  verify|restore)
    [ "$#" = 3 ] && [ -f "$key" ] || usage
    mkdir "$plain"
    for file in $files; do
      test -f "$dir/$file.age" && test ! -L "$dir/$file.age" || { echo "Missing or invalid $file.age" >&2; exit 1; }
      age -d -i "$key" <"$dir/$file.age" >"$plain/$file"
    done
    if [ "$mode" = verify ]; then
      sh deploy/check-snapshot.sh "$plain"
    else
      : "${COMPOSE_PROJECT_NAME:?Choose a fresh Compose project for restore}"
      sh deploy/restore.sh "$plain"
    fi
    ;;
  *) usage;;
esac
