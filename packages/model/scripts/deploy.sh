#!/bin/sh
# Deploys or upgrades neuron_llm on a Solana cluster, in the program format devnet and mainnet
# take today (sBPFv3), with keys kept outside the repo in ~/.config/neuron:
#   <cluster>-deployer.json   pays for the deploy and is the upgrade authority
#   neuron_llm-program.json   the program's address (the same on every cluster)
#
#   BUILD=1 sh packages/model/scripts/deploy.sh devnet          # build the sBPFv3 file first, then deploy it
#   sh packages/model/scripts/deploy.sh devnet                  # deploy apps/chain/target/deploy-v3/neuron_llm.so
#   sh packages/model/scripts/deploy.sh mainnet-beta            # shows the plan and stops; YES=1 to spend real SOL
#   SO=path/to/neuron_llm.so sh packages/model/scripts/deploy.sh devnet   # deploy this exact file
#
# Needs Solana CLI 4.3 or newer (SOLANA_BIN=<its bin folder> if it isn't the one on PATH).
# RPC_URL overrides the cluster's public endpoint (a local solana-test-validator, or a private
# one; an API key in it is never printed). PRIORITY_MICROLAMPORTS sets the priority fee
# (default 1000, or 50000 on mainnet-beta).
#
# It goes in three steps, so nothing goes live that isn't byte for byte the file:
#   1. write the file into a buffer account, sent straight to the leaders;
#   2. read the buffer back and compare it with the file (once more if pieces are missing;
#      if it still differs, the buffer is closed and its deposit returned);
#   3. deploy or upgrade from the buffer, then read the program back and compare again.
# A bigger file than the deployed one needs the program's space extended first; the loader
# refuses an extension under 10,240 bytes, so it extends by at least that, in a transaction of
# its own.
set -eu
cluster="${1:?usage: sh packages/model/scripts/deploy.sh devnet|mainnet-beta|localnet}"
url="${RPC_URL:-$cluster}"
repo="$(cd "$(dirname "$0")/../../.." && pwd)"
keys="$HOME/.config/neuron"
payer="$keys/${cluster}-deployer.json"
program="$keys/neuron_llm-program.json"
so="${SO:-$repo/apps/chain/target/deploy-v3/neuron_llm.so}"
solana="${SOLANA_BIN:+$SOLANA_BIN/}solana"
keygen="${SOLANA_BIN:+$SOLANA_BIN/}solana-keygen"
build_sbf="${SOLANA_BIN:+$SOLANA_BIN/}cargo-build-sbf"
if [ "$cluster" = mainnet-beta ]; then priority="${PRIORITY_MICROLAMPORTS:-50000}"; else priority="${PRIORITY_MICROLAMPORTS:-1000}"; fi

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
# Hide an API key in any URL a command prints (Helius and others put it in the query).
mask() { sed -E 's/(api-key|api_key|apikey|token|key)=[^&" ]*/\1=***/g'; }
# Run a command, print what it said with keys hidden, and fail if it failed.
run() {
  if "$@" > "$tmp/out" 2>&1; then mask < "$tmp/out"; else st=$?; mask < "$tmp/out"; return $st; fi
}
sha() { shasum -a 256 "$1" | cut -c1-64; }
# The first $2 bytes of file $1 hash to $3, and anything after them is zeros.
same_bytes() {
  [ "$(head -c "$2" "$1" | shasum -a 256 | cut -c1-64)" = "$3" ] || return 1
  [ "$(tail -c +"$(($2 + 1))" "$1" | tr -d '\000' | wc -c | tr -d ' ')" = 0 ]
}

v="$("$solana" --version)"
major="$(printf %s "$v" | sed -E 's/^solana-cli ([0-9]+)\..*/\1/')"
minor="$(printf %s "$v" | sed -E 's/^solana-cli [0-9]+\.([0-9]+).*/\1/')"
if [ "$major" -lt 4 ] || { [ "$major" -eq 4 ] && [ "$minor" -lt 3 ]; }; then
  echo "Solana CLI $major.$minor can't build or deploy the sBPFv3 format: use 4.3 or newer (SOLANA_BIN=<bin folder>)" >&2
  exit 1
fi
[ -f "$payer" ] || { echo "missing $payer" >&2; exit 1; }
[ -f "$program" ] || { echo "missing $program" >&2; exit 1; }

if [ "${BUILD:-}" = 1 ]; then
  "$build_sbf" --arch v3 --manifest-path "$repo/apps/chain/programs/neuron_llm/Cargo.toml" --sbf-out-dir "$repo/apps/chain/target/deploy-v3"
  # The build also drops a keypair next to the file; the program's address is neuron_llm-program.json.
  rm -f "$repo/apps/chain/target/deploy-v3/neuron_llm-keypair.json"
