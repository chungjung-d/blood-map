// Tries the map in the pages of browsers, with what was built. Nothing comes from the network.
//
//   npm install --no-save playwright-core && npx playwright-core install firefox webkit
//   node programs/embed/web/browsers.mjs chrome firefox webkit
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { crc32, deflateSync, gzipSync } from 'node:zlib'
import * as browsers from 'playwright-core'

/** A PNG of `width` times `height` pixels, with what `at` says for each, and other parts before these. */
function png(width, height, at, parts = []) {
  const part = (type, data) => {
    const all = Buffer.concat([Buffer.alloc(4), Buffer.from(type), data, Buffer.alloc(4)])
    all.writeUInt32BE(data.length)
    all.writeUInt32BE(crc32(all.subarray(4, -4)), all.length - 4)
    return all
  }
  const head = Buffer.from([0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0])
  head.writeUInt32BE(width)
  head.writeUInt32BE(height, 4)
  const rows = Array.from({ length: height }, (_, y) => [0, ...Array.from({ length: width }, (_, x) => at(x, y)).flat()]).flat()
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', head), ...parts.map(([type, data]) => part(type, Buffer.from(data))), part('IDAT', deflateSync(Buffer.from(rows))), part('IEND', Buffer.alloc(0))])
}
/** Says that colours are to be shown brighter than they are in the file, which is nothing that heights should go by. */
const BRIGHT = ['gAMA', [0, 1, 134, 160]]
const plain = (...colour) => png(4, 4, () => colour)

const TYPES = { '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm' }
const FILES = {
  '/': '<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0"><div id="map" style="width:400px;height:300px"></div>',
  '/style.json': JSON.stringify({
    version: 8, center: [0, 0], zoom: 1,
    sources: { land: { type: 'geojson', data: 'land.json' } },
    layers: [
      { id: 'sea', type: 'background', paint: { 'background-color': '#0000ff' } },
      { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': '#00ff00' } },
    ],
  }),
  '/land.json': JSON.stringify({ type: 'Feature', properties: { name: '땅' }, geometry: { type: 'Polygon', coordinates: [[[0, -60], [90, -60], [90, 60], [0, 60], [0, -60]]] } }),
  // Every kind of picture that a style can name, each in another quarter of the view, and something warm in a corner.
  '/pictures.json': JSON.stringify({
    version: 8, center: [0, 0], zoom: 1, sprite: `icons`,
    sources: {
      hills: { type: 'raster-dem', encoding: 'terrarium', tiles: ['hills/{z}/{x}/{y}.png'] },
      red: { type: 'raster', bounds: [-180, 0, 0, 85], tiles: ['red/{z}/{x}/{y}.png'] },
      broken: { type: 'raster', tiles: ['broken/{z}/{x}/{y}.png'] },
      yellow: { type: 'image', url: 'yellow.png', coordinates: [[0, 0], [90, 0], [90, -60], [0, -60]] },
      here: { type: 'geojson', data: { type: 'Point', coordinates: [-35, -25] } },
      warm: { type: 'geojson', data: { type: 'Point', coordinates: [60, 35] } },
    },
    layers: [
      { id: 'hills', type: 'color-relief', source: 'hills', paint: { 'color-relief-color': ['interpolate', ['linear'], ['elevation'], 0, '#000000', 100, '#00ff00', 200, '#000000'] } },
      { id: 'broken', type: 'raster', source: 'broken' },
      { id: 'red', type: 'raster', source: 'red', paint: { 'raster-fade-duration': 0 } },
      { id: 'yellow', type: 'raster', source: 'yellow', paint: { 'raster-fade-duration': 0 } },
      { id: 'here', type: 'symbol', source: 'here', layout: { 'icon-image': 'blue' } },
      { id: 'warm', type: 'heatmap', source: 'warm', paint: { 'heatmap-color': ['step', ['heatmap-density'], '#00000000', 0.2, '#ffffff'] } },
    ],
  }),
  // 100 metres: 128 times 256 and 100, less 32768.
  '/hills.png': png(16, 16, () => [128, 100, 0, 255], [BRIGHT]),
  '/red.png': plain(255, 0, 0, 255),
  '/broken.png': plain(255, 0, 0, 255).subarray(0, 20),
  '/yellow.png': plain(255, 255, 0, 255),
  '/icons.json': JSON.stringify({ blue: { x: 0, y: 0, width: 40, height: 40, pixelRatio: 1 } }),
  '/icons.png': png(40, 40, () => [0, 0, 255, 255]),
}
/** A vector tile that is full of one polygon, in a layer named `x`, with as many bytes that say nothing behind it. */
const full = more => {
  const field = (number, bytes) => Buffer.concat([varint(number * 8 + 2), varint(bytes.length), Buffer.from(bytes)])
  const varint = n => Buffer.from(n < 128 ? [n] : [(n % 128) + 128, ...varint(Math.floor(n / 128))])
  // From one corner 4096 to the right, down and back. What is counted from the last point is written as twice as much.
  const feature = [24, 3, ...field(4, Buffer.concat([9, 0, 0, 26, 8192, 0, 0, 8192, 8191, 0, 15].map(varint)))]
  const layer = Buffer.concat([Buffer.from([120, 2]), field(1, Buffer.from('x')), field(2, feature), Buffer.from([40]), varint(4096)])
  return Buffer.concat([field(3, layer), more ? field(20, Buffer.alloc(more)) : Buffer.alloc(0)])
}
Object.assign(FILES, {
  '/plain.pbf': full(0),
  '/packed.pbf': gzipSync(full(0)),
  '/cut.pbf': gzipSync(full(0)).subarray(0, -12),
  '/wrong.pbf': Buffer.concat([Buffer.from([31, 139]), Buffer.alloc(40, 7)]),
  // A little file that would take all the memory there is if somebody made it a bit larger.
  '/huge.pbf': gzipSync(full(2 ** 26)),
})
const TESTS = await readFile(new URL('../../../src/font/font_tests.blood', import.meta.url), 'utf8')
/** One of the small fonts that the tests of the library have. */
const font = name => Buffer.from(TESTS.match(new RegExp(`const ${name}: .*?= \\[(.*?)\\]`, 's'))[1].replace(/[^\w+/=]/g, ''), 'base64')
Object.assign(FILES, { '/squares.woff2': font('SQUARES_2'), '/hindi.woff2': font('HINDI') })
let asked = [] // what pages wanted
let lost // what the server fails to hand out the next time
let held = () => false // whether the map itself has to wait
const server = createServer(async ({ url, headers }, res) => {
  asked.push(url)
  while (url === '/blood-map.wasm' && held()) await new Promise(done => setTimeout(done, 10))
  if (url === lost) return (lost = undefined), res.writeHead(503).end()
  const kept = url === '/kept/land.json' && headers['x-key'] === 'a' && FILES['/land.json']
  const body = kept || FILES[url.replace(/(\/\d+){3}/, '')] || (await readFile(new URL(`.${url}`, import.meta.url)).catch(() => undefined))
  res.writeHead(body ? 200 : 404, { 'access-control-allow-origin': '*', 'content-type': TYPES[extname(url)] ?? 'text/html; charset=utf-8' }).end(body)
})
await new Promise(done => server.listen(0, done))
const home = `http://localhost:${server.address().port}/`

const close = (a, b, by = 1) => assert.ok(a && a.every((v, i) => Math.abs(v - b[i]) <= by), `${a} should be ${b}`)

/** The colour at a point of a page as it is on screen. */
async function colourOf(page, x, y) {
  const shot = (await page.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString('base64')
  return page.evaluate(async shot => {
    const ink = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')
    ink.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob()), 0, 0)
    return [...ink.getImageData(0, 0, 1, 1).data.slice(0, 3)]
  }, shot)
}

