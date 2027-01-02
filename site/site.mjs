import { BloodMap } from './blood-map.mjs'

const $ = id => document.getElementById(id)
const still = matchMedia('(prefers-reduced-motion: reduce)')
const el = (tag, props = {}, ...inside) => { const e = Object.assign(document.createElement(tag), props); e.append(...inside); return e }

/** Calls `see(true)` when `what` comes near the screen and `see(false)` when it has left. */
const near = (what, margin, see) => new IntersectionObserver(all => see(all.at(-1).isIntersecting), { rootMargin: margin }).observe(what)

/** A map in `box` that lets the page scroll, and can be put away so that only its last picture stays. */
class Live {
  constructor(box, options) { this.box = box; this.options = options }
  start() {
    if (this.map) return this.map
    this.map = new BloodMap(this.box, this.options)
    // The wheel belongs to the page.
    this.box.onwheel ??= this.box.addEventListener('wheel', e => e.stopPropagation(), { capture: true }) ?? null
    this.waiting = true
    this.map.addEventListener('picture', ({ detail }) => {
      this.waiting = !!detail.waiting
      this.box.querySelector('canvas.kept')?.remove()
      this.onpicture?.(detail)
    })
    this.map.addEventListener('trouble', ({ detail }) => this.ontrouble?.(detail))
    this.map.addEventListener('used', ({ detail }) => { this.gpu = detail.gpu; this.onused?.() })
    return this.map
  }
  /** Resolves when nothing is left to load, or after `most` milliseconds. */
  async full(most = 6000) {
    const end = performance.now() + most
    await new Promise(ok => setTimeout(ok, 120))
    while (this.waiting && performance.now() < end) await new Promise(ok => setTimeout(ok, 60))
  }
  stop() {
    if (!this.map) return
    const { canvas } = this.map
    if (canvas.width > 1) { const kept = el('canvas', { className: 'kept', width: canvas.width, height: canvas.height }); kept.getContext('2d').drawImage(canvas, 0, 0); this.box.append(kept) }
    this.options = { ...this.options, ...(this.map.cam && this.map.view) }
    this.map.remove()
    this.map = this.gpu = undefined
  }
}

// ——— The city behind the words ———

const narrow = matchMedia('(max-width: 760px)').matches
const CITIES = {
  Seoul: { center: [126.9905, 37.542], zoom: 13.2, bearing: -12, pitch: 55 },
  'New York': { center: [-73.99, 40.722], zoom: 13, bearing: 20, pitch: 55 },
  Paris: { center: [2.335, 48.862], zoom: 12.9, bearing: 0, pitch: 45 },
  Tokyo: { center: [139.76, 35.668], zoom: 12.6, bearing: 15, pitch: 50 },
  Istanbul: { center: [28.985, 41.03], zoom: 12.7, bearing: -20, pitch: 50 },
  London: { center: [-0.105, 51.508], zoom: 12.8, bearing: 8, pitch: 50 },
}
const sized = ({ zoom, ...view }) => ({ ...view, zoom: narrow ? zoom - 0.9 : zoom })
/** The map of the first screen. Each gets a place of its own in there, for the next one to be drawn behind it. */
const stand = (gpu, view) => { const box = el('div'); $('city').prepend(box); return new Live(box, { style: 'arteries.json', ...view, gpu }) }
let hero = stand(true, sized(CITIES.Seoul))
let city = 'Seoul'

const flood = () => {
  const box = $('city')
  $('hero').classList.remove('waits')
  box.classList.add('there')
  if (still.matches) return
  box.classList.remove('flood')
  void box.offsetWidth
  box.classList.add('flood')
}
const tell = () => {
  if (!hero.map?.cam) return
  const { center: [lng, lat], zoom } = hero.map.view
  $('at').textContent = `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? 'S' : 'N'} ${Math.abs(((lng + 540) % 360) - 180).toFixed(4)}° ${((lng + 540) % 360) - 180 < 0 ? 'W' : 'E'}`
  // A bar of a round length, for the middle of the view.
  const metre = (512 * 2 ** zoom) / (40075016.7 * Math.cos((lat * Math.PI) / 180))
  const length = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000].findLast(m => m * metre <= 130) ?? 10
  $('scale').firstChild.style.width = `${length * metre}px`
  $('scale').lastChild.textContent = length < 1000 ? `${length} m` : `${length / 1000} km`
}
const brief = ms => `${Math.max(Math.round(ms), 1)} ms`
const say = text => { $('live').textContent = text }
const failed = () => { say('This picture of Seoul was drawn by it. The live map could not start here.'); $('by').hidden = true; $('hero').classList.remove('waits') }

