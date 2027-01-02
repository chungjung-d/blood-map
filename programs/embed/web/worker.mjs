// The thread that owns the map: it fetches what the map asks for and draws it, and never holds up the page.
import { joined, load } from './map.mjs'
import { Card } from './gl.mjs'
import { crew } from './crew.mjs'
import { Pen } from './pen.mjs'
import { picture, pixels } from './pictures.mjs'
import { set } from './files.mjs'
import './thread.mjs' // which `crew.mjs` needs, to come along with the others

/** At least so many pixels are drawn beyond every edge of the view while it moves, for the page to move the picture by. */
const MARGIN = 64
/** Requests in flight at once. */
const AT_ONCE = 16
/** Milliseconds of work on what was fetched before anything else gets a turn, and how many while a card draws a map that
 * moves: some screens show 120 pictures a second, which leaves 8 for each. */
const TURN = 12
const GLANCE = 1
/** A picture that takes longer than this is drawn with fewer pixels while the map moves. */
const SLOW = 60
/** If pictures of a map that is not flat take less than this, they are shown as they are instead of moving them to where
 * the view has come to: that would bend buildings. */
const QUICK = 30
/** While a map loads, this many times as long as a picture takes goes by before the next: what arrives counts
 * for more than pictures of half a map. */
const PATIENCE = 3
/** How long a picture is on screen, in milliseconds, on most of them. */
const FRAME = 16
/** As many levels farther out is a picture drawn at most than the view is, for what comes into it soon. */
const WIDER = 1
/** How often in a row a graphics card may go away soon, and how soon that is in milliseconds, which is also how long
 * to wait for it to come back. */
const CHANCES = 5
const SOON = 5000

let map
let code // the compiled module, for others
let crews // those who draw in place of a card
let alone = false // whether that did not work out
let card // what draws on a graphics card, if there is a good one
let canvas // what it draws on
let direct = false // whether that is the canvas of the page itself, so that no picture has to be handed over
let surface // such a canvas that nothing was drawn on yet
let chances = CHANCES
let had = false // whether there ever was a card
let hired = 0 // when it was last looked for
let held = false // whether the picture that is wanted has to wait for the card
let begun = 0 // when the last one was
let lag = 0 // how long the card was at it, if that was longer than we were
let view // { cam, width, height, scale }
let moving = false
let heard = 0 // when the view came from the page
let flows = false // whether it comes again and again, and did not just go somewhere else
let dirty = true
let news = false // something arrived since the last picture
let drawn = 0 // when that was done
let later
let shown // the camera and the scale of the last picture, and the view it was asked for
let waited = false // whether what arrived had to wait for the last picture
let without = 0 // how much that is here already the last picture lacks
let again // when to look whether the network is back
let paced = false // whether what is on screen has not changed since the last picture was drawn
let cost = 0 // what a picture with every pixel takes
let costs = [] // the same for the last few
let usual = 0 // what one of them takes, leaving out those that took long by way of exception
let quick = false // whether that is less than QUICK
let speed = [0, 0, 0] // degrees of longitude and latitude and levels a millisecond
let looked = { when: 0 } // the view that is measured from
let home // the address of the style
let given // the style itself, if the page has it
let coming // what the page fetches from its address, and what to do when that is here
let came
let opened = false // whether it is there
let said // why it is not, as the page was last told
let asks // whether the page wants to say what is fetched for an address
let asked = 0
let before // what changes to the map wait for
const answers = new Map() // what waits for that, by number
let waiting = [] // addresses nobody fetches yet
let pen // what draws letters
let letters = [] // those that it has not drawn yet
let flying = 0
let pins = [] // [number, [longitude, latitude]] of everything that the page has stand on the map
let queued = false
let early = [] // what the page said before the map was there, in that order
const used = { busy: 0, bytes: 0, files: 0 } // milliseconds of work on this thread, and what was fetched
let telling
let told = 0
/** What the pen answers. */
const WRITING = /^(letter|words):/
/** What begins with this takes the font files of the style. */
/** How many milliseconds before they are seen tiles are asked for, as in `blood-map.mjs`. */
const LEAD = 500
const SET = 'set:'
const LIVE = 'live:'
const started = performance.now()
const now = () => performance.now() - started