/** Everything that is tried, on a page with a map of 400 by 300 where land is east of the middle and sea west of it. */
async function tries(page, gpu) {
  await page.goto(home)
  await page.evaluate(async gpu => {
    const { BloodMap } = await import('./blood-map.mjs')
    window.map = new BloodMap(document.querySelector('#map'), { style: 'style.json', gpu })
    window.pictures = 0
    map.addEventListener('picture', e => {
      window.pictures++
      window.waiting = e.detail.waiting
    })
    map.addEventListener('click', e => (window.clicked = e.detail))
    map.addEventListener('used', e => (window.used = e.detail))
    await map.ready
    /** Resolves when there is nothing left to draw. */
    window.rest = async () => {
      for (let seen = -1; seen !== window.pictures || window.waiting !== 0; ) {
        seen = window.pictures
        await new Promise(done => setTimeout(done, 400))
      }
    }
    await rest()
  }, gpu)
  const view = () => page.evaluate(() => rest().then(() => map.view))
  const colour = async (x, y) => (await view(), colourOf(page, x, y))

  // Colours may pass through the profile of a screen.
  close(await colour(100, 150), [0, 0, 255], 40)
  close(await colour(300, 150), [0, 255, 0], 40)
  // At rest nothing is drawn.
  assert.ok(await page.evaluate(() => JSON.stringify(map.shown) === JSON.stringify(map.view)))
  const before = await page.evaluate(() => window.pictures)
  await page.waitForTimeout(500)
  assert.equal(await page.evaluate(() => window.pictures), before)

  // What stands on the map is at its place, and hears clicks before the map does.
  await page.evaluate(() => {
    const sign = document.createElement('button')
    sign.id = 'sign'
    sign.style.cssText = 'width:60px;height:20px;padding:0;border:0'
    sign.onclick = () => (window.pressed = true)
    window.pin = map.pin(sign, [45, 0])
  })
  const sign = () => page.evaluate(() => {
    const { x, y, width, height } = document.querySelector('#sign').getBoundingClientRect()
    return getComputedStyle(document.querySelector('#sign')).visibility === 'visible' ? [x + width / 2, y + height] : null
  })
  const placeOf = lngLat => page.evaluate(p => map.project(p), lngLat)
  await view()
  close(await placeOf([45, 0]), [328, 150])
  close(await sign(), [328, 150])
  await page.mouse.click(328, 140)
  assert.ok(await page.evaluate(() => window.pressed && !window.clicked))
  await page.mouse.click(300, 200)
  await page.waitForFunction(() => window.clicked)
  close(await page.evaluate(() => map.project(window.clicked.lngLat)), [300, 200])
  close(await page.evaluate(() => map.unproject([200, 150])), [0, 0], 1e-6)
  const names = ([x, y]) => page.evaluate(([x, y]) => map.featuresAt(x, y).then(all => all.map(f => f.properties.name)), [x, y])
  assert.deepEqual([await names([300, 200]), await names([100, 200])], [['땅'], []])
  const inside = area => page.evaluate(area => map.featuresIn(area).then(all => all.map(f => [f.layer, f.geometry.type])), area)
  assert.deepEqual([await inside([[0, 0], [190, 300]]), await inside([[0, 0], [210, 20]]), await inside()], [[], [['land', 'Polygon']], [['land', 'Polygon']]])

  // Dragging: the ground stays under the pointer, and the sign stands where it stood on it.
  await page.mouse.move(300, 200)
  await page.mouse.down()
  for (let x = 290; x >= 220; x -= 10) await page.mouse.move(x, 200)
  await page.waitForTimeout(150) // Held still it is not thrown.
  await page.mouse.up()
  await view()
  close(await placeOf([0, 0]), [120, 150])
  close(await sign(), [248, 150])
  // The wheel, at a place that stays. A step of 120 is two fifths of a level.
  await page.mouse.move(120, 150)
  for (let i = 0; i < 5; i++) {
    await page.mouse.wheel(0, -120)
    await page.waitForTimeout(100)
  }
  assert.ok(Math.abs((await view()).zoom - 3) < 0.01, `zoom ${(await view()).zoom}`)
  close(await placeOf([0, 0]), [120, 150])

  // Changing the style, and the other side of a globe.
  await page.evaluate(() => map.change({ do: 'set_property', layer: 'land', key: 'fill-color', value: '#ff0000' }))
  close(await colour(160, 150), [255, 0, 0], 40)
  await page.evaluate(() => {
    map.jumpTo({ center: [45, 0], zoom: 0 })
    return map.change({ do: 'set_projection', value: { type: 'globe' } })
  })
  await view()
  close(await sign(), [200, 150])
  // A card draws a globe that moves in a hurry, and once more when it rests.
  const drawn = await page.evaluate(() => {
    const before = window.pictures
    map.jumpTo({ center: [45.5, 0] })
    return rest().then(() => (window.used.gpu ? window.pictures - before : Infinity))
  })
  assert.ok(drawn > 1, `${drawn} pictures`)
  await page.evaluate(() => pin.moveTo([-135, 0]))
  await view()
  assert.equal(await sign(), null)
  await page.evaluate(() => pin.remove())
  assert.equal(await page.evaluate(() => document.querySelector('#sign')), null)

  const used = await page.evaluate(() => window.used)
  assert.ok(used.busy > 0 && (gpu || !used.gpu))

  // Another style, one of the page's own this time, with an icon of its own, where the map is by now.
  await page.evaluate(async () => {
    map.jumpTo({ center: [45, 0], zoom: 1 })
    window.opened = 0
    map.addEventListener('open', async () => {
      window.opened++
      const ink = Object.assign(document.createElement('canvas'), { width: 40, height: 40 })
      const pen = ink.getContext('2d')
      pen.fillStyle = '#ffff00'
      pen.fillRect(0, 0, 40, 40)
      await map.addImage('box', await new Promise(done => ink.toBlob(done)))
    })
    map.setStyle({
      version: 8, center: [0, 0], zoom: 5,
      sources: { land: { type: 'geojson', data: 'land.json' }, here: { type: 'geojson', data: { type: 'Point', coordinates: [45, 0] } } },
      layers: [
        { id: 'sea', type: 'background', paint: { 'background-color': '#ffffff' } },
        { id: 'land', type: 'fill', source: 'land', paint: { 'fill-color': '#00ffff' } },
        { id: 'box', type: 'symbol', source: 'here', layout: { 'icon-image': 'box' } },
      ],
    })
    // That waits for the style.
    await map.change({ do: 'set_property', layer: 'sea', key: 'background-color', value: '#808080' })
  })
  assert.deepEqual((await view()).center, [45, 0])
  close(await colour(200, 150), [255, 255, 0], 40)
  close(await colour(260, 150), [0, 255, 255], 40)
  close(await colour(20, 150), [128, 128, 128], 40)
  assert.equal(await page.evaluate(() => window.opened), 1)
  assert.match(await page.evaluate(() => map.addImage('no', new Uint8Array(9)).catch(e => e.message)), /no/)
  await page.evaluate(() => map.remove())
  assert.equal(await page.evaluate(() => document.querySelector('#map').children.length), 0)
  return `${used.gpu ? 'a graphics card' : 'the processor'} draws, ${used.threads} threads`
}

