// Flies over ground that was not seen yet, with blood-map and MapLibre GL JS in Chrome on the GPU, and says how evenly
// their pictures come:
//
//   node flight.mjs WEB [--runs 5] [--hz 120] [--late 40] [--window] [--out FILE.json]
//
// WEB is a folder with the web package and `blood-map.wasm`, programs/embed/web after a build. Both are used as a page
// would, `new BloodMap(...)` and `new Map(...)`, with OpenFreeMap's Liberty style.
//
// A server on this computer hands out everything, the code as well, each file `--late` milliseconds after it was asked
// for. What it does not have it gets from OpenFreeMap, about 50 MB in all, and keeps it until the end. Runs in which that
// happened do not count, so that the network has no say in the numbers. Every run begins with an empty cache.
//
// A picture is complete when the map says with it that no tile is missing. Labels of GL JS may still be on their way then,
// as they fade in over 0.3 seconds. blood-map does not count as done before its own are there.
//
// Chrome without a window draws 60 times a second. With `--hz` both get a clock of ours instead of Chrome's, for screens
// that are faster. `--window` shows a window, which has to stay in sight, and goes by the screen.
import crypto from 'node:crypto'
import fs from 'node:fs'
import http2 from 'node:http2'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { fileOf } from './common.mjs'

const { values: o, positionals: [web] } = parseArgs({
  allowPositionals: true,
  options: {
    runs: { type: 'string', default: '5' },
    hz: { type: 'string', default: '0' },
    late: { type: 'string', default: '40' },
    window: { type: 'boolean', default: false },
    out: { type: 'string', default: '' },
  },
})
const hz = +o.hz, late = +o.late
const FAR = 'https://tiles.openfreemap.org'
const gljs = path.join(import.meta.dirname, 'node_modules/maplibre-gl/dist')
const types = { '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css' }

// Browsers only speak HTTP/2 over TLS. Without it they would fetch no more than six files at once.
const secret = fs.mkdtempSync(path.join(os.tmpdir(), 'flight-'))
const [key, cert] = ['key.pem', 'cert.pem'].map((name) => path.join(secret, name))
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' })
// Chrome is told that this one is right. It keeps no files of a server whose certificate it only lets pass, and then GL JS
// would have to wait again for tiles that it gives back and wants once more.
const pin = crypto.createHash('sha256').update(new crypto.X509Certificate(fs.readFileSync(cert)).publicKey.export({ type: 'spki', format: 'der' })).digest('base64')
const server = http2.createSecureServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) })
fs.rmSync(secret, { recursive: true })

const kept = new Map()
let missed = 0
/** What OpenFreeMap has at an address, with this server in place of it in what it says. */
async function far(address) {
  if (!kept.has(address)) {
    missed++
    const r = await fetch(`${FAR}/${address.split('/').map((part) => encodeURIComponent(decodeURIComponent(part))).join('/')}`)
    // There is nothing at some addresses, as over the open sea. Anything else that goes wrong may be right the next time.
    if (!r.ok && r.status !== 404) throw new Error(`${address}: HTTP ${r.status}`)
    const type = r.headers.get('content-type') ?? ''
    const body = Buffer.from(await r.arrayBuffer())
    kept.set(address, [r.status, type, type.includes('json') ? String(body).replaceAll(FAR, `${here}/far`) : body])
  }
  return kept.get(address)
}

/** Has `requestAnimationFrame` go by a clock that ticks `hz` times a second. */
const clock = (hz) => `{
  const step = 1000 / ${hz}
  let wants = [], due = 0
  const tick = () => {
    const all = wants
    wants = []
    for (const f of all) f(performance.now())
  }
  globalThis.requestAnimationFrame = f => {
    if (!wants.length) {
      const now = performance.now()
      due = Math.max(Math.ceil((now + 0.5) / step) * step, due + step * 0.9)
      setTimeout(tick, due - now)
    }
    return wants.push(f)
  }
}
`

async function answer(address) {
  if (address === '/') return [200, 'text/html', '<!doctype html><link rel="stylesheet" href="/gljs/maplibre-gl.css"><body style="margin:0"><div id="map" style="width:1280px;height:800px">']
  if (address.startsWith('/far/')) return far(address.slice(5))
  const at = address.startsWith('/web/') ? fileOf(web, address.slice(5)) : fileOf(gljs, address.slice(6))
  if (!fs.existsSync(at)) return [404, 'text/plain', '']
  const body = fs.readFileSync(at)
  // blood-map draws on a thread of its own, which has to go by the same clock.
  return [200, types[path.extname(at)] ?? 'text/plain', hz && address === '/web/worker.mjs' ? clock(hz) + body : body]
}
server.on('request', (ask, reply) => {
  answer(new URL(ask.url, 'https://x').pathname)
    .catch((e) => (console.error(e.message), [502, 'text/plain', '']))
    .then(([status, type, body]) => setTimeout(() => {
      if (reply.stream.destroyed) return
      reply.writeHead(status, { 'content-type': type, 'cache-control': 'max-age=3600' })
      reply.end(body)
    }, late))
})
await new Promise((ok) => server.listen(0, 'localhost', ok))
const here = `https://localhost:${server.address().port}`

