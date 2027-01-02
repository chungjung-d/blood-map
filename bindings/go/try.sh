#!/usr/bin/env bash
# Looks at the module and runs its tests with the library in the directory $1, and compares its pictures with those of the
# program $2.
set -euo pipefail
for file in libbloodmap.so libbloodmap.dylib bloodmap.dll; do
    if [ -e "$1/lib/$file" ]; then library=$(cd "$1/lib" && pwd)/$file; fi
done
program=$(cd "$(dirname "$2")" && pwd)/$(basename "$2")
if command -v cygpath > /dev/null; then
    library=$(cygpath -w "$library")
    program=$(cygpath -w "$program")
fi
export BLOODMAP_LIBRARY=$library BLOODMAP_PROGRAM=$program
# It needs no other module, and no other Go than the one that is here.
export GOPROXY=off GOTOOLCHAIN=local
cd "$(dirname "$0")"
go version
go vet ./...
go test -count=1 -v -run 'Same|ManyMaps' .
# What looks for races takes memory itself, so that is not measured with it.
go test -race -count=1 -skip ManyMaps ./...