/** A page that says what is fetched, for a server that wants a key. */
async function keys(page) {
  await page.goto(home)
  const asked = await page.evaluate(async () => {
    const { BloodMap } = await import('./blood-map.mjs')
    const asked = []
    const request = url => {
      asked.push(new URL(url).pathname)
      return url.endsWith('land.json') ? { url: 'kept/land.json', headers: { 'x-key': 'a' } } : undefined
    }
    window.map = new BloodMap(document.querySelector('#map'), { style: 'style.json', request })
    await map.ready
    await new Promise(done => map.addEventListener('picture', e => e.detail.waiting || done()))
    return asked
  })
  assert.deepEqual(asked, ['/style.json', '/land.json'])
  assert.equal(await page.evaluate(() => map.featuresAt(300, 150).then(all => all.length)), 1)
}

/** A map within limits, which goes to places by itself. */
async function travels(page) {
  await page.goto(home)
  await page.evaluate(async () => {
    const { BloodMap } = await import('./blood-map.mjs')
    window.map = new BloodMap(document.querySelector('#map'), { style: 'style.json', minZoom: 2, maxZoom: 5, maxBounds: [[-60, -50], [120, 70]] })
    map.fitBounds([[10, 10], [30, 20]], { padding: 50 })
    await map.ready
    /** Resolves when the map stays where it is. */
    window.still = async () => {
      for (let last; last !== JSON.stringify(map.view); await new Promise(done => setTimeout(done, 300))) last = JSON.stringify(map.view)
      return map.view
    }
  })
  const first = await page.evaluate(() => [map.project([10, 20]), map.project([30, 10])])
  assert.ok(Math.abs(first[0][0] + first[1][0] - 400) < 1 && first[0][0] > 49 && first[1][0] < 351, `${first}`)
  const view = target => page.evaluate(target => (map.jumpTo(target), map.view), target)
  assert.equal((await view({ center: [30, 10], zoom: 0 })).zoom, 2)
  assert.equal((await view({ zoom: 9 })).zoom, 5)
  assert.ok((await view({ center: [170, 0] })).center[0] < 120)
  // The place under the wheel stays there, also at the end of the scale.
  await view({ center: [30, 10], zoom: 4.9 })
  const place = await page.evaluate(() => map.unproject([100, 80]))
  await page.mouse.move(100, 80)
  await page.mouse.wheel(0, -240)
  assert.equal((await page.evaluate(() => still())).zoom, 5)
  close(await page.evaluate(place => map.project(place), place), [100, 80])
  // A flight goes up on its way.
  await view({ center: [-40, 0], zoom: 5 })
  const least = await page.evaluate(async () => {
    let least = 9
    const see = () => (least = Math.min(least, map.view.zoom))
    map.addEventListener('move', see)
    map.flyTo({ center: [100, 30], zoom: 4 }, 600)
    await still()
    return least
  })
  assert.ok(least < 3.5, `zoom ${least}`)
  const { center, zoom } = await page.evaluate(() => map.view)
  close([...center, zoom], [100, 30, 4], 1e-9)
  await page.evaluate(() => map.remove())
  // One that nobody can move.
  await page.evaluate(async () => {
    const { BloodMap } = await import('./blood-map.mjs')
    window.map = new BloodMap(document.querySelector('#map'), { style: 'style.json', interactive: false })
    map.addEventListener('click', e => (window.clicked = e.detail))
    await map.ready
  })
  await page.mouse.move(300, 200)
  await page.mouse.wheel(0, -240)
  await page.mouse.down()
  await page.mouse.move(200, 200, { steps: 5 })
  await page.mouse.up()
  const kept = await page.evaluate(() => still())
  assert.deepEqual([kept.center, kept.zoom], [[0, 0], 1])
}

