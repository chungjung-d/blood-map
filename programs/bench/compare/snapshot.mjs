// Keeps part of a real map on disk, so that measuring it needs no network: node snapshot.mjs DIR
//
// The map is OpenFreeMap's Liberty style over OpenStreetMap data, around the centre of Seoul. Each view
// is a style of its own next to the tiles, sprites and glyphs that all of them share.
import fs from 'node:fs'
import path from 'node:path'

const HOST = 'https://tiles.openfreemap.org'
const CENTER = [126.978, 37.5665]
const VIEWS = {
  'seoul-district': { zoom: 12, pitch: 0 },
  'seoul-streets': { zoom: 15.3, pitch: 0 },
  'seoul-3d': { zoom: 15.3, pitch: 60 },
}
/** Tiles kept to each side of the middle one. */
const AROUND = 4

const dir = process.argv[2]
const todo = []
const keep = (from, to) => todo.push([from, path.join(dir, to)])

const json = async (url) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`)
  return r.json()
}
const style = await json(`${HOST}/styles/liberty`)

const spot = (z) => {
  const s = Math.sin((CENTER[1] * Math.PI) / 180)
  return [(CENTER[0] / 360 + 0.5) * 2 ** z, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** z].map(Math.floor)
}
for (const [name, s] of Object.entries(style.sources)) {
  // It becomes the name of a directory.
  if (!/^[\w-]+$/.test(name)) throw new Error(`a source called ${name}`)
  if (s.url) {
    const about = await json(s.url)
    Object.assign(s, { tiles: about.tiles, minzoom: about.minzoom, maxzoom: about.maxzoom, attribution: about.attribution })
    delete s.url
    console.log(`${name}: ${about.tiles[0]}`)
  }
  const end = path.extname(s.tiles[0]) || '.pbf'
  for (let z = s.minzoom ?? 0; z <= (s.maxzoom ?? 14); z++) {
    const [x0, y0] = spot(z)
    // Far tiles of a tilted view come from lower zoom levels, never from much lower ones.
    const r = z < 9 ? 0 : AROUND
    for (let x = x0 - r; x <= x0 + r; x++) for (let y = y0 - r; y <= y0 + r; y++) {
      keep(s.tiles[0].replace('{z}', z).replace('{x}', x).replace('{y}', y), `tiles/${name}/${z}/${x}/${y}${end}`)
    }
  }
  s.tiles = [`tiles/${name}/{z}/{x}/{y}${end}`]
}

for (const f of ['.json', '.png', '@2x.json', '@2x.png']) keep(style.sprite + f, `sprite${f}`)
style.sprite = 'sprite'

const fonts = new Set()
JSON.stringify(style.layers.map((l) => l.layout?.['text-font'] ?? []), (_, v) => (typeof v === 'string' && v.startsWith('Noto') && fonts.add(v), v))
// Latin and punctuation, kana, Chinese characters and Hangul.
const blocks = [[0x0000, 0x05ff], [0x1e00, 0x26ff], [0x3000, 0x33ff], [0x4e00, 0x9fff], [0xac00, 0xd7ff], [0xfe00, 0xffff]]
for (const f of fonts) for (const [a, b] of blocks) for (let at = a; at < b; at += 256) {
  const range = `${at}-${at + 255}.pbf`
  keep(style.glyphs.replace('{fontstack}', encodeURIComponent(f)).replace('{range}.pbf', range), `fonts/${encodeURIComponent(f)}/${range}`)
}
style.glyphs = 'fonts/{fontstack}/{range}.pbf'

let bytes = 0, none = 0
const fetchOne = async ([from, to]) => {
  if (fs.existsSync(to)) return
  for (let n = 1; ; n++) {
    try {
      const r = await fetch(from, { signal: AbortSignal.timeout(30_000) })
      if (r.status === 404 || r.status === 204) return void none++
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      const body = Buffer.from(await r.arrayBuffer())
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.writeFileSync(to, body)
      bytes += body.length
      return
    } catch (e) {
      if (n === 5) throw new Error(`${from}: ${e.message}`)
      await new Promise((ok) => setTimeout(ok, 1000 * n))
    }
  }
}
await Promise.all(Array.from({ length: 12 }, async () => { while (todo.length) await fetchOne(todo.pop()) }))
for (const [name, v] of Object.entries(VIEWS)) fs.writeFileSync(path.join(dir, `${name}.json`), JSON.stringify({ ...style, name, center: CENTER, ...v }))
console.log(`${(bytes / 1e6).toFixed(1)} MB, ${none} not on the server`)
