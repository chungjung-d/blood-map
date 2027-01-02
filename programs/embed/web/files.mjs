// Files that a browser does not read, or does not let a page see: `blood-map-files.wasm` does. Runs in pages, workers and Node.
import { Core, start } from './map.mjs'

/** What reads them, from the module at `source` or its bytes, or from next to this file. */
export async function files(source) {
  return new Files(await start(source ?? (await (await fetch(new URL('./blood-map-files.wasm', import.meta.url))).arrayBuffer())))
}

let one
/** The same for everybody on this thread. It is loaded again if it did not come. */
export const reader = () => (one ??= files().catch(e => ((one = undefined), Promise.reject(e))))

class Files extends Core {
  /** The picture in a PNG, JPEG, WebP or GIF file, as `{ width, height, data }` with four bytes a pixel, or nothing if it is
   * damaged. */
  picture(bytes) {
    const h = this.lend([bytes], (p, n) => this.x.file_picture(p, n))
    if (!h) return
    const [width, height] = this.lend([8], p => (this.x.file_size(h, p, 2), new Uint32Array(this.x.memory.buffer, p, 2).slice()))
    const data = this.lend([width * height * 4], (p, n) => (this.x.file_pixels(h, p, n), new Uint8ClampedArray(this.x.memory.buffer.slice(p, p + n))))
    return { width, height, data }
  }

  /** Keeps a TTF, OTF, WOFF or WOFF2 file, for `letters` and `shape`. */
  font(bytes) {
    return this.lend([bytes], (p, n) => this.x.file_font(p, n))
  }

  /** The characters from `from` up to `from + 255`, as a glyph server would send them, out of fonts like
   * `{ font, ranges: [[65, 90]] }`. The first one that is for a character and has it is who gives it. */
  letters(fonts, from) {
    const ranges = fonts.flatMap(({ ranges }, i) => ranges.flatMap(([a, b]) => [i, a, b]))
    return this.bytes(this.lend([BigUint64Array.from(fonts, f => f.font), Uint32Array.from(ranges)], (f, n, r, m) => this.x.file_letters(f, n / 8, r, m / 4, from)))
  }

  /** The one shape of a syllable, a word or a character, as the map takes it, or nothing if `font` lacks something for it. */
  shape(font, text) {
    const h = this.lend([text], (p, n) => this.x.file_shape(font, p, n))
    return h ? this.bytes(h) : undefined
  }

  bytes(h) {
    return this.lend([this.x.file_length(h)], (p, n) => (this.x.file_bytes(h, p, n), new Uint8Array(this.x.memory.buffer.slice(p, p + n))))
  }
}

const fonts = new Map() // by address: `{ font }`, or `{ status }` if that did not come

/** Whether the answer `status` may be another one the next time. */
const passing = status => status < 400 || status >= 500 || status === 408 || status === 429

async function open(url, bring) {
  const { bytes, ok, status } = await bring(url)
  return ok ? { font: (await reader()).font(bytes) } : { status }
}

/** The font at `url`, which is loaded once. */
async function at(url, bring) {
  if (!fonts.has(url)) fonts.set(url, open(url, bring).catch(() => ({ status: 0 })))
  const it = await fonts.get(url)
  if (!it.font && passing(it.status)) fonts.delete(url)
  return it
}

/** What the map asks for with `address`, which begins with `set:` and says what to take from which fonts: as `{ bytes,
 * status }`, as if a server had it. `bring` fetches `{ bytes, ok, status }` from an address. */
export async function set(address, bring) {
  const { fonts: wanted, from, text } = JSON.parse(address.slice(4))
  const all = await Promise.all(wanted.map(async f => ({ ...(await at(f.url, bring)), ranges: f.ranges })))
  const here = all.filter(f => f.font)
  const late = all.find(f => !f.font && passing(f.status))
  const files = await reader()
  if (text === undefined) {
    // Half of the letters would be taken for all there are.
    if (late || !here.length) return { bytes: new Uint8Array(), status: (late ?? all[0]).status }
    return { bytes: files.letters(here, from), status: 200 }
  }
  for (const { font } of here) {
    const bytes = files.shape(font, text)
    if (bytes) return { bytes, status: 200 }
  }
  return { bytes: new Uint8Array(), status: late ? late.status : 200 }
}