/** Points that are gathered, and what is in such a group. */
async function groups(page) {
  await page.goto(home)
  const [group, apart] = await page.evaluate(async () => {
    const { BloodMap } = await import('./blood-map.mjs')
    const features = [0, 1, 2].map(n => ({ type: 'Feature', properties: { n, odd: n % 2 === 1 }, geometry: { type: 'Point', coordinates: [n / 10, 0] } }))
    window.map = new BloodMap(document.querySelector('#map'), {
      style: { version: 8, sources: { dots: { type: 'geojson', data: { type: 'FeatureCollection', features }, cluster: true } }, layers: [{ id: 'dots', type: 'circle', source: 'dots' }] },
    })
    await new Promise(done => map.addEventListener('picture', e => e.detail.waiting || done()))
    const [{ properties }] = await map.featuresAt(200, 150, { reach: 5 })
    return [properties, await map.cluster('dots', properties.cluster_id, { limit: 2, offset: 1 }), await map.cluster('dots', 0)]
  })
  assert.equal(group.point_count, 3)
  assert.ok(apart.zoom > 4)
  assert.deepEqual(apart.points.map(p => [p.properties, p.geometry]), [1, 2].map(n => [{ n, odd: n % 2 === 1 }, { type: 'Point', coordinates: [n / 10, 0] }]))
}

/** A page that sets the same view in every frame, as one does that follows what stands still. */
async function follows(page) {
  await page.goto(home)
  const pictures = await page.evaluate(async () => {
    const { BloodMap } = await import('./blood-map.mjs')
    const map = new BloodMap(document.querySelector('#map'), { style: 'style.json' })
    await map.ready
    const set = () => map.jumpTo({ center: [0, 0] }) || requestAnimationFrame(set)
    set()
    /** Whether there is a picture with nothing missing before long. */
    const whole = () => new Promise(done => {
      setTimeout(done, 3000, false)
      map.addEventListener('picture', e => e.detail.waiting || done(true))
    })
    const first = await whole()
    map.change({ do: 'set_property', layer: 'land', key: 'fill-color', value: '#ff0000' })
    return [first, await whole()]
  })
  assert.deepEqual(pictures, [true, true])
}

/** A map that gets another size while it turns, by itself or by hand. Its picture has to fit the view in the end. */
async function grows(page) {
  await page.goto(home)
  await page.evaluate(async () => {
    const { BloodMap } = await import('./blood-map.mjs')
    const box = document.querySelector('#map')
    const wait = ms => new Promise(done => setTimeout(done, ms))
    const map = new BloodMap(box, { style: 'style.json', pitch: 30 })
    await map.ready
    window.grow = async high => { box.style.height = `${high}px`; await wait(100) }
    /** How far the corners of the picture are from where they belong, once no other has come for a moment. */
    let last = performance.now()
    map.addEventListener('picture', () => (last = performance.now()))
    window.off = async () => {
      do await wait(100)
      while (performance.now() - last < 1000)
      const { x, y, width, height } = map.canvas.getBoundingClientRect()
      const margin = (width - 400) / 2
      return [x + margin, y + margin, height - margin * 2 - box.clientHeight].map(Math.round)
    }
    window.ease = () => map.easeTo({ bearing: 40 }, 300)
  })
  await page.evaluate(() => { ease(); return grow(360) })
  await page.waitForTimeout(300)
  assert.deepEqual(await page.evaluate(() => off()), [0, 0, 0])
  await page.mouse.move(200, 150)
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(210, 140)
  await page.evaluate(() => grow(300))
  await page.mouse.move(220, 120)
  await page.mouse.up({ button: 'right' })
  assert.deepEqual(await page.evaluate(() => off()), [0, 0, 0])
}

