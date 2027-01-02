// Says whether a PAM and a PNG are the same picture: node same.mjs a.pam b.png
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'

const pam = readFileSync(process.argv[2])
const png = readFileSync(process.argv[3])
const end = pam.indexOf('ENDHDR\n') + 7
const [width, height] = ['WIDTH', 'HEIGHT'].map(k => Number(pam.subarray(0, end).toString().match(`${k} (\\d+)`)[1]))
const parts = []
let step = 0
for (let at = 8; at < png.length; at += png.readUInt32BE(at) + 12) {
  const [kind, data] = [png.toString('latin1', at + 4, at + 8), png.subarray(at + 8, at + 8 + png.readUInt32BE(at))]
  if (kind === 'IHDR') {
    // Pictures that are clear nowhere have three bytes a pixel.
    step = { 2: 3, 6: 4 }[data[9]]
    if (data.readUInt32BE(0) !== width || data.readUInt32BE(4) !== height || data[8] !== 8 || !step) throw new Error('the pictures are not of the same kind')
  }
  if (kind === 'IDAT') parts.push(data)
}
const packed = inflateSync(Buffer.concat(parts))
const row = width * step
const out = Buffer.alloc(row * height)
for (let y = 0; y < height; y++) {
  const how = packed[y * (row + 1)]
  for (let i = 0; i < row; i++) {
    const at = y * row + i
    const [left, up, both] = [i < step ? 0 : out[at - step], y ? out[at - row] : 0, y && i >= step ? out[at - row - step] : 0]
    const [a, b, c] = [Math.abs(up - both), Math.abs(left - both), Math.abs(left + up - 2 * both)]
    out[at] = packed[y * (row + 1) + 1 + i] + [0, left, up, (left + up) >> 1, a <= b && a <= c ? left : b <= c ? up : both][how]
  }
}
let off = 0
for (let i = 0; i < width * height; i++) {
  const [a, b] = [pam.subarray(end + i * 4, end + i * 4 + 4), out.subarray(i * step, i * step + step)]
  if (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2] || a[3] !== (b[3] ?? 255)) off++
}
console.log(`${width}x${height}, ${off} pixels differ`)
process.exitCode = off ? 1 : 0
