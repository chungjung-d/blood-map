// The thread that owns the map: it fetches what the map asks for and draws it, and never holds up the page.
import { load } from './map.mjs'

/** Pixels drawn beyond every edge of the view while it moves, for the page to move the picture by. */
const MARGIN = 64
/** Requests in flight at once. */
const AT_ONCE = 16
/** Milliseconds of work on what was fetched before anything else gets a turn. */
const TURN = 12
/** A picture that takes longer than this is drawn with fewer pixels while the map moves. */
const SLOW = 60
/** While a map loads, this many times as long as a picture takes goes by before the next: what arrives counts
 * for more than pictures of half a map. */
const PATIENCE = 3

let map
let view // { cam, width, height, scale }
let moving = false
let dirty = true
let news = false // something arrived since the last picture
let drawn = 0 // when that was done
let later
let shown // the camera and the scale of the last picture
let cost = 0 // what a picture with every pixel takes
let speed = [0, 0] // degrees of longitude and latitude a millisecond
let looked = 0
let waiting = [] // addresses nobody fetches yet
let flying = 0
let queued = false
const used = { busy: 0, bytes: 0, files: 0 } // milliseconds of work on this thread, and what was fetched
let telling
let told = 0
const started = performance.now()
const now = () => performance.now() - started

const actions = {
  async open({ module, url, options, width, height, scale }) {
    const core = await load(module)
    map = core.open(url, { ...options, scale })
    view = { width, height, scale }
    map.size(width, height, scale)
    soon()
  },
  size({ width, height, scale }) {
    Object.assign(view, { width, height, scale })
    map.size(width, height, scale)
    dirty = true
    soon()
  },
  look({ cam, moves, when }) {
    const past = when - looked
    // Only what is steady can be foreseen.
    speed = moves && view.cam && past > 1 && past < 100 ? [(cam[0] - view.cam[0]) / past, (cam[1] - view.cam[1]) / past] : [0, 0]
    looked = when
    view.cam = cam
    moving = moves
    soon()
  },
  change({ what, id }) {
    let wrong
    try {
      map.change(what)
    } catch (e) {
      wrong = e.message
    }
    postMessage({ kind: 'changed', id, wrong })
    dirty = true
    soon()
  },
  find({ x, y, id }) {
    map.look(view.cam)
    postMessage({ kind: 'found', id, found: map.find(x, y) })
  },
  close() {
    map?.free()
    close()
  },
}

onmessage = ({ data }) => {
  if (data.kind === 'open' || map) actions[data.kind](data)
  else setTimeout(() => onmessage({ data }), 5)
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
  postMessage({ kind: 'used', ...used, memory: map.memory })
}

function fetchMore() {
  while (waiting.length && flying < AT_ONCE) {
    const url = waiting.shift()
    // The view may have moved on.
    if (!map.wants(url)) continue
    flying++
    fetch(url)
      .then(async r => {
        const bytes = new Uint8Array(await r.arrayBuffer())
        used.bytes += bytes.length
        used.files++
        map.give(url, bytes, r.status)
      })
      .catch(() => map.give(url, new Uint8Array(), 0))
      .finally(() => {
        flying--
        fetchMore()
        soon()
      })
  }
}

const same = (a, b) => a && b && a.every((x, i) => x === b[i])

function turn() {
  if (view.cam) map.look(view.cam)
  // Work what came into the map, but let the page be heard now and then.
  const start = performance.now()
  let more = false
  while (map.take()) {
    news = true
    if (performance.now() - start > TURN) {
      more = true
      break
    }
  }
  const asks = map.asks(now())
  // What the newest view needs comes first.
  waiting = asks.concat(waiting)
  fetchMore()
  const state = map.state()
  if (!view.cam) {
    if (state.open) {
      view.cam = [state.lng, state.lat, state.zoom, state.bearing, state.pitch, state.roll, view.width, view.height]
      postMessage({ kind: 'opened', cam: view.cam })
      dirty = true
    } else {
      if (state.trouble) postMessage({ kind: 'trouble', what: state.trouble })
      return
    }
  }
  const cam = [...view.cam.slice(0, 6), view.width, view.height]
  const still = !moving && !more
  const full = shown && same(shown.cam, cam) && shown.scale === view.scale && shown.margin === 0
  const rest = more || state.waiting ? drawn + cost * PATIENCE - performance.now() : 0
  clearTimeout(later)
  if (dirty || state.moving || !shown || !same(shown.cam, cam) || (still && !full) || (news && rest <= 0)) draw(cam, still, state)
  else if (news && !more) later = setTimeout(soon, rest)
  if (more || state.moving) soon()
  else if (state.waiting && !flying) setTimeout(soon, 1000) // The network failed; the map knows when to ask again.
}

/** `cam` as it will be while the picture is shown, no further ahead than the margin reaches. */
function ahead(cam) {
  const time = cost * 1.5
  const px = (512 * 2 ** cam[2]) / 360
  const far = Math.hypot(speed[0], speed[1] / Math.cos((cam[1] * Math.PI) / 180)) * time * px
  const k = far > MARGIN ? MARGIN / far : 1
  return [cam[0] + speed[0] * time * k, cam[1] + speed[1] * time * k, ...cam.slice(2)]
}

function draw(cam0, still, state) {
  const margin = still ? 0 : MARGIN
  // Panning only moves the picture, which may then be as sharp as it is when the map is still.
  const pans = !shown || [2, 3, 4, 5].every(i => shown.cam[i] === cam0[i])
  const scale = still || pans || cost < SLOW ? view.scale : Math.max(1, view.scale / 2)
  const cam = still ? cam0 : ahead(cam0)
  if (!still) map.look(cam)
  if (scale !== map.scale) map.size(view.width, view.height, scale)
  const start = performance.now()
  const { width, height, data } = map.draw(now(), margin, view.width, view.height)
  if (scale === view.scale) cost = performance.now() - start
  else map.size(view.width, view.height, view.scale)
  dirty = news = false
  shown = { cam, scale, margin }
  drawn = performance.now()
  const took = drawn - start
  createImageBitmap(new ImageData(data, width, height)).then(picture =>
    postMessage({ kind: 'picture', picture, cam, margin, took, round: state.round, credit: state.credit, waiting: state.waiting, notes: state.notes }, [picture]))
}