/** A map that gets another size while it loads, at every moment of that. */
async function hurries(page) {
  await page.goto(home)
  const wrong = await page.evaluate(async () => {
    const { BloodMap } = await import('./blood-map.mjs')
    const box = document.querySelector('#map')
    const wait = ms => new Promise(done => setTimeout(done, ms))
    const wrong = []
    for (let late = 0; late < 90; late += 3) {
      box.style.height = '300px'
      const map = new BloodMap(box, { style: 'style.json', gpu: false })
      const whole = new Promise(done => map.addEventListener('picture', e => e.detail.waiting || done()))
      await wait(late)
      box.style.height = '200px'
      await whole
      // At rest the picture is as large as the view.
      for (let k = 0; k < 20 && map.canvas.style.height !== '200px'; k++) await wait(50)
      if (map.canvas.style.height !== '200px') wrong.push([late, map.canvas.style.height])
      map.remove()
    }
    return wrong
  })
  assert.deepEqual(wrong, [])
}

/** A page that somebody opened as a file, with a map from a server. */
async function files(page) {
  const folder = await mkdtemp(join(tmpdir(), 'blood-map-'))
  await writeFile(join(folder, 'page.html'), FILES['/'])
  await page.goto(pathToFileURL(join(folder, 'page.html')).href)
  for (const gpu of [true, false]) {
    const threads = await page.evaluate(async ([home, gpu]) => {
      const { BloodMap } = await import(`${home}blood-map.mjs`)
      const map = new BloodMap(document.querySelector('#map'), { style: `${home}style.json`, gpu })
      let threads
      map.addEventListener('used', e => (threads = e.detail.threads))
      const trouble = new Promise(done => map.addEventListener('trouble', e => done(e.detail)))
      const whole = new Promise(done => map.addEventListener('picture', e => e.detail.waiting || done()))
      const wrong = await Promise.race([whole, trouble])
      while (!wrong && !threads) await new Promise(done => setTimeout(done, 50))
      map.remove()
      return wrong ?? threads
    }, [home, gpu])
    assert.ok(threads > 0, `${threads}`)
  }
  await rm(folder, { recursive: true })
}

/** A map that was opened before there was a network. */
async function waits(page) {
  await page.goto(home)
  const [tries, troubles] = await page.evaluate(async () => {
    const { BloodMap } = await import('./blood-map.mjs')
    let tries = 0
    const request = url => {
      if (url.endsWith('style.json') && ++tries < 3) throw new Error('there is no network')
      return url
    }
    const map = new BloodMap(document.querySelector('#map'), { style: 'style.json', request })
    const troubles = []
    map.addEventListener('trouble', e => troubles.push(e.detail))
    await map.ready
    return [tries, troubles]
  })
  assert.equal(tries, 3)
  assert.deepEqual(troubles, [`${home}style.json: no answer`])
}

/** What a server failed to hand out comes a while later, though nobody touches the map. */
async function recovers(page) {
  await page.goto(home)
  asked = []
  lost = '/land.json'
  await page.evaluate(async () => {
    const { BloodMap } = await import('./blood-map.mjs')
    const map = new BloodMap(document.querySelector('#map'), { style: 'style.json' })
    await map.ready
    const land = async () => (await map.featuresAt(300, 150)).length
    for (const start = performance.now(); !(await land()); ) {
      if (performance.now() - start > 10000) throw new Error('there is no land')
      await new Promise(done => setTimeout(done, 100))
    }
  })
  assert.equal(asked.filter(url => url === '/land.json').length, 2)
}

/** A map that is strict shows no style with a mistake, and says what is wrong with it. */
async function judges(page) {
  await page.goto(home)
  asked = []
  const found = await page.evaluate(async () => {
    const { BloodMap } = await import('./blood-map.mjs')
    const sea = { id: 'sea', type: 'background', paint: { 'background-color': '#ff0000' } }
    const good = { version: 8, sources: {}, layers: [sea] }
    const bad = { version: 8, sources: {}, layers: [sea, { id: 'land', type: 'fill', source: 'land', paint: { 'fill-opacity': 'half' } }] }
    const all = []
    const told = promise => promise.then(() => 'shown', e => e.mistakes?.map(m => m.at) ?? e.message)
    for (const style of [bad, good, 'style.json', 'nowhere.json']) {
      document.querySelector('#map').replaceChildren()
      const map = new BloodMap(document.querySelector('#map'), { style, strict: true })
      // For a style that is not there `ready` waits, as ever.
      const trouble = new Promise(done => map.addEventListener('trouble', e => setTimeout(() => done(e.detail), 100), { once: true }))
      all.push(await Promise.race([told(map.ready), trouble]))
      if (style === good) {
        all.push(await told(map.setStyle(bad)), await map.featuresAt(200, 150).catch(e => e.message), await trouble)
        all.push(await told(map.setStyle(good)))
      }
      map.remove()
    }
    // Without `strict` a map shows what it can.
    document.querySelector('#map').replaceChildren()
    all.push(await told(new BloodMap(document.querySelector('#map'), { style: bad }).ready))
    return all
  })
  const wrong = ['layers[1]', 'layers[1].paint.fill-opacity']
  const why = 'The style has 2 mistakes:\nlayers[1]: there is no source "land"\nlayers[1].paint.fill-opacity: number expected, string found'
  assert.deepEqual(found, [wrong, 'shown', wrong, why, why, 'shown', 'shown', `${home}nowhere.json: HTTP 404`, 'shown'])
}

/** What can come along with the map itself does not wait for it, and comes once. The same goes for a thread that does not
 * start at first, and for a page that takes the map from another server. */
