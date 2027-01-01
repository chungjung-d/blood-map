import { BloodMap } from '../blood-map.mjs'

const $ = id => document.getElementById(id)
const el = (tag, props = {}, ...inside) => { const e = Object.assign(document.createElement(tag), props); e.append(...inside); return e }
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
  Earth: { center: [127, 30], zoom: 2, bearing: 0, pitch: 0, ball: true },
}
const HEIGHTS = { type: 'raster-dem', tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'], encoding: 'terrarium', tileSize: 256, maxzoom: 13, attribution: 'Terrain Tiles' }
const SHADE = { id: 'blood-map-shade', type: 'hillshade', source: 'blood-map-heights', paint: { 'hillshade-exaggeration': 0.45, 'hillshade-shadow-color': '#4d4640', 'hillshade-accent-color': '#5c5248' } }

// What the address asks for: `?style=name` or an address of a style, and `#zoom/latitude/longitude/bearing/pitch`.
const asked = new URLSearchParams(location.search).get('style')
const typed = location.hash.slice(1).split('/').map(Number)
const first = Number.isFinite(typed[2]) ? { zoom: typed[0], center: [typed[2], typed[1]], bearing: typed[3] || 0, pitch: typed[4] || 0 } : PLACES.Seoul

let map // the map in front
let style // { key, url, dark }
let hills = false, ball = false
let rival // MapLibre GL JS, when it is there to compare with
let leads = 'ours'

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
  const share = use === before ? 0 : Math.min((use.busy - before.busy) / (use.at - before.at), 1)
  before = use === before ? { ...use, at: performance.now() } : use
  use = before
  shares.push(share)
  shares.shift()
  if ($('dash').hidden) return
  $('d-core').textContent = `${Math.round(share * 100)}% of a core`
  bars('core', shares, 1)
}, 500)
const mega = n => `${n < 9.95e6 ? (n / 1e6).toFixed(1) : Math.round(n / 1e6)} MB`
function spend(next, fresh) {
  use = { ...next, at: performance.now() }
  // Another map begins at nothing.
  if (fresh) before = use
  if (!next.memory) return
  $('d-memory').textContent = mega(next.memory + (next.gpuMemory ?? 0))
  $('d-data').textContent = `${mega(next.bytes)}, ${next.files} files`
  $('d-by').textContent = next.gpu ? 'GPU' : `CPU, ${next.threads ?? 1} thread${next.threads > 1 ? 's' : ''}`
}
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
addEventListener('resize', () => document.body.style.setProperty('--foot', `${$('credit').offsetHeight}px`))

let most = 0
function load(waiting) {
  most = waiting ? Math.max(most, waiting) : 0
  $('load').style.opacity = waiting ? 1 : 0
  $('load').style.transform = `scaleX(${waiting ? 0.08 + 0.92 * (1 - waiting / most) : 1})`
  if (!waiting) setTimeout(() => { if (!most) $('load').style.transform = 'scaleX(0)' }, 400)
}

// ——— Styles ———

/** The style as its server gives it, to look at, once for each address. */
const read = (kept => url => (kept[url] ??= fetch(url).then(r => { if (!r.ok) throw new Error(`The server answered ${r.status}.`); return r.json() })))({})

/** Terrain and globe of the page, put on a map that was just opened. */
async function dress(m, url) {
  if (ball) await m.change({ do: 'set_projection', value: { type: 'globe' } }).catch(() => {})
  if (hills) await raise(m, url)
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
  const m = new BloodMap(box, { style: new URL(next.url, location.href).href, ...view })
  let waiting = true, trouble
  m.addEventListener('trouble', ({ detail }) => { trouble = detail; say(detail) })
  m.addEventListener('picture', ({ detail }) => {
    waiting = !!detail.waiting
    if (open.last === mine) load(detail.waiting)
    if (map === m || !map) { beat(detail.took); credit(m.credit.textContent) }
  })
  m.addEventListener('used', ({ detail }) => { m.used = detail; if (map === m || !map) spend(detail) })
  // With nothing in front yet, every picture on the way is worth seeing.
  const show = () => box.classList.add('shown')
  if (!map) show()
  for (let t = 0; !m.cam && !trouble && t < 400; t++) await wait(50)
  if (open.last !== mine || !m.cam) { m.remove(); box.remove(); if (!m.cam && open.last === mine) { load(0); throw new Error(trouble ?? 'It took too long.') } return }
  await dress(m, next.url).catch(e => say(String(e)))
  if (map) for (let t = 0; (t < 3 || waiting) && t < 120; t++) { m.jumpTo(map.view); await wait(50) }
  if (open.last !== mine) { m.remove(); box.remove(); return }
  const old = map
  map = m
  credit(m.credit.textContent)
  if (m.used) spend(m.used, !!old)
  style = next
  show()
  document.documentElement.dataset.tone = next.dark ? 'dark' : 'light'
  document.querySelector('meta[name=theme-color]').content = next.dark ? '#171112' : '#ffffff'
  m.addEventListener('move', moved)
  m.addEventListener('click', tell)
  if (old) { const layer = old.box.parentElement; layer.style.zIndex = -1; setTimeout(() => { old.remove(); layer.remove() }, 500) }
  chosen(next)
  note()
  moved()
  window.map = m
}
async function pick(next) {
  const before = style
  chosen(next)
  $('found').replaceChildren()
  try {
    await open(next, map?.view ?? first)
    if (rival && style === next) challenge()
  } catch (e) {
    say(`This style could not be drawn. ${e.message}`)
    chosen(before)
  }
}

