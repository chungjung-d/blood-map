#!/usr/bin/env bash
# Builds what is here with the library in the directory $1, into the directory $2, and runs it there. With the program
# `blood-map` as $3 it also compares the pictures of the two, which takes Node.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
library=$(cd "$1" && pwd)
mkdir -p "$2"
made=$(cd "$2" && pwd)
style=$here/../../programs/embed/style.json
for name in example test; do
    "${CC:-cc}" -std=gnu11 -O1 -Wall -Wextra -Werror -I"$library/include" "$here/$name.c" -L"$library/lib" -Wl,-rpath,"$library/lib" -lbloodmap -lpthread -lm -o "$made/$name"
done
"$made/test" "$style"
"$made/example" "$style" "$made/map.pam"
echo '{"version": 8' > "$made/broken.json"
if "$made/example" "$made/broken.json" "$made/none.pam" 2> "$made/why.txt"; then exit 1; fi
grep -q 'not valid JSON' "$made/why.txt"
if [ $# -gt 2 ]; then
    "$3" --style "$style" --size 400x300 --scale 2 -o "$made/program.png"
    node "$here/same.mjs" "$made/map.pam" "$made/program.png"
fi
