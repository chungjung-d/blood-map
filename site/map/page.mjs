import { BloodMap } from '../blood-map.mjs'

const $ = id => document.getElementById(id)
const el = (tag, props = {}, ...inside) => { const e = Object.assign(document.createElement(tag), props); e.append(...inside); return e }
const press = (id, on) => $(id).setAttribute('aria-pressed', on)
const wait = ms => new Promise(ok => setTimeout(ok, ms))

const OFM = 'https://tiles.openfreemap.org/styles/', VT = 'https://tiles.versatiles.org/assets/styles/'
const STYLES = {
  liberty: { name: 'Liberty', url: OFM + 'liberty' },
  bright: { name: 'Bright', url: OFM + 'bright' },
  colorful: { name: 'Colorful', url: VT + 'colorful/style.json' },
  positron: { name: 'Positron', url: OFM + 'positron' },
  gray: { name: 'Gray', url: VT + 'gray/style.json' },
  fiord: { name: 'Fiord', url: OFM + 'fiord', dark: true },
  evening: { name: 'Evening', url: VT + 'colorful-dark/style.json', dark: true },
  dark: { name: 'Dark', url: OFM + 'dark', dark: true },
  arteries: { name: 'Arteries', url: '../arteries.json', dark: true },
}
const PLACES = {
  Seoul: { center: [126.978, 37.5665], zoom: 15.3, bearing: -15, pitch: 60 },
  'New York': { center: [-74.0105, 40.7085], zoom: 15, bearing: 28, pitch: 60 },
  Paris: { center: [2.2945, 48.8584], zoom: 14.6, bearing: 120, pitch: 50 },
  Tokyo: { center: [139.7671, 35.6812], zoom: 15, bearing: -40, pitch: 60 },
  Dubai: { center: [55.2744, 25.1972], zoom: 14.6, bearing: 130, pitch: 60 },
  Matterhorn: { center: [7.69, 45.99], zoom: 12.3, bearing: 175, pitch: 70, hills: true },
  Earth: { center: [127, 30], bearing: 0, pitch: 0, ball: true }, // as close as all of it fits
}
const HEIGHTS = { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding: 'terrarium', tileSize: 256, maxzoom: 13, attribution: 'Terrain Tiles' }
const SHADE = { id: 'blood-map-shade', type: 'hillshade', source: 'blood-map-heights', paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': '#4d4640', 'hillshade-accent-color': '#5c5248' } }

// What the address asks for: `?style=name` or an address of a style, `by=cpu` to do without the graphics card, `compare` to
// have MapLibre GL JS next to it, and `#zoom/latitude/longitude/bearing/pitch`.
const query = new URLSearchParams(location.search)
const asked = query.get('style')
const typed = location.hash.slice(1).split('/').map(Number)
const first = Number.isFinite(typed[2]) ? { zoom: typed[0], center: [typed[2], typed[1]], bearing: typed[3] || 0, pitch: typed[4] || 0 } : PLACES.Seoul

let map // the map in front
let fresh // the map that is being opened behind it
let style // { key, url, dark }
let wanted // the style that was asked for last, which may still be on its way
let hills = false, ball = false
let by = query.get('by') === 'cpu' ? 'cpu' : 'gpu'
let rival // MapLibre GL JS, when it is there to compare with
let coming // the next one, until it is complete

const say = text => { $('say').textContent = text; $('say').classList.add('on'); clearTimeout(say.last); say.last = setTimeout(() => $('say').classList.remove('on'), 3200) }

// ——— What it costs ———

const beats = []
function beat(took) {
  $('ms').textContent = $('d-ms').textContent = `${Math.round(took)} ms`
  beats.push(took)
  if (beats.length > BARS) beats.shift()
  bars('beat', beats, 60)
}
const BARS = 46
/** The newest of `of` at the right, as high as `top` or the highest of them. */
function bars(id, of, top) {
  if ($('dash').hidden) return
  const c = $(id), sharp = devicePixelRatio || 1, w = (c.width = c.clientWidth * sharp), h = (c.height = c.clientHeight * sharp)
  const ink = c.getContext('2d'), step = w / BARS, high = Math.max(...of, top)
  ink.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--on')
  of.forEach((v, i) => { const t = Math.max((v / high) * h, sharp); ink.globalAlpha = i === of.length - 1 ? 1 : 0.5; ink.fillRect(w - (of.length - i) * step, h - t, step * 0.68, t) })
}

/** What a map has taken so far, as it tells, and the share of a core it took lately. */
const shares = Array(BARS).fill(0)
let use = { busy: 0, at: performance.now() }, before = use
setInterval(() => {
  if (document.hidden) return
  // A map that rests says nothing, so what it tells next counts from the last look at it.
  const share = use === before ? 0 : Math.max((use.busy - before.busy) / (use.at - before.at), 0)
  before = use === before ? { ...use, at: performance.now() } : use
  use = before
  shares.push(share)
  shares.shift()
  if (rival) score(share)
  if ($('dash').hidden) return
  $('d-core').textContent = cores(share)
  bars('core', shares, 1)
}, 500)
const cores = n => (n < 0.995 ? `${Math.round(n * 100)}% of a core` : `${n.toFixed(1)} cores`)
const mega = n => `${n < 9.95e6 ? (n / 1e6).toFixed(1) : Math.round(n / 1e6)} MB`
function spend(next, fresh) {
  use = { ...next, at: performance.now() }
  // Another map begins at nothing.
  if (fresh) before = use
  if (!next.memory) return
  $('d-memory').textContent = mega(next.memory + (next.gpuMemory ?? 0))
  $('d-data').textContent = `${mega(next.bytes)}, ${next.files} files`
  for (const who of ['by', 'ours']) { press(`${who}-gpu`, next.gpu); press(`${who}-cpu`, !next.gpu) }
  $('d-by').textContent = next.gpu ? '' : threads(next)
}
const threads = ({ threads: n = 1 }) => `${n} thread${n > 1 ? 's' : ''}`
function dash(open) {
  $('dash').hidden = !open
  $('cost').setAttribute('aria-expanded', open)
  $('ms').style.display = open ? 'none' : ''
  if (open) { bars('beat', beats, 60); bars('core', shares, 1) }
}
$('cost').onclick = () => dash($('dash').hidden)
dash(innerWidth > 900 && innerHeight > 640)
/** Whose data it is, each of them once, with the way to them. */
const HOMES = { OpenStreetMap: 'https://www.openstreetmap.org/copyright', OpenFreeMap: 'https://openfreemap.org/', OpenMapTiles: 'https://openmaptiles.org/', VersaTiles: 'https://versatiles.org/', 'ESA WorldCover': 'https://esa-worldcover.org/', 'Terrain Tiles': 'https://registry.opendata.aws/terrain-tiles/' }
function credit(text) {
  if (text === credit.last) return
  credit.last = text
  const once = [...new Set(text.split(/(?=©)|·/).map(t => t.trim()).filter(Boolean))].join(' ')
  $('credit').replaceChildren(...once.split(new RegExp(`(${Object.keys(HOMES).join('|')})`)).map(t => (HOMES[t] ? el('a', { href: HOMES[t], textContent: t }) : t)))
  document.body.style.setProperty('--foot', `${$('credit').offsetHeight}px`)
}
addEventListener('resize', () => { document.body.style.setProperty('--foot', `${$('credit').offsetHeight}px`); lift() })

let most = 0
function load(waiting) {
  most = waiting ? Math.max(most, waiting) : 0
  $('load').style.opacity = waiting ? 1 : 0
  $('load').style.transform = `scaleX(${waiting ? 0.08 + 0.92 * (1 - waiting / most) : 1})`
  if (!waiting) setTimeout(() => { if (!most) $('load').style.transform = 'scaleX(0)' }, 400)
}

// ——— Styles ———

/** The style as its server gives it, to look at, once for each address that answers. */
const read = (kept => url => (kept[url] ??= fetch(url).then(r => { if (!r.ok) throw new Error(`The server answered ${r.status}.`); return r.json() }).catch(e => { delete kept[url]; throw e })))({})

const projection = () => ({ type: ball ? 'globe' : 'mercator' })
/** Gives a map the globe and the terrain that the buttons say, one change after the other however quickly they are
 * pressed. Some styles say themselves that they are globes, but that is for the button. */
function dress(m) {
  const done = (m.dressing ?? Promise.resolve()).then(async () => {
    const { worn } = m, now = { ball, hills }
    if (worn.ball !== now.ball) { await m.change({ do: 'set_projection', value: projection() }); worn.ball = now.ball }
    if (worn.hills !== now.hills) { await (now.hills ? raise(m, m.from) : lower(m)); worn.hills = now.hills }
  })
  m.dressing = done.catch(() => {})
  // A map that is taken away does not answer any more.
  return Promise.race([done, m.away]).catch(e => {
    if (m !== map && m !== fresh) return
    say(`That could not be done. ${e.message ?? e}`)
    if (hills !== m.worn.hills) setHills(m.worn.hills)
  })
}
function shut(m) {
  m.leave()
  m.box.parentElement.remove()
  m.remove()
}
async function raise(m, url) {
  const { layers } = await read(url)
  await m.change({ do: 'add_source', source: SHADE.source, value: HEIGHTS })
  await m.change({ do: 'set_terrain', value: { source: SHADE.source, exaggeration: 1.3 } })
  await m.change({ do: 'add_layer', value: SHADE, before: layers.find(l => l.type === 'line')?.id ?? '' })
}
async function lower(m) {
  await m.change({ do: 'set_terrain', value: null })
  await m.change({ do: 'remove_layer', layer: SHADE.id }).catch(() => {})
  await m.change({ do: 'remove_source', source: SHADE.source }).catch(() => {})
}

/** Marks the style in the gallery, and brings it into sight there. */
function chosen(next) {
  const row = $('styles')
  for (const b of row.children) {
    const is = !!next && b.dataset.key === (next.key ?? 'own'), was = b.getAttribute('aria-pressed') === 'true'
    b.setAttribute('aria-pressed', is)
    if (is && !was) row.scrollTo({ left: b.offsetLeft - (row.clientWidth - b.offsetWidth) / 2, behavior: style ? 'smooth' : 'instant' })
  }
}

/** Opens `next` behind the map that is there, and brings it to the front once it is complete. */
async function open(next, view) {
  const mine = (open.last = {})
  const box = el('div', { className: 'layer' })
  $('maps').append(box)
  const m = (fresh = new BloodMap(box, { style: new URL(next.url, location.href).href, gpu: by === 'gpu', ...view }))
  Object.assign(m, { from: next.url, worn: { hills: false }, away: new Promise(done => (m.leave = done)) })
  let waiting = true, trouble
  m.addEventListener('trouble', ({ detail }) => { trouble = detail; say(detail) })
  m.addEventListener('picture', ({ detail }) => {
    waiting = !!detail.waiting
    if (open.last === mine) load(detail.waiting)
    if (map === m || !map) { beat(detail.took); ours.picture(detail.took); credit(m.credit.textContent) }
    if (map === m) follow(true)
  })
  m.addEventListener('used', ({ detail }) => { m.used = detail; if (map === m || !map) spend(detail) })
  // With nothing in front yet, every picture on the way is worth seeing.
  if (!map) box.classList.add('shown')
  for (let t = 0; !m.cam && !trouble && t < 400; t++) await wait(50)
  if (open.last !== mine || !m.cam) { shut(m); if (!m.cam && open.last === mine) { load(0); throw new Error(trouble ?? 'It took too long.') } return }
  await dress(m)
  // Should it break down, it comes back undressed.
  m.addEventListener('open', () => { m.worn = { hills: false }; dress(m) })
  if (map) for (let t = 0; (t < 3 || waiting) && t < 120; t++) { m.jumpTo(map.view); await wait(50) }
  if (open.last !== mine) return shut(m)
  const old = map
  map = m
  fresh = undefined
  credit(m.credit.textContent)
  if (m.used) spend(m.used, !!old)
  style = next
  // At once: of two maps that fade into each other both would be seen for a while.
  box.classList.add('shown')
  if (old) shut(old)
  steep.last = undefined
  document.documentElement.dataset.tone = next.dark ? 'dark' : 'light'
  document.querySelector('meta[name=theme-color]').content = next.dark ? '#171112' : '#ffffff'
  m.addEventListener('move', moved)
  m.addEventListener('click', tell)
  chosen(next)
  note()
  moved()
  window.map = m
}
/** Draws `wanted` the way it is asked for now. If that cannot be had, the page says again what there is. */
async function renew(view) {
  await open(wanted, view).catch(e => {
    say(`This style could not be drawn. ${e.message}`)
    wanted = style
    chosen(style)
    if (map) paints(map.options.gpu ? 'gpu' : 'cpu')
  })
  const other = coming ?? rival
  if (other && style && wanted === style && other.from !== style.url) challenge().catch(() => {})
}
async function pick(next) {
  wanted = next
  chosen(next)
  if (next.ball && !ball) { ball = true; press('ball', true); lift() }
  $('found').replaceChildren()
  if (rival) challenge(next).catch(() => {})
  await renew(map?.view ?? first)
}

for (const [key, s] of Object.entries(STYLES)) {
  s.key = key
  const b = el('button', { type: 'button', onclick: () => wanted !== s && pick(s) }, el('img', { src: `styles/${key}.jpg`, alt: '', width: 88, height: 56 }), s.name)
  b.dataset.key = key
  $('styles').append(b)
}
const own = el('button', { type: 'button', onclick: () => { $('wrong').textContent = ''; $('own').showModal() } }, el('span', { className: 'plus', textContent: '+' }), 'Your own')
own.dataset.key = 'own'
$('styles').append(own)

/** Whether the paper of a style is dark, so that the instruments go with it. */
const isDark = ({ layers = [] }) => {
  const c = layers.find(l => l.type === 'background')?.paint?.['background-color']
  if (typeof c !== 'string') return false
  const ink = el('canvas', { width: 1, height: 1 }).getContext('2d')
  ink.fillStyle = c
  ink.fillRect(0, 0, 1, 1)
  const [r, g, b] = ink.getImageData(0, 0, 1, 1).data
  return r * 0.3 + g * 0.6 + b * 0.1 < 110
}
async function foreign(url) {
  const json = await read(url)
  if (json.version !== 8 || !Array.isArray(json.layers)) throw new Error('This is not a MapLibre style, version 8.')
  return { url, name: json.name, dark: isDark(json), ball: json.projection?.type === 'globe' }
}
$('own').querySelector('form').onsubmit = async e => {
  if (e.submitter?.value !== 'yes') return
  e.preventDefault()
  $('wrong').textContent = ''
  try {
    const next = await foreign($('address').value.trim())
    $('own').close()
    pick(next)
  } catch (err) {
    $('wrong').textContent = err instanceof TypeError ? 'It cannot be read from here. Its server may not let other sites in.' : err instanceof SyntaxError ? 'There is no JSON at this address.' : err.message
  }
}

function paints(next) {
  by = next
  for (const b of ['gpu', 'cpu']) { press(`by-${b}`, b === by); press(`ours-${b}`, b === by) }
}
/** Has the graphics card or the processor draw the map from here on: another map in place of this one. */
async function draw(next) {
  if (!style || (next === by && (next === 'cpu' || use.gpu))) return
  paints(next)
  const before = map
  await renew(map.view)
  // Somebody may have asked for something else meanwhile.
  if (map === before || by !== next) return
  if (by === 'gpu') for (let t = 0; !map.used && t < 40; t++) await wait(50)
  if (by === 'gpu' && !map.used?.gpu) say('This browser has no graphics card for a page to draw with.')
}
for (const b of ['gpu', 'cpu']) $(`by-${b}`).onclick = $(`ours-${b}`).onclick = () => draw(b)

// ——— The globe ———

/** Where there is room between the instruments, from the top down. */
const room = () => [innerWidth > 620 ? 0 : $('cost').getBoundingClientRect().bottom, $('places').getBoundingClientRect().top]
/** Puts the middle of the map in the middle of that room, for a globe. */
function lift() {
  const [top, bottom] = room()
  lift.by = ball ? Math.max(Math.round((innerHeight - top - bottom) / 2), 0) : 0
  document.body.style.setProperty('--lift', `${lift.by}px`)
  document.body.classList.toggle('round', ball)
}
/** The zoom level at which all of the globe is seen, from above `latitude`. */
function whole(latitude) {
  const [top, bottom] = room(), goal = Math.min(bottom - top, innerWidth) * 0.46
  const away = (innerHeight + 2 * lift.by) * 1.5 // from the camera to the ground, in pixels like all of this
  const edge = zoom => { const r = (512 * 2 ** zoom) / (2 * Math.PI * Math.cos((latitude * Math.PI) / 180)); return (r * away) / Math.sqrt((away + r) ** 2 - r * r) }
  let zoom = 4
  while (zoom > -1 && edge(zoom) > goal) zoom -= 0.02
  return zoom
}
/** From far away a globe is looked at from above. Tilted it would sink out of the view. */
function steep(zoom) {
  const most = ball ? Math.min(Math.max((zoom - 2.5) * 25, 0), 85) : 85
  if (most === steep.last) return
  steep.last = most
  map.setLimits({ maxPitch: most })
}

// ——— Where and how ———

for (const [name, p] of Object.entries(PLACES)) $('places').append(el('button', { type: 'button', textContent: name, onclick: () => visit(name, p) }))
const mark = name => { for (const b of $('places').children) b.setAttribute('aria-pressed', b.textContent === name) }
async function visit(name, { hills: high = false, ball: round = false, ...view }) {
  spin(0)
  mark(name)
  $('found').replaceChildren()
  await map?.ready
  if (round !== ball) await setBall(round)
  if (high !== hills) await setHills(high)
  map.jumpTo(round ? { zoom: whole(view.center[1]), ...view } : view)
}
async function setHills(on) {
  hills = on
  press('hills', on)
  await Promise.all([map, fresh].filter(m => m?.cam).map(dress))
  for (const m of others()) if (m.there) on ? heap(m) : m.setTerrain(null) && m.getLayer(SHADE.id) && m.removeLayer(SHADE.id)
}
async function setBall(on) {
  ball = on
  press('ball', on)
  lift()
  if (map) steep(map.view.zoom)
  await Promise.all([map, fresh].filter(m => m?.cam).map(dress))
  for (const m of others()) if (m.there) m.setProjection(projection())
}
const act = (id, does) => { $(id).onclick = async () => { spin(0); await map?.ready; does() } }
act('in', () => map.zoomBy(1))
act('out', () => map.zoomBy(-1))
act('north', () => map.easeTo({ bearing: 0, pitch: 0 }))
act('tilt', () => { const { pitch, zoom } = map.view; map.easeTo(pitch > 1 ? { pitch: 0 } : { pitch: 60, zoom: ball ? Math.max(zoom, 5) : zoom }) })
act('hills', () => { setHills(!hills); if (hills && map.view.pitch < 30) map.easeTo({ pitch: 65 }) })
act('ball', () => { setBall(!ball); if (ball && map.view.zoom > 5) map.easeTo({ zoom: whole(map.view.center[1]), pitch: 0, bearing: 0 }, 1400) })

let noted
const note = () => {
  const { center, zoom, bearing, pitch } = map.view
  const asks = [style.key !== 'liberty' && `style=${style.key ?? encodeURIComponent(style.url)}`, by === 'cpu' && 'by=cpu', document.body.classList.contains('both') && 'compare'].filter(Boolean).join('&')
  history.replaceState(null, '', `${location.pathname}${asks && `?${asks}`}#${[zoom.toFixed(2), center[1].toFixed(5), center[0].toFixed(5), bearing.toFixed(1), pitch.toFixed(1)].join('/')}`)
}
function moved() {
  moved.last = performance.now()
  const { zoom, bearing, pitch } = map.view
  steep(zoom)
  $('needle').style.transform = `rotate(${-bearing}deg)`
  press('tilt', pitch > 1)
  clearTimeout(noted)
  noted = setTimeout(note, 200)
  follow()
}
const taken = () => { spin(0); mark() }
$('maps').addEventListener('pointerdown', taken, { capture: true })
$('maps').addEventListener('wheel', taken, { capture: true, passive: true })
$('link').onclick = async () => {
  note()
  try { await navigator.clipboard.writeText(location.href); say('Link copied. It leads to this view in this style.') } catch { say('The link is in the address bar.') }
}

/** What is under a tap. */
async function tell({ detail: { x, y } }) {
  const [top] = await map.featuresAt(x, y)
  if (!top) return $('found').replaceChildren()
  const p = top.properties, plain = t => t.replace(/[-_](3d|fill|line|outline)$/i, '').replace(/[-_:]+/g, ' ').replace(/^./, c => c.toUpperCase())
  const name = p['name:en'] || p.name_en || p.name || p.ref || plain(String(p.class || p.kind || top.layer))
  const rows = Object.entries(p).filter(([k, v]) => !/^name|:/.test(k) && v !== '' && v !== null).slice(0, 6)
  $('found').replaceChildren(el('h2', { textContent: p.name && p.name !== name ? `${name} ${p.name}` : name }), el('code', { textContent: top.layer }), el('dl', {}, ...rows.flatMap(([k, v]) => [el('dt', { textContent: k.replaceAll('_', ' ') }), el('dd', { textContent: v })])))
}

// ——— Next to MapLibre GL JS ———

/** One side of the comparison: how many pictures reach the screen in a second, and what they take. */
class Side {
  constructor(id) {
    this.box = $(id)
    this.clear()
  }
  clear() {
    this.frames = [] // when the last ones were shown, and how long they took
    this.work = 0
    for (const c of ['.fps b', '.ms', '.core']) this.put(c, '–')
    this.box.classList.add('rests')
  }
  put(where, text) { this.box.querySelector(where).textContent = text }
  picture(took) {
    this.work += took
    // The screen shows the last of those that come between two of its own pictures.
    const frame = document.timeline.currentTime, last = this.frames.at(-1)
    if (last?.frame === frame) last.took = took
    else this.frames.push({ frame, took })
  }
  /** Writes down the last second, with `share` of a core that it worked. Pictures of a map that rests do not count.
   * `gpu` says whether a graphics card still has to draw what was timed, which a page cannot time. */
  score(share, moves, gpu) {
    const now = document.timeline.currentTime
    this.frames = moves ? this.frames.filter(f => now - f.frame < 1000) : []
    const n = this.frames.length
    moves &&= n > 2
    this.box.classList.toggle('rests', !moves)
    if (!moves) return
    this.put('.fps b', Math.round(((n - 1) * 1000) / (this.frames[n - 1].frame - this.frames[0].frame)))
    this.put('.ms', `${this.frames.map(f => f.took).sort((a, b) => a - b)[n >> 1].toFixed(1)} ms${gpu ? ' + GPU' : ''}`)
    this.put('.core', `${Math.round(share * 100)}%`)
  }
}
const ours = new Side('ours'), theirs = new Side('theirs')
let scored = performance.now()
/** Both sides, twice a second. `share` is what ours worked. */
function score(share) {
  const now = performance.now(), moves = now - moved.last < 150
  ours.score(share, moves, map?.used?.gpu ?? true)
  theirs.score(theirs.work / (now - scored), moves, true)
  theirs.work = 0
  scored = now
  if (!map?.used) return
  ours.put('.memory', mega(map.used.memory + (map.used.gpuMemory ?? 0)))
}

/** Turns both for `ms` milliseconds. */
function spin(ms) {
  const mine = (spin.last = ms ? {} : undefined)
  $('spin').setAttribute('aria-pressed', !!ms)
  $('spin').lastElementChild.textContent = ms ? 'Stop' : 'Turn both'
  if (!ms) return
  const from = map.view.bearing, start = performance.now()
  const step = () => {
    if (spin.last !== mine) return
    const t = performance.now() - start
    if (t > ms) return spin(0)
    // All the way around in half a minute, as slowly at first and last as a hand would.
    const eased = Math.min(t, 600) / 2 + Math.max(t - 600, 0)
    map.jumpTo({ bearing: ((((from + eased * 0.012) % 360) + 540) % 360) - 180 })
    requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}
$('spin').onclick = () => spin(spin.last ? 0 : 30000)

/** The maps of MapLibre GL JS that are there. */
const others = () => [rival, coming].filter(Boolean)
/** Has them show what is on the screen on this side. That may be a picture behind where the map is by now, and next to each
 * other everything on the line between them would be seen twice. */
function follow(rests) {
  const to = map.shown, now = JSON.stringify(to)
  if (rests && now === follow.last) return
  follow.last = now
  for (const m of others()) m.jumpTo(to)
}
function heap(m) {
  if (!m.getSource(SHADE.source)) m.addSource(SHADE.source, HEIGHTS)
  m.setTerrain({ source: SHADE.source, exaggeration: 1.3 })
  if (!m.getLayer(SHADE.id)) m.addLayer(SHADE, m.getStyle().layers.find(l => l.type === 'line')?.id)
}
const away = m => { m?.remove(); m?.box.remove() }
/** Opens MapLibre GL JS in style `s`, behind the one that is there until it is complete. */
async function challenge(s = style) {
  const mine = (challenge.last = {})
  const { Map: Other } = await import('./maplibre/maplibre-gl.mjs')
  if (challenge.last !== mine) return
  const box = el('div', { className: 'layer' })
  $('other').append(box)
  away(coming)
  coming = undefined
  let m
  try {
    m = new Other({ container: box, style: new URL(s.url, location.href).href, ...map.shown, maxPitch: 85, interactive: false, attributionControl: false, fadeDuration: 0 })
  } catch (e) {
    box.remove()
    throw e
  }
  Object.assign(m, { box, from: s.url })
  const show = () => {
    box.classList.add('shown')
    away(rival)
    rival = m
    coming = undefined
  }
  if (rival) { coming = m; m.on('render', () => coming === m && m.loaded() && show()) } else show()
  m.once('style.load', () => { m.there = true; m.setProjection(projection()); if (hills) heap(m) })
  const paint = m._render
  if (paint) m._render = (...a) => { const start = performance.now(), done = paint.apply(m, a); if (m === rival) theirs.picture(performance.now() - start); return done }
  const gl = m.getCanvas().getContext('webgl2'), names = gl?.getExtension('WEBGL_debug_renderer_info')
  $('theirs-by').textContent = /swiftshader|llvmpipe|software|basic render/i.test(gl?.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '') ? 'CPU, in place of a GPU' : 'GPU'
  return m
}
async function compare(on) {
  spin(0)
  press('both', on)
  document.body.classList.toggle('both', on)
  $('cut').hidden = $('race').hidden = !on
  note()
  if (!on) {
    challenge.last = undefined
    others().forEach(away)
    return (rival = coming = undefined)
  }
  $('found').replaceChildren()
  ours.clear()
  theirs.clear()
  try {
    const m = await challenge()
    // Numbers say more than a divided picture, so both turn a little once they are complete.
    if (m && !matchMedia('(prefers-reduced-motion: reduce)').matches) m.once('idle', () => { if (rival === m) spin(6000) })
  } catch {
    say('MapLibre GL JS needs WebGL, and this browser does not have it.')
    compare(false)
  }
}
$('both').onclick = async () => { await map?.ready; compare(!document.body.classList.contains('both')) }

const cut = share => { const c = Math.min(Math.max(share, 4), 96); document.body.style.setProperty('--cut', `${c}%`); $('cut').setAttribute('aria-valuenow', Math.round(c)) }
$('cut').onpointerdown = e => { $('cut').setPointerCapture(e.pointerId); $('cut').onpointermove = m => cut((m.clientX / innerWidth) * 100) }
$('cut').onpointerup = $('cut').onpointercancel = () => { $('cut').onpointermove = null }
$('cut').onwheel = e => map?.canvas.dispatchEvent(new WheelEvent('wheel', e))
$('cut').onkeydown = e => { const by = { ArrowLeft: -2, ArrowRight: 2 }[e.key]; if (by) { e.preventDefault(); cut(+$('cut').getAttribute('aria-valuenow') + by) } }

// ——— Begin ———

mark(Number.isFinite(typed[2]) ? undefined : 'Seoul')
let begin = STYLES[asked] ?? STYLES.liberty
if (asked && !STYLES[asked]) { try { begin = await foreign(new URL(asked, location.href).href) } catch (e) { say(`That style could not be read. ${e.message}`) } }
document.documentElement.dataset.tone = begin.dark ? 'dark' : 'light'
lift()
await pick(begin)
if (query.has('compare')) compare(true)
