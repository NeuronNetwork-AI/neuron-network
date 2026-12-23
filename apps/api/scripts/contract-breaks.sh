#!/bin/sh
set -eu

base="${1:?usage: contract-breaks.sh <git ref to compare with>}"
document=apps/api/contract/openapi.json
planned=apps/api/contract/planned-breaks.txt
image=tufin/oasdiff:v1.46.0@sha256:67581554d27e2ea46d16723da327be473d4d5480541f57dabb91fee8a7ae06cf

cd "$(git rev-parse --show-toplevel)"
if ! git cat-file -e "$base:$document" 2>/dev/null; then
  echo "$base has no $document yet, so there is nothing to compare with"
  exit 0
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
git show "$base:$document" > "$work/before.json"
cp "$document" "$work/after.json"
cp "$planned" "$work/planned.txt"
chmod -R a+rX "$work"
docker run --rm --network none -v "$work:/work:ro" "$image" breaking /work/before.json /work/after.json --err-ignore /work/planned.txt --fail-on ERR
