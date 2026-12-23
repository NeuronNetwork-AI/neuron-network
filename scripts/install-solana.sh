#!/usr/bin/env bash
set -euo pipefail

version=3.0.13
sha256=5dfd42a8f4a2c6319c4dcf4790582aa28573825fe1cb8475c70e497ffa0aabd6
url="https://github.com/anza-xyz/agave/releases/download/v$version/solana-release-x86_64-unknown-linux-gnu.tar.bz2"

into="${1:?usage: scripts/install-solana.sh <folder>}"

if [ "$(uname -sm)" != "Linux x86_64" ]; then
  echo "install-solana.sh installs the Linux x86_64 build, and this machine is $(uname -sm). Install Solana CLI $version as the README's \"Build and run\" says." >&2
  exit 1
fi

if [ ! -x "$into/bin/cargo-build-sbf" ]; then
  archive="$(mktemp)"
  trap 'rm -f "$archive"' EXIT
  curl -fsSL --retry 3 --max-time 600 -o "$archive" "$url"
  echo "$sha256  $archive" | sha256sum --check --quiet
  mkdir -p "$into"
  tar -xjf "$archive" -C "$into" --strip-components 1
fi
"$into/bin/solana" --version
