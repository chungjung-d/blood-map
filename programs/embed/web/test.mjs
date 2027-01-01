// Draws a map with what was built, without a browser: node programs/embed/web/test.mjs
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { load, whole } from './map.mjs'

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
  const words = map.post(0, 0, anew)
  assert.deepEqual(whole(crew.map(d => d.draw(words, width, height)), width, height), data)
}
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
assert.throws(() => map.image('dot', new Uint8Array(4)), /dot/)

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
