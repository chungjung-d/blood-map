// Draws a map with what was built, without a browser: node programs/embed/web/test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { files as reader } from './files.mjs'
import { load, whole } from './map.mjs'
import { rules } from './rules.mjs'

const core = await load(await readFile(new URL('blood-map.wasm', import.meta.url)))
const style = {
  version: 8,
  sources: { land: { type: 'geojson', data: 'land.json' } },
  layers: [
    { id: 'sea', type: 'background', paint: { 'background-color': '#0000ff' } },
    { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': '#00ff00' } },
  ],
}
const files = {
  'https://m.org/style.json': style,
  'https://m.org/land.json': { type: 'Feature', properties: { name: '땅' }, geometry: { type: 'Polygon', coordinates: [[[0, -60], [90, -60], [90, 60], [0, 60], [0, -60]]] } },
}
const map = core.open('https://m.org/style.json', { center: [0, 0], zoom: 1 })
map.size(200, 100, 2)
for (let asks; (asks = map.asks(0)).length; ) {
  for (const url of asks) map.give(url, new TextEncoder().encode(JSON.stringify(files[url])), 200)
  while (map.take());
}
const { width, height, data } = map.draw(0, 0, 200, 100)
const at = (x, y) => [...data.slice((y * width + x) * 4, (y * width + x) * 4 + 4)]
assert.deepEqual([width, height], [400, 200])
assert.deepEqual(at(50, 100), [0, 0, 255, 255])
assert.deepEqual(at(350, 100), [0, 255, 0, 255])
const [land] = map.find({ x: 175, y: 50 })
assert.deepEqual([land.layer, land.properties.name, land.geometry.type], ['land', '땅', 'Polygon'])
assert.deepEqual([map.find({ area: [0, 0, 50, 99] }).length, map.find({}).length, map.find({ layers: ['sea'] }).length], [0, 1, 0])
assert.ok(map.memory >= width * height * 4)

// Several who share nothing draw the same together, also when they are only told what is new.
const crew = [0, 1, 2].map(i => core.drawer(i, 3))
for (const anew of [true, false]) {
  const words = map.post(0, 0, anew, crew.length)
  assert.deepEqual(whole(crew.map((d, i) => d.draw(words[i], width, height)), width, height), data)
}
// On a globe what is laid over it is not sent again while the camera moves, and both can take turns.
map.change({ do: 'set_projection', value: { type: 'globe' } })
const told = []
for (const [now, lng, anew] of [[1000, 0, true], [1016, 2, false], [1032, 3, false], [1048, 4, false], [1200, 4, false]]) {
  map.look([lng, 0, 1, 0, 0, 0])
  const words = map.post(now, 0, anew, crew.length)
  // Each has one piece then, which need not be the same every time.
  assert.equal(words[0][0] >>> 24, 1)
  const cuts = now < 1040 ? [0, 2, 5, 7] : [0, 3, 4, 7]
  const together = whole(crew.map((d, i) => d.draw(words[i], width, height, [cuts[i], cuts[i + 1]])), width, height, true)
  told.push(words[0].length)
  if (now === 1032) map.draw(1040, 0, 200, 100)
  // At rest it is the same that one alone draws from the beginning.
  if (now === 1200) assert.deepEqual(together, map.draw(now, 0, 200, 100).data)
}
assert.ok(told[2] < told[1] && told[2] < told[3])
map.change({ do: 'set_projection', value: null })
crew.forEach(d => d.free())

// The same for a graphics card: what it has to keep comes once.
const count = () => {
  const ids = []
  const { words, floats } = map.order(0, 0, s => ids.push([s.id, s.words.length + s.floats.length]))
  assert.ok(words.length > 0 && floats.every(Number.isFinite))
  return ids
}
assert.ok(count().length > 0 && count().every(([, n]) => n > 0))
assert.equal(count().length, 0)
map.forget()
assert.ok(count().length > 0)
map.change({ do: 'set_property', layer: 'land', key: 'fill-color', value: '#ff0000' })
assert.throws(() => map.change({ do: 'remove_layer', layer: 'nowhere' }), /nowhere/)

// What the style specification says about a style.
const strict = await rules(await readFile(new URL('blood-map-rules.wasm', import.meta.url)))
assert.deepEqual(strict.mistakes({ version: 8, sources: {}, layers: [] }), [])
assert.deepEqual(strict.mistakes('{"version": 8, "sources": {}, "layers": [{ "id": "a", "type": "background", "paint": { "background-opacity": "half" } }]}').map(m => m.at), ['layers[0].paint.background-opacity'])
for (const none of ['', '{', '[]', new Uint8Array([255, 254])]) assert.equal(strict.mistakes(none).length, 1)

// Pictures come decoded: by what comes along for that here, and in browsers mostly by these themselves.
const others = await reader(await readFile(new URL('blood-map-files.wasm', import.meta.url)))
// Two pixels, red and a blue that is half there.
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAADklEQVR4nGP4z8AAQg0AD3oDfnfpf5cAAAAASUVORK5CYII=', 'base64')
const dot = others.picture(png)
assert.deepEqual([dot.width, dot.height, ...dot.data], [2, 1, 255, 0, 0, 255, 0, 0, 255, 128])
for (let n = 0; n < png.length - 12; n++) assert.ok(!others.picture(png.subarray(0, n)))
map.image('dot', dot)
assert.throws(() => map.image('no', { ...dot, width: 3 }), /no/)
assert.throws(() => map.image('no', { width: 0, height: 0, data: new Uint8Array() }), /no/)

// Letters out of font files of the style: what to take of which is asked for, and `files.mjs` does it.
const tests = await readFile(new URL('../../../src/font/font_tests.blood', import.meta.url), 'utf8')
const fontOf = name => Buffer.from(tests.match(new RegExp(`const ${name}: .*?= \\[(.*?)\\]`, 's'))[1].replace(/[^\w+/=]/g, ''), 'base64')
const [squares, hindi] = [fontOf('SQUARES_2'), fontOf('HINDI')].map(bytes => others.font(bytes))
const texts = (...all) => all.map(([name, at]) => ({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: at } }))
const signs = core.open('https://m.org/signs.json', { center: [0, 0], zoom: 1, letters: true, eastern: true })
signs.size(200, 100, 1)
const wanted = []
for (let asks; (asks = signs.asks(0)).length; ) {
  for (const url of asks) {
    if (url.startsWith('https')) {
      signs.give(url, new TextEncoder().encode(JSON.stringify({
        version: 8, 'font-faces': { S: 's.woff2', H: [{ url: 'h.woff2', 'unicode-range': ['U+900-97F'] }] },
        sources: { here: { type: 'geojson', data: { type: 'FeatureCollection', features: texts(['A', [-20, 0]], ['हिन्दी', [14, 0]]) } } },
        layers: [{ id: 'here', type: 'symbol', source: 'here', layout: { 'text-field': ['get', 'name'], 'text-font': ['case', ['==', ['get', 'name'], 'A'], ['literal', ['S']], ['literal', ['H']]], 'text-size': 40 } }],
      })), 200)
      continue
    }
    assert.ok(url.startsWith('set:'))
    const { fonts, from, text } = JSON.parse(url.slice(4))
    wanted.push(text ?? from)
    assert.equal(fonts.length, 1)
    const font = { 'https://m.org/s.woff2': squares, 'https://m.org/h.woff2': hindi }[fonts[0].url]
    signs.give(url, (text === undefined ? others.letters([{ font, ranges: fonts[0].ranges }], from) : others.shape(font, text)) ?? new Uint8Array(), 200)
  }
  while (signs.take());
}
assert.deepEqual(wanted.sort(), [0, 'न्दी', 'हि'])
const lettered = signs.draw(0, 0, 200, 100)
const dark = (x, y) => lettered.data[(y * 200 + x) * 4] < 60
// The A of this font is a square, and the letters of the word hang from a line.
assert.ok(dark(40, 55) && !dark(56, 55))
assert.ok(Array.from({ length: 100 }, (_, y) => Array.from({ length: 50 }, (_, x) => dark(115 + x, y)).every(Boolean)).some(Boolean))
assert.equal(others.shape(squares, 'हि'), undefined)
// What is no font has no letters.
for (const bytes of [new Uint8Array(40), fontOf('HINDI').subarray(0, 900)]) {
  const font = others.font(bytes)
  assert.equal(others.shape(font, 'हि'), undefined)
  assert.ok(others.letters([{ font, ranges: [[0, 0x10ffff]] }], 0x900).length < 20)
}
signs.free()

