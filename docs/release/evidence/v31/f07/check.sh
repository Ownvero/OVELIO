#!/bin/sh
# Run from the repository root, e.g. sh docs/release/evidence/v31/f07/check.sh /tmp/f07-check
set -eu
umask 077
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
out=${1:?Supply an empty output directory outside the Git tree}
mkdir "$out"
for phase in source destination; do
  env -i PATH="$PATH" HOME="$HOME" TZ=UTC nice -n 8 node --import tsx "$here/check.mjs" "$phase" "$out"
done
python3 "$here/verify.py" "$out"
