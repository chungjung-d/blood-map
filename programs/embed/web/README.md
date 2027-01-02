# blood-map

An interactive map for web pages that reads [MapLibre styles](https://maplibre.org/maplibre-style-spec/). It draws with
the graphics card through WebGL 2, and with the processor, on several threads, where there is none. Either way it
happens off the main thread, so the map does not hold up the page.

**[Try it](https://chungjung-d.github.io/blood-map/map/)** · **[Examples](https://chungjung-d.github.io/blood-map/examples/)** · [Repository](https://github.com/chungjung-d/blood-map)

```js
import { BloodMap } from 'blood-map'

const map = new BloodMap(document.querySelector('#map'), {
  style: 'https://tiles.openfreemap.org/styles/liberty',
  center: [126.978, 37.5665],
  zoom: 14,
  pitch: 45,
})

await map.ready
map.easeTo({ zoom: 16 })
map.addEventListener('click', async ({ detail }) => console.log(await map.featuresAt(detail.x, detail.y)))
```

The element needs a height. There is no CSS to load and nothing else to install.

It is young: version numbers below 1.0 may change what is here. What of the style specification it covers is in the
[README of the repository](https://github.com/chungjung-d/blood-map#what-it-covers).

## Moving the map

```js
map.jumpTo({ center: [126.978, 37.5665], bearing: 30 }) // what is left out stays
map.easeTo({ pitch: 60 }, 800)
map.flyTo({ center: [-122.42, 37.77], zoom: 12 }) // up, across and down again
map.fitBounds([[126.76, 37.42], [127.19, 37.71]], { padding: 40 })
```

`minZoom`, `maxZoom`, `maxPitch` and `maxBounds` among the options, or given to `setLimits` later, say how far one can go,
and with `interactive: false` only the page moves the map. On screens whose owner has asked for less to move it goes
everywhere at once.

## Changing the map

`map.change` takes what is in the [types](blood-map.d.ts), with values as in the style specification:

```js
map.addEventListener('open', () => {
  map.change({ do: 'add_source', source: 'stops', value: { type: 'geojson', data: 'stops.json' } })
  map.change({ do: 'add_layer', value: { id: 'stops', type: 'circle', source: 'stops', paint: { 'circle-radius': 5 } } })
  map.change({ do: 'set_property', layer: 'water', key: 'fill-color', value: '#48c' })
})
```

Icons of your own are for `icon-image` and the patterns of the style:

```js
await map.addImage('stop', 'stop.png', { pixelRatio: 2 })
```

`map.setStyle` shows another style at the same place, by its address or as an object, which `style` takes as well.

A style with mistakes is shown as well as can be. While you work on one, `strict: true` has the map refuse it instead, and say
what is wrong by the style specification, and where:

```js
const map = new BloodMap(element, { style: 'style.json', strict: true })
map.ready.catch(e => console.table(e.mistakes)) // [{ at: 'layers[3].paint.line-width', what: 'number expected, string found' }]
```

That loads 210 KB more. `mistakes(style)` from `blood-map/rules.mjs` gives the same list without a map, also in Node.

`open` comes when the style is there, and again after `setStyle`. It also comes again if the map should ever break down:
it then starts over by itself, where it was, and changes made in `open` are made again.

## What is on the map

`featuresAt` finds what is drawn at a point, `featuresIn` all in a part of the view or in the whole of it. Both give GeoJSON
features, the topmost first, which also say the `layer` that draws them:

```js
map.addEventListener('click', async ({ detail: { x, y } }) => {
  const [stop] = await map.featuresAt(x, y, { layers: ['stops'] })
  if (stop) show(stop.properties.name, stop.geometry.coordinates)
})
const shown = await map.featuresIn(undefined, { layers: ['stops'] })
```

A GeoJSON source with `cluster` gathers points that are close to each other. `cluster` tells what is in such a group, and
how close one has to go for it to fall apart:

```js
const [group] = await map.featuresAt(x, y, { layers: ['groups'] })
const { zoom, points } = await map.cluster('stops', group.properties.cluster_id)
map.easeTo({ center: group.geometry.coordinates, zoom })
```

## Servers that want a key

`request` is called with every address before it is fetched, and may give back another one, or headers to go with it:

```js
new BloodMap(element, {
  style: 'https://maps.example.com/style.json',
  request: url => (url.startsWith('https://maps.example.com/') ? { headers: { authorization: `Bearer ${token}` } } : url),
})
```

## Markers and popups

`map.pin` has any element stand on the map. It goes along with every move, and is hidden while its place is behind the
globe or a hill.

```js
const stop = document.createElement('button')
stop.textContent = '🚏'
stop.onclick = () => alert('Line 7')
const pin = map.pin(stop, [126.978, 37.5665]) // the middle of its lower edge is there
pin.moveTo([126.98, 37.567])
pin.remove()
```

Thousands of things are better off in a source of their own with a `symbol` or `circle` layer, which the map draws
itself.

Something that is drawn above or next to the map by other means goes by `map.shown`, the view that is on the screen, after
every `move` and every `picture`. `map.view` may be a picture ahead of it.

## Videos and canvases

The browser plays the videos of a style, so that every kind it knows will do, and the first address in `urls` that it can
read counts. They begin by themselves, again and again and without a sound. A server that is not that of the page has to send
`Access-Control-Allow-Origin`.

```js
await map.change({ do: 'pause', source: 'storm' })
const video = map.video('storm') // the <video>, for everything else
video.currentTime = 12
video.muted = false // browsers want a click before that
```

A `canvas` source names a canvas in the page by its `id`. The map shows what is on it all the time, or with
`animate: false` once, and again after `map.show('chart')`. A canvas that is not in the page, or any other picture that one
can draw, is shown with `map.show('chart', canvas)`.

## In React

```jsx
function Map({ style }) {
  const box = useRef(null)
  useEffect(() => {
    const map = new BloodMap(box.current, { style })
    return () => map.remove()
  }, [style])
  return <div ref={box} style={{ height: 400 }} />
}
```

## Browsers

It is tried in current versions of Chrome, Firefox and WebKit, the engine of Safari. Where there is no WebGL 2 the
processor draws. Threads have to be able to load modules, which Firefox can since version 114, Safari since 15 and Chrome
since 80. Vector tiles that are packed by gzip without the server saying so are missing in Safari before 16.4, which cannot
unpack them.

The browser itself reads the pictures of a map. `blood-map-files.wasm` does where a browser adds noise to what pages read, as
some do against tracking, and it reads the font files of a style that has any. `blood-map-rules.wasm` is for `strict`. Other maps
load neither.

## With a bundler

Vite, webpack 5 and Next.js find the threads and the WebAssembly by themselves. Only the development server of Vite 7
and older has to be told to leave the package as it is:

```js
// vite.config.js
export default { optimizeDeps: { exclude: ['blood-map'] } }
```

## Content Security Policy

`script-src` needs `'wasm-unsafe-eval'`, and `connect-src` the servers of the style, its tiles, fonts and icons. If the
package itself comes from another server than the page, `worker-src` needs `blob:`.

## License

MIT. `THIRD-PARTY.md` has what comes from others. This project is not affiliated with MapLibre.
