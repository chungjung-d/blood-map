#!/usr/bin/env bash
# Builds what is here with the library in the directory $1, into the directory $2, and runs it there. With the program
# `blood-map` as $3 it also compares the pictures of the two, which takes Node.
set -euo pipefail
# The shell that comes with Git for Windows has names for files that other programs there do not know, and `pwd -W` the others.
whole() { (cd "$1" && { pwd -W 2>/dev/null || pwd; }); }
here=$(whole "$(dirname "$0")")
library=$(whole "$1")
mkdir -p "$2"
made=$(whole "$2")
style=$here/../../programs/embed/style.json
if [ -f "$library/lib/bloodmap.dll" ]; then
    # Programs look for it beside themselves.
    cp "$library/lib/bloodmap.dll" "$made"
    how=("${CC:-clang}" -D_CRT_SECURE_NO_WARNINGS)
    with=(-L"$library/lib" -lbloodmap -lpsapi)
else
    how=("${CC:-cc}")
    with=(-L"$library/lib" -Wl,-rpath,"$library/lib" -lbloodmap -lpthread -lm)
fi
for name in example test; do
    "${how[@]}" -std=gnu11 -O1 -Wall -Wextra -Werror -I"$library/include" "$here/$name.c" "${with[@]}" -o "$made/$name.exe"
done
"$made/test.exe" "$style"
"$made/example.exe" "$style" > "$made/map.pam"
echo '{"version": 8' > "$made/broken.json"
if "$made/example.exe" "$made/broken.json" > "$made/none.pam" 2> "$made/why.txt"; then exit 1; fi
grep -q 'not valid JSON' "$made/why.txt"
if [ $# -gt 2 ]; then
    "$3" --style "$style" --size 400x300 --scale 2 -o "$made/program.png"
    node "$here/same.mjs" "$made/map.pam" "$made/program.png"
fi
