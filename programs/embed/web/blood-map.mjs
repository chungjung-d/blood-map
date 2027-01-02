// A map in a web page.
//
//   import { BloodMap } from 'blood-map' // or from where this file is
//   const map = new BloodMap(document.querySelector('#map'), { style: 'https://tiles.openfreemap.org/styles/liberty' })
//
// The map is drawn on a thread of its own. Until a new picture is there, the page moves, turns and tilts the last one, or
// shows it as it is where that would bend what stands on the ground and the next is not far.
//
// Whatever can be asked for at once is, so that no file has to come before the next is known: what this one needs of the
// others, the map itself, the thread and the style.

let load, thread
const parts = Promise.all([import('./map.mjs').then(it => (load = it.load)), import('./thread.mjs').then(it => (thread = it.thread))])
parts.catch(() => {}) // Whoever opens a map hears of it.

let compiled

/** The map itself, once for all of them on a page. */
async function compile() {
  const from = new URL('./blood-map.wasm', import.meta.url)
  const answer = await fetch(from)
  if (!answer.ok) throw new Error(`${from} could not be loaded (${answer.status})`)
  // Browsers only take it as it comes if the server says what it is, which not every one does.
  return answer.headers.get('content-type')?.startsWith('application/wasm') ? WebAssembly.compileStreaming(answer) : WebAssembly.compile(await answer.arrayBuffer())
}

/** All of an address that the page names, as `fetch` takes it. */
const beside = address => new URL(address, document.baseURI).href

/** The thread that draws. */
const hire = () => new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' })

/** A map that breaks down this many milliseconds after it began, or sooner, would only do so again. */
const SOON = 10000
/** How many milliseconds the last picture may be behind the view before it is moved there, if it is not flat. */
const LATE = 100

/** How many milliseconds before they are seen tiles are asked for. Most of them come within that time, and who turns around
 * has not had many for nothing. */
const LEAD = 500

/** Firefox copies every picture that a thread hands over, out of the graphics card and back into it. There the thread
 * draws on the canvas of the page itself, which the others are not better off with: pictures on it cannot be moved. */
const DIRECT = globalThis.CSS?.supports('-moz-appearance', 'none') && !!globalThis.HTMLCanvasElement?.prototype.transferControlToOffscreen

/** A canvas for the pictures of a map. */
function sheet() {
  const it = document.createElement('canvas')
  it.style.cssText = 'position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform'
  return it
}

/** How far an element is moved by its own size to have that side of it at a place. */
const SIDES = { middle: ['-50%', '-50%'], bottom: ['-50%', '-100%'], top: ['-50%', '0%'], left: ['0%', '-50%'], right: ['-100%', '-50%'] }