async function early(page) {
  for (const [from, fails, threads] of [[home, undefined, 1], [home, '/worker.mjs', 2], [home.replace('localhost', '127.0.0.1'), undefined, 1]]) {
    await page.goto(from)
    asked = []
    lost = fails
    held = () => !['/worker.mjs', '/style.json'].every(url => asked.includes(url)) || lost
    const ready = page.evaluate(async home => {
      const { BloodMap } = await import(`${home}blood-map.mjs`)
      // Addresses are as they are for everything else on a page, also where that says what they begin with.
      document.head.append(Object.assign(document.createElement('base'), { href: '/maps/' }))
      const map = new BloodMap(document.querySelector('#map'), { style: '../style.json' })
      await map.ready
      map.remove()
    }, home)
    await Promise.race([ready, new Promise((_, fail) => setTimeout(() => fail(new Error(`only these were asked for: ${asked}`)), 15000).unref())])
    assert.equal(asked.filter(url => url === '/worker.mjs').length, threads)
    assert.equal(asked.filter(url => url === '/style.json').length, threads)
    held = () => false
  }
}

/** Has threads read something else from a canvas than what is on it, off by `most` of 255 at most, as some browsers do so that
 * nobody is told apart by it. */
const lies = (page, most) => page.route('**/worker.mjs', async route => route.fulfill({
  contentType: 'text/javascript', body: lie(most) + (await readFile(new URL('worker.mjs', import.meta.url))),
}))
const lie = most => `{
  const { prototype } = OffscreenCanvasRenderingContext2D
  const { getImageData } = prototype
  prototype.getImageData = function (...all) {
    const read = getImageData.apply(this, all)
    read.data.forEach((v, i) => (read.data[i] = v + (Math.random() * 2 - 1) * ${most}))
    return read
  }
}`

/** Tiles that a server hands out as they lie there, packed by gzip, without saying so. What is broken, or too large once it is
 * unpacked, is left out, and the map goes on. */
async function packed(page) {
  await page.goto(home)
  const names = ['plain', 'packed', 'cut', 'wrong', 'huge']
  await page.evaluate(async names => {
    const { BloodMap } = await import('./blood-map.mjs')
    for (const [i, name] of names.entries()) {
      const box = document.body.appendChild(Object.assign(document.createElement('div'), { style: `width:60px;height:60px;position:absolute;top:0;left:${i * 60}px` }))
      const map = new BloodMap(box, { gpu: false, style: {
        version: 8, center: [0, 0], zoom: 1,
        sources: { x: { type: 'vector', tiles: [`${name}/{z}/{x}/{y}.pbf`], maxzoom: 0 } },
        layers: [
          { id: 'sea', type: 'background', paint: { 'background-color': '#0000ff' } },
          { id: 'x', type: 'fill', source: 'x', 'source-layer': 'x', paint: { 'fill-color': '#00ff00' } },
        ],
      } })
      const whole = () => new Promise(done => map.addEventListener('picture', e => e.detail.waiting || setTimeout(done, 400)))
      await whole()
      map.change({ do: 'set_property', layer: 'sea', key: 'background-color', value: '#ff0000' })
      await whole()
    }
  }, names)
  for (const i of names.keys()) close(await colourOf(page, i * 60 + 30, 30), i < 2 ? [0, 255, 0] : [255, 0, 0], 40)
}

/** Letters that the browser draws, unless it does not say what they look like. Then they come from the server. */
async function letters(page) {
  for (const [most, files] of [[0, []], [1, []], [255, ['49408-49663.pbf', '50688-50943.pbf']]]) {
    await page.unrouteAll()
    if (most) await lies(page, most)
    await page.goto(home)
    asked = []
    await page.evaluate(async () => {
      const { BloodMap } = await import('./blood-map.mjs')
      const here = { type: 'geojson', data: { type: 'Point', coordinates: [0, 0] } }
      const layers = [{ id: 'here', type: 'symbol', source: 'here', layout: { 'text-field': '서울', 'text-font': ['Any'] } }]
      const map = new BloodMap(document.querySelector('#map'), { style: { version: 8, glyphs: 'fonts/{fontstack}/{range}.pbf', sources: { here }, layers } })
      await new Promise(done => map.addEventListener('picture', e => e.detail.waiting || done()))
      map.remove()
    })
    assert.deepEqual(asked.filter(url => url.startsWith('/fonts/')).sort(), files.map(name => `/fonts/Any/${name}`))
  }
}

/** Pictures: decoded by the browser, and by what comes along for it where the browser adds noise to what a page reads. */
async function pictures(page, gpu) {
  const many = png(32, 32, (x, y) => [x * 8, y * 8, (x * y) % 256, 255], [BRIGHT])
  for (const noisy of [false, true]) {
    await page.unrouteAll()
    if (noisy) await lies(page, 1)
    await page.goto(home)
    asked = []
    if (noisy) await page.evaluate(lie(1))
    const read = await page.evaluate(async bytes => {
      const { picture } = await import('./pictures.mjs')
      const { width, height, data } = await picture(new Uint8Array(bytes), true)
      return { width, height, data: [...data], none: (await picture(new Uint8Array(bytes.slice(0, 20)))) ?? 'none' }
    }, [...many])
    assert.deepEqual([read.width, read.height, read.none], [32, 32, 'none'])
    for (let y = 0, i = 0; y < 32; y++) for (let x = 0; x < 32; x++, i += 4) assert.deepEqual(read.data.slice(i, i + 4), [x * 8, y * 8, (x * y) % 256, 255])
    assert.equal(asked.filter(url => url === '/blood-map-files.wasm').length, noisy ? 1 : 0)
    await page.evaluate(async gpu => {
      const { BloodMap } = await import('./blood-map.mjs')
      window.map = new BloodMap(document.querySelector('#map'), { style: 'pictures.json', gpu })
      await new Promise(done => map.addEventListener('picture', e => e.detail.waiting || setTimeout(done, 400)))
    }, gpu)
    for (const [x, y, colour] of [[300, 75, [0, 255, 0]], [100, 75, [255, 0, 0]], [300, 225, [255, 255, 0]], [100, 223, [0, 0, 255]], [20, 280, [0, 255, 0]], [370, 44, [255, 255, 255]]]) close(await colourOf(page, x, y), colour, 40)
    assert.equal(asked.filter(url => url === '/blood-map-files.wasm').length, noisy ? 2 : 0)
    assert.equal(new Set(asked.filter(url => url.endsWith('.png'))).size, asked.filter(url => url.endsWith('.png')).length)
  }
}

