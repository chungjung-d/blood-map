// Several threads that draw one map. They share no memory, as few pages are allowed to: all of them are told the same,
// and each draws some bands of the picture: every fifth if there are five of them, or one piece of the picture where what lies
// on hills or a globe is drawn first, as each needs to draw only as much of that as its piece shows.
import { bandsIn, joined } from './map.mjs'
import { thread } from './thread.mjs'

/** More do not help: the map itself is worked out by one thread. With fewer than ten cores a fifth one might get a slow core,
 * and all others would wait for it. */
const MOST = cores => (cores < 10 ? 4 : 5)
/** Cores that are left alone, for that thread and for the page. */
const SPARE = 2

/** A crew as large as there is use for, or nothing. `lost` is called if one of them breaks down later. */
export function crew(module, lost) {
  const cores = globalThis.navigator?.hardwareConcurrency ?? 1
  const size = Math.min(cores - SPARE, MOST(cores))
  if (typeof Worker === 'undefined' || size < 2) return
  return new Crew(module, size, lost)
}

class Crew {
  constructor(module, size, lost) {
    this.fresh = true // whether nobody has been told anything yet
    this.missing = size
    this.under = [] // the pictures that are being drawn, the first to come first
    this.memories = Array(size).fill(0)
    this.worked = 0 // milliseconds, all of them together
    this.cuts = Array.from({ length: size + 1 }, (_, i) => i / size) // where pieces begin and end, as parts of the height
    this.threads = Array.from({ length: size }, (_, part) => {
      const t = thread('./drawer.mjs', () => new Worker(new URL('./drawer.mjs', import.meta.url), { type: 'module' }))
      const fails = why => {
        if (this.gone) return
        this.close()
        lost(why)
      }
      t.onmessage = ({ data }) => (data.broken ? fails(data.broken) : this.#heard(part, data))
      t.onerror = e => {
        e.preventDefault?.()
        fails(e.message ?? 'the others could not be started')
      }
      t.postMessage({ module, part, of: size })
      return t
    })
  }

  /** Whether everybody is here. */
  get ready() {
    return this.missing === 0
  }

  /** Whether another picture would only have to wait: one is being drawn, and the next is there. */
  get busy() {
    return this.under.length > 1
  }

  get memory() {
    return this.memories.reduce((a, b) => a + b, 0)
  }

  #heard(part, { part: rows, memory, took }) {
    if (!rows) return this.missing--
    this.worked += took
    this.memories[part] = memory
    const picture = this.under.find(p => !p.parts[part])
    picture.parts[part] = rows
    picture.took[part] = took
    if (--picture.missing) return
    this.under.shift()
    if (picture.pieces) this.#balance(picture.pieces, picture.took)
    picture.done(joined(picture.parts, picture.width, picture.height, picture.pieces))
  }

  /** From which to which band everybody draws of a picture with `n` of them. */
  #pieces(n) {
    const size = this.threads.length
    const cuts = this.cuts.map(c => Math.round(c * n))
    for (let i = 1; i < size; i++) cuts[i] = Math.max(cuts[i], cuts[i - 1] + 1)
    for (let i = size - 1; i > 0; i--) cuts[i] = Math.min(cuts[i], cuts[i + 1] - 1)
    return this.threads.map((_, i) => [cuts[i], cuts[i + 1]])
  }

  /** Moves the cuts a little towards where everybody would have been at work for the same time. Some pictures take one of them
   * longer than the next will. */
  #balance(pieces, took) {
    const n = pieces.at(-1)[1]
    const each = took.reduce((a, b) => a + b, 0) / took.length
    let [i, done] = [0, 0]
    for (let k = 1; k < took.length; k++) {
      while (i < took.length - 1 && done + took[i] < each * k) done += took[i++]
      const [from, to] = pieces[i]
      const there = (from + ((each * k - done) / (took[i] || 1)) * (to - from)) / n
      this.cuts[k] += (Math.min(there, to / n) - this.cuts[k]) / 8
    }
  }

  /** The picture that `words` tell of, in time. Everybody gets their own, of as many as there are `threads`. Nothing comes
   * if the crew breaks down. */
  draw(words, width, height) {
    this.fresh = false
    const n = bandsIn(height)
    const pieces = words[0][0] >>> 24 && n >= this.threads.length ? this.#pieces(n) : undefined
    this.threads.forEach((t, i) => t.postMessage({ words: words[i], width, height, piece: pieces?.[i] }, [words[i].buffer]))
    return new Promise(done => this.under.push({ parts: [], took: [], missing: this.threads.length, width, height, pieces, done }))
  }

  close() {
    this.gone = true
    for (const t of this.threads) t.terminate()
  }
}