const actions = {
  async open({ module, url, style, comes, requests, options, gpu, ideographs, lang, width, height, scale, canvas }) {
    code = module
    surface = canvas
    direct = !!canvas
    home = url
    given = style
    coming = comes && new Promise(done => (came = done))
    asks = requests
    const core = await load(module)
    try {
      pen = new Pen(ideographs, lang)
    } catch {
      // A browser that cannot draw out of sight, or does not say what came of it. Then the letters come from the server.
    }
    map = core.open(url, { ...options, scale, letters: !!pen, plays: true, eastern: !!pen && ideographs !== false })
    view = { width, height, scale }
    map.size(width, height, scale)
    if (gpu) hire()
    else chances = 0
    const all = early
    early = undefined
    for (const data of all) actions[data.kind](data)
    soon()
  },
  style({ bytes, status }) {
    came(bytes && { arrayBuffer: () => bytes, status })
  },
  surface({ canvas }) {
    surface = canvas
    hire()
    dirty = true
    soon()
  },
  size({ width, height, scale }) {
    Object.assign(view, { width, height, scale })
    map.size(width, height, scale)
    dirty = true
    soon()
  },
  look({ cam, moves, when, ahead }) {
    view.ahead = ahead
    const past = when - looked.when
    // Only what is steady can be foreseen, and not from one moment to the next.
    if (!moves || past > 4) {
      flows = moves && !!looked.cam && past < 100
      speed = flows ? [0, 1, 2].map(i => (cam[i] - looked.cam[i]) / past) : [0, 0, 0]
      looked = { cam, when }
    }
    view.cam = cam
    view.when = when
    moving = moves
    heard = performance.now()
    soon()
  },
  change({ what, id }) {
    inTurn(() => alter(id, () => map.change(what)))
  },
  image({ name, bytes, options, id }) {
    const decoded = picture(bytes).catch(() => {})
    inTurn(async () => {
      const it = await decoded
      alter(id, () => map.image(name, it ?? { width: 0, height: 0, data: new Uint8Array() }, options))
    })
  },
  /** A picture of a video or a canvas of the page, or its pixels: the first one is the answer to `url`. None if there is
   * nothing to see. */
  frame({ source, url, picture }) {
    const start = performance.now()
    const drawn = picture && (picture.data ? picture : pixels(picture))
    let there = true
    if (!url) there = !!drawn && map.show(source, drawn)
    else if (drawn) map.picture(url, drawn)
    else map.give(url, new Uint8Array(), 404)
    postMessage({ kind: 'framed', source, there })
    used.busy += performance.now() - start
    dirty = true
    soon()
  },
  /** What to fetch for an address that the page was asked about. */
  address({ n, to, wrong }) {
    const { resolve, reject } = answers.get(n)
    answers.delete(n)
    if (wrong) reject(new Error(wrong))
    else resolve(to)
  },
  find({ what, id }) {
    map.look(view.cam)
    postMessage({ kind: 'found', id, found: map.find(what) })
  },
  pins({ all }) {
    pins = all
    if (shown) postMessage({ kind: 'pins', spots: spots(shown.cam) })
  },
  close() {
    crews?.close()
    map?.free()
    close()
  },
}

/** Calls `f` once all is done that came before it, which is at once unless a picture is being decoded. */
function inTurn(f) {
  const does = (before = before ? before.then(f) : f())
  does?.then(() => before === does && (before = undefined))
}

/** Changes the map with `f`, and tells the page how call `id` went. */
function alter(id, f) {
  let wrong
  try {
    f()
  } catch (e) {
    if (fatal(e)) throw e
    wrong = e.message
  }
  postMessage({ kind: 'changed', id, wrong })
  dirty = true
  soon()
}

/** Whether `e` came out of the middle of the map, which is then good for nothing any more. */
const fatal = e => !map || e instanceof WebAssembly.RuntimeError || e instanceof RangeError
/** Has the page start another map if that is so. */
function caught(event, e) {
  if (!fatal(e)) return
  event.preventDefault()
  postMessage({ kind: 'broken', what: e?.message ?? String(e) })
}
addEventListener('error', e => caught(e, e.error))
addEventListener('unhandledrejection', e => caught(e, e.reason))

onmessage = ({ data }) => {
  if (early && !['open', 'style', 'close'].includes(data.kind)) early.push(data)
  else actions[data.kind](data)
}

/** Looks for a graphics card. One that is only played by the processor is slower than the map without. */
function hire() {
  card = undefined
  hired = performance.now()
  map.forget()
  if (typeof OffscreenCanvas === 'undefined') chances = 0
  if (chances <= 0) return
  // What one card drew on is of no use to the next.
  if (direct && !surface) return postMessage({ kind: 'surface' })
  try {
    canvas = surface ?? new OffscreenCanvas(1, 1)
    surface = undefined
    const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true, powerPreference: 'high-performance' })
    // One that went away may come back, but one that never was there will not.
    if (!gl) return (chances = had ? chances - 1 : 0)
    // Phones take it away from pages that are out of sight.
    canvas.addEventListener('webglcontextlost', () => {
      chances = performance.now() - hired < SOON ? chances - 1 : CHANCES
      hire()
      dirty = true
      soon()
    })
    card = new Card(gl, map.programs(gl.getParameter(gl.MAX_TEXTURE_SIZE)), samples())
    had = true
  } catch (e) {
    fire(e)
  }
}

