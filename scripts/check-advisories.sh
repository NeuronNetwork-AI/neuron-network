#!/bin/sh
cd "$(dirname "$0")/.." || exit 1

lockfiles=$(git ls-files '*Cargo.lock')
if [ -z "$lockfiles" ]; then
  echo "No Cargo.lock found, so nothing was checked." >&2
  exit 1
fi

failed=0
for lockfile in $lockfiles; do
  echo "$lockfile"
  cargo-deny --manifest-path "${lockfile%.lock}.toml" --locked --config deny.toml check advisories || failed=1
done
exit "$failed"
