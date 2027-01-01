// How far two pictures are apart: node differ.mjs A.png B.png
import fs from 'node:fs'
import { PNG } from 'pngjs'

/**
 * The share of pixels of `a` whose colour is found neither there nor right next to it in `b`, and the
 * other way round, whichever is more. `off` is how far a channel may be from the other, of 255.
 */
export function differ(a, b, off = 48) {
  const [p, q] = [a, b].map((f) => PNG.sync.read(fs.readFileSync(f)))
  if (p.width !== q.width || p.height !== q.height) return 1
  const { width: w, height: h } = p
  const lost = (x, y) => {
    let n = 0
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const at = (j * w + i) * 4
      let found = false
      for (let v = Math.max(j - 1, 0); v <= Math.min(j + 1, h - 1) && !found; v++) for (let u = Math.max(i - 1, 0); u <= Math.min(i + 1, w - 1) && !found; u++) {
        const to = (v * w + u) * 4
        found = Math.abs(x[at] - y[to]) <= off && Math.abs(x[at + 1] - y[to + 1]) <= off && Math.abs(x[at + 2] - y[to + 2]) <= off
      }
      if (!found) n++
    }
    return n / (w * h)
  }
  return Math.max(lost(p.data, q.data), lost(q.data, p.data))
}

if (process.argv[1] === import.meta.filename) console.log((differ(process.argv[2], process.argv[3]) * 100).toFixed(2) + '%')