/** How fast a throw fades: the share of its speed that is left after a second. */
const FADE = 0.02
/** A wheel that turns by more levels than this at once has the map follow within so many milliseconds or a few times that. */
const NOTCH = 0.1
const FOLLOW = 40
/** Two fingers are side by side if one is no more CSS pixels further down than this. */
const BESIDE = 60
/** How much of a flight goes by in a second. */
const PACE = 1.2
/** Whether somebody has asked for less to move on the screen. */
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export class BloodMap extends EventTarget {
  /**
   * `options`: `style`, a MapLibre style or its address, and where to start, `center` as `[longitude, latitude]`,
   * `zoom`, `bearing`, `pitch`, by default where the style does. A graphics card draws the map if there is one, unless
   * `gpu` is `false`. Without one several threads do, as many as there are cores for. Chinese,
   * Japanese and Korean letters are drawn with the fonts of the browser instead of loading them, those of the style
   * first, then `localIdeographFontFamily`, which is CSS. If that is `false`, they are loaded. `request` is called with
   * every address before it is fetched, and gives back what to fetch: another address, or `{ url, headers, credentials }`.
   * If `crossSourceCollisions` is `false`, labels and icons only make room for those of the same source.
   * `minZoom`, `maxZoom`, `maxPitch` and `maxBounds`, `[[west, south], [east, north]]`, say how far one can go. Nobody can
   * move the map by hand if `interactive` is `false`, only the page can. If it is `strict`, a style with any mistake is not
   * shown: `ready` is rejected, and the `mistakes` of that error are `[{ at, what }]`. That loads 210 KB more, and is for
   * while one works on a style.
   * Events: `open`, when the style is there, `move`, `picture`, `click` (`detail` has `x`, `y`, `lngLat`), `trouble`, and `used`, what the map has
   * taken so far: `busy` milliseconds of its threads together, `memory` bytes, `files` with `bytes` of data, unpacked, how many
   * `threads` are at it, whether a graphics card draws it, `gpu`, and the bytes that it has of it, `gpuMemory`.
   * Should the map break down it starts over where it was, with the style as it is at its address. Then `open` comes once
   * more, so that is the place to make changes to the style.
   */
  constructor(container, options) {
    super()
    this.box = document.createElement('div')
    const { interactive = true } = options
    this.box.style.cssText = `position:relative;width:100%;height:100%;overflow:hidden;background:#ebebe6;${interactive ? 'touch-action:none;cursor:grab;outline:none' : ''}`
    if (interactive) this.box.tabIndex = 0
    this.box.setAttribute('role', interactive ? 'application' : 'img')
    this.box.setAttribute('aria-label', 'Map')
    this.canvas = sheet()
    this.ink = this.canvas.getContext('bitmaprenderer')
    this.credit = document.createElement('div')
    this.credit.style.cssText = 'position:absolute;right:0;bottom:0;padding:2px 6px;font:11px system-ui,sans-serif;background:#ffffffcc;color:#333'
    // Everything that stands on the map. It is of no height, for the map to be heard between.
    this.stand = document.createElement('div')
    this.stand.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:0'
    this.pins = new Map()
    this.box.append(this.canvas, this.stand, this.credit)
    container.append(this.box)
    this.round = 0
    this.setLimits(options)
    this.calls = new Map()
    this.reels = new Map()
    this.options = options
    this.breaks = 0
    this.#await(this.#open())
  }

  async #open() {
    const early = worker => {
      this.spare = worker
      worker.onerror = e => (worker.wrong = e)
    }
    // From another server it takes what `thread` knows.
    if (new URL(import.meta.url).origin === globalThis.origin) early(hire())
    else parts.then(() => this.gone || early(thread('./worker.mjs', hire)), () => {})
    this.coming = this.#fetchStyle()
    compiled ??= compile()
    try {
      this.module = await compiled
      await parts
    } catch (e) {
      compiled = undefined // The next map may have more luck.
      parts.then(() => this.spare?.terminate(), () => this.spare?.terminate())
      throw e
    }
    this.core = await load(this.module)
    if (this.gone) return this
    const open = this.#opening()
    this.#begin()
    this.watch = new ResizeObserver(() => this.#fit())
    this.watch.observe(this.box)
    this.#sharpen()
    if (this.options.interactive ?? true) this.#listen()
    else this.box.addEventListener('click', e => this.cam && (e.target === this.canvas || e.target === this.box) && this.#clicked(this.#at(e)))
    return open
  }

  /** Has `ready` be this, and the page told if that fails. */
  #await(ready) {
    this.ready = ready
    ready.catch(e => this.#heard({ kind: 'trouble', what: e.message }))
  }

  /** Until the style is there, or is refused. */
  #opening() {
    return new Promise((done, fail) => {
      this.addEventListener('open', () => done(this), { once: true })
      this.refuse = fail
    })
  }

  /** What is `coming` of the style, once that is known to have no mistake. With one the map ends, and nothing comes. */
  async #judged(coming) {
    const { worker } = this
    let why
    try {
      const [{ mistakes }, style] = await Promise.all([import('./rules.mjs'), coming])
      if (!style) throw new Error('The style could not be fetched')
      // That there is none the thread says itself.
      const found = style.status < 400 ? await mistakes(new Uint8Array(style.bytes)) : []
      if (!found.length) return style
      why = new Error([`The style has ${found.length} mistake${found.length > 1 ? 's' : ''}:`, ...found.slice(0, 20).map(m => (m.at ? `${m.at}: ${m.what}` : m.what)), ...(found.length > 20 ? ['…'] : [])].join('\n'))
      why.mistakes = found
    } catch (e) {
      why = e
    }
    // By now there may be another style.
    if (worker === this.worker && !this.gone) {
      this.#end((this.dead = why.message))
      this.refuse(why)
    }
    return new Promise(() => {})
  }

  /** What there is at the address of the style. Nothing if the network fails, and then the thread asks for it. */
  async #fetchStyle() {
    const { style, request, strict } = this.options
    if (typeof style !== 'string') return strict ? { bytes: new TextEncoder().encode(JSON.stringify(style)).buffer, status: 200 } : undefined
    try {
      // What a page names is next to the page for `fetch`, too.
      const to = (await request?.(beside(style))) ?? style
      const answer = await (typeof to === 'string' ? fetch(to) : fetch(to.url ?? style, { headers: to.headers, credentials: to.credentials }))
      return { bytes: await answer.arrayBuffer(), status: answer.status }
    } catch {}
  }

  /** Has the thread draw, where the map is by now. */
  #begin() {
    const { style, center, zoom, bearing, pitch, gpu = true, request, strict, localIdeographFontFamily: ideographs = 'sans-serif', crossSourceCollisions } = this.options
    this.began = performance.now()
    const worker = (this.worker = this.spare ?? thread('./worker.mjs', hire))
    let coming = this.coming ?? this.#fetchStyle()
    this.spare = this.coming = undefined
    this.worker.onmessage = ({ data }) => this.#heard(data)
    // Later on the thread says itself when something is wrong.
    this.alive = this.there = false
    this.worker.onerror = e => this.alive || this.#broke(e.message ?? 'its thread could not be started')
    const canvas = DIRECT && gpu && this.breaks < 2 ? this.#surface() : undefined
    const comes = typeof style === 'string' || !!strict
    this.worker.postMessage({
      kind: 'open', canvas, module: this.module, requests: !!request,
      // What a style of the page's own names is next to the page.
      url: typeof style === 'string' ? beside(style) : location.href.split('#')[0],
      ...(comes ? { comes } : { style: JSON.stringify(style) }),
      options: { center, zoom, bearing, pitch, crossSourceCollisions, ...(this.cam && this.view) },
      gpu: gpu && this.breaks < 2, ideographs, lang: document.documentElement.lang, ...this.#measure(),
    }, canvas ? [canvas] : [])
    if (strict) coming = this.#judged(coming)
    if (comes) coming.then(it => worker.postMessage({ kind: 'style', ...it }, it ? [it.bytes] : []))
    if (worker.wrong) worker.onerror(worker.wrong)
  }

  /** A new canvas for the thread to draw on. It waits below the one that is there until something is on it. */
  #surface() {
    this.next?.remove()
    this.next = sheet()
    this.canvas.before(this.next)
    return this.next.transferControlToOffscreen()
  }

  /** Has `canvas` take the place of the one that is there. */
  #take(canvas, ink) {
    this.canvas.replaceWith(canvas)
    this.canvas = canvas
    this.ink = ink
  }

  /** The map went wrong in a way that it does not recover from. It starts over, the second time in a row without a
   * graphics card, and then not any more. */
  #broke(why) {
    if (this.gone) return
    this.#end(`the map broke down: ${why}`)
    this.breaks = performance.now() - this.began < SOON ? this.breaks + 1 : 1
    if (this.breaks > 2) {
      this.dead = `The map broke down: ${why}`
      return this.#heard({ kind: 'trouble', what: this.dead })
    }
    console.error(`blood-map broke down and starts over: ${why}`)
    this.#begin()
  }

  /** Ends the thread, and everything that it was asked for. */
  #end(why) {
    this.worker.terminate()
    // Some of what it said may be on its way.
    this.worker.onmessage = this.worker.onerror = null
    for (const call of this.calls.values()) call.reject(new Error(why))
    this.calls.clear()
    this.#still()
  }

  /** Stops what moves on the map. */
  #still() {
    for (const reel of this.reels.values()) reel.stop()
    this.reels.clear()
  }

  /** Has the video or the canvas of a source go to the map, which asked for it at `url`. */
  async #live(url) {
    const { worker } = this
    const { Reel } = await import('./reel.mjs')
    if (this.gone || worker !== this.worker) return
    const what = JSON.parse(url.slice(url.indexOf(':') + 1))
    this.reels.get(what.source)?.stop()
    let first = url
    // Firefox shows nothing for a moment when the thread that draws on the page reads a picture out of the graphics card.
    const reel = new Reel(what, DIRECT, picture => {
      if (reel.over || worker !== this.worker) return picture?.close?.()
      worker.postMessage({ kind: 'frame', source: what.source, url: first, picture }, picture ? [picture.data?.buffer ?? picture] : [])
      first = undefined
    })
    this.reels.set(what.source, reel)
  }

  /**
   * Shows another style, or the same once more, where the map is by now. Until there is a picture of it the last one
   * stays. `open` comes again, for the changes that it needs, and `ready` is a new promise.
   */
  setStyle(style) {
    this.options = { ...this.options, style }
    // It has not begun yet, or not any more.
    if (!this.worker || this.gone) {
      this.coming = this.#fetchStyle()
      return this.ready
    }
    this.#end('there is another style now')
    this.breaks = 0
    this.dead = undefined
    this.#await(this.#opening())
    this.#begin()
    return this.ready
  }

  /** Has the map be as large as its place in the page. */
  #fit() {
    const size = this.#measure()
    if (this.cam) this.#aim([...this.cam.slice(0, 6), size.width, size.height])
    this.worker.postMessage({ kind: 'size', ...size })
  }

  /** Does so again once there are more or fewer pixels to the same place, as when the window goes to another screen. */
  #sharpen() {
    const now = matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
    now.onchange = () => {
      now.onchange = null
      this.#fit()
      this.#sharpen()
    }
    this.density = now
  }

  #measure() {
    return { width: Math.max(this.box.clientWidth, 1), height: Math.max(this.box.clientHeight, 1), scale: window.devicePixelRatio || 1 }
  }

  #heard(data) {
    if (this.gone) return
    this.alive = true
    if (data.kind === 'opened') {
      this.cam ??= data.cam
      this.there = true
      const { fit, ...early } = this.early ?? {}
      this.early = undefined
      this.jumpTo(early)
      if (fit) this.fitBounds(fit[0], { ...fit[1], ms: 0 })
      if (this.pins.size) this.#tellPins()
      this.dispatchEvent(new Event('open'))
    } else if (data.kind === 'picture') {
      this.seen = data
      this.round = data.round
      const { picture, margin } = data
      this.behind = data.cam.every((v, i) => v === this.cam[i]) ? undefined : data.when
      if (picture) {
        if (!this.ink) {
          const canvas = sheet()
          this.#take(canvas, canvas.getContext('bitmaprenderer'))
        }
        this.canvas.width = picture.width
        this.canvas.height = picture.height
        this.ink.transferFromImageBitmap(picture)
      } else if (this.next) {
        this.#take(this.next)
        this.next = undefined
      }
      this.canvas.style.width = `${data.cam[6] + margin * 2}px`
      this.canvas.style.height = `${data.cam[7] + margin * 2}px`
      if (this.credit.textContent !== data.credit) this.credit.textContent = data.credit
      this.#spots(data.spots)
      this.#place()
      this.dispatchEvent(new CustomEvent('picture', { detail: { took: data.took, waiting: data.waiting, notes: data.notes } }))
    } else if (data.kind === 'pins') {
      this.#spots(data.spots)
      if (this.seen) this.#place()
    } else if (data.kind === 'request') {
      const { worker } = this
      const say = answer => worker.postMessage({ kind: 'address', n: data.n, ...answer })
      new Promise(done => done(this.options.request(data.url))).then(to => say({ to: to ?? data.url }), e => say({ wrong: String(e?.message ?? e) }))
    } else if (data.kind === 'used') {
      const { kind, ...used } = data
      this.dispatchEvent(new CustomEvent('used', { detail: used }))
    } else if (data.kind === 'surface') {
      const canvas = this.#surface()
      this.worker.postMessage({ kind: 'surface', canvas }, [canvas])
    } else if (data.kind === 'live') {
      this.#live(data.url)
    } else if (data.kind === 'framed') {
      const reel = this.reels.get(data.source)
      if (data.there || !reel) return reel?.framed()
      // The source is gone.
      reel.stop()
      this.reels.delete(data.source)
    } else if (data.kind === 'broken') {
      this.#broke(data.what)
    } else if (data.kind === 'trouble') {
      this.credit.textContent = data.what
      this.dispatchEvent(new CustomEvent('trouble', { detail: data.what }))
    } else {
      const call = this.calls.get(data.id)
      this.calls.delete(data.id)
      if (data.wrong) call.reject(new Error(data.wrong))
      else call.resolve(data.found)
    }
  }

  /** Lays the last picture where it belongs in the view as it is now. */
  #place() {
    const { cam, margin, plain, picture } = this.seen
    // What stands on the ground would bend if the picture was moved with that. If the next is on its way, better wait.
    const waits = !picture || plain && cam[6] === this.cam[6] && cam[7] === this.cam[7] && !(performance.now() - this.behind > LATE)
    const laid = !waits && this.core.over(this.cam, cam, margin, this.round)
    const m = laid || [1, 0, -margin, 0, 1, -margin, 0, 0, 1]
    this.lies = laid ? this.cam : cam
    const [a, b, c, d, e, f, g, h, i] = m.map(v => v / m[8])
    this.canvas.style.transform = `matrix3d(${[a, d, 0, g, b, e, 0, h, 0, 0, 1, 0, c, f, 0, i].join()})`
    // What stands on the map goes along. At rest it does so on whole pixels, to be sharp.
    const fine = this.behind === undefined ? window.devicePixelRatio || 1 : 0
    for (const { element, side, spot } of this.pins.values()) {
      const [x, y] = spot ? [spot[0] + margin, spot[1] + margin] : [0, 0]
      const w = g * x + h * y + i
      const [right, down] = [(a * x + b * y + c) / w, (d * x + e * y + f) / w].map(v => (fine ? Math.round(v * fine) / fine : v))
      element.style.visibility = spot && w > 0 ? '' : 'hidden'
      element.style.translate = `calc(${right}px + ${side[0]}) calc(${down}px + ${side[1]})`
    }
  }

  /** Hears where the pins are in the last picture. */
  #spots(all) {
    for (const [n, spot] of all) if (this.pins.has(n)) this.pins.get(n).spot = spot
  }

  /** Says where the pins are, once for all that changes at a time. */
  #tellPins() {
    if (this.telling) return
    this.telling = true
    queueMicrotask(() => {
      this.telling = false
      if (!this.gone && this.cam) this.worker.postMessage({ kind: 'pins', all: [...this.pins].map(([n, { place }]) => [n, place]) })
    })
  }

  /**
   * Has `element` stand on the map at `[longitude, latitude]`, with its `side` there: `bottom`, `middle`, `top`, `left`
   * or `right`. It keeps its size, and is hidden while the place cannot be seen. What comes back moves it, with
   * `moveTo([longitude, latitude])`, or takes it away, with `remove()`.
   */
  pin(element, place, side = 'bottom') {
    if (!SIDES[side]) throw new Error(`\`${side}\` is no side`)
    const n = (this.pinned = (this.pinned ?? 0) + 1)
    const pin = { element, place: place.map(Number), side: SIDES[side] }
    Object.assign(element.style, { position: 'absolute', left: 0, top: 0, visibility: 'hidden' })
    this.pins.set(n, pin)
    this.stand.append(element)
    this.#tellPins()
    return {
      moveTo: place => {
        pin.place = place.map(Number)
        this.#tellPins()
      },
      remove: () => {
        if (!this.pins.delete(n)) return
        element.remove()
        this.#tellPins()
      },
    }
  }

  /** Where the ground at `[longitude, latitude]` is in the view, `[x, y]`, or undefined if that is behind the globe or the
   * camera, or the map is not open yet. Hills are not taken into account. */
  project(place) {
    return this.cam && this.core.spot(this.cam, this.round, place)
  }

  /** What is at a point of the view, `[longitude, latitude]`, or undefined where that is sky. The same goes for hills. */
  unproject([x, y]) {
    return this.cam && this.core.place(this.cam, this.round, x, y)
  }

  /** Shows `cam`. The map counts as moving until nothing has come for a moment. */
  #aim(cam) {
    const next = this.#within(cam)
    // A page may set the view that it has in every frame. Then the map is at rest.
    if (this.cam && next.every((x, i) => x === this.cam[i])) return
    this.cam = next
    this.behind ??= performance.now()
    if (this.seen) this.#place()
    clearTimeout(this.rest)
    this.rest = setTimeout(() => this.worker.postMessage({ kind: 'look', cam: this.cam, moves: false, when: performance.now() }), 90)
    this.#tell()
    this.dispatchEvent(new Event('move'))
  }

  /** The view, or what comes closest to it that the limits allow. */
  #within(cam) {
    return this.core.limit(cam, this.round, this.limits)
  }

  /** `cam` closer by so many levels, as far as the limits allow. */
  #closer(cam, by) {
    const next = [...cam]
    next[2] = Math.min(Math.max(cam[2] + by, -2), 22)
    next[2] = this.#within(next)[2]
    return next
  }

  /** Says where the view is, at once, but no more than once for every picture on screen. */
  #tell() {
    if (this.told) return
    const cam = this.cam
    this.worker.postMessage({ kind: 'look', cam, moves: true, when: performance.now(), ahead: this.running?.ahead?.() })
    this.told = requestAnimationFrame(() => {
      this.told = 0
      if (this.cam !== cam) this.#tell()
    })
  }

  /** Where the map is: `{ center, zoom, bearing, pitch }`. Until it is open, where it was told to be. */
  get view() {
    if (!this.cam) {
      const { center = [0, 0], zoom = 0, bearing = 0, pitch = 0 } = { ...this.options, ...this.early }
      return { center, zoom, bearing, pitch }
    }
    const [lng, lat, zoom, bearing, pitch] = this.cam
    return { center: [lng, lat], zoom, bearing, pitch }
  }

  /** The view that is on the screen. While a map with something tall on it moves, that is a picture behind `view`, so this is
   * what something next to it or above it should go by. It changes with every `move` and every `picture`. */
  get shown() {
    if (!this.lies) return this.view
    const [lng, lat, zoom, bearing, pitch] = this.lies
    return { center: [lng, lat], zoom, bearing, pitch }
  }

  /** Goes to a place at once. What is left out stays. A map that is not open yet will open there. */
  jumpTo({ center, zoom, bearing, pitch }) {
    const c = this.cam
    if (!c) {
      const told = Object.entries({ center, zoom, bearing, pitch }).filter(([, value]) => value !== undefined)
      this.early = { ...this.early, ...(center && { fit: undefined }), ...Object.fromEntries(told) }
      return
    }
    this.#aim([center?.[0] ?? c[0], center?.[1] ?? c[1], zoom ?? c[2], bearing ?? c[3], pitch ?? c[4], c[5], c[6], c[7]])
  }

  /** Goes there in `ms` milliseconds, or at once if the map is not open yet or whoever looks at it does not like things to
   * move. */
  easeTo(target, ms = 400) {
    const from = this.cam
    if (!from || still()) return this.jumpTo(target)
    const to = [target.center?.[0] ?? from[0], target.center?.[1] ?? from[1], target.zoom ?? from[2], target.bearing ?? from[3], target.pitch ?? from[4]]
    to[3] = from[3] + ((((to[3] - from[3]) % 360) + 540) % 360) - 180
    const at = t => {
      const k = Math.min(t / ms, 1)
      const s = k * k * (3 - 2 * k)
      // The view may have another size by now.
      return [...to.map((v, i) => from[i] + (v - from[i]) * s), ...this.cam.slice(5)]
    }
    this.#run(t => (this.#aim(at(t)), t < ms), at)
  }

  /** Flies there: if it is far, up first and then down again. That takes `ms` milliseconds, by default as long as is
   * pleasant for how far it is. */
  flyTo(target, ms) {
    const from = this.cam
    if (!from || ms === 0 || still()) return this.jumpTo(target)
    const to = this.#within([target.center?.[0] ?? from[0], target.center?.[1] ?? from[1], target.zoom ?? from[2], target.bearing ?? from[3], target.pitch ?? from[4], ...from.slice(5)])
    ms ??= (this.core.fly(from, to, 0).length / PACE) * 1000
    const at = t => {
      const k = Math.min(t / Math.max(ms, 1), 1)
      // The view may have another size by now.
      return [...this.core.fly(from, to, k * k * (3 - 2 * k)).cam.slice(0, 6), this.cam[6], this.cam[7]]
    }
    this.#run(t => (this.#aim(at(t)), t < ms), at)
  }

  /** Flies to where all of `[[west, south], [east, north]]` is in view, as close as it can with `padding` pixels left at
   * every edge, but no closer than `maxZoom`. */
  fitBounds(bounds, { padding = 20, maxZoom = 22, ms } = {}) {
    if (!this.cam) {
      this.early = { ...this.early, fit: [bounds, { padding, maxZoom }] }
      return
    }
    const [lng, lat, zoom] = this.core.fit(this.cam, this.round, bounds, padding)
    this.flyTo({ center: [lng, lat], zoom: Math.min(zoom, maxZoom) }, ms)
  }

  /** Says anew how far one can go. What is left out has no limit but the map's own. */
  setLimits({ minZoom = -2, maxZoom = 22, maxPitch = 85, maxBounds } = {}) {
    this.limits = [minZoom, maxZoom, maxPitch, ...(maxBounds?.flat() ?? [])].map(Number)
    if (this.cam) this.#aim(this.cam)
  }

  /** Calls `step` with the time since now for every picture on screen, until it says no or something else starts. `at` says
   * where the view is after so many milliseconds, if that is known. */
  #run(step, at) {
    const start = performance.now()
    const mine = (this.running = { ahead: at && (() => at(performance.now() - start + LEAD)) })
    const next = () => {
      if (this.running === mine && step(performance.now() - start)) requestAnimationFrame(next)
    }
    requestAnimationFrame(next)
  }

  #zoomAt(by, x, y) {
    this.#aim(this.core.zoom(this.cam, this.round, this.#closer(this.cam, by)[2] - this.cam[2], x, y))
  }

  /** Zooms by what a wheel says. The steps of one with notches are so large that the map would jump. */
  #roll(by, x, y) {
    const more = this.rolls && this.running === this.rolls.run
    if (!more && Math.abs(by) <= NOTCH) {
      this.running = undefined
      return this.#zoomAt(by, x, y)
    }
    const left = more && this.rolls.left * by > 0 ? this.rolls.left + by : by
    if (more) return Object.assign(this.rolls, { left, x, y })
    const rolls = (this.rolls = { left, x, y })
    let last
    this.#run(t => {
      last ??= Math.max(t - 8, 0) // It starts gently, for the next picture to be there in time.
      const now = Math.abs(rolls.left) < 0.002 ? rolls.left : rolls.left * (1 - Math.exp((last - t) / FOLLOW))
      last = t
      rolls.left -= now
      this.#zoomAt(now, rolls.x, rolls.y)
      if (!rolls.left) this.rolls = undefined
      return rolls.left !== 0
    })
    rolls.run = this.running
  }

  #glide(by, x, y) {
    let done = 0
    this.#run(t => {
      const k = Math.min(t / 200, 1)
      const s = by * k * (2 - k)
      this.#zoomAt(s - done, x, y)
      done = s
      return k < 1
    })
  }

  /** Where in the view something happened. */
  #at(e) {
    const r = this.box.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top]
  }

  #clicked([x, y]) {
    this.dispatchEvent(new CustomEvent('click', { detail: { x, y, lngLat: this.unproject([x, y]), place: this.core.grip(this.cam, this.round, x, y) } }))
  }

  #listen() {
    const held = new Map() // pointers that are down
    let grab
    let turn
    let pinch
    let trail = []
    let pressed
    const at = e => this.#at(e)
    const pair = () => {
      const [a, b] = [...held.values()]
      return { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, far: Math.hypot(b[0] - a[0], b[1] - a[1]), angle: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI }
    }
    /** `tilts` says whether two fingers that are side by side may go up and down to tilt the map. */
    const begin = (tilts = true) => {
      if (held.size >= 2) {
        const [a, b] = [...held.values()]
        pinch = { ...pair(), cam: this.cam, tilts: tilts && Math.abs(a[1] - b[1]) < BESIDE }
        pinch.place = this.core.grip(this.cam, this.round, pinch.x, pinch.y)
        grab = undefined
      } else if (held.size === 1) {
        pinch = undefined
        grab = this.core.grip(this.cam, this.round, ...[...held.values()][0])
      }
    }
    const on = (name, f, how) => this.box.addEventListener(name, f, how)
    on('pointerdown', e => {
      if (!this.cam || e.target !== this.canvas && e.target !== this.box) return
      this.running = undefined
      this.box.setPointerCapture(e.pointerId)
      const p = at(e)
      held.set(e.pointerId, p)
      pressed = p
      trail = []
      if (held.size === 1 && (e.button === 2 || e.ctrlKey)) turn = { p, cam: this.cam }
      else begin()
      this.box.style.cursor = 'grabbing'
    })
    on('pointermove', e => {
      if (!held.has(e.pointerId)) return
      const p = at(e)
      held.set(e.pointerId, p)
      if (turn) {
        const c = [...turn.cam.slice(0, 5), ...this.cam.slice(5)]
        c[3] = (c[3] + (p[0] - turn.p[0]) * 0.5 + 360) % 360
        c[4] = Math.min(Math.max(c[4] - (p[1] - turn.p[1]) * 0.4, 0), 85)
        this.#aim(c)
      } else if (pinch && held.size >= 2) {
        const q = pair()
        let c = [...pinch.cam.slice(0, 5), ...this.cam.slice(5)]
        const turned = ((q.angle - pinch.angle + 540) % 360) - 180
        if (pinch.tilts) {
          // Until they part or turn.
          if (Math.abs(q.far / pinch.far - 1) > 0.08 || Math.abs(turned) > 6) return begin(false)
          if (Math.abs(q.y - pinch.y) > 2) pinch.tilting = true
          if (pinch.tilting) this.#aim([...c.slice(0, 4), Math.min(Math.max(c[4] - (q.y - pinch.y) * 0.4, 0), 85), ...c.slice(5)])
          return
        }
        c = this.#closer(c, Math.log2(q.far / pinch.far))
        c[3] = (c[3] - turned + 360) % 360
        this.#aim(pinch.place ? this.core.drag(c, this.round, pinch.place, q.x, q.y) : c)
      } else if (grab) {
        this.#aim(this.core.drag(this.cam, this.round, grab, ...p))
        trail.push([performance.now(), ...p])
        if (trail.length > 6) trail.shift()
      }
    })
    const up = e => {
      if (!held.delete(e.pointerId)) return
      const p = at(e)
      const click = pressed && Math.hypot(p[0] - pressed[0], p[1] - pressed[1]) < 4 && !turn && !pinch
      if (held.size) return begin()
      this.box.style.cursor = 'grab'
      // Let go in full swing, the map flies on for a while.
      const first = trail[0]
      const last = trail.at(-1)
      if (grab && first && performance.now() - last[0] < 50 && last[0] - first[0] > 5) {
        const place = grab
        const [vx, vy] = [(last[1] - first[1]) / (last[0] - first[0]), (last[2] - first[2]) / (last[0] - first[0])]
        const reach = -1000 / Math.log(FADE)
        if (Math.hypot(vx, vy) > 0.1) {
          this.#run(t => {
            const s = reach * (1 - FADE ** (t / 1000))
            this.#aim(this.core.drag(this.cam, this.round, place, last[1] + vx * s, last[2] + vy * s))
            return Math.hypot(vx, vy) * FADE ** (t / 1000) > 0.01
          })
        }
      }
      turn = pinch = grab = undefined
      if (click) this.#clicked(p)
    }
    on('pointerup', up)
    on('pointercancel', up)
    on('contextmenu', e => e.preventDefault())
    on('dblclick', e => this.cam && this.#glide(e.shiftKey ? -1 : 1, ...at(e)))
    on('wheel', e => {
      e.preventDefault()
      if (!this.cam) return
      const lines = e.deltaMode === 1 ? 40 : 1
      // Pinching on a trackpad comes as a wheel with Ctrl.
      this.#roll(Math.min(Math.max((-e.deltaY * lines) / (e.ctrlKey ? 60 : 300), -1), 1), ...at(e))
    }, { passive: false })
    on('keydown', e => {
      if (!this.cam) return
      const [, , , bearing, pitch, , w, h] = this.cam
      const middle = [w / 2, h / 2]
      const pan = (dx, dy) => {
        const place = this.core.grip(this.cam, this.round, ...middle)
        if (place) this.#run(t => (this.#aim(this.core.drag(this.cam, this.round, place, middle[0] + dx * Math.min(t / 200, 1), middle[1] + dy * Math.min(t / 200, 1))), t < 200))
      }
      const does = {
        '+': () => this.#glide(1, ...middle),
        '=': () => this.#glide(1, ...middle),
        '-': () => this.#glide(-1, ...middle),
        ArrowLeft: () => (e.shiftKey ? this.easeTo({ bearing: bearing - 15 }) : pan(120, 0)),
        ArrowRight: () => (e.shiftKey ? this.easeTo({ bearing: bearing + 15 }) : pan(-120, 0)),
        ArrowUp: () => (e.shiftKey ? this.easeTo({ pitch: Math.min(pitch + 10, 85) }) : pan(0, 120)),
        ArrowDown: () => (e.shiftKey ? this.easeTo({ pitch: Math.max(pitch - 10, 0) }) : pan(0, -120)),
      }[e.key]
      if (!does) return
      e.preventDefault()
      does()
    })
  }

  /** Zooms in by so many levels. Does nothing until the map is open. */
  zoomBy(by) {
    if (!this.cam) return
    this.#glide(by, this.cam[6] / 2, this.cam[7] / 2)
  }

  /** Asks the thread for something, once the map is open. */
  async #call(kind, what) {
    if (!this.cam && !this.dead) await this.ready
    // It may have started over, or have another style since.
    while (!this.there && !this.dead) await new Promise(done => ['open', 'trouble'].forEach(type => this.addEventListener(type, done, { once: true })))
    return new Promise((resolve, reject) => {
      if (this.dead) return reject(new Error(this.dead))
      const id = (this.last = (this.last ?? 0) + 1)
      this.calls.set(id, { resolve, reject })
      this.worker?.postMessage({ kind, id, ...what })
    })
  }

  /** What is drawn at a point of the view, or within `reach` pixels of it, topmost first, as GeoJSON features that also
   * say their `layer`, `source` and `sourceLayer`. With `layers`, only what those draw. */
  featuresAt(x, y, { layers, reach } = {}) {
    return this.#call('find', { what: { x, y, layers, reach } })
  }

  /** The same for all that is in `[[left, top], [right, bottom]]`, or in the whole view. A feature that is in several tiles
   * comes several times, each time as what of it is in one. */
  featuresIn(area, { layers } = {}) {
    return this.#call('find', { what: { area: area?.flat(), layers } })
  }

  /** Of a group of points, by the `cluster_id` among its properties: `zoom`, from which level on it is shown as several,
   * and `points`, those in it, at most `limit` after the first `offset`. `null` if there is no such group any more. */
  cluster(source, id, { limit = 10, offset = 0 } = {}) {
    return this.#call('find', { what: { source, cluster: id, limit, offset } })
  }

  /** Changes the style, for instance `{ do: 'set_property', layer: 'water', key: 'fill-color', value: '#48c' }`. */
  change(what) {
    const reel = this.reels.get(what.source)
    if (reel && (what.do === 'play' || what.do === 'pause')) return Promise.resolve(reel[what.do]())
    return this.#call('change', { what })
  }

  /** The `<video>` that plays source `source`, once the map has asked for it. It has no sound until that is turned on:
   * `map.video('clip').muted = false`. */
  video(source) {
    const it = this.reels.get(source)?.element
    return it instanceof HTMLVideoElement ? it : undefined
  }

  /**
   * Has `picture` be what the canvas source `source` shows: a canvas, an `ImageBitmap` or anything else that a canvas can
   * draw. It takes that only for canvases that are not in the page, or whose source says `animate: false`.
   */
  async show(source, picture) {
    const reel = this.reels.get(source)
    if (!reel) throw new Error(`there is no canvas source \`${source}\` in the view`)
    return reel.put(picture ?? reel.element)
  }

  /**
   * Has `picture` be the icon `name` for the symbols and patterns of the style: the address of a PNG, JPEG or WebP, or its
   * bytes, as a `Blob` or a buffer. `options` are as in the index of a sprite: `pixelRatio`, `sdf`, `stretchX`, `stretchY`
   * and `content`.
   */
  async addImage(name, picture, options = {}) {
    if (typeof picture === 'string') {
      const answer = await fetch(picture)
      if (!answer.ok) throw new Error(`${picture} could not be loaded (${answer.status})`)
      picture = await answer.blob()
    }
    const bytes = picture instanceof Blob ? new Uint8Array(await picture.arrayBuffer()) : ArrayBuffer.isView(picture) ? new Uint8Array(picture.buffer, picture.byteOffset, picture.byteLength) : new Uint8Array(picture)
    await this.#call('image', { name, bytes, options })
  }

  remove() {
    this.gone = true
    this.running = undefined
    clearTimeout(this.rest)
    cancelAnimationFrame(this.told)
    this.watch?.disconnect()
    if (this.density) this.density.onchange = null
    this.#still()
    this.worker?.postMessage({ kind: 'close' })
    this.spare?.terminate()
    this.box.remove()
  }
}
