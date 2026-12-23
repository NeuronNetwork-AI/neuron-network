#!/bin/bash
# Checks a machine's graphics cards for the model lane's engine, and times them:
#
#   packages/model/scripts/rig-check.sh            the quick check, with a tiny model (a minute or so once built)
#   packages/model/scripts/rig-check.sh 4b         then Qwen3-4B-Instruct-2507: an 8 GB download the first time, and
#                               about 4 GB of weights on each card
#   CARDS=0,2 packages/model/scripts/rig-check.sh  only those cards (`neuron-llm cards` lists them); 0+1 splits the
#                               model over two
#
# Every card has to leave the same bytes as the path the program runs on chain, on its own and
# with the work spread over all of them. The report is kept in packages/model/target/rig-report.txt.
#
# It needs Rust (https://rustup.rs), a C compiler, and the card's driver with Vulkan. On Ubuntu:
#   sudo apt-get install -y build-essential curl vulkan-tools mesa-vulkan-drivers
# The last package is the driver for AMD cards. An NVIDIA card needs NVIDIA's own driver.
set -euo pipefail
cd "$(dirname "$0")/../../.."
cards="${CARDS:-all}"
qwen_sha=12d1174993a1555ffc978eef5087fa012957146794fe525176750384637e9ce1
# Paths from the repository, so a report that gets shared doesn't name the machine's folders.
short() { sed "s|$PWD/packages/model/cli/../||"; }
sha() { shasum -a 256 "$1" | cut -d' ' -f1; }

command -v cargo >/dev/null || { echo "Rust isn't installed: see https://rustup.rs" >&2; exit 1; }
cargo build --release --manifest-path packages/model/Cargo.toml --target-dir packages/model/target -p neuron-llm --features gpu
tool=packages/model/target/release/neuron-llm
report=packages/model/target/rig-report.txt
{
  echo "rig check, $(date -u '+%Y-%m-%d %H:%M UTC'), $(uname -sm), commit $(git rev-parse --short HEAD 2>/dev/null || echo unknown)"
  "$tool" cards
} | tee "$report"
grep -q ': ready$' "$report" || { echo "no card the engine can use" >&2; exit 1; }

packages/model/scripts/fetch.sh
[ -f packages/model/weights/stories260K.nllm ] || "$tool" convert
"$tool" lane --blob stories260K.nllm --cards "$cards" --check | short | tee -a "$report"

if [ "${1:-}" = "4b" ]; then
  blob=packages/model/weights/qwen3-4b-instruct-2507.nllm
  if [ ! -f "$blob" ]; then
    NEURON_FETCH_QWEN3_4B=1 packages/model/scripts/fetch.sh
    "$tool" convert --hf qwen3-4b-instruct-2507 --ctx 2048
  fi
  [ "$(sha "$blob")" = "$qwen_sha" ] || { echo "$blob isn't the file the other machines run" >&2; exit 1; }
  "$tool" lane --blob qwen3-4b-instruct-2507.nllm --cards "$cards" --check --bench | short | tee -a "$report"
fi
echo "done: the report is in $report"
