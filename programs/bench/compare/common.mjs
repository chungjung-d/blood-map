// What the two MapLibre runners share with each other, and with `look.blood`.
import fs from 'node:fs'
import path from 'node:path'

export const WIDTH = 1200, HEIGHT = 800, SCALE = 2
/** Degrees the camera turns from one frame to the next. */
export const TURN = 3

/** A style whose relative addresses begin with `base`. */
export function styleAt(file, base) {
  const style = JSON.parse(fs.readFileSync(file))
  const full = (u) => (u.includes('://') ? u : base + u)
  if (style.sprite) style.sprite = full(style.sprite)
  if (style.glyphs) style.glyphs = full(style.glyphs)
  for (const s of Object.values(style.sources)) if (s.tiles) s.tiles = s.tiles.map(full)
  return style
}

/** The file that `address`, a path below the style, stands for. Names are kept as they are in addresses, `%20` and all. */
export const fileOf = (root, address) => path.join(root, path.normalize('/' + address))

export function savePng(PNG, out, rgba, flip) {
  const w = WIDTH * SCALE, h = HEIGHT * SCALE
  const png = new PNG({ width: w, height: h })
  for (let y = 0; y < h; y++) Buffer.from(rgba.buffer, rgba.byteOffset + (flip ? h - 1 - y : y) * w * 4, w * 4).copy(png.data, y * w * 4)
  fs.writeFileSync(out, PNG.sync.write(png))
}