// Nobody sees from a picture that stands still what draws it. So the map turns a little, and the pictures that come are
// counted next to those that the screen asks for, which is all that it could show.
const TURN = 7000
/** Pictures a second that the screen shows: the most it was seen to ask for. A page that is held up asks for fewer, which must
 * not make the map look better. */
let screen = 0
let turning
function halt() {
  turning?.end()
  turning = undefined
}
/** Turns the map and says how well that went. Whoever takes hold of the map ends it. */
function turn() {
  halt()
  const { map } = hero
  if (still.matches || !map?.cam || document.hidden) return rest()
  const pictures = [], asked = []
  let rough = false, going = true
  const count = () => {
    pictures.push(performance.now())
    // Where pictures take long there are fewer pixels in them while the map moves.
    rough ||= map.canvas.width < map.canvas.clientWidth * devicePixelRatio * 0.95
  }
  const ask = () => { if (going) { asked.push(performance.now()); requestAnimationFrame(ask) } }
  /** Pictures a second since `since`, and how many the screen shows. */
  const rate = since => {
    const of = asked.filter(t => t > since)
    if (of.length > 1) screen = Math.max(screen, ((of.length - 1) * 1000) / (of.at(-1) - of[0]))
    return [(pictures.filter(t => t > since).length * 1000) / (performance.now() - since), screen].map(Math.round)
  }
  const show = ([n, of]) => { $('count').textContent = Math.min(n, of); $('of').textContent = `of ${of} pictures a second` }
  map.addEventListener('picture', count)
  ask()
  const began = performance.now()
  const often = setInterval(() => { if (performance.now() - began > 900) show(rate(performance.now() - 800)) }, 300)
  const done = setTimeout(() => { const all = rate(began + 400); halt(); show(all); rest(rough) }, TURN)
  turning = { end() { going = false; clearInterval(often); clearTimeout(done); map.removeEventListener('picture', count); $('hero').classList.remove('turns') } }
  $('hero').classList.add('turns')
  say(onCard() ? 'Your graphics card draws this.' : 'Only your processor draws this now.')
  map.easeTo({ bearing: map.view.bearing + 32 }, TURN)
}
/** Whether a graphics card draws the map, or was asked to as long as the map has not said. */
const onCard = () => hero.gpu ?? hero.options.gpu
let tried = false // whether somebody has done without the graphics card
function rest(rough) {
  const less = rough ? ' It took fewer pixels while it moved.' : ''
  if (onCard()) say(tried ? `Your graphics card draws this.${less}` : `Your graphics card draws this. Now try it without.${less}`)
  else say(`${$('gpu').disabled ? 'There is no graphics card for this page, so your' : 'Your'} processor draws this by itself.${less}`)
}
for (const what of ['pointerdown', 'keydown']) $('city').addEventListener(what, () => { if (turning) { halt(); rest() } })
document.addEventListener('visibilitychange', () => { if (document.hidden && turning) { halt(); rest() } })

