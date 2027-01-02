// What is wrong with a style: `blood-map-rules.wasm` knows what the style specification says. Runs in pages, workers and Node.
import { Core, start } from './map.mjs'

/** What looks for that, from the module at `source` or its bytes, or from next to this file. */
export async function rules(source) {
  return new Rules(await start(source ?? (await (await fetch(new URL('./blood-map-rules.wasm', import.meta.url))).arrayBuffer())))
}

let one

/** What is wrong with `style`, which is an object, or JSON as text or bytes: `[{ at: 'layers[3].paint.line-width', what }]`. */
export const mistakes = async style => (await (one ??= rules().catch(e => ((one = undefined), Promise.reject(e))))).mistakes(style)

class Rules extends Core {
  mistakes(style) {
    const h = this.lend([typeof style === 'string' || ArrayBuffer.isView(style) ? style : JSON.stringify(style)], (p, n) => this.x.rules_mistakes(p, n))
    if (!h) throw new Error('out of memory')
    return JSON.parse(this.lend([this.x.rules_length(h)], (p, n) => (this.x.rules_bytes(h, p, n), this.back.decode(new Uint8Array(this.x.memory.buffer, p, n)))))
  }
}
