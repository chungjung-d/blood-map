// blood-map on the GPU in headless Chrome: node web.mjs STYLE FRAMES OUT.png WEB
// WEB is a folder with the web package and `blood-map.wasm`, programs/embed/web after a build.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { WIDTH, HEIGHT, SCALE, TURN, styleAt, fileOf } from './common.mjs'

const [file, frames, out, web] = process.argv.slice(2)
const root = path.dirname(path.resolve(file))
const types = { '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png' }

const server = http.createServer((req, res) => {
  const at = new URL(req.url, 'http://x').pathname
  if (at === '/') return res.setHeader('content-type', 'text/html').end('<!doctype html><body style="margin:0">')
  if (at === '/style') return res.setHeader('content-type', 'application/json').end(JSON.stringify(styleAt(file, `http://localhost:${server.address().port}/data/`)))
  const from = at.startsWith('/web/') ? fileOf(web, at.slice(5)) : fileOf(root, at.slice(6))
  fs.readFile(from, (err, bytes) => {
    if (err) return res.writeHead(404).end()
    res.setHeader('content-type', types[path.extname(from)] ?? 'application/octet-stream').end(bytes)
  })
})
await new Promise((ok) => server.listen(0, ok))

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--ignore-gpu-blocklist'] })
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: SCALE })
page.on('pageerror', (e) => console.error('page:', e.message))
await page.goto(`http://localhost:${server.address().port}/`)

const got = await page.evaluate(async ({ WIDTH, HEIGHT, SCALE, TURN, frames }) => {
  const { load } = await import('/web/map.mjs')
  const { Card } = await import('/web/gl.mjs')
  const { picture } = await import('/web/pictures.mjs')
  const core = await load(await (await fetch('/web/blood-map.wasm')).arrayBuffer())
  // As in the package, but on the thread of the page, where the other renderer is as well.
  const canvas = document.body.appendChild(document.createElement('canvas'))
  Object.assign(canvas, { width: WIDTH * SCALE, height: HEIGHT * SCALE })
  canvas.style.cssText = `display:block;width:${WIDTH}px;height:${HEIGHT}px`
  const ctx = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' })
  const errors = []
  const t0 = performance.now()
  // The style's own fonts for every letter.
  const map = core.open('/style', { scale: SCALE, letters: false, eastern: false })
  map.size(WIDTH, HEIGHT, SCALE)
  const card = new Card(ctx, map.programs(), 2)
  // GL JS is told not to fade, and then chooses its labels anew for every picture. blood-map keeps them for up to 45 ms
  // while the camera moves. So for it there are 50 ms from each picture to the next.
  let ahead = 0
  const now = () => performance.now() - t0 + ahead
  const draw = () => {
    ahead += 50
    const { words, floats } = map.order(now(), 0, (shape) => card.keep(shape))
    card.draw(words, floats, canvas.width, canvas.height)
  }
  const one = new Uint8Array(4)
  // Commands only queue up; asking for a pixel back waits until all of them are carried out. It has to be one of what is
  // shown: the map is drawn aside before, and nothing can be read from there, so that there would be no waiting.
  const finish = () => {
    ctx.bindFramebuffer(ctx.READ_FRAMEBUFFER, null)
    ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, one)
    const wrong = ctx.getError()
    if (wrong) throw new Error(`WebGL says ${wrong}`)
  }
  let flying = 0
  const bring = async (url) => {
    flying++
    const kind = map.kind(url)
    const r = await fetch(url).catch(() => undefined)
    if (!r?.ok) errors.push(`${url}: ${r?.status}`)
    const bytes = r ? new Uint8Array(await r.arrayBuffer()) : new Uint8Array()
    const drawn = kind && r?.ok ? await picture(bytes, kind === 2) : undefined
    if (drawn) map.picture(url, drawn)
    else map.give(url, bytes, r?.status ?? 0)
    flying--
  }
  const pause = () => new Promise((ok) => setTimeout(ok, 0))
  /** Until everything in the view has come and is drawn. */
  const whole = async () => {
    for (;;) {
      while (map.take());
      for (const url of map.asks(now())) bring(url)
      const { open, waiting, trouble } = map.state()
      if (trouble) throw new Error(trouble)
      if (open && !waiting && !flying) break
      await pause()
    }
    draw()
  }
  await whole()
  let cam
  const turn = (i) => map.look([cam.lng, cam.lat, cam.zoom, i * TURN, cam.pitch, 0])
  cam = map.state()
  finish()
  const first = performance.now() - t0
  // Names fade in.
  for (let end = performance.now() + 1000; performance.now() < end; await pause()) draw()
  draw()
  const shot = canvas.toDataURL('image/png')
  for (let i = 0; i < frames; i++) {
    turn(i)
    await whole()
  }
  const all = []
  let missing = 0
  finish()
  // As the other one does on a GPU: a turn in a row, and then the wait for the end of it, without the first three.
  for (let k = -3; k < 10; k++) {
    const t = performance.now()
    for (let i = 0; i < frames; i++) {
      turn(i)
      draw()
      if (map.asks(now()).length || map.state().waiting) missing++
    }
    finish()
    if (k >= 0) all.push((performance.now() - t) / frames)
  }
  const info = ctx.getExtension('WEBGL_debug_renderer_info')
  return { first, frames: all, missing, notes: map.state().notes.length, errors, picture: shot, size: [ctx.drawingBufferWidth, ctx.drawingBufferHeight], gl: ctx.getParameter(info.UNMASKED_RENDERER_WEBGL) }
}, { WIDTH, HEIGHT, SCALE, TURN, frames: +frames })

const { picture, ...rest } = got
if (out) fs.writeFileSync(out, Buffer.from(picture.split(',')[1], 'base64'))
console.log(JSON.stringify({ engine: 'blood-map', browser: browser.version(), ...rest }))
await browser.close()
server.close()