/** Hears what the map in front says. */
function heed(live) {
  live.ontrouble = failed
  live.map.addEventListener('move', tell)
  // What draws is only known a moment after the first picture.
  live.onused = () => { if (live === hero && wanted === live.options.gpu && !$('by').hidden) by() }
}
/** Whether a graphics card draws the map, as far as it said so. */
function by() {
  const want = hero.options.gpu
  if (want && hero.gpu === false) $('gpu').disabled = true
  for (const [id, is] of [['gpu', onCard()], ['cpu', !onCard()]]) $(id).setAttribute('aria-pressed', !!is)
  $('by').hidden = false
}
let wanted = true // whether the graphics card was last asked for
/** Has the same view drawn with or without the graphics card. What is there stays until the other one is complete. */
async function redraw(gpu) {
  wanted = gpu
  if (!hero.map) return
  const mine = (go.last = {})
  if (hero.options.gpu === gpu) { by(); return turn() }
  tried ||= !gpu
  halt()
  say(gpu ? 'Starting it with your graphics card …' : 'Starting it without your graphics card …')
  for (const id of ['gpu', 'cpu']) $(id).setAttribute('aria-pressed', (id === 'gpu') === gpu)
  const old = hero, next = stand(gpu, old.map.view)
  let trouble
  next.ontrouble = () => (trouble = true)
  next.start()
  await Promise.race([next.map.ready, new Promise(ok => setTimeout(ok, 15000))]).catch(() => (trouble = true))
  if (!trouble) await next.full()
  // Something else was asked for meanwhile.
  if (go.last !== mine || trouble) {
    next.map.remove()
    next.box.remove()
    if (trouble && go.last === mine) { wanted = hero.options.gpu; by(); say('That could not be done here.') }
    return
  }
  hero = next
  heed(next)
  next.map.jumpTo(old.map.view)
  old.map.remove()
  old.box.remove()
  by()
  turn()
}
$('gpu').onclick = () => redraw(true)
$('cpu').onclick = () => redraw(false)

async function go(name) {
  for (const b of $('cities').children) b.setAttribute('aria-pressed', b.textContent === (name ?? city))
  const mine = (go.last = {})
  halt()
  const first = !hero.map, map = hero.start()
  if (first) heed(hero)
  if (name) { $('hero').classList.add('waits'); say(`Drawing ${name} …`) }
  await map.ready
  if (name) { city = name; hero.waiting = true; map.jumpTo(sized(CITIES[name])) }
  await hero.full()
  if (go.last !== mine) return
  flood()
  tell()
  by()
  if (wanted === hero.options.gpu) turn()
  else redraw(wanted)
}
for (const name of Object.keys(CITIES)) $('cities').append(el('button', { type: 'button', textContent: name, onclick: () => go(name) }))
go().catch(failed)
near($('hero'), '-8px', seen => { $('hero').classList.toggle('away', !seen); if (!seen && turning) { halt(); rest() } })

// ——— The race ———

const COLUMNS = 6, WIDE = 480, HIGH = 320
const lanes = [...document.querySelectorAll('.lanes figure')].map(f => ({ ms: +f.dataset.ms, ink: f.querySelector('canvas').getContext('2d'), out: f.querySelector('output'), at: -1 }))
const sheet = new Image()
let running = !still.matches, seen = false, clock = 0, last = 0
const show = lane => {
  const drawn = Math.floor(clock / lane.ms), at = drawn % 30
  if (drawn === lane.at) return
  lane.at = drawn
  lane.out.textContent = drawn.toLocaleString('en')
  lane.ink.drawImage(sheet, (at % COLUMNS) * WIDE, Math.floor(at / COLUMNS) * HIGH, WIDE, HIGH, 0, 0, WIDE, HIGH)
}
const tick = now => {
  if (!running || !seen) return
  clock += Math.min(now - last, 100)
  last = now
  lanes.forEach(show)
  requestAnimationFrame(tick)
}
const roll = () => { last = performance.now(); requestAnimationFrame(tick) }
const label = () => { $('play').textContent = running ? 'Pause' : 'Play' }
$('play').onclick = () => { running = !running; label(); roll() }
label()
near(document.querySelector('.lanes'), '300px', yes => {
  seen = yes
  if (!sheet.src) { sheet.onload = () => { lanes.forEach(show); roll() }; sheet.src = 'frames.webp' } else if (yes && sheet.complete) roll()
})

// ——— The numbers, as in docs/benchmarks.md ———

