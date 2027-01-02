// The WebAssembly half of a map, as functions with strings and arrays. Everything happens when it is called; whoever
// calls fetches what `asks` names. Runs in pages, workers and Node.

/** Makes the module at `source`, a compiled `WebAssembly.Module` or its bytes, ready. */
export const load = async source => new Maps(await start(source))

/** The functions of such a module. */
export async function start(source) {
  const module = source instanceof WebAssembly.Module ? source : await WebAssembly.compile(source)
  const { exports } = await WebAssembly.instantiate(module, {})
  exports.__wasm_call_ctors?.()
  return exports
}

/** What it takes to call them. */
export class Core {
  constructor(exports) {
    this.x = exports
    this.text = new TextEncoder()
    this.back = new TextDecoder()
  }

  /** Runs `f` with pointers to copies of `parts`, which are strings, byte arrays or numbers of bytes. */
  lend(parts, f) {
    const bytes = parts.map(p => (typeof p === 'string' ? this.text.encode(p) : p))
    const sizes = bytes.map(b => (typeof b === 'number' ? b : b.byteLength))
    const at = sizes.map(n => this.x.blood_alloc(Math.max(n, 1), 16) >>> 0)
    if (at.includes(0)) throw new Error('out of memory')
    bytes.forEach((b, i) => {
      if (typeof b !== 'number') new Uint8Array(this.x.memory.buffer, at[i], sizes[i]).set(new Uint8Array(b.buffer, b.byteOffset, b.byteLength))
    })
    let broken = false
    try {
      return f(...at.flatMap((p, i) => [p, sizes[i]]))
    } catch (e) {
      broken = e instanceof WebAssembly.RuntimeError
      throw e
    } finally {
      // What has broken down would only break down again, and hide why.
      if (!broken) at.forEach((p, i) => this.x.blood_free(p, Math.max(sizes[i], 1)))
    }
  }

}

class Maps extends Core {
  /** A copy of `n` numbers at `p`. */
  numbers(p, n) {
    return Array.from(new Float64Array(this.x.memory.buffer, p, n))
  }

  /** `cam` is `[lng, lat, zoom, bearing, pitch, roll, width, height]` in what follows, `round` how much of a ball the
   * world is. The place on the ground under a point of the view, or nothing where that is sky. */
  grip(cam, round, x, y) {
    return this.lend([new Float64Array(cam), 16], (c, n, out, size) => (this.x.view_grip(c, n / 8, round, x, y, out, size / 8) ? this.numbers(out, 2) : undefined))
  }

  /** The same as `[longitude, latitude]`. */
  place(cam, round, x, y) {
    return this.lend([new Float64Array(cam), 16], (c, n, out, size) => (this.x.view_place(c, n / 8, round, x, y, out, size / 8) ? this.numbers(out, 2) : undefined))
  }

  /** Where the ground at `[longitude, latitude]` is in the view, or nothing if that is behind the camera or the globe. */
  spot(cam, round, [lng, lat]) {
    return this.lend([new Float64Array(cam), 16], (c, n, out, size) => (this.x.view_spot(c, n / 8, round, lng, lat, out, size / 8) ? this.numbers(out, 2) : undefined))
  }

  /** The view with `place`, from `grip`, under a point. */
  drag(cam, round, place, x, y) {
    return this.lend([new Float64Array(cam)], (c, n) => (this.x.view_drag(c, n / 8, round, place[0], place[1], x, y), this.numbers(c, 8)))
  }

  /** The view `by` levels closer, with what is under a point staying there. */
  zoom(cam, round, by, x, y) {
    return this.lend([new Float64Array(cam)], (c, n) => (this.x.view_zoom(c, n / 8, round, by, x, y), this.numbers(c, 8)))
  }

  /** The view after `part`, from 0 to 1, of the way from one to another, and how long all of it is. */
  fly(from, to, part) {
    return this.lend([new Float64Array(from), new Float64Array(to), new Float64Array(from)], (a, n, b, m, out, size) => {
      const length = this.x.view_fly(a, n / 8, b, m / 8, part, out, size / 8)
      return { cam: this.numbers(out, 8), length }
    })
  }