/** Does without a card from here on. */
function fire(why) {
  console.warn(`blood-map draws without the graphics card: ${why?.message ?? why}`)
  card = undefined
  chances = 0
  map.forget()
}

/** Has others draw the map in place of a card that is not there. */
function gather() {
  const lost = why => {
    console.warn(`blood-map draws on one thread: ${why}`)
    used.busy += crews?.worked ?? 0
    crews = undefined
    alone = true
    // What they were at does not come any more.
    dirty = true
    soon()
  }
  crews = crew(code, lost)
  alone = !crews
}

/** Takes a turn once everything that is waiting was heard. */
function soon() {
  if (queued) return
  queued = true
  channel.port2.postMessage(0)
}
const channel = new MessageChannel()
channel.port1.onmessage = () => {
  queued = false
  const start = performance.now()
  turn()
  used.busy += performance.now() - start
  tell()
}

/** Tells the page what the map takes, four times a second at most. */
function tell() {
  clearTimeout(telling)
  const early = told + 250 - performance.now()
  if (early > 0) return (telling = setTimeout(tell, early))
  told = performance.now()
  postMessage({ kind: 'used', ...used, busy: used.busy + (crews?.worked ?? 0), memory: map.memory + (crews?.memory ?? 0), threads: 1 + (crews?.threads.length ?? 0), gpu: !!card, gpuMemory: card?.memory ?? 0 })
}

function fetchMore() {
  while (waiting.length && flying < AT_ONCE) {
    const url = waiting.shift()
    // The view may have moved on.
    if (!map.wants(url)) continue
    // What moves in the page is there and not here.
    if (url.startsWith(LIVE)) {
      postMessage({ kind: 'live', url })
      continue
    }
    const kind = map.kind(url)
    flying++
    get(url)
      .then(async it => (kind && it.ok && it.bytes.length ? { ...it, drawn: await picture(it.bytes, kind === 2) } : it))
      .catch(() => ({ bytes: new Uint8Array(), status: 0 }))
      .then(({ bytes, status, drawn }) => {
        if (drawn) map.picture(url, drawn)
        else map.give(url, bytes, status)
        flying--
        fetchMore()
        soon()
      })
  }
}

/** What belongs to an address of the map. */
const get = url => (url.startsWith(SET) ? set(url, loaded) : loaded(url))

async function loaded(url) {
  const r = await bring(url)
  const bytes = new Uint8Array(await r.arrayBuffer())
  used.bytes += bytes.length
  used.files++
  return { bytes: await unpacked(bytes), ok: r.ok, status: r.status }
}

/** No tile is larger than this, whatever somebody packed into it. */
const LARGEST = 2 ** 26

/** What is in `bytes`. Some servers hand out tiles that are packed by gzip and do not say so, and then the browser has not
 * unpacked them. What cannot be unpacked stays as it is, and is then left out like every other broken tile. */
async function unpacked(bytes) {
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes
  const parts = []
  let size = 0
  try {
    const all = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader()
    for (let next; !(next = await all.read()).done; parts.push(next.value)) {
      size += next.value.length
      if (size <= LARGEST) continue
      all.cancel().catch(() => {})
      return bytes
    }
  } catch {
    return bytes
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer())
}

async function bring(url) {
  if (given !== undefined && url === home) return new Response(given)
  if (coming && url === home) {
    const style = await coming
    coming = undefined
    if (style) return style
  }
  if (!asks) return fetch(url)
  const to = await new Promise((resolve, reject) => {
    answers.set(++asked, { resolve, reject })
    postMessage({ kind: 'request', n: asked, url })
  })
  return typeof to === 'string' ? fetch(to) : fetch(to.url ?? url, { headers: to.headers, credentials: to.credentials })
}

const same = (a, b) => a && b && a.every((x, i) => x === b[i])

