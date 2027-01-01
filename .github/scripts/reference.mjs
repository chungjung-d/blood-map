// Gets the tests of MapLibre GL JS into the directory named, with the tiles and the fonts that they have from npm.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const [TAG, COMMIT] = ['v6.23.1', '4598385389ccba024dff049ff39e7925ae555e29']
const to = process.argv[2] ?? '../maplibre-gl-js'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim()

git('-c', 'advice.detachedHead=false', 'clone', '-q', '--depth', '1', '--filter', 'blob:none', '--sparse', '--branch', TAG, 'https://github.com/maplibre/maplibre-gl-js', to)
if (git('-C', to, 'rev-parse', 'HEAD') !== COMMIT) throw new Error(`${TAG} is not what it was`)
git('-C', to, 'sparse-checkout', 'set', 'test/integration')

const assets = path.join(to, 'test/integration/assets')
const { packages } = JSON.parse(fs.readFileSync(path.join(to, 'package-lock.json'), 'utf8'))
for (const [name, { resolved, integrity }] of Object.entries(packages)) {
  const [, font] = name.match(/^node_modules\/@fontsource\/(.+)$/) ?? []
  if (!font && name !== 'node_modules/@mapbox/mvt-fixtures') continue
  const packed = Buffer.from(await (await fetch(resolved)).arrayBuffer())
  if (`sha512-${createHash('sha512').update(packed).digest('base64')}` !== integrity) throw new Error(`${resolved} is not what it was`)
  const [at, part] = font ? [path.join(assets, 'fonts', font), 'package/files'] : [assets, 'package/real-world']
  fs.mkdirSync(at, { recursive: true })
  execFileSync('tar', ['-xz', '-C', at, '--strip-components', '1', part], { input: packed })
}
console.log(assets)