/** Videos of a kind that the browser plays, canvases that are in the page and others that are not. */
async function reels(page, gpu) {
  await page.goto(home)
  const seen = await page.evaluate(async gpu => {
    const { BloodMap } = await import('./blood-map.mjs')
    const wait = ms => new Promise(done => setTimeout(done, ms))
    const sheet = colour => {
      const it = Object.assign(document.createElement('canvas'), { width: 64, height: 64 })
      it.paint = colour => Object.assign(it.getContext('2d'), { fillStyle: colour }).fillRect(0, 0, 64, 64)
      it.paint(colour)
      return it
    }
    // A video that is red and then green, in what this browser records. WebKit on Linux does not.
    const kind = globalThis.MediaRecorder && ['video/mp4;codecs=avc1.42001E', 'video/webm;codecs=vp9', 'video/webm'].find(kind => MediaRecorder.isTypeSupported(kind))
    const parts = []
    if (kind) {
      const scene = sheet('#ff0000')
      const film = new MediaRecorder(scene.captureStream(20), { mimeType: kind })
      film.ondataavailable = e => parts.push(e.data)
      film.start()
      for (let i = 0; i < 20; i++, await wait(50)) scene.paint(i < 10 ? '#ff0000' : '#00ff00')
      await new Promise(done => ((film.onstop = done), film.stop()))
    }
    const clip = URL.createObjectURL(new Blob(parts, { type: kind ?? '' }))
    window.inPage = sheet('#0000ff')
    inPage.id = 'ink'
    inPage.style.display = 'none'
    document.body.append(inPage)
    const at = (west, south) => ({ coordinates: [[west, south + 60], [west + 90, south + 60], [west + 90, south], [west, south]] })
    const layer = id => ({ id, type: 'raster', source: id, paint: { 'raster-fade-duration': 0 } })
    window.map = new BloodMap(document.querySelector('#map'), { gpu, style: {
      version: 8, center: [0, 0], zoom: 1,
      sources: { clip: { type: 'video', urls: ['nowhere.mp4', clip], ...at(-90, 0) }, ink: { type: 'canvas', canvas: 'ink', ...at(0, 0) }, other: { type: 'canvas', animate: false, ...at(0, -60) }, none: { type: 'video', urls: ['nowhere.mp4'], ...at(-90, -60) } },
      layers: [{ id: 'sea', type: 'background', paint: { 'background-color': '#ffffff' } }, ...['clip', 'ink', 'other', 'none'].map(layer)],
    } })
    map.addEventListener('picture', e => (window.notes = e.detail.notes))
    await map.ready
    while (!(kind ? map.video('clip')?.currentTime : map.video('clip'))) await wait(20)
    const it = map.video('clip')
    const { muted, loop } = it
    await map.change({ do: 'pause', source: 'clip' })
    window.go = async to => {
      if (!kind) return wait(400)
      it.currentTime = to
      await new Promise(done => it.addEventListener('seeked', done, { once: true }))
      await wait(400)
    }
    await go(0.2)
    window.other = sheet('#ffff00')
    await map.show('other', other)
    await wait(400)
    return { kind, muted, loop, paused: it.paused, none: map.video('ink') ?? 'none' }
  }, gpu)
  assert.deepEqual([seen.muted, seen.loop, seen.paused, seen.none], [true, true, true, 'none'])
  const [red, green] = seen.kind ? [[255, 0, 0], [0, 255, 0]] : [[255, 255, 255], [255, 255, 255]]
  const four = async colours => { for (const [i, colour] of colours.entries()) close(await colourOf(page, i % 2 ? 300 : 100, i < 2 ? 90 : 210), colour, 60) }
  await four([red, [0, 0, 255], [255, 255, 255], [255, 255, 0]])
  // Another moment of the video, and another picture on the canvas that is in the page. The other one has to be shown.
  await page.evaluate(async () => {
    inPage.paint('#000000')
    other.paint('#ff00ff')
    await go(0.8)
  })
  await four([green, [0, 0, 0], [255, 255, 255], [255, 255, 0]])
  await page.evaluate(async () => {
    map.show('other', other)
    await map.change({ do: 'remove_source', source: 'ink' })
    await map.change({ do: 'play', source: 'clip' })
    await new Promise(done => setTimeout(done, 400))
  })
  close(await colourOf(page, 300, 90), [255, 255, 255], 40)
  close(await colourOf(page, 300, 210), [255, 0, 255], 60)
  if (seen.kind) assert.equal(await page.evaluate(() => map.video('clip').paused), false)
  assert.ok((await page.evaluate(() => notes)).some(note => note.includes('`none`')), 'nobody hears of the video that is missing')
  await page.evaluate(() => map.remove())
  return seen.kind ?? 'canvases, and records no video to try'
}