const MAPS = ['Seoul, the whole centre', 'Seoul, streets', 'Seoul, tilted, with its buildings', '10,000 circles', '10,000 buildings', '100,000 buildings']
const TIMES = {
  b4: { names: ['blood-map', 'MapLibre Native', 'GL JS'], note: 'Milliseconds for a picture of 2400 by 1600 pixels. Shorter is better.', rows: [[17.4, 65.2, 182], [28.2, 106, 231], [56.3, 204, 327], [9.6, 58.6, 133], [29.1, 90.7, 166], [66.9, 172, 271]] },
  b1: { names: ['blood-map', 'MapLibre Native', 'GL JS'], note: 'The same pictures with everything held to one CPU.', rows: [[45.6, 143, 452], [71.9, 227, 582], [146, 483, 834], [21.4, 148, 317], [66.8, 186, 400], [157, 387, 669]] },
  bg: { names: ['blood-map', 'GL JS'], digits: 2, note: 'Both on the GPU of an Apple M5 Pro, with all names chosen anew for every picture. On a page names stay for a while, and there GL JS is quicker on the maps of Seoul, too. blood-map has changed since this was measured on 2 January 2027.', rows: [[1.17, 1.2], [1.61, 1.66], [3.79, 3.85], [0.43, 0.29], [0.57, 0.33], [1.52, 0.48]] },
}
const ms = (x, digits) => `${x < 100 ? x.toFixed(digits) : x} ms`
const chart = id => {
  const { names, note, rows, digits = 1 } = TIMES[id]
  const most = Math.max(...rows.flat())
  const before = [...$('chart').querySelectorAll('i')].map(i => i.style.getPropertyValue('--share'))
  let n = 0
  $('chart').replaceChildren(...rows.map((row, k) => el('div', { className: 'row' }, el('b', { textContent: MAPS[k] }), el('ul', {}, ...row.map((t, i) => {
    const bar = el('i')
    bar.style.setProperty('--share', before[n++] ?? 0)
    requestAnimationFrame(() => requestAnimationFrame(() => bar.style.setProperty('--share', t / most)))
    return el('li', { className: i === 0 ? 'own' : i === 2 ? 'gl' : names.length === 2 ? 'gl' : '' }, bar, el('span', { textContent: `${ms(t, digits)} ` }, k === 0 ? el('span', { className: 'who' }) : ''))
  })))))
  $('note').textContent = note
  key(names)
}
const key = names => {
  document.querySelector('.key')?.remove()
  $('chart').before(el('p', { className: 'key' }, ...names.map((n, i) => el('span', { className: i === 0 ? 'own' : i === 2 || names.length === 2 ? 'gl' : 'native', textContent: n }))))
}

/** Tabs that arrow keys move between; `pick(id)` shows one. */
const tabs = (list, pick) => {
  const all = [...list.children]
  const choose = (b, focus) => {
    for (const x of all) { x.setAttribute('aria-selected', x === b); x.tabIndex = x === b ? 0 : -1 }
    if (focus) b.focus()
    b.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
    pick(b.id)
  }
  for (const b of all) b.onclick = () => choose(b)
  list.onkeydown = e => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (by) { e.preventDefault(); choose(all[(all.indexOf(document.activeElement) + by + all.length) % all.length], true) }
  }
}
tabs(document.querySelector('.bars .tabs'), id => { $('chart').setAttribute('aria-labelledby', id); chart(id) })
chart('b4')

// ——— One view in six styles ———

const SIX = { liberty: 'Liberty', positron: 'Positron', colorful: 'Colorful', fiord: 'Fiord', evening: 'Evening', arteries: 'Arteries' }
const slices = Object.entries(SIX).map(([key, name]) => el('a', { href: `map/?style=${key}#13.75/40.72750/-73.99350/29.0/58.0` }, el('img', { src: `strip-${key}.jpg`, alt: `Manhattan in the style ${name}`, loading: 'lazy' }), el('b', { textContent: name })))
/** Gives slice `wide` more room than the others, or all the same. */
const part = wide => {
  const share = slices.map((_, i) => (wide === undefined ? 1 : i === wide ? 5 : 1)), all = share.reduce((a, b) => a + b)
  let at = 0
  slices.forEach((s, i) => { s.style.setProperty('--from', `${(at / all) * 100}%`); at += share[i]; s.style.setProperty('--to', `${(at / all) * 100}%`) })
}
slices.forEach((s, i) => {
  s.onpointerenter = e => e.pointerType === 'mouse' && part(i)
  s.onfocus = () => part(i)
  // A finger first unfolds a slice, and then opens it.
  s.onclick = e => { if (!matchMedia('(hover: hover)').matches && s.dataset.open !== 'yes') { e.preventDefault(); slices.forEach(x => (x.dataset.open = x === s ? 'yes' : '')); part(i) } }
})
$('strip').append(...slices)
$('strip').onpointerleave = () => part()
part()

