#!/usr/bin/env bash
# Packs the web view for npm into the directory $1, and tries the package in an empty project.
# programs/embed/web/build.sh has to have been run before.
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p "$1"
out=$(cd "$1" && pwd)
made=$(mktemp -d)
trap 'rm -rf "$made"' EXIT

cp -R programs/embed/web "$made/package"
cp LICENSE THIRD-PARTY.md "$made/package"
chmod 644 "$made/package/"*.wasm
tgz=$(cd "$made/package" && npm pack --silent --pack-destination "$out")

mkdir "$made/try"
cd "$made/try"
echo '{ "type": "module" }' > package.json
npm install --silent --no-audit --no-fund --ignore-scripts --registry https://registry.npmjs.org "$out/$tgz" typescript@5.9
node -e "import('blood-map').then(m => { if (!m.BloodMap) process.exit(1) })"
node --input-type=module -e "
import { load } from 'blood-map/map.mjs'
import { readFile } from 'node:fs/promises'
await load(await readFile(new URL(import.meta.resolve('blood-map/blood-map.wasm'))))
const { files } = await import('blood-map/files.mjs')
await files(await readFile(new URL(import.meta.resolve('blood-map/blood-map-files.wasm'))))
const { rules } = await import('blood-map/rules.mjs')
await rules(await readFile(new URL(import.meta.resolve('blood-map/blood-map-rules.wasm'))))"
cat > try.ts <<'TS'
import { BloodMap, type View } from 'blood-map'
const map = new BloodMap(document.body, { style: 'style.json', center: [1, 2], gpu: false, strict: true })
map.addEventListener('picture', ({ detail }) => detail.took.toFixed())
map.addEventListener('used', e => e.detail.threads + 1)
const view: View = (await map.ready).view
map.easeTo({ zoom: view.zoom + 1 })
map.pin(document.createElement('b'), [1, 2], 'top').moveTo([3, 4])
await map.addImage('dot', new Uint8Array(1), { pixelRatio: 2 })
await map.setStyle({ version: 8, sources: {}, layers: [] })
await map.show('chart', document.createElement('canvas'))
if (map.video('clip')?.muted) await map.change({ do: 'pause', source: 'clip' })
const place: [number, number] | undefined = map.unproject([5, 6])
await map.change({ do: 'set_property', layer: 'a', key: 'fill-color', value: 'red' })
// @ts-expect-error there is no such change
await map.change({ do: 'nothing' })
TS
npx --no-install tsc --noEmit --strict --target esnext --module nodenext --lib esnext,dom try.ts
echo "$tgz"