function turn() {
  if (!card && chances <= 0 && !crews && !alone) gather()
  if (view.cam) map.look(view.cam)
  // Work what came into the map, but let the page be heard now and then. While the map moves a picture for the new view
  // comes first, unless that was so the last time.
  const start = performance.now()
  const hurries = moving && !!card && opened
  const due = hurries && !same(shown?.asked, [...view.cam.slice(0, 6), view.width, view.height])
  const most = hurries ? GLANCE : TURN
  waited = due && !waited
  let more = waited
  while (!waited && map.take()) {
    news = true
    if (performance.now() - start > most) {
      more = true
      break
    }
  }
  // The next view is on its way already, and whatever else there is to do comes with that.
  if (hurries && more && !due && performance.now() < heard + FRAME) return soon()
  // Neither does a picture that is due wait for finding out what its view needs, as long as that is mostly what the one before
  // did.
  if (!waited || !flows) {
    map.expect(moving ? view.ahead ?? soonAt(view.cam) : undefined)
    const lacks = map.asks(now())
    // What the newest view needs comes first.
    waiting = lacks.filter(url => !WRITING.test(url)).concat(waiting)
    fetchMore()
    letters.push(...lacks.filter(url => WRITING.test(url)))
  }
  while (!waited && letters.length && performance.now() - start < most * 2) {
    const url = letters.shift()
    map.give(url, pen.draw(url), 200)
    more = true
  }
  more ||= letters.length > 0
  const state = map.state()
  if (!opened) {
    if (state.open) {
      opened = true
      // The page may have moved on while a map that broke down was opened again.
      view.cam ??= [state.lng, state.lat, state.zoom, state.bearing, state.pitch, state.roll, view.width, view.height]
      postMessage({ kind: 'opened', cam: view.cam })
      dirty = true
    } else {
      if (state.trouble && state.trouble !== said) postMessage({ kind: 'trouble', what: (said = state.trouble) })
      if (state.waiting && !flying) retry()
      return
    }
  }
  const cam = [...view.cam.slice(0, 6), view.width, view.height]
  const still = !moving && !more
  const full = shown && same(shown.cam, cam) && shown.scale === view.scale && (card || shown.margin === 0)
  const rest = more || state.waiting ? drawn + cost * PATIENCE - performance.now() : 0
  clearTimeout(later)
  // What changes by itself does so no more often than one can see. Who moves the map is not kept waiting.
  const pressing = !shown || !same(shown.asked, cam) || (still && !full)
  // While the map moves the next view is on its way already, and whatever else there is to show comes with that.
  const next = moving ? heard + FRAME * 1.5 - performance.now() : 0
  const wanted = pressing || (!paced && next <= 0 && (dirty || state.moving || (news && rest <= 0)))
  if (held) lag = performance.now() - begun
  held = wanted && !!(card ?? crews)?.busy
  // Pictures that pile up before the card would only be late. A crew says when it is done.
  if (held) {
    if (card) later = setTimeout(soon, 1)
    if (more) soon()
    return
  }
  if (wanted) draw(cam, still, state)
  else if (!more && (next > 0 || rest > 0 || state.due)) {
    // In whole milliseconds: what is left of one would be waited for in a hundred turns, each of them shorter.
    later = setTimeout(soon, Math.ceil(next > 0 ? next : Math.min((news && rest) || Infinity, state.due || Infinity)))
  }
  if (more) soon()
  else if (state.waiting && !flying) retry()
}

/** Takes a turn in a while: the network failed, and the map knows when to ask again. */
function retry() {
  clearTimeout(again)
  again = setTimeout(soon, 1000)
}

/** MARGIN or a little more, so that it is a whole number of pixels on screen, too. Else the picture would be blurred. */
function edge() {
  let n = MARGIN
  while (n < MARGIN * 2 && Math.abs(n * view.scale - Math.round(n * view.scale)) > 0.01) n++
  return n
}

/** `cam` as it will be while the picture is shown, no further ahead than what is drawn reaches. Zooming in, that is more
 * than the view by itself. */
function ahead(cam) {
  const time = Math.max(cost * 1.5, FRAME)
  const out = Math.min(Math.max(-speed[2], 0) * time, WIDER)
  const px = (512 * 2 ** cam[2]) / 360
  const far = Math.hypot(speed[0], speed[1] / Math.cos((cam[1] * Math.PI) / 180)) * time * px
  const reach = MARGIN + (Math.min(view.width, view.height) / 2) * (2 ** out - 1)
  const k = far > reach ? reach / far : 1
  const lat = Math.min(Math.max(cam[1] + speed[1] * time * k, -90), 90)
  return [cam[0] + speed[0] * time * k, lat, cam[2] - out, ...cam.slice(3)]
}

/** Where `cam` will be after LEAD milliseconds if it goes on like that, but no more than a view or a level away. Nothing if
 * it does not move at all, or nobody can tell. */
