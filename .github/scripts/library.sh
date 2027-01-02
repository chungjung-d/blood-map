#!/usr/bin/env bash
# Builds the library for this machine into the directory $1: lib has the library itself, and include what C has to know of
# it. On Linux it needs a system that is no older than what the one this runs on gives it, so the older that is the better.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p "$1/include" "$1/lib"
out=$(cd "$1" && pwd)
case "$(uname -s)" in
    Darwin) name=libbloodmap.dylib ;;
    Linux) name=libbloodmap.so ;;
    *) name=bloodmap.dll ;;
esac
blood build --release bloodmap.embed --emit cdylib --emit-header "$out/include/bloodmap.h" -o "$out/lib/$name"
chmod 644 "$out/lib/$name"
ls -l "$out"/*
