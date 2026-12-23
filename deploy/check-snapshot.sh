#!/bin/sh
set -eu
source_dir=${1:?Specify a backup directory}
# Verify only known archive names in the manifest, before starting any services.
(
  cd -- "$source_dir"
  files='ownvero-crm.dump listmonk.dump umami.dump mautic.sql mautic.tar listmonk-access.tar listmonk-uploads.tar'
  if [ ! -f SHA256SUMS ] || [ -L SHA256SUMS ] || ! LC_ALL=C awk -v files="$files" '
    BEGIN { count=split(files, names, " "); for (i=1; i<=count; i++) valid[names[i]]=1 }
    {
      name=substr($0, 67)
      if (length($0)<67 || substr($0, 1, 64) !~ /^[0-9a-f]+$/ ||
          substr($0, 65, 2) !~ /^ [ *]$/ || !(name in valid) || seen[name]++) exit 1
    }
    END { if (NR != count) exit 1 }
  ' SHA256SUMS; then
    echo 'Invalid backup manifest.' >&2
    exit 1
  fi
  for file in $files; do
    if [ ! -f "$file" ] || [ -L "$file" ]; then
      echo "Missing or invalid $file" >&2
      exit 1
    fi
  done
  if command -v sha256sum >/dev/null; then
    sha256sum -c SHA256SUMS
  else
    shasum -a 256 -c SHA256SUMS
  fi
)
