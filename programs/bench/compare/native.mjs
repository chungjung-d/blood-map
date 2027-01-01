// MapLibre Native, as map servers use it: node native.mjs STYLE FRAMES OUT.png
import fs from 'node:fs'
import path from 'node:path'
import mbgl from '@maplibre/maplibre-gl-native'
import { PNG } from 'pngjs'
import { WIDTH, HEIGHT, SCALE, TURN, styleAt, fileOf, savePng } from './common.mjs'

const [file, frames, out] = process.argv.slice(2)
const root = path.dirname(path.resolve(file))
const errors = []
mbgl.on('message', (m) => { if (m.severity === 'ERROR') errors.push(m.text) })
const kept = new Map()
const map = new mbgl.Map({
  ratio: SCALE,
  request({ url }, done) {
    if (!kept.has(url)) {
      try { kept.set(url, fs.readFileSync(fileOf(root, url.slice('file://data/'.length)))) } catch { errors.push(`missing ${url}`); kept.set(url, null) }
    }
    const data = kept.get(url)
    data ? done(null, { data }) : done()
  },
})
const t0 = performance.now()
const style = styleAt(file, 'file://data/')
map.load(style)
const draw = (i) => new Promise((ok, no) =>
  map.render({ center: style.center, zoom: style.zoom, pitch: style.pitch ?? 0, bearing: i * TURN, width: WIDTH, height: HEIGHT }, (err, px) => (err ? no(err) : ok(px))))
const still = await draw(0)
const first = performance.now() - t0
for (let i = 0; i < +frames; i++) await draw(i)
const all = []
for (let i = 0; i < +frames; i++) {
  const t = performance.now()
  await draw(i)
  all.push(performance.now() - t)
}
if (out) savePng(PNG, out, still, false)
console.log(JSON.stringify({ engine: 'maplibre-native', first, frames: all, errors }))
map.release()