  /** The closest view of all between `[[west, south], [east, north]]`, with `room` pixels left at every edge. */
  fit(cam, round, [[west, south], [east, north]], room) {
    return this.lend([new Float64Array(cam)], (c, n) => (this.x.view_fit(c, n / 8, round, west, south, east, north, room), this.numbers(c, 8)))
  }

  /** The view within `limits`: the lowest and the highest zoom level and pitch, and maybe the west, south, east and north of
   * an area. */
  limit(cam, round, limits) {
    return this.lend([new Float64Array(cam), new Float64Array(limits)], (c, n, l, m) => (this.x.view_limit(c, n / 8, round, l, m / 8), this.numbers(c, 8)))
  }

  /** A 3 by 3 matrix, row by row, that lays the picture of `seen` (drawn `margin` pixels larger all around) into `cam`. */
  over(cam, seen, margin, round) {
    return this.lend([new Float64Array(cam), new Float64Array(seen), 72], (c, n, s, m, out, size) =>
      this.x.view_over(c, n / 8, s, m / 8, margin, round, out, size / 8) ? this.numbers(out, 9) : undefined)
  }

  /** One that draws part number `part` of `of` of a map that is elsewhere, perhaps on another thread. */
  drawer(part, of) {
    const h = this.x.drawer_new()
    if (!h) throw new Error('no room for a drawer')
    return new Drawer(this, h, part, of)
  }

  /** A map in the style at `url`. */
  open(url, options = {}) {
    const h = this.lend([url, JSON.stringify(options)], (u, n, o, m) => this.x.map_new(u, n, o, m))
    if (!h) throw new Error('no room for another map')
    return new Map_(this, h)
  }
}

/** Rows of a picture that are drawn together: one band of them after the other goes to the next drawer. */
const BAND = 32

/** How many of them there are in a picture. */
export const bandsIn = height => Math.ceil(height / BAND)

/** Calls `put` with what `Drawer`s have drawn of a picture, the `parts` of it: some bytes, and their first row. When these
 * are `pieces` each of them is all in one. */
function bands(parts, width, height, pieces, put) {
  const row = width * 4
  if (pieces) {
    let y = 0
    for (const part of parts) {
      put(part, y)
      y += part.length / row
    }
    return
  }
  for (let y = 0, band = 0; y < height; y += BAND, band++) {
    const from = Math.floor(band / parts.length) * BAND * row
    put(parts[band % parts.length].subarray(from, from + Math.min(BAND, height - y) * row), y)
  }
}

/** Puts the parts of a picture together. */
export function whole(parts, width, height, pieces) {
  const out = new Uint8ClampedArray(width * 4 * height)
  bands(parts, width, height, pieces, (bytes, y) => out.set(bytes, y * width * 4))
  return out
}

let easel // a canvas to do so on

/** The same as a picture for the page, or a promise of it. By way of a canvas that takes less than half of the time, as
 * `createImageBitmap` goes through all pixels once more. */
export function joined(parts, width, height, pieces) {
  easel ??= globalThis.OffscreenCanvas && new OffscreenCanvas(width, height).getContext('2d', { alpha: false, willReadFrequently: true })
  if (!easel) return createImageBitmap(new ImageData(whole(parts, width, height, pieces), width, height))
  const { canvas } = easel
  if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height })
  bands(parts, width, height, pieces, (bytes, y) => {
    const pixels = new Uint8ClampedArray(bytes.buffer, bytes.byteOffset, bytes.length)
    easel.putImageData(new ImageData(pixels, width, bytes.length / 4 / width), 0, y)
  })
  return canvas.transferToImageBitmap()
}

class Drawer {
  constructor(core, handle, part, of) {
    Object.assign(this, { core, x: core.x, h: handle, part, of })
  }

