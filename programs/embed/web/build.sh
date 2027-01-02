#!/bin/sh
# Builds blood-map.wasm, blood-map-files.wasm and blood-map-rules.wasm next to the scripts that load them. Takes wasm-ld, which is part of LLVM:
# `brew install lld`, or `apt-get install lld`.
set -e
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
for ld in "$BLOOD_WASM_LD" "$(command -v wasm-ld || :)" /opt/homebrew/opt/lld*/bin/wasm-ld /usr/local/opt/lld*/bin/wasm-ld /usr/bin/wasm-ld-*; do
  if [ -x "$ld" ]; then break; fi
done
[ -x "$ld" ] || { echo "there is no wasm-ld" >&2; exit 1; }
# For size: a fifth less to load, and about as fast.
build() { BLOOD_WASM_LD=$ld blood build --release --opt s "$1" --target wasm32-unknown-unknown --emit cdylib -o "$here/$2"; }
build bloodmap.embed blood-map.wasm
build bloodmap.files blood-map-files.wasm
build bloodmap.rules blood-map-rules.wasm