for (const [key, s] of Object.entries(STYLES)) {
  s.key = key
  const b = el('button', { type: 'button', onclick: () => style !== s && pick(s) }, el('img', { src: `styles/${key}.jpg`, alt: '', width: 88, height: 56 }), s.name)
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
  return { url, name: json.name, dark: isDark(json) }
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

// ——— Where and how ———

for (const [name, p] of Object.entries(PLACES)) $('places').append(el('button', { type: 'button', textContent: name, onclick: () => visit(name, p) }))
const mark = name => { for (const b of $('places').children) b.setAttribute('aria-pressed', b.textContent === name) }
async function visit(name, { hills: high = false, ball: round = false, ...view }) {
  leads = 'ours'
  mark(name)
  $('found').replaceChildren()
  await map?.ready
  if (round !== ball) await setBall(round)
  if (high !== hills) await setHills(high)
  map.jumpTo(view)
}
const press = (id, on) => $(id).setAttribute('aria-pressed', on)
async function setHills(on) {
  hills = on
  press('hills', on)
  await (on ? raise(map, style.url) : lower(map)).catch(e => say(String(e)))
  if (rival) on ? lift() : rival.setTerrain(null) && rival.getLayer(SHADE.id) && rival.removeLayer(SHADE.id)
}
async function setBall(on) {
  ball = on
  press('ball', on)
  await map.change({ do: 'set_projection', value: { type: on ? 'globe' : 'mercator' } })
  rival?.setProjection({ type: on ? 'globe' : 'mercator' })
}
const act = (id, does) => { $(id).onclick = async () => { leads = 'ours'; await map?.ready; does() } }
act('in', () => map.zoomBy(1))
act('out', () => map.zoomBy(-1))
act('north', () => map.easeTo({ bearing: 0, pitch: 0 }))
act('tilt', () => map.easeTo({ pitch: map.view.pitch > 1 ? 0 : 60 }))
act('hills', () => { setHills(!hills); if (hills && map.view.pitch < 30) map.easeTo({ pitch: 65 }) })
act('ball', () => { setBall(!ball); if (ball && map.view.zoom > 5) map.easeTo({ zoom: 2.2, pitch: 0, bearing: 0 }, 1400) })

let noted
const note = () => {
  const { center, zoom, bearing, pitch } = map.view
  const query = style.key === 'liberty' ? '' : `?style=${style.key ?? encodeURIComponent(style.url)}`
  history.replaceState(null, '', `${location.pathname}${query}#${[zoom.toFixed(2), center[1].toFixed(5), center[0].toFixed(5), bearing.toFixed(1), pitch.toFixed(1)].join('/')}`)
}
function moved() {
  const { bearing, pitch } = map.view
  $('needle').style.transform = `rotate(${-bearing}deg)`
  press('tilt', pitch > 1)
  clearTimeout(noted)
  noted = setTimeout(note, 200)
  if (rival && leads === 'ours') rival.jumpTo(map.view)
}
$('maps').addEventListener('pointerdown', () => { leads = 'ours'; mark() }, { capture: true })
$('maps').addEventListener('wheel', () => { leads = 'ours'; mark() }, { capture: true, passive: true })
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

function lift() {
  if (!rival.getSource(SHADE.source)) rival.addSource(SHADE.source, HEIGHTS)
  rival.setTerrain({ source: SHADE.source, exaggeration: 1.3 })
  if (!rival.getLayer(SHADE.id)) rival.addLayer(SHADE, rival.getStyle().layers.find(l => l.type === 'line')?.id)
}
async function challenge() {
  const { Map: Other } = await import('./maplibre/maplibre-gl.mjs')
  rival?.remove()
  const view = map.view
  rival = new Other({ container: 'other', style: new URL(style.url, location.href).href, ...view, maxPitch: 85, attributionControl: false, fadeDuration: 0 })
  rival.on('move', () => { if (leads === 'theirs') map.jumpTo({ center: rival.getCenter().toArray(), zoom: rival.getZoom(), bearing: rival.getBearing(), pitch: rival.getPitch() }) })
  rival.once('style.load', () => { if (ball) rival.setProjection({ type: 'globe' }); if (hills) lift() })
}
$('other').addEventListener('pointerdown', () => { leads = 'theirs'; mark() }, { capture: true })
$('other').addEventListener('wheel', () => { leads = 'theirs'; mark() }, { capture: true, passive: true })
$('both').onclick = async () => {
  await map?.ready
  const on = !document.body.classList.contains('both')
  press('both', on)
  if (on) {
    try { document.body.classList.add('both'); $('cut').hidden = false; await challenge() } catch (e) { say('MapLibre GL JS did not start here.'); document.body.classList.remove('both'); $('cut').hidden = true; press('both', false) }
  } else { document.body.classList.remove('both'); $('cut').hidden = true; rival?.remove(); rival = undefined }
}
const cut = share => { const c = Math.min(Math.max(share, 4), 96); document.body.style.setProperty('--cut', `${c}%`); $('cut').setAttribute('aria-valuenow', Math.round(c)) }
$('cut').onpointerdown = e => { $('cut').setPointerCapture(e.pointerId); $('cut').onpointermove = m => cut((m.clientX / innerWidth) * 100) }
$('cut').onpointerup = $('cut').onpointercancel = () => { $('cut').onpointermove = null }
$('cut').onkeydown = e => { const by = { ArrowLeft: -2, ArrowRight: 2 }[e.key]; if (by) { e.preventDefault(); cut(+$('cut').getAttribute('aria-valuenow') + by) } }

// ——— Begin ———

mark(Number.isFinite(typed[2]) ? undefined : 'Seoul')
let begin = STYLES[asked] ?? STYLES.liberty
if (asked && !STYLES[asked]) { try { begin = await foreign(new URL(asked, location.href).href) } catch (e) { say(`That style could not be read. ${e.message}`) } }
document.documentElement.dataset.tone = begin.dark ? 'dark' : 'light'
pick(begin)