// ——— A map to try things on ———

const HEIGHTS = { type: 'raster-dem', tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'], encoding: 'terrarium', tileSize: 512, maxzoom: 12, attribution: 'Mapterhorn' }
const SHOWS = {
  // What to draw: the words on its picture, the changes it takes and how to undo them, and where to look.
  Buildings: { says: 'In 3D', look: { center: [126.978, 37.5665], zoom: 15.3, bearing: -15, pitch: 60 }, choices: { Seoul: { center: [126.978, 37.5665], zoom: 15.3, bearing: -15, pitch: 60 }, 'New York': { center: [-74.0105, 40.7085], zoom: 15, bearing: 28, pitch: 60 }, Dubai: { center: [55.2744, 25.1972], zoom: 14.6, bearing: 130, pitch: 60 } } },
  Terrain: {
    says: 'Hills and their shade',
    does: [{ do: 'add_source', source: 'heights', value: HEIGHTS }, { do: 'set_terrain', value: { source: 'heights', exaggeration: 1.4 } }, { do: 'add_layer', value: { id: 'shade', type: 'hillshade', source: 'heights', paint: { 'hillshade-exaggeration': 0.7, 'hillshade-shadow-color': '#3b2f4a' } }, before: 'waterway_tunnel' }],
    undoes: [{ do: 'set_terrain', value: null }, { do: 'remove_layer', layer: 'shade' }, { do: 'remove_source', source: 'heights' }],
    choices: { Bukhansan: { center: [126.985, 37.655], zoom: 12.9, bearing: 20, pitch: 72 }, Matterhorn: { center: [7.69, 45.99], zoom: 12.3, bearing: 175, pitch: 72 }, Fuji: { center: [138.74, 35.39], zoom: 11.4, bearing: -30, pitch: 70 } },
  },
  Globe: { says: 'All of it at once', does: [{ do: 'set_projection', value: { type: 'globe' } }], undoes: [{ do: 'set_projection', value: { type: 'mercator' } }], choices: { Asia: { center: [115, 25], zoom: 1.9, bearing: 0, pitch: 0 }, Africa: { center: [20, 5], zoom: 1.9, bearing: 0, pitch: 0 }, Americas: { center: [-85, 15], zoom: 1.9, bearing: 0, pitch: 0 } } },
  '100,000 markers': {
    says: 'Of five kinds',
    note: '// places: 100,000 made-up points, as GeoJSON',
    does: () => [
      { do: 'add_source', source: 'places', value: { type: 'geojson', data: places() } },
      { do: 'add_layer', value: { id: 'places', type: 'circle', source: 'places', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.8, 15, 7], 'circle-color': ['match', ['get', 'kind'], 0, '#e6463c', 1, '#3c78e6', 2, '#37a35a', 3, '#e6a53c', '#8250c8'], 'circle-stroke-width': 0.8, 'circle-stroke-color': '#fff' } } },
    ],
    undoes: [{ do: 'remove_layer', layer: 'places' }, { do: 'remove_source', source: 'places' }],
    choices: { 'The whole city': { center: [126.985, 37.55], zoom: 10.9, bearing: 0, pitch: 0 }, 'Tilted': { center: [126.985, 37.545], zoom: 12.6, bearing: -20, pitch: 60 }, 'The streets': { center: [126.978, 37.5665], zoom: 14.6, bearing: 0, pitch: 0 } },
  },
  'Every script': { says: 'Arabic to Khmer', choices: { 'القاهرة': { center: [31.245, 30.047], zoom: 13.4, bearing: 0, pitch: 0 }, 'दिल्ली': { center: [77.225, 28.645], zoom: 12.6, bearing: 0, pitch: 0 }, 'ភ្នំពេញ': { center: [104.921, 11.563], zoom: 13.6, bearing: 0, pitch: 0 }, 'თბილისი': { center: [44.803, 41.697], zoom: 14, bearing: 0, pitch: 0 }, '서울': { center: [126.985, 37.57], zoom: 14, bearing: 0, pitch: 0 } } },
  Restyle: { says: 'While it runs', colour: true, choices: { '#6a1b9a': 1, '#0b6e4f': 1, '#c4162c': 1 }, at: { center: [12.337, 45.436], zoom: 13.6, bearing: 0, pitch: 0 } },
}
/** 100,000 made-up places around Seoul of five kinds, the more the closer to the middle. They are made when first asked for. */
const places = () => (places.made ??= {
  type: 'FeatureCollection',
  // In small lots, for none of the kinds to lie on top of all others.
  features: Array.from({ length: 1000 }, (_, i) => ({ type: 'Feature', properties: { kind: i % 5 }, geometry: { type: 'MultiPoint', coordinates: Array.from({ length: 100 }, () => {
    const far = Math.sqrt(-2 * Math.log(1 - Math.random())), to = Math.random() * 2 * Math.PI
    return [126.985 + far * Math.cos(to) * 0.11, 37.55 + far * Math.sin(to) * 0.07]
  }) } })),
})
const PLAIN = '#9ebdff'
const trial = new Live($('map'), { style: 'https://tiles.openfreemap.org/styles/liberty', ...SHOWS.Buildings.look })
let latest = {} // what was said about the last picture there
const told = () => {
  const { took, waiting } = latest
  // Without a graphics card there is nothing to choose.
  $('other').textContent = trial.gpu ? 'Without the GPU' : trial.options.gpu === false ? 'With the GPU' : ''
  // What a graphics card does after it was told is not in the time.
  $('ms').textContent = waiting || took === undefined || trial.gpu === undefined ? 'loading' : trial.gpu ? `Laid out in ${brief(took)}, drawn by the GPU` : `Drawn by the CPU in ${brief(took)}`
}
trial.onpicture = detail => { latest = detail; told() }
trial.onused = told
trial.ontrouble = what => { $('ms').textContent = `It stopped: ${what}` }

