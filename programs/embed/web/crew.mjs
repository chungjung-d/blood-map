// Several threads that draw one map. They share no memory, as few pages are allowed to: all of them are told the same,
// and each draws some bands of the picture.
import { joined } from './map.mjs'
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
    if (--picture.missing) return
    this.under.shift()
    picture.done(joined(picture.parts, picture.width, picture.height))
  }

  /** The picture that `words` tell of, in time. Everybody gets their own, of as many as there are `threads`. Nothing comes
   * if the crew breaks down. */
  draw(words, width, height) {
    this.fresh = false
    this.threads.forEach((t, i) => t.postMessage({ words: words[i], width, height }, [words[i].buffer]))
    return new Promise(done => this.under.push({ parts: [], missing: this.threads.length, width, height, done }))
  }

  close() {
    this.gone = true
    for (const t of this.threads) t.terminate()
  }
}