function soonAt(cam) {
  if (!speed.some(v => v)) return
  const px = (512 * 2 ** cam[2]) / 360
  const k = Math.min(LEAD, view.width / Math.max(Math.abs(speed[0]) * px, 1e-9), view.height / Math.max((Math.abs(speed[1]) * px) / Math.cos((cam[1] * Math.PI) / 180), 1e-9), 1 / Math.max(Math.abs(speed[2]), 1e-9))
  return [cam[0] + speed[0] * k, Math.min(Math.max(cam[1] + speed[1] * k, -85), 85), cam[2] + speed[2] * k, ...cam.slice(3)]
}

/** Notes that a picture was drawn, until the screen shows it. */
function pace() {
  paced = true
  frame(() => {
    paced = false
    soon()
  })
}
const frame = globalThis.requestAnimationFrame ?? (f => setTimeout(f, FRAME))

/** Notes what a picture took. */
function spend(time) {
  cost = time
  costs = [...costs.slice(-4), time]
  usual = [...costs].sort((a, b) => a - b)[costs.length >> 1]
  quick = usual < QUICK * (quick ? 1.5 : 1)
}

function draw(cam0, still, state) {
  // A picture that is not handed over cannot be moved by the page either.
  const bare = !!card && direct
  // For a card, a canvas of another size is more work than the pixels that nobody sees.
  const margin = bare || (still && !card) ? 0 : edge()
  // Panning only moves the picture, which may then be as sharp as it is when the map is still.
  const pans = !shown || [2, 3, 4, 5].every(i => shown.asked[i] === cam0[i])
  const together = !card && !!crews?.ready
  // A crew begins with the next picture while it is at one.
  const each = card ? usual : together ? cost / 2 : cost
  const scale = still || pans || each < SLOW ? view.scale : Math.max(1, view.scale / 2)
  const plain = bare || (state.deep && quick)
  const cam = still || plain ? cam0 : ahead(cam0)
  if (!still) map.look(cam)
  if (scale !== map.scale) map.size(view.width, view.height, scale)
  if (!card && chances > 0 && performance.now() - hired > SOON) hire()
  const start = (begun = performance.now())
  const picture = paint(margin)
  if (!picture) return
  if (scale !== view.scale) map.size(view.width, view.height, view.scale)
  else if (!together) spend(Math.max(performance.now() - start, lag))
  lag = 0
  dirty = news = false
  shown = { cam, asked: cam0, scale, margin }
  drawn = performance.now()
  pace()
  const when = view.when
  let took = drawn - start
  picture.then(picture => {
    if (together) {
      took = performance.now() - start
      if (scale === view.scale) spend(took)
      soon()
    }
    postMessage({ kind: 'picture', picture, cam, when, plain, margin, took, round: state.round, credit: state.credit, waiting: state.waiting + without, notes: state.notes, spots: spots(cam) }, picture ? [picture] : [])
  })
}

/** Where the pins are in the view of `cam`. */
function spots(cam) {
  const found = pins.length ? map.spots(cam, pins.map(([, place]) => place)) : []
  return pins.map(([n], i) => [n, found[i]])
}

/** How many samples a card takes of a pixel. Pixels of a fine screen are so small that two do, for half the memory. */
const samples = () => (view.scale >= 2 ? 2 : 4)

/** The picture of the map as it is now, of nothing if it is on the canvas of the page already. No promise at all if the
 * card went away over it. */
function paint(margin) {
  without = 0
  if (card) {
    try {
      const width = Math.round((view.width + margin * 2) * map.scale)
      const height = Math.round((view.height + margin * 2) * map.scale)
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
      if (card.gl.drawingBufferWidth !== width || card.gl.drawingBufferHeight !== height) throw new Error('the picture is too large')
      const { words, floats, lacks } = map.order(now(), margin, shape => card.keep(shape))
      without = lacks
      card.samples = samples()
      card.draw(words, floats, width, height)
      if (card.gl.isContextLost()) return
      return Promise.resolve(direct ? undefined : canvas.transferToImageBitmap())
    } catch (e) {
      if (card.gl.isContextLost()) return
      if (fatal(e)) throw e // That was not the card, but the map.
      fire(e)
    }
  }
  if (crews?.ready) {
    const [width, height] = map.pixels(margin, view.width, view.height)
    return crews.draw(map.post(now(), margin, crews.fresh, crews.threads.length), width, height)
  }
  const { width, height, data } = map.draw(now(), margin, view.width, view.height)
  return Promise.resolve(joined([data], width, height))
}