const escape = s => s.replace(/[&<]/g, c => (c === '&' ? '&amp;' : '&lt;'))
/** Code as text, with what is in quotes set apart. */
const paint = code => escape(code).replace(/(^|\s)((?:\/\/|# ).*)$/gm, '$1<u>$2</u>').replace(/'[^'\n]*'/g, '<em>$&</em>')
const js = v => {
  if (v && v === places.made) return 'places'
  if (Array.isArray(v)) return `[${v.map(js).join(', ')}]`
  if (v && typeof v === 'object') return `{ ${Object.entries(v).map(([k, x]) => `${/^\w+$/.test(k) ? k : `'${k}'`}: ${js(x)}`).join(', ')} }`
  return typeof v === 'string' ? `'${v}'` : String(v)
}
let ran = []
const report = () => { $('ran').innerHTML = paint(ran.join('\n')) }
const change = async what => { ran.push(`map.change(${js(what)})`); await trial.map.change(what).catch(e => ran.push(`// ${e}`)) }
const jump = view => { ran.push(`map.jumpTo(${js(view)})`); trial.map.jumpTo(view) }

/** Shows `name`, where it is best seen, or at `view`. */
let shown
async function put(name, view) {
  const mine = (put.last = {})
  trial.start()
  await trial.map.ready
  if (put.last !== mine) return
  if (shown && shown !== name) for (const c of SHOWS[shown].undoes ?? []) await trial.map.change(c).catch(() => {})
  const show = SHOWS[name], fresh = shown !== name
  const does = typeof show.does === 'function' ? show.does() : show.does ?? []
  shown = name
  ran = show.note ? [show.note] : []
  if (fresh) for (const c of does) await change(c)
  else for (const c of does) ran.push(`map.change(${js(c)})`)
  const pressed = (b, all) => { for (const x of all) x.setAttribute?.('aria-pressed', x === b) }
  const again = ran.length
  const box = $('choices')
  if (show.colour) {
    const set = async value => { ran.length = again; await change({ do: 'set_property', layer: 'water', key: 'fill-color', value }); report() }
    const input = el('input', { type: 'color', value: PLAIN, id: 'water', oninput: () => set(input.value) })
    box.replaceChildren(el('label', { htmlFor: 'water' }, 'Colour of the water', input), ...Object.keys(show.choices).map(c => { const b = el('button', { type: 'button', ariaLabel: `Water ${c}`, onclick: () => { input.value = c; set(c) } }, '    '); b.style.background = c; return b }))
    trial.map.jumpTo(view ?? show.at)
    input.value = '#6a1b9a'
    await set(input.value)
    return
  }
  box.replaceChildren(...Object.entries(show.choices).map(([n, view]) => { const b = el('button', { type: 'button', textContent: n, onclick: () => { pressed(b, box.children); ran.length = again; jump(view); report() } }); return b }))
  if (!view) return box.firstChild.click()
  jump(view)
  report()
}
/** The same once more, drawn by the other one. */
$('other').onclick = () => {
  const { view } = trial.map, name = shown
  trial.stop()
  trial.options.gpu = trial.options.gpu === false
  latest = {}
  told()
  shown = undefined
  put(name, view)
}
SHOWS.Restyle.undoes = [{ do: 'set_property', layer: 'water', key: 'fill-color', value: PLAIN }]
for (const [i, n] of Object.keys(SHOWS).entries()) $('shows').append(el('button', { type: 'button', role: 'tab', id: `show-${i}`, ariaSelected: String(i === 0), tabIndex: i ? -1 : 0 }, el('img', { src: `show-${i}.webp`, alt: '', width: 400, height: 250 }), el('b', { textContent: n }), el('span', { textContent: SHOWS[n].says })))
tabs($('shows'), id => put(Object.keys(SHOWS)[id.slice(5)]))
near(document.querySelector('.stage'), '200px', yes => {
  if (yes) put(shown ?? 'Buildings')
  // Two maps at once are a lot for a phone: the one out of sight keeps only its picture.
  if (narrow) { if (yes) { halt(); hero.stop() } else { trial.stop(); shown = undefined } }
})
$('in').onclick = () => trial.map?.zoomBy(1)
$('out').onclick = () => trial.map?.zoomBy(-1)

// ——— Every test ———

const GRADES = [
  { name: 'No difference', most: 0, colour: '#3a171c' },
  { name: 'At most 0.2% off', most: 0.2, colour: '#651b27' },
  { name: 'At most 1% off', most: 1, colour: '#a61f34' },
  { name: 'At most 5% off', most: 5, colour: '#ff4a5e' },
  { name: 'More', most: Infinity, colour: '#ffe3df' },
]
const field = $('field')
let tests = [], grade = -1, hot = -1, side = 0, across = 1
const graded = off => GRADES.findIndex(g => off <= g.most)
function draw() {
  const wide = field.clientWidth, ratio = devicePixelRatio || 1
  // As large as they can be with a third as many rows as columns, or taller where it is narrow.
  const high = wide * (wide < 700 ? 0.95 : 0.3)
  side = Math.max(5, Math.floor(Math.sqrt((wide * high) / tests.length)))
  across = Math.floor(wide / side)
  const rows = Math.ceil(tests.length / across)
  field.style.height = `${rows * side}px`
  field.width = wide * ratio
  field.height = rows * side * ratio
  const ink = field.getContext('2d')
  ink.scale(ratio, ratio)
  const gap = side > 9 ? 2 : 1
  tests.forEach(([, off], i) => {
    const g = graded(off)
    ink.globalAlpha = grade < 0 || grade === g ? 1 : 0.14
    ink.fillStyle = GRADES[g].colour
    ink.fillRect((i % across) * side, Math.floor(i / across) * side, side - gap, side - gap)
  })
  if (hot >= 0) { ink.globalAlpha = 1; ink.strokeStyle = '#f4ebe8'; ink.lineWidth = 2; ink.strokeRect((hot % across) * side - 1, Math.floor(hot / across) * side - 1, side - gap + 2, side - gap + 2) }
}
function name(i) {
  if (i < 0 || i >= tests.length) return
  hot = i
  const [path, off] = tests[i]
  $('test').replaceChildren(el('b', { textContent: path }), off ? `, ${off < 0.01 ? 'under 0.01' : off < 1 ? off.toFixed(2) : off.toFixed(1)}% of the pixels off. ` : ', no difference. ', el('a', { href: `https://github.com/maplibre/maplibre-gl-js/tree/v6.23.1/test/integration/render/tests/${path.split('/').map(encodeURIComponent).join('/')}`, textContent: 'See the test' }))
  draw()
}
const under = e => { const r = field.getBoundingClientRect(); const x = Math.floor((e.clientX - r.left) / side); return x < across ? Math.floor((e.clientY - r.top) / side) * across + x : -1 }
field.onpointermove = e => { const i = under(e); if (i !== hot) name(i) }
field.onclick = e => name(under(e))
field.onkeydown = e => { const by = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: across, ArrowUp: -across }[e.key]; if (by) { e.preventDefault(); name(Math.min(Math.max(hot + by, 0), tests.length - 1)) } }
near(field, '600px', async yes => {
  if (!yes || tests.length) return
  tests = (await (await fetch('tests.json')).json()).tests
  const count = GRADES.map((_, g) => tests.filter(t => graded(t[1]) === g).length)
  $('legend').replaceChildren(...GRADES.map((g, i) => {
    const dot = el('i'); dot.style.setProperty('--c', g.colour)
    const b = el('button', { type: 'button', ariaPressed: 'false', onclick: () => { grade = grade === i ? -1 : i; for (const [k, x] of [...$('legend').children].entries()) x.setAttribute('aria-pressed', k === grade); draw() } }, dot, g.name, el('span', { textContent: count[i].toLocaleString('en') }))
    return b
  }))
  draw()
  new ResizeObserver(draw).observe(field.parentElement)
})

// ——— Where it runs ———

const CODE = {
  'Web page': `// npm install https://github.com/chungjung-d/blood-map/releases/download/v0.7.0/blood-map-web.tgz
import { BloodMap } from 'blood-map'

const map = new BloodMap(document.querySelector('#map'), {
  style: 'https://tiles.openfreemap.org/styles/liberty',
  center: [126.978, 37.5665],
  zoom: 14,
})
map.addEventListener('click', async ({ detail }) =>
  console.log(await map.featuresAt(detail.x, detail.y)))`,
  'Command line': `# macOS, Linux and Windows, with mise (mise.jdx.dev)
mise use -g github:chungjung-d/blood-map@0.7.0

# A picture
blood-map --center 126.978,37.5665 -z 15 --pitch 60 -o seoul.png

# A window
blood-map-window --center 2.35,48.86 -z 14 --pitch 60`,
  Blood: `// blood pkg add github:chungjung-d/blood-map@v0.7.0 --name bloodmap --caps Fs,Scheduler

let engine = bloodmap.host.Engine.open("style.json")?
let camera = bloodmap.scene.Camera {
    lng: 126.978, lat: 37.5665, zoom: 14.0, pitch: 45.0,
    width: 800, height: 600, scale: 2.0
}
std.sys.Fs.write("map.png", bloodmap.host.png(engine.render(camera))?)?`,
  iPhone: `let map = BloodMapView(
    style: URL(string: "https://tiles.openfreemap.org/styles/liberty")!)
map.start = .init(center: (126.978, 37.5665), zoom: 14)`,
  Android: `BloodMapView map = new BloodMapView(context,
    "https://tiles.openfreemap.org/styles/liberty");
map.startAt(126.978, 37.5665, 14, 0, 0);`,
}
const paintAny = code => paint(code).replace(/"[^"\n]*"/g, '<em>$&</em>')
for (const [i, n] of Object.keys(CODE).entries()) $('places').append(el('button', { type: 'button', role: 'tab', id: `place-${i}`, textContent: n, ariaSelected: String(i === 0), tabIndex: i ? -1 : 0 }))
const place = id => { const code = Object.values(CODE)[id.slice(6)]; $('snippet').innerHTML = paintAny(code); $('snippet').dataset.code = code; $('copy').textContent = 'Copy' }
tabs($('places'), place)
place('place-0')
$('copy').onclick = async () => { try { await navigator.clipboard.writeText($('snippet').dataset.code); $('copy').textContent = 'Copied' } catch { getSelection().selectAllChildren($('snippet')); $('copy').textContent = 'Press ⌘C or Ctrl+C' } }