// Moving the view: what is taken hold of stays under the pointer.
const cam = [126.978, 37.5665, 14, 30, 40, 0, 800, 600]
const place = core.grip(cam, 0, 300, 400)
const moved = core.drag(cam, 0, place, 500, 250)
const again = core.grip(moved, 0, 500, 250)
assert.ok(Math.hypot(place[0] - again[0], place[1] - again[1]) < 1e-9)
const [a, b, c, d, e, f, g, h, i] = core.over(moved, cam, 0, 0)
const w = g * 300 + h * 400 + i
assert.ok(Math.hypot((a * 300 + b * 400 + c) / w - 500, (d * 300 + e * 400 + f) / w - 250) < 1e-6)
// Places are found again, one by one and all at once, but not on the far side of the globe.
const [lng, lat] = core.place(cam, 0, 300, 400)
for (const [x, y] of [core.spot(cam, 0, [lng, lat]), map.spots([...cam.slice(0, 6), 800, 600], [[0, 0], [lng, lat]])[1]]) assert.ok(Math.hypot(x - 300, y - 400) < 1e-3)
const globe = [126.978, 37.5665, 2, 0, 0, 0, 800, 600]
assert.ok(core.spot(globe, 1, [lng, lat]) && !core.spot(globe, 1, [lng - 180, -lat]))
// Flying far goes up on the way. All of an area is in view, and a view stays within limits.
const over = [-122.42, 37.77, 12, 0, 0, 0, 800, 600]
assert.deepEqual(core.fly(cam, over, 1).cam, over)
assert.ok(core.fly(cam, over, 0.5).cam[2] < 4 && core.fly(cam, over, 0).length > 10)
const all = core.fit([0, 0, 5, 0, 0, 0, 800, 600], 0, [[126.76, 37.42], [127.19, 37.71]], 20)
const corner = core.spot(all, 0, [126.76, 37.71])
assert.ok(corner[0] > 19.9 && corner[1] > 19.9 && Math.min(...corner) < 20.1)
assert.deepEqual(core.limit(cam, 0, [3, 10, 20]).slice(0, 5), [126.978, 37.5665, 10, 30, 20])
assert.ok(core.limit(cam, 0, [0, 22, 85, 120, 30, 125, 45])[0] < 125)
// What stands on the ground is not drawn out when the view is laid flat.
const flat = core.over([...cam.slice(0, 4), 0, 0, 800, 600], cam, 0, 0)
assert.ok(flat.every((v, i) => Math.abs(v / flat[8] - (i % 4 ? 0 : 1)) < 1e-9))
map.free()
console.log('ok')
