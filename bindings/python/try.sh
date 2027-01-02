#!/usr/bin/env bash
# Packs the binding with the library in the directory $1 as a wheel into the directory $2, installs that for every Python from
# $4 on, and runs the tests with it. What it takes for that goes into the directory $3. With `BLOODMAP_PROGRAM` the pictures
# are compared with those of that program.
set -euo pipefail
cd "$(dirname "$0")/../.."
wheel=$("$4" bindings/python/wheel.py "$1" "$2" | tr -d '\r')
here=$PWD
mkdir -p "$3"
made=$(cd "$3" && pwd)
n=0
for python in "${@:4}"; do
    n=$((n + 1))
    "$python" -m venv "$made/$n"
    run=$made/$n/bin/python
    test -x "$run" || run=$made/$n/Scripts/python.exe
    "$run" -m pip install --quiet --disable-pip-version-check --no-index --no-deps "$wheel"
    # Not from here, where the package is as well, without the library.
    (cd "$made" && "$run" -W error::ResourceWarning -m unittest discover -s "$here/bindings/python/tests")
done
# The map does without numpy, and that gets on with its pictures.
"$run" -m pip install --quiet --disable-pip-version-check --index-url https://pypi.org/simple --only-binary :all: numpy==2.6.0
(cd "$made" && "$run" -m unittest discover -s "$here/bindings/python/tests" -k numpy)
