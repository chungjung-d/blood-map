// MapLibre GL JS in headless Chrome: node gljs.mjs STYLE FRAMES OUT.png [swiftshader|gpu]
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { WIDTH, HEIGHT, SCALE, TURN, styleAt, fileOf } from './common.mjs'

const [file, frames, out, driver = 'swiftshader'] = process.argv.slice(2)
const root = path.dirname(path.resolve(file))
const dist = path.join(import.meta.dirname, 'node_modules/maplibre-gl/dist')
const types = { '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' }

const server = http.createServer((req, res) => {
  const at = new URL(req.url, 'http://x').pathname
  if (at === '/') return res.setHeader('content-type', 'text/html').end('<!doctype html><body style="margin:0">')
  if (at === '/style') return res.setHeader('content-type', 'application/json').end(JSON.stringify(styleAt(file, `http://localhost:${server.address().port}/data/`)))
  const from = at.startsWith('/dist/') ? fileOf(dist, at.slice(6)) : fileOf(root, at.slice(6))
  fs.readFile(from, (err, bytes) => {
    if (err) return res.writeHead(404).end()
    res.setHeader('content-type', types[path.extname(from)] ?? 'application/octet-stream').end(bytes)
  })
})
await new Promise((ok) => server.listen(0, ok))

const flags = driver === 'gpu' ? ['--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
const browser = await chromium.launch({ channel: 'chrome', args: flags })
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: SCALE })
page.on('pageerror', (e) => console.error('page:', e.message))
await page.goto(`http://localhost:${server.address().port}/`)

const got = await page.evaluate(async ({ WIDTH, HEIGHT, SCALE, TURN, frames, gpu }) => {
  const gl = await import('/dist/maplibre-gl.mjs')
  const box = document.body.appendChild(document.createElement('div'))
  box.style.cssText = `width:${WIDTH}px;height:${HEIGHT}px`
  const errors = []
  const t0 = performance.now()
  const style = await (await fetch('/style')).json()
  const map = new gl.Map({
    container: box, style, pixelRatio: SCALE, interactive: false, attributionControl: false,
    // No fading, so that one frame is the whole picture, and the style's own fonts for every letter.
    fadeDuration: 0, localIdeographFontFamily: false, maxPitch: 85,
  })
  map.on('error', (e) => errors.push(String(e.error?.message ?? e)))
  const idle = () => new Promise((ok) => map.once('idle', ok))
  const ctx = map.getCanvas().getContext('webgl2')
  const one = new Uint8Array(4)
  // Commands only queue up; asking for a pixel back waits until all of them are carried out.
  const finish = () => ctx.readPixels(0, 0, 1, 1, ctx.RGBA, ctx.UNSIGNED_BYTE, one)
  await idle()
  finish()
  const first = performance.now() - t0
  map.redraw()
  const picture = map.getCanvas().toDataURL('image/png')
  // After a turn the map may draw again by itself, to go on placing labels, and the browser puts the
  // picture on the page. What is left of that would be paid for by the next frame, so it has to be over.
  let draws = 0
  map.on('render', () => draws++)
  const shown = () => new Promise((ok) => requestAnimationFrame(ok))
  const settle = async () => {
    for (let seen = -1; seen !== draws; ) { seen = draws; await shown(); await shown() }
    finish()
  }
  const turn = (i) => map.jumpTo({ bearing: i * TURN })
  for (let i = 0; i < frames; i++) {
    const done = idle()
    turn(i)
    map.triggerRepaint()
    await done
  }
  const all = []
  let missing = 0
  await settle()
  // Without a pause in between, the browser cannot come in with work of its own, and a GPU does not slow
  // down to save power. Both were seen to change the times, by up to twice.
  // A GPU is at one picture while it is told the next. Most of what goes by until it is done with a single one is waiting
  // and not work, so there a turn in a row counts as one, and only the end of that is waited for. The browser takes the
  // first few to make its scripts quick, so these do not count.
  const step = gpu ? frames : 1
  for (let i = gpu ? -3 * frames : 0; i < (gpu ? frames * 10 : frames); i += step) {
    const t = performance.now()
    for (let j = i; j < i + step; j++) {
      turn((j + 3 * frames) % frames)
      map.redraw()
      if (!map.areTilesLoaded()) missing++
    }
    finish()
    if (i >= 0) all.push((performance.now() - t) / step)
  }
  const info = ctx.getExtension('WEBGL_debug_renderer_info')
  return { first, frames: all, missing, errors, picture, size: [ctx.drawingBufferWidth, ctx.drawingBufferHeight], gl: ctx.getParameter(info.UNMASKED_RENDERER_WEBGL) }
}, { WIDTH, HEIGHT, SCALE, TURN, frames: +frames, gpu: driver === 'gpu' })

const { picture, ...rest } = got
if (out) fs.writeFileSync(out, Buffer.from(picture.split(',')[1], 'base64'))
console.log(JSON.stringify({ engine: 'maplibre-gl-js', browser: browser.version(), ...rest }))
await browser.close()
server.close()
