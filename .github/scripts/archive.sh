#!/usr/bin/env bash
# Builds the two programs for this machine and packs them, with the licenses they come under, as $2 (.tar.gz or .zip)
# into the directory $1. Package managers look for a platform in that name.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p "$1"
out=$(cd "$1" && pwd)
made=$(mktemp -d)
trap 'rm -rf "$made"' EXIT
name=${2%.tar.gz}
name=${name%.zip}
ending=
case "$2" in
    *.zip)
        ending=.exe
        # Blood unpacks with the tar that it finds, and only that of Windows opens zip files.
        PATH="$(cygpath "$SYSTEMROOT")/System32:$PATH"
        ;;
esac

mkdir -p "$made/$name/licenses"
blood build --release bloodmap.render.main -o "$made/$name/blood-map$ending"
blood build --release bloodmap.app.main -o "$made/$name/blood-map-window$ending"
cp LICENSE THIRD-PARTY.md "$made/$name"
# What the compiler puts in comes with licenses of its own.
blood=$(dirname "$(command -v blood)")
test -f "$blood/LICENSE" || blood=$blood/..
for file in LICENSE THIRD-PARTY-NOTICES.md UNICODE-LICENSE.txt; do
    cp "$blood/$file" "$made/$name/licenses/blood-$file"
done

# A map that needs no network.
cat > "$made/style.json" <<'JSON'
{ "version": 8, "center": [0, 0], "zoom": 1,
  "sources": { "land": { "type": "geojson", "data": { "type": "Polygon", "coordinates": [[[0, -60], [90, -60], [90, 60], [0, 60], [0, -60]]] } } },
  "layers": [{ "id": "sea", "type": "background", "paint": { "background-color": "#9ebdff" } }, { "id": "land", "type": "fill", "source": "land", "paint": { "fill-color": "#8a1c1c" } }] }
JSON
(cd "$made" && "./$name/blood-map$ending" --version && "./$name/blood-map-window$ending" --version && "./$name/blood-map$ending" --style style.json --size 300x200 -o map.png && test -s map.png)

cd "$made"
case "$2" in
    *.zip) 7z a -bso0 "$out/$2" "$name" ;;
    *) tar -czf "$out/$2" "$name" ;;
esac
ls -l "$out/$2"
