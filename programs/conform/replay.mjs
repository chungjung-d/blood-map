// Has a browser carry out the orders that `conform --orders DIR` saved, and saves what it drew next to them, for
// `conform --drawn DIR` to compare: node programs/conform/replay.mjs DIR [FILTER]
// With SMOOTH=0 in the environment edges are as hard as those in the expected pictures.
// It needs playwright-core where it is run from, Chrome, and programs/embed/web/blood-map.wasm.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const { chromium } = createRequire(process.cwd() + '/')('playwright-core')
const [dir, filter = ''] = process.argv.slice(2)
const web = fileURLToPath(new URL('../embed/web/', import.meta.url))
const names = fs.readdirSync(dir).filter(n => n.endsWith('.orders') && n.includes(filter)).map(n => n.slice(0, -7))
const types = { '.mjs': 'text/javascript', '.wasm': 'application/wasm' }

const server = http.createServer(async (req, res) => {
  const at = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  const name = path.basename(at)
  if (at === '/') return res.setHeader('content-type', 'text/html').end('<!doctype html><canvas></canvas>')
  if (req.method === 'POST') {
    const parts = []
    for await (const p of req) parts.push(p)
    fs.writeFileSync(path.join(dir, name + '.rgba'), Buffer.concat(parts))
    return res.end()
  }
  const file = at.startsWith('/web/') ? path.join(web, name) : path.join(dir, name + '.orders')
  fs.readFile(file, (err, bytes) => (err ? res.writeHead(404).end() : res.setHeader('content-type', types[path.extname(file)] ?? 'application/octet-stream').end(bytes)))
})
await new Promise(ok => server.listen(0, '127.0.0.1', ok))
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage()
page.on('console', e => console.error(e.text()))
page.on('pageerror', e => console.error(e.message))
await page.goto(`http://127.0.0.1:${server.address().port}/`)
const wrong = await page.evaluate(async ({ names, smooth }) => {
  const { load } = await import('/web/map.mjs')
  const { Card } = await import('/web/gl.mjs')
  const core = await load(await (await fetch('/web/blood-map.wasm')).arrayBuffer())
  let programs = core.open('', {}).programs()
  // Without smoothing lines end as sharply as everything else, and so do single pictures. These edges are soft by what the
  // programs say, not by how many samples a pixel has.
  if (!smooth) {
    for (const [soft, sharp] of [
      ['return clamp(x + 0.5, 0.0, 1.0);', 'return x > 0.0 ? 1.0 : 0.0;'],
      ['bool solid = O[2].w > 0.0;', 'bool solid = true;'],
    ]) {
      if (!programs.some(p => p[1].includes(soft))) throw new Error(`no program has ${soft}`)
      programs = programs.map(([vertex, fragment]) => [vertex, fragment.replace(soft, sharp)])
    }
  }
  const canvas = document.querySelector('canvas')
  const gl = canvas.getContext('webgl2', { antialias: false, stencil: false, depth: false, preserveDrawingBuffer: true })
  const card = new Card(gl, programs, smooth ? 4 : 0)
  const wrong = []
  for (const name of names) {
    try {
      const all = new Uint32Array(await (await fetch('/data/' + encodeURIComponent(name))).arrayBuffer())
      let at = 5
      const take = n => all.subarray(at, (at += n))
      const numbers = n => { const t = take(n); return new Float32Array(t.buffer, t.byteOffset, n) }
      const [width, height, loads, words, floats] = all
      const orders = { words: take(words), floats: numbers(floats) }
      for (const id of [...card.things.keys()]) card.drop(id)
      for (let i = 0; i < loads; i++) {
        const [id, layout, w, c, f, x, y, wide, tall, brief] = take(10)
        card.keep({ id, layout, x, y, w: wide, h: tall, brief, words: take(w), index: take(c), floats: numbers(f) })
      }
      canvas.width = width
      canvas.height = height
      card.draw(orders.words, orders.floats, width, height)
      const px = new Uint8Array(width * height * 4)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, px)
      if (gl.isContextLost()) throw new Error('the browser took the card away')
      const error = gl.getError()
      if (error) wrong.push(`${name}: error ${error}`)
      const turned = new Uint8Array(px.length)
      for (let y = 0; y < height; y++) turned.set(px.subarray(y * width * 4, (y + 1) * width * 4), (height - 1 - y) * width * 4)
      await fetch('/data/' + encodeURIComponent(name), { method: 'POST', body: turned })
    } catch (e) {
      wrong.push(`${name}: ${e.message}`)
    }
  }
  return wrong
}, { names, smooth: process.env.SMOOTH !== '0' })
for (const w of wrong) console.log(w)
console.log(`${names.length - wrong.length} of ${names.length} drawn`)
await browser.close()
server.close()
process.exit(wrong.length ? 1 : 0)