  /** Draws its bands of a picture, one below the other, or those of a `piece`: from which to which. It has to be given the
   * `words` of every picture, from `post`. */
  draw(words, width, height, piece) {
    const [a, b] = piece ?? [this.part, this.of]
    const rows = piece ? this.x.drawer_piece_rows(a, b, height) : this.x.drawer_rows(a, b, height)
    return this.core.lend([words, width * rows * 4], (w, _w, p, n) => {
      this.x[piece ? 'drawer_piece' : 'drawer_draw'](this.h, w, words.length, a, b, p, n)
      return new Uint8Array(this.x.memory.buffer.slice(p, p + n))
    })
  }

  /** Bytes of memory that are taken. */
  get memory() {
    return this.x.memory.buffer.byteLength
  }

  free() {
    this.x.drawer_free(this.h)
  }
}

class Map_ {
  constructor(core, handle) {
    this.core = core
    this.x = core.x
    this.h = handle
  }

  answer(n) {
    return this.core.lend([n], (p, size) => (this.x.map_answer(this.h, p, n), this.core.back.decode(new Uint8Array(this.x.memory.buffer, p, n))))
  }

  /** Bytes of memory that are taken, for this map and what it was opened with. */
  get memory() {
    return this.x.memory.buffer.byteLength
  }

  size(width, height, scale) {
    this.scale = scale
    this.x.map_size(this.h, width, height, scale)
  }

  look([lng, lat, zoom, bearing, pitch, roll]) {
    this.x.map_look(this.h, lng, lat, zoom, bearing, pitch, roll)
  }

  /** Where the map will be before long, or nothing if nobody knows: what it takes to show that is asked for as well, last. */
  expect([lng, lat, zoom, bearing, pitch, roll] = [0, 0, NaN, 0, 0, 0]) {
    this.x.map_expect(this.h, lng, lat, zoom, bearing, pitch, roll)
  }

  /** The addresses to fetch that were not named before. Those that begin with `set:` are for `set` of `files.mjs`. */
  asks(now) {
    const n = this.x.map_asks(this.h, now)
    return n ? this.answer(n).split('\n') : []
  }

  /** Whether the view still has a use for what is at `url`, one of `asks`. If not, it is named again when it is needed. */
  wants(url) {
    return this.core.lend([url], (u, n) => this.x.map_wants(this.h, u, n)) === 1
  }

  /** What there is at such a `url`: 1 for a picture, 2 for one whose colours are numbers, and 0 for anything else. */
  kind(url) {
    return this.core.lend([url], (u, n) => this.x.map_kind(this.h, u, n))
  }

  /** What came from `url`. `status` is 0 if nothing did. Pictures are for `picture`, as there is nothing here to decode
   * them: `pictures.mjs` does, or `files.mjs`. */
  give(url, bytes, status) {
    this.core.lend([url, bytes], (u, n, b, m) => this.x.map_give(this.h, u, n, b, m, status))
  }

  /** The picture that came from `url`, decoded, four bytes of `data` a pixel. */
  picture(url, { width, height, data }) {
    this.core.lend([url, data], (u, n, d, m) => this.x.map_picture(this.h, u, n, d, m, width, height))
  }

  /** Works some of what was fetched into the map, for a few milliseconds at most. False if there is nothing to do. */
  take() {
    return this.x.map_take(this.h) === 1
  }

  /** Draws the map `margin` pixels larger all around. */
  draw(now, margin, width, height) {
    const [w, h] = this.pixels(margin, width, height)
    return this.core.lend([w * h * 4], (p, n) => {
      this.x.map_draw(this.h, now, margin, p, n)
      return { width: w, height: h, data: new Uint8ClampedArray(this.x.memory.buffer.slice(p, p + n)) }
    })
  }

  /** How large a picture is, in its own pixels. */
  pixels(margin, width, height) {
    return [width, height].map(n => Math.round((n + margin * 2) * this.scale))
  }