const browser = await chromium.launch({ channel: 'chrome', headless: !o.window, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1300,900', `--ignore-certificate-errors-spki-list=${pin}`] })
const system = await browser.newBrowserCDPSession()
/** Milliseconds that the processors were at it so far, for all of the browser. */
const spent = async () => (await system.send('SystemInfo.getProcessInfo')).processInfo.reduce((sum, p) => sum + p.cpuTime * 1000, 0)

/** One run on a page of its own, with nothing in the cache. */
async function run(who) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 })
  const page = await context.newPage()
  page.on('pageerror', (e) => console.error(`${who}: ${e.message}`))
  if (hz) await page.addInitScript(clock(hz))
  await page.goto(`${here}/`)
  const first = await page.evaluate(async ({ who, style }) => {
    const container = document.querySelector('#map')
    const view = { center: [126.978, 37.5665], zoom: 14, pitch: 45 }
    const frame = () => new Promise(requestAnimationFrame)
    const began = performance.now()
    let map, whole
    window.pictures = []
    const picture = () => pictures.push(performance.now())
    if (who === 'blood-map') {
      const { BloodMap } = await import('/web/blood-map.mjs')
      map = new BloodMap(container, { style, ...view })
      let waiting = 1
      map.addEventListener('picture', ({ detail }) => { waiting = detail.waiting; picture() })
      await map.ready
      whole = () => !waiting
    } else {
      const { Map } = await import('/gljs/maplibre-gl.mjs')
      map = new Map({ container, style, ...view })
      let waiting = true
      map.on('render', () => { waiting = !map.isStyleLoaded() || !map.areTilesLoaded(); picture() })
      await new Promise((ok) => map.once('style.load', ok))
      whole = () => !waiting
    }
    // blood-map draws on another thread, and the first picture after a jump may be one that was on its way.
    const old = who === 'blood-map' ? 1 : 0
    /** How long it takes until everything in the view is there and drawn. */
    window.complete = async (view, since = performance.now()) => {
      const before = pictures.length + old
      if (view) map.jumpTo(view)
      while (pictures.length <= before || !whole()) {
        await frame()
        if (performance.now() - since > 60000) throw new Error(`${who} is not done after a minute`)
      }
      return performance.now() - since
    }
    /** Six seconds from high above to the streets, a new view in every frame, and when there were pictures. */
    window.fly = async () => {
      pictures.length = 0
      const began = performance.now()
      for (let t; (t = (performance.now() - began) / 6000) < 1; ) {
        map.jumpTo({ center: [126.7 + 0.3 * t, 37.45 + 0.1 * t], zoom: 9.5 + 5.5 * t, pitch: 50 * t, bearing: 30 * t })
        await frame()
      }
      return [...pictures]
    }
    window.pause = (ms) => new Promise((ok) => setTimeout(ok, ms))
    return complete(undefined, began)
  }, { who, style: `${here}/far/styles/liberty` })
  await page.evaluate(async () => {
    await complete({ center: [126.7, 37.45], zoom: 9.5, pitch: 0, bearing: 0 })
    await pause(1500)
  })
  const before = await spent()
  const pictures = await page.evaluate(() => fly())
  const busy = await spent() - before
  const settled = await page.evaluate(() => complete({ center: [127, 37.55], zoom: 15, pitch: 50, bearing: 30 }))
  const jumps = await page.evaluate(async () => {
    const all = []
    for (const [lng, lat, zoom] of [[-73.985, 40.748, 14.5], [2.34, 48.858, 14.5], [139.76, 35.68, 14.5], [55.27, 25.2, 14], [-0.12, 51.507, 15], [12.49, 41.89, 15.5]]) {
      await pause(500)
      all.push(await complete({ center: [lng, lat], zoom }))
    }
    return all
  })
  await context.close()
  const gaps = pictures.slice(1).map((t, i) => t - pictures[i]).sort((a, b) => a - b)
  const within = (share) => gaps[Math.min(gaps.length - 1, Math.floor(gaps.length * share))]
  return {
    'pictures in 6 seconds': pictures.length,
    'between two, half within': within(0.5),
    'between two, 99 of 100 within': within(0.99),
    'between two, longest': gaps.at(-1),
    'processors busy, of all threads': busy,
    'complete after the flight': settled,
    'complete after a jump to another city': jumps.reduce((a, b) => a + b) / jumps.length,
    'first complete picture, code and all': first,
  }
}

const names = ['blood-map', 'GL JS']
const all = Object.fromEntries(names.map((who) => [who, []]))
for (const who of names) await run(who) // For the files to be here.
let tries = 0
for (let round = 0; round < +o.runs; round++) {
  // Each goes first as often as the other.
  for (const who of round % 2 ? names.toReversed() : names) {
    for (;;) {
      missed = 0
      const got = await run(who)
      if (!missed) { all[who].push(got); break }
      if (++tries > 20) throw new Error('there are new files to fetch in every run')
    }
  }
}
const probe = await browser.newPage()
const card = await probe.evaluate(() => {
  const gl = document.createElement('canvas').getContext('webgl2')
  const more = gl?.getExtension('WEBGL_debug_renderer_info')
  return gl ? gl.getParameter(more ? more.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'none'
})

const spread = (list) => {
  const a = list.toSorted((x, y) => x - y)
  const say = (x) => x.toFixed(x < 100 ? 1 : 0)
  return `${say(a[a.length >> 1])} (${say(a[0])} to ${say(a.at(-1))})`
}
console.log(`Chrome ${browser.version()}, ${card}, ${o.window ? 'as often as the screen' : `${hz || 60} times a second`}, files ${late} ms late, ${o.runs} runs: the middle one (lowest to highest), milliseconds\n`)
console.log(`| | ${names.join(' | ')} |\n|---|${names.map(() => '---:|').join('')}`)
for (const what of Object.keys(all[names[0]][0])) console.log(`| ${what} | ${names.map((who) => spread(all[who].map((r) => r[what]))).join(' | ')} |`)
if (o.out) fs.writeFileSync(o.out, JSON.stringify({ chrome: browser.version(), card, hz: o.window ? 'screen' : hz || 60, late, runs: all }, null, 1))
await browser.close()
server.close()
