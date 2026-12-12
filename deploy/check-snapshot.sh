#!/bin/sh
set -eu
source_dir=${1:?Specify a backup directory}
# Verify only known archive names in the manifest, before starting any services.
(
  cd -- "$source_dir"
  files='ovelio.dump listmonk.dump umami.dump mautic.sql mautic.tar listmonk-access.tar listmonk-uploads.tar'
  if [ ! -f SHA256SUMS ] || [ -L SHA256SUMS ] || [ "$(wc -l <SHA256SUMS | tr -d ' ')" != 7 ]; then
    echo 'Invalid backup manifest.' >&2
    exit 1
  fi
  for file in $files; do
    if [ ! -f "$file" ] || [ -L "$file" ]; then
      echo "Missing or invalid $file" >&2
      exit 1
    fi
    if ! awk -v name="$file" 'NF == 2 && ($2 == name || $2 == "*" name) && length($1) == 64 && $1 ~ /^[0-9a-f]+$/ { matches++ } END { exit matches != 1 }' SHA256SUMS; then
      echo 'Invalid backup manifest.' >&2
      exit 1
    fi
  done
  if command -v sha256sum >/dev/null; then
    sha256sum -c SHA256SUMS
  else
    shasum -a 256 -c SHA256SUMS
  fi
)