  /** What `of` `Drawer`s need to draw the same, as many times. `anew` if they have not had anything yet. */
  post(now, margin, anew, of) {
    const n = this.x.map_post(this.h, now, margin, anew ? 1 : 0)
    return this.core.lend([n * 4], p => {
      this.x.map_mail(this.h, p, n)
      const words = new Uint32Array(this.x.memory.buffer, p, n)
      return Array.from({ length: of }, () => words.slice())
    })
  }

  /** The programs for a `Card` whose pictures can have `side` pixels to a side. */
  programs(side) {
    return JSON.parse(this.answer(this.x.map_programs(this.h, side)))
  }

  /**
   * What to tell a `Card` to draw the same: `words` with their `floats`, and how much the picture `lacks` that is here but
   * would have made it late. `keep` is called with everything that the card has to keep before; the arrays in that are only
   * good until it returns.
   */
  order(now, margin, keep) {
    const view = (type, p, n) => new type(this.x.memory.buffer, p, n)
    const [words, floats, count, lacks] = this.core.lend([16], p => (this.x.map_order(this.h, now, margin, p, 4), view(Uint32Array, p, 4).slice()))
    for (let i = 0; i < count; i++) {
      const [id, layout, w, c, f, x, y, wide, tall, brief] = this.core.lend([40], p => (this.x.map_shape(this.h, i, p, 10), view(Uint32Array, p, 10).slice()))
      this.core.lend([w * 4, c * 4, f * 4], (a, _a, b, _b, d) => {
        this.x.map_shape_data(this.h, i, a, w, b, c, d, f)
        keep({ id, layout, x, y, w: wide, h: tall, brief, words: view(Uint32Array, a, w), index: view(Uint32Array, b, c), floats: view(Float32Array, d, f) })
      })
    }
    return this.core.lend([words * 4, floats * 4], (a, _a, b) => {
      this.x.map_orders(this.h, a, words, b, floats)
      return { words: view(Uint32Array, a, words).slice(), floats: view(Float32Array, b, floats).slice(), lacks }
    })
  }

  /** Forgets what a `Card` was told to keep, for another one, or for none. */
  forget() {
    this.x.map_forget(this.h)
  }

  state() {
    return JSON.parse(this.answer(this.x.map_state(this.h)))
  }

  /** What is in the view, or of a group of points; see `map_find` for `what`. */
  find(what) {
    return JSON.parse(this.answer(this.core.lend([JSON.stringify(what)], (p, size) => this.x.map_find(this.h, p, size))))
  }

  /** Where `places`, `[longitude, latitude]` each, are in the view of `cam`, with nothing for those that cannot be seen. */
  spots(cam, places) {
    return this.core.lend([new Float64Array(cam), new Float64Array(places.flat()), places.length * 24], (c, n, p, m, out, size) => {
      this.x.map_spots(this.h, c, n / 8, p, m / 8, out, size / 8)
      const all = this.core.numbers(out, size / 8)
      return places.map((_, i) => (all[i * 3 + 2] ? all.slice(i * 3, i * 3 + 2) : undefined))
    })
  }

  /** Changes the style: `{ do: 'set_property', layer: 'water', key: 'fill-color', value: '#48c' }`. */
  change(what) {
    const n = this.core.lend([JSON.stringify(what)], (p, size) => this.x.map_change(this.h, p, size))
    if (n) throw new Error(this.answer(n))
  }

  /** Makes a decoded picture what the image, video or canvas source `source` shows from now on. False if there is no such one. */
  show(source, { width, height, data }) {
    return this.core.lend([source, data], (s, n, d, m) => this.x.map_show(this.h, s, n, d, m, width, height)) === 1
  }

  /** Takes a decoded picture as icon `name`. `options` are as in the index of a sprite. */
  image(name, { width, height, data }, options = {}) {
    const n = this.core.lend([name, data, JSON.stringify(options)], (a, n, b, m, c, k) => this.x.map_icon(this.h, a, n, b, m, width, height, c, k))
    if (n) throw new Error(this.answer(n))
  }

  free() {
    this.x.map_free(this.h)
  }
}
