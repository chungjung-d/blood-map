<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
    <img src="docs/brand/logo-light.svg" alt="blood-map" height="72">
  </picture>
</h1>

A map renderer written from scratch in [Blood](https://github.com/anomalyco/blood). It reads
[MapLibre styles](https://maplibre.org/maplibre-style-spec/) and draws them on the CPU, to a PNG or live in a
native window. It does not use, wrap or port MapLibre: tiles, expressions, labels, terrain, globe and rasterizer
are all here.

**[Try it in your browser](https://chungjung-d.github.io/blood-map/)** · [한국어 README](README.ko.md)

![Seoul, tilted, with buildings, haze and labels](docs/seoul.jpg)

| | |
|---|---|
| ![Bukhansan in 3D](docs/terrain.jpg) | ![The globe with its air](docs/globe.jpg) |
| ![Cairo, with Arabic labels](docs/cairo.jpg) | ![A hundred thousand markers over Seoul](docs/markers.jpg) |
| ![Roof shapes, shadows and ambient occlusion](docs/roofs.jpg) | |

> [!WARNING]
> This is young, and so is the language: Blood is pre-alpha and changes without backward compatibility. The
> compiler version is pinned in `workspace.blood` (0.0.30).

It runs on macOS, Linux and Windows, in web pages, and in apps for iPhones and Android, with the same pictures down
to the pixel where they have been compared (macOS, Linux, Windows and WebAssembly).

## Try it

Install Blood (the [Blood README](https://github.com/anomalyco/blood#get-started) says what it needs):

```sh
curl -fsSL https://blood-lang.org/install.sh | sh
export PATH="$HOME/.blood/bin:$PATH"
```

Then, in this directory:

```sh
# A window. Drag to pan, scroll to zoom, right-drag to turn and tilt, click for what is there.
# Keys: + and - zoom, N north, T tilt, G globe, arrows pan.
blood run --release bloodmap.app.main

# The same over other places, as a globe, or with a million markers.
blood run --release bloodmap.app.main -- --center 2.35,48.86 -z 14 --pitch 60
blood run --release bloodmap.app.main -- --globe -z 2
blood run --release bloodmap.app.main -- --markers 1000000 -z 11

# A picture.
blood run --release bloodmap.render.main -- --center 126.978,37.5665 -z 15 --pitch 60 -o seoul.png
```

Without `--style` the programs show [OpenFreeMap](https://openfreemap.org)'s Liberty style. `--style` takes any
address or file of a MapLibre style, also one on a tile server of your own (`--style http://localhost:3000/…`).
Downloads are kept in `~/.cache/bloodmap`, or where `BLOODMAP_CACHE` says.

## Use it in a program

```sh
blood pkg add github:chungjung-d/blood-map@v0.1.1 --name bloodmap --caps Fs,Scheduler
blood pkg add image
```

```rust
let engine = bloodmap.host.Engine.open("style.json")?
let camera = bloodmap.scene.Camera { lng: 126.978, lat: 37.5665, zoom: 14.0, pitch: 45.0, width: 800, height: 600, scale: 2.0 }
std.sys.Fs.write("map.png", bloodmap.host.png(engine.render(camera))?)?
```

The engine asks for what it needs as services, so the program decides where bytes come from and who draws:

```rust
provide { std.sys.Host, std.tasks.PoolTasks } {
    provide { bloodmap.soft.Cpu, bloodmap.host.Files.Local } { … }
}
```

`Files.Local` reads files only. `bloodmap.web` has a layer that loads over HTTP and keeps copies on disk.

A map can change while it runs. The calls match those of MapLibre's `Map`, with values as JSON:

```rust
engine.add_source("stops", json)?
engine.add_layer(json, "labels")?                          // below the layer "labels"
engine.set_property("road", "line-color", json)?           // glides, by the clock given to `tick`
engine.set_filter("road", json)?
engine.set_feature_state("stops", "", "5", json)
engine.set_light(json); engine.set_sky(json); engine.set_terrain(json)?; engine.set_globe(true)
for hit in engine.world.features_at(camera, 400.0, 300.0, 4.0, []) { … }   // topmost first
```

[`programs/demo`](programs/demo/src/main.blood) builds a map this way without any network. To keep a window
responsive, `Engine.wants` says what a view still lacks and `Engine.accept` takes it in when it has arrived;
[`programs/app`](programs/app/src/worker.blood) draws and loads on two threads with them.

## In web pages and in apps

[`programs/embed`](programs/embed) is the same map as a library for other languages, with a view for each place it
goes to. All of them draw on a thread of their own and move, turn and tilt the last picture until the next is there.

```sh
# A web page. WebAssembly needs wasm-ld, from LLVM.
blood build --release bloodmap.embed --target wasm32-unknown-unknown --emit cdylib -o programs/embed/web/blood-map.wasm
python3 -m http.server -d programs/embed/web      # then open http://localhost:8000

programs/embed/ios/build.sh                       # the app for the iPhone simulator; needs Xcode
programs/embed/android/build.sh                   # the app as an APK; needs the Android SDK and NDK
```

```js
import { BloodMap } from './blood-map.mjs'
const map = new BloodMap(element, { style: 'https://tiles.openfreemap.org/styles/liberty', center: [126.978, 37.5665], zoom: 14 })
```

```swift
let map = BloodMapView(style: URL(string: "https://tiles.openfreemap.org/styles/liberty")!)
map.start = .init(center: (126.978, 37.5665), zoom: 14)
```

```java
BloodMapView map = new BloodMapView(context, "https://tiles.openfreemap.org/styles/liberty");
map.startAt(126.978, 37.5665, 14, 0, 0);
```

## What it covers

The target is version 27.7 of the MapLibre style specification, as implemented by MapLibre GL JS 6.23.1.

- **Every layer type**: background, fill, line, symbol, circle, heatmap, fill-extrusion, raster, hillshade and
  color-relief, with their paint and layout properties, data-driven styling, transitions, feature state and
  global state.
- **All expressions**, legacy filters and functions, and colour interpolation in RGB, HCL, Lab, Oklab and Oklch.
- **Sources**: vector tiles (MVT and MapLibre Tiles), raster and raster-dem tiles, GeoJSON with clustering, and
  images. Overzooming, TMS and quadkey addresses, sparse tilesets, `promoteId`.
- **Labels**: collisions, variable anchors, text along lines, vertical text, mixed formatting, icons that stretch
  around text, Arabic joining and bidirectional text, glyphs from PBF ranges or from font files.
- **3D**: terrain, globe, sky, haze and atmosphere; buildings with roof shapes, rounded corners, shadows and
  ambient occlusion; lines and symbols in the air.

Not covered:

- Video and canvas sources and custom layers.
- Shaping for scripts whose letters move or merge, other than Arabic: Devanagari, Khmer, Myanmar and others come
  out letter by letter. Characters that neither the glyph server nor the style's fonts have are left out.
- Refusing bad styles. What is wrong with one, down to the types in its expressions, is told in `Engine.notes`;
  it is still drawn as well as can be.
- Drawing on a GPU. The renderer takes a flat list of drawing commands, so another one could take its place.

### Compared with the reference

`programs/conform` draws the render tests of MapLibre GL JS and compares the pictures with the expected ones. A
pixel counts as wrong when its colour is neither at that place nor right next to it, by the measure and with the
threshold that MapLibre uses itself.

| Pixels off | Tests |
|---|---|
| none | 876 (49.9%) |
| at most 0.2% | 1239 (70.6%) |
| at most 1% | 1544 (88.0%) |
| at most 5% | 1693 (96.5%) |

That is of 1755 tests; 118 more are skipped because they need video, a canvas, a custom layer, the network,
debugging marks or a call that is missing here. To repeat it:

```sh
git clone --depth 1 --branch v6.23.1 https://github.com/maplibre/maplibre-gl-js
blood run --release bloodmap.conform.main -- --tests maplibre-gl-js/test/integration
```

Of the 645 expression tests of the specification 600 agree. Most of the others end
in an error there and in the value as it was found here, or measure a distance of zero as a millimetre there.

## Speed

On a server without a GPU, with four CPUs of an AMD EPYC 9V74, one picture of 2400x1600 pixels takes this many
milliseconds. All three draw the same style, data and view:

| Map | blood-map | MapLibre Native | MapLibre GL JS |
| --- | --: | --: | --: |
| Seoul, the whole centre | 20.7 | 65.0 | 179 |
| Seoul, streets | 42.0 | 106 | 230 |
| Seoul, tilted, with its buildings | 78.7 | 203 | 321 |
| 10,000 circles | 10.4 | 58.2 | 132 |
| 10,000 buildings | 42.8 | 90.4 | 165 |
| 100,000 buildings | 90.3 | 172 | 267 |

With a GPU, GL JS is quicker on most of these maps. [docs/benchmarks.md](docs/benchmarks.md) has those numbers too, how
all of them were measured, and what they leave out.

More features, on an Apple M5 Pro (15 cores), again in milliseconds for 2400x1600 pixels:

| Made-up map | 100,000 | 1,000,000 |
|---|---|---|
| circles | 5.0 | 23.7 |
| circles with data-driven colour, size and transparency | 8.6 | 86.0 |
| icons that make room for each other | 9.8 | 33.9 |
| icons, all shown | 6.6 | 50.1 |
| clusters | 0.3 | 0.3 |
| buildings, tilted by 60 degrees | 10.4 | 12.8 |

`blood run --release bloodmap.bench.main` prints all of them. Real maps are lighter: Seoul with all its buildings
and labels at a tilt of 75 degrees takes about 23 ms at 3024x1800 pixels. While the map moves the window
lowers its resolution when a frame would take longer than 13 ms, and draws the full picture once it stops.

## How it is put together

```
style ─┐
       ├─► scene ──► gfx.List ──► gfx.Renderer ──► gfx.Frame
tile ──┘                          (soft.Cpu)
```

| Namespace | |
|---|---|
| `bloodmap.style` | reads styles; compiles and evaluates expressions |
| `bloodmap.tile` | MVT, MapLibre Tiles, GeoJSON, clustering, elevation |
| `bloodmap.font`, `bloodmap.script` | glyphs from font files; Arabic joining and text direction |
| `bloodmap.scene` | what is seen: cameras, tile choice, label placement, terrain, globe. Turns a view into a list |
| `bloodmap.gfx` | the list of drawing commands, and the service that draws one |
| `bloodmap.soft` | the renderer that comes with it: bands of rows on all cores, exact area coverage |
| `bloodmap.host` | the engine around it: loading, caching, changing a map while it runs |
| `bloodmap.web` | bytes over HTTP |

Deciding what to draw and drawing it are separate on purpose. `scene` knows nothing about pixels, `soft` nothing
about maps, and nothing below `host` knows where bytes come from.

## Data

The programs load tiles, fonts and icons from OpenFreeMap by default: © [OpenMapTiles](https://openmaptiles.org),
data from [OpenStreetMap](https://www.openstreetmap.org/copyright). Show the attribution of whatever style you
use; sources carry it in `attribution`. The mountains in the picture above come from the
[Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) on AWS.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)

This project is not affiliated with MapLibre.
