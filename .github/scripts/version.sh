#!/usr/bin/env bash
# Prints the version, if everything that names it agrees. With a version as $1, makes that the version everywhere.
set -euo pipefail
cd "$(dirname "$0")/../.."
old=$(sed -n 's/^ *version: "\([0-9.]*\)".*/\1/p' package.blood)
test -n "$old"
for file in package.blood web/package.blood gl/package.blood programs/*/package.blood programs/embed/web/package.json \
    programs/render/src/main.blood programs/app/src/main.blood README.md README.ko.md site/site.mjs; do
    grep -qF "$old" "$file" || { echo "$file does not say $old" >&2; exit 1; }
    if [ $# -gt 0 ]; then
        sed "s/${old//./\\.}/$1/g" "$file" > "$file.new"
        cat "$file.new" > "$file"
        rm "$file.new"
    fi
done
echo "${1:-$old}"
