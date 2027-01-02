#!/bin/sh
# Builds blood-map.wasm next to the scripts that load it. Takes wasm-ld, which is part of LLVM: `brew install lld`, or
# `apt-get install lld`.
set -e
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/../../.."
for ld in "$BLOOD_WASM_LD" "$(command -v wasm-ld || :)" /opt/homebrew/opt/lld*/bin/wasm-ld /usr/local/opt/lld*/bin/wasm-ld /usr/bin/wasm-ld-*; do
  if [ -x "$ld" ]; then break; fi
done
[ -x "$ld" ] || { echo "there is no wasm-ld" >&2; exit 1; }
# For size: a fifth less to load, and about as fast.
BLOOD_WASM_LD=$ld blood build --release --opt s bloodmap.embed --target wasm32-unknown-unknown --emit cdylib -o "$here/blood-map.wasm"
