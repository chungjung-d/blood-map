// Draws letters with the fonts of the browser, for a map to keep. Runs in pages and workers.

/** Pixels to the em, which is what the map expects. */
const EM = 72
/** No letter is larger than this, in pixels. */
const MOST = 1400
/** Pixels around where a letter should be that it may reach into. */
const ROOM = 24
/** What fonts call how thick they are. Later names count for more: "extra bold" is also "bold". */
const WEIGHTS = { thin: 100, hairline: 100, light: 300, 'extra ?light': 200, 'ultra ?light': 200, medium: 500, bold: 700, '(semi|demi) ?bold': 600, 'extra ?bold': 800, 'ultra ?bold': 800, black: 900, heavy: 900 }
/** No character, and there never will be one: what stands in for it is what stands in for all that no font has. */
const NOBODY = '\u0378'

/** Letters bear it if what is read from a canvas is off by so much of 255, or less. */
const BEARABLE = 8

/** How far what a page reads from `ink` is from what it put there, up to 255. Some browsers answer with noise, or with
 * something else altogether, so that nobody is told apart by how things are drawn. */
export function noise(ink) {
  const side = 32
  const put = Uint8ClampedArray.from({ length: side * side * 4 }, (_, i) => (i % 4 === 3 ? 255 : Math.random() * 256))
  ink.putImageData(new ImageData(put.slice(), side, side), 0, 0)
  return ink.getImageData(0, 0, side, side).data.reduce((most, v, i) => Math.max(most, Math.abs(v - put[i])), 0)
}

export class Pen {
  /** `families` are CSS font families to try after those that the style names, `lang` the language to write in. */
  constructor(families, lang) {
    this.families = families
    this.lang = lang
    this.ink = new OffscreenCanvas(EM * 2, EM * 2).getContext('2d', { willReadFrequently: true })
    if (noise(this.ink) > BEARABLE) throw new Error('this browser does not say what letters look like')
    this.holes = new Map() // by font, what letters look like that it does not have
  }

  /** The letter that the map asks for at `address`, as it wants it, and nothing if no font has it. Or where the words end
   * of a text that has no spaces between them. */
  draw(address) {
    if (address.startsWith('words:')) return new TextEncoder().encode(this.ends(decodeURIComponent(address.slice(6))).join())
    const [stack, text] = address.slice(address.indexOf(':') + 1).split('/').map(decodeURIComponent)
    const font = this.font(stack)
    if (!this.holes.has(font)) this.holes.set(font, this.shape(font, NOBODY))
    const shape = this.shape(font, text)
    return same(shape, this.holes.get(font)) ? new Uint8Array() : shape
  }

  ends(text) {
    if (!Intl.Segmenter) return []
    this.words ??= new Intl.Segmenter(undefined, { granularity: 'word' })
    return Array.from(this.words.segment(text), w => w.index).slice(1)
  }

  font(stack) {
    const names = stack.split(',').map(n => `"${n.trim().replace(/["\\]/g, '\\$&')}"`)
    const weight = Object.entries(WEIGHTS).reduce((w, [name, n]) => (new RegExp(`\\b${name}\\b`, 'i').test(stack.split(',')[0]) ? n : w), 400)
    const style = /italic|oblique/i.test(stack) ? 'italic' : 'normal'
    return `${style} ${weight} ${EM}px ${[...names, this.families, 'sans-serif'].filter(Boolean).join(',')}`
  }

  shape(font, text) {
    const { ink } = this
    const write = () => {
      Object.assign(ink, { font, textAlign: 'left', textBaseline: 'alphabetic', direction: 'ltr' })
      if (this.lang && 'lang' in ink) ink.lang = this.lang
    }
    write()
    const m = ink.measureText(text)
    // Not every browser counts what a slant adds, so there is more room than it says, and then only what is used.
    const size = n => Math.min(Math.max(n, 0), MOST) + ROOM * 2
    const right = Math.floor(m.actualBoundingBoxLeft) + ROOM
    const down = Math.ceil(m.actualBoundingBoxAscent) + ROOM
    const wide = size(Math.ceil(m.actualBoundingBoxRight) + right - ROOM)
    const high = size(Math.ceil(m.actualBoundingBoxDescent) + down - ROOM)
    const { canvas } = ink
    if (canvas.width < wide || canvas.height < high) {
      Object.assign(canvas, { width: Math.max(canvas.width, wide), height: Math.max(canvas.height, high) })
      write()
    }
    ink.clearRect(0, 0, canvas.width, canvas.height)
    ink.fillText(text, right, down)
    const { data } = ink.getImageData(0, 0, wide, high)
    let [x0, x1, y0, y1] = [wide, 0, high, 0]
    for (let y = 0, i = 3; y < high; y++) {
      for (let x = 0; x < wide; x++, i += 4) {
        if (!data[i]) continue
        if (x < x0) x0 = x
        if (x >= x1) x1 = x + 1
        if (y < y0) y0 = y
        y1 = y + 1
      }
    }
    if (!x1) x0 = y0 = 0
    const width = x1 - x0
    const out = new Uint8Array(20 + width * (y1 - y0))
    const head = new DataView(out.buffer)
    head.setFloat32(0, m.width, true)
    ;[x0 - right, down - y0, width, y1 - y0].forEach((n, i) => head.setInt32(4 + i * 4, n, true))
    for (let y = y0, k = 20; y < y1; y++) for (let x = x0; x < x1; x++) out[k++] = data[(y * wide + x) * 4 + 3]
    return out
  }
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