/** Letters out of font files of the style, which come once, and again if they did not. */
async function fonts(page) {
  await page.unrouteAll()
  await page.goto(home)
  asked = []
  lost = '/hindi.woff2'
  await page.evaluate(async () => {
    const { BloodMap } = await import('./blood-map.mjs')
    const text = (name, at) => ({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: at } })
    const features = [text('A', [-40, 30]), text('B', [-40, -30]), text('हिन्दी', [40, 30]), text('हि', [40, -30])]
    const map = new BloodMap(document.querySelector('#map'), { style: {
      version: 8, center: [0, 0], zoom: 1,
      'font-faces': { Any: [{ url: 'hindi.woff2', 'unicode-range': ['U+900-97F'] }, { url: 'squares.woff2', 'unicode-range': ['U+0-FF'] }, { url: 'nowhere.woff2', 'unicode-range': ['U+0-FF'] }] },
      sources: { here: { type: 'geojson', data: { type: 'FeatureCollection', features } } },
      layers: [
        { id: 'sea', type: 'background', paint: { 'background-color': '#ffffff' } },
        { id: 'here', type: 'symbol', source: 'here', layout: { 'text-field': ['get', 'name'], 'text-font': ['Any'], 'text-size': 60 }, paint: { 'text-color': '#ff0000' } },
      ],
    } })
    await new Promise(done => map.addEventListener('picture', e => e.detail.waiting || setTimeout(done, 400)))
  })
  const all = await page.evaluate(async shot => {
    const ink = Object.assign(document.createElement('canvas'), { width: 400, height: 300 }).getContext('2d')
    ink.drawImage(await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob()), 0, 0, 400, 300)
    // How many pixels of every quarter are red.
    return [[0, 0], [0, 150], [200, 0], [200, 150]].map(([x, y]) => ink.getImageData(x, y, 200, 150).data.reduce((n, v, i) => n + (i % 4 === 1 && v < 128), 0))
  }, (await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 300 } })).toString('base64'))
  // Two squares of 30 pixels, and two words of which the longer one has more to it.
  assert.ok(all.slice(0, 2).every(n => Math.abs(n - 900) < 60) && all[3] > 300 && all[2] > all[3] * 1.3, `${all}`)
  assert.deepEqual(asked.filter(url => url.endsWith('.woff2')).sort(), ['/hindi.woff2', '/hindi.woff2', '/nowhere.woff2', '/squares.woff2'])
}

/** Two fingers, as Chrome lets one send them. */
async function fingers(browser) {
  const page = await (await browser.newContext({ viewport: { width: 400, height: 300 }, hasTouch: true })).newPage()
  await page.goto(home)
  await page.evaluate(async () => {
    const { BloodMap } = await import('./blood-map.mjs')
    window.map = new BloodMap(document.querySelector('#map'), { style: 'style.json' })
    await map.ready
  })
  const session = await page.context().newCDPSession(page)
  const put = (type, points) => session.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) })
  const move = async (from, to) => {
    await page.evaluate(() => map.jumpTo({ center: [0, 0], zoom: 3, bearing: 0, pitch: 0 }))
    await put('touchStart', from)
    for (let k = 1; k <= 10; k++) await put('touchMove', from.map((p, i) => p.map((v, j) => v + ((to[i][j] - v) * k) / 10)))
    await put('touchEnd', [])
    return page.evaluate(() => map.view)
  }
  const up = await move([[150, 200], [250, 205]], [[150, 100], [250, 105]])
  assert.deepEqual([up.pitch, up.zoom, up.bearing], [40, 3, 0])
  const apart = await move([[150, 150], [250, 150]], [[100, 150], [300, 150]])
  assert.ok(apart.pitch === 0 && apart.zoom > 3.7 && apart.zoom <= 4)
  const turned = await move([[150, 150], [250, 150]], [[200, 100], [200, 200]])
  assert.ok(turned.pitch === 0 && Math.abs(turned.bearing - 270) < 20, `bearing ${turned.bearing}`)
}

/** All of it in one browser. */
async function all(name) {
  const browser = name === 'chrome' ? await browsers.chromium.launch({ channel: 'chrome' }) : await browsers[name].launch()
  for (const gpu of [true, false]) {
    const page = await browser.newPage({ viewport: { width: 400, height: 300 } })
    const wrong = []
    page.on('pageerror', e => wrong.push(e.message))
    console.log(name, browser.version(), '-', await tries(page, gpu))
    assert.deepEqual(wrong, [])
    await page.close()
  }
  await keys(await browser.newPage({ viewport: { width: 400, height: 300 } }))
  await travels(await browser.newPage({ viewport: { width: 400, height: 300 } }))
  await groups(await browser.newPage({ viewport: { width: 400, height: 300 } }))
  await follows(await browser.newPage({ viewport: { width: 400, height: 300 } }))
  await grows(await browser.newPage({ viewport: { width: 400, height: 500 } }))
  await hurries(await browser.newPage({ viewport: { width: 400, height: 300 } }))
  await files(await browser.newPage({ viewport: { width: 400, height: 300 } }))
  await waits(await browser.newPage({ viewport: { width: 400, height: 300 } }))
  await recovers(await browser.newPage({ viewport: { width: 400, height: 300 } }))
  await early(await browser.newPage({ viewport: { width: 400, height: 300 } }))
  await packed(await browser.newPage({ viewport: { width: 400, height: 300 } }))
  await judges(await browser.newPage({ viewport: { width: 400, height: 300 } }))
  await letters(await browser.newPage({ viewport: { width: 400, height: 300 } }))
  await fonts(await browser.newPage({ viewport: { width: 400, height: 300 } }))
  for (const gpu of [true, false]) console.log(name, 'plays', await reels(await browser.newPage({ viewport: { width: 400, height: 300 } }), gpu))
  for (const gpu of [true, false]) await pictures(await browser.newPage({ viewport: { width: 400, height: 300 } }), gpu)
  if (name === 'chrome') await fingers(browser)
  await browser.close()
}

for (const name of process.argv.slice(2)) {
  try {
    await all(name)
  } catch (e) {
    // WebKit on Linux ends by itself once in some fifty runs, in a thread of its own. Everything else is a failure, and so is
    // this if it happens again.
    if (!/has been closed|Target closed/.test(e.message)) throw e
    console.log('::warning::The browser after the last one above ended by itself, and is tried once more')
    await all(name)
  }
}
server.close()