fi
[ -f "$so" ] || { echo "missing $so: BUILD=1 sh packages/model/scripts/deploy.sh $cluster, or SO=<file>" >&2; exit 1; }
# ELF e_flags (byte 48) says the format: 3 for sBPFv3. Devnet and mainnet refuse the older ones.
if [ "$(od -An -t u4 -j 48 -N 4 "$so" | tr -d ' ')" != 3 ]; then
  echo "$so isn't an sBPFv3 file (cargo-build-sbf --arch v3): devnet and mainnet would refuse it" >&2
  exit 1
fi

pid="$("$keygen" pubkey "$program")"
from="$("$keygen" pubkey "$payer")"
need="$(wc -c < "$so" | tr -d ' ')"
want="$(sha "$so")"
echo "cluster  $cluster$( [ -n "${RPC_URL:-}" ] && printf ' (%s)' "$(printf %s "$RPC_URL" | mask)")"
echo "program  $pid"
echo "deployer $from ($(run "$solana" balance "$from" --url "$url"))"
echo "file     $so"
echo "         $need bytes, sbpf v3, sha256 $want"
have=""
if "$solana" program show "$pid" --url "$url" > "$tmp/show" 2>&1; then
  have="$(sed -n 's/^Data Length: \([0-9]*\).*/\1/p' "$tmp/show")"
  echo "deployed $have bytes now: this is an upgrade"
else
  echo "deployed nothing yet: this is a first deploy"
fi
add=0
if [ -n "$have" ] && [ "$need" -gt "$have" ]; then
  add=$((need - have))
  if [ "$add" -lt 10240 ]; then add=10240; fi
  echo "extend   by $add bytes first"
fi
echo "deposits $(run "$solana" rent "$((need + 37))" --url "$url" | sed -n 's/^Rent-exempt minimum: //p') in the buffer (comes back), program data $(run "$solana" rent "$((need + 45))" --url "$url" | sed -n 's/^Rent-exempt minimum: //p')"
if [ "$cluster" = mainnet-beta ] && [ "${YES:-}" != 1 ]; then
  echo "This spends real SOL. Check the plan above, then run it again with YES=1." >&2
  exit 2
fi

if [ "$add" -gt 0 ]; then
  run "$solana" program extend "$pid" "$add" --url "$url" --keypair "$payer"
fi

# 1. The buffer, written straight to the leaders (through an RPC provider the pieces can be
# dropped while the CLI carries on, which is why step 2 exists).
"$keygen" new --no-bip39-passphrase --silent -o "$tmp/buffer.json" > /dev/null
buffer="$("$keygen" pubkey "$tmp/buffer.json")"
echo "buffer   $buffer"
write() {
  run "$solana" program write-buffer "$so" --buffer "$tmp/buffer.json" --url "$url" --keypair "$payer" \
    --with-compute-unit-price "$priority" --max-sign-attempts 60
}
write || echo "write-buffer stopped with an error: checking what landed"

# 2. Read it back. The buffer account holds the file and, if it was made bigger, zeros.
check_buffer() {
  "$solana" program dump "$buffer" "$tmp/buffer.so" --url "$url" > /dev/null 2>&1 && same_bytes "$tmp/buffer.so" "$need" "$want"
}
if ! check_buffer; then
  echo "the buffer doesn't hold the file yet: writing the missing pieces again"
  write || true
  if ! check_buffer; then
    echo "the buffer still doesn't hold the file: closing it to get its deposit back" >&2
    run "$solana" program close "$buffer" --url "$url" --keypair "$payer" --bypass-warning || true
    exit 1
  fi
fi
echo "checked  the buffer holds the file, byte for byte"

# 3. Deploy or upgrade from the buffer, and read the program back.
if ! run "$solana" program deploy --buffer "$buffer" --program-id "$program" --url "$url" --keypair "$payer" \
  --with-compute-unit-price "$priority" --max-sign-attempts 60; then
  echo "the deploy didn't go through. The buffer $buffer still holds the file: run this script again to" >&2
  echo "start over after closing it (solana program close $buffer --bypass-warning), or deploy from it" >&2
  echo "with solana program deploy --buffer $buffer --program-id <neuron_llm-program.json>" >&2
  exit 1
fi
run "$solana" program show "$pid" --url "$url"
"$solana" program dump "$pid" "$tmp/program.so" --url "$url" > /dev/null 2>&1
if same_bytes "$tmp/program.so" "$need" "$want"; then
  echo "checked  the program on $cluster is the file, byte for byte (sha256 $want)"
else
  echo "the program on $cluster doesn't match the file: look before using it" >&2
  exit 1
fi
