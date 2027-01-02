<div align="center">

<a href="https://chungjung-d.github.io/blood-map/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
    <img src="docs/brand/logo-light.svg" alt="blood-map" height="84">
  </picture>
</a>

### Maps, with or without a GPU

A map renderer for [MapLibre styles](https://maplibre.org/maplibre-style-spec/), written from scratch in [Blood](https://github.com/anomalyco/blood)

[![Release](https://img.shields.io/github/v/release/chungjung-d/blood-map?style=flat-square&color=c4162c&labelColor=2a2022)](https://github.com/chungjung-d/blood-map/releases)
[![Check](https://img.shields.io/github/actions/workflow/status/chungjung-d/blood-map/check.yml?branch=main&style=flat-square&label=check&labelColor=2a2022)](https://github.com/chungjung-d/blood-map/actions/workflows/check.yml)
[![License](https://img.shields.io/badge/license-MIT-5592cf?style=flat-square&labelColor=2a2022)](LICENSE)

**[Open the map](https://chungjung-d.github.io/blood-map/map/)** ·
[Examples](https://chungjung-d.github.io/blood-map/examples/) ·
[Website](https://chungjung-d.github.io/blood-map/) ·
[Install](#install) ·
[Speed](#speed) ·
[What it covers](#what-it-covers) ·
[한국어](README.ko.md)

</div>

<a href="https://chungjung-d.github.io/blood-map/intro.mp4"><img src="docs/intro.webp" alt="Seoul turns, first with the GPU and then without, then New York, the Matterhorn and 100,000 buildings" width="100%"></a>

Recorded as it ran, in Chrome on an Apple M5 Pro. **[Watch all of it, with sound](https://chungjung-d.github.io/blood-map/intro.mp4)** (44 seconds).

- **Any MapLibre style.** Every layer type and all expressions, terrain, globe, sky, and text in every script.
- **On the GPU or the CPU.** Web pages, the apps and the window draw with the graphics card where there is one.
  Everywhere else several threads share the work. [Switch your GPU off](https://chungjung-d.github.io/blood-map/) and see.
- **In many places.** Web pages, a window or a picture on macOS, Linux and Windows, and apps for iPhones and Android.
- **All of it is here.** It does not use, wrap or port MapLibre: tiles, expressions, labels, terrain, globe and
  rasterizer are its own.

Built on it: [blood-mapshot](https://github.com/chungjung-d/blood-mapshot), a server that answers an address with a picture of a map, on the CPU alone.

> [!WARNING]
> This is young, and so is the language: Blood is pre-alpha and changes without backward compatibility. The
> compiler version is pinned in `workspace.blood` (0.0.30).

<a href="https://chungjung-d.github.io/blood-map/map/"><img src="docs/styles.jpg" alt="Manhattan in six styles, one next to the other" width="100%"></a>

<table>
  <tr>
    <td width="50%"><img src="docs/seoul.jpg" alt="Seoul, tilted, with its buildings"></td>
    <td width="50%"><img src="docs/terrain.jpg" alt="The Matterhorn, with Turin on the horizon"></td>
  </tr>
  <tr>
    <td align="center">Buildings and labels</td>
    <td align="center">Terrain, sky and haze</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/globe.jpg" alt="The globe with its air"></td>
    <td width="50%"><img src="docs/cairo.jpg" alt="Cairo, with Arabic labels"></td>
  </tr>
  <tr>
    <td align="center">A globe with its air</td>
    <td align="center">Every script</td>
  </tr>
</table>

## Install

### In a web page

```sh
npm install https://github.com/chungjung-d/blood-map/releases/download/v0.7.0/blood-map-web.tgz
```

```js
import { BloodMap } from 'blood-map'

const map = new BloodMap(document.querySelector('#map'), {
  style: 'https://tiles.openfreemap.org/styles/liberty',
  center: [126.978, 37.5665],
  zoom: 14,
})
```

To try it without installing anything, import it from `'https://chungjung.is-an.ai/blood-map/blood-map.mjs'`, which is
always the newest.

[Thirteen examples](https://chungjung-d.github.io/blood-map/examples/) are whole pages to try and to copy:

<table>
  <tr>
    <td width="25%"><a href="https://chungjung-d.github.io/blood-map/examples/#train"><img src="site/examples/train.webp" alt="A railway up to the Gornergrat, with the Matterhorn behind"></a></td>
    <td width="25%"><a href="https://chungjung-d.github.io/blood-map/examples/#sun"><img src="site/examples/sun.webp" alt="The shadows of Midtown in Central Park"></a></td>
    <td width="25%"><a href="https://chungjung-d.github.io/blood-map/examples/#bikes"><img src="site/examples/bikes.webp" alt="How many bikes wait at the stations of Paris"></a></td>
    <td width="25%"><a href="https://chungjung-d.github.io/blood-map/examples/#quakes"><img src="site/examples/quakes.webp" alt="The earthquakes of the last seven days on a globe"></a></td>
  </tr>
</table>

It comes with types, and Vite and webpack find all of its parts. [Its own README](programs/embed/web#readme) has the
rest: changing the map, events, and what a Content Security Policy has to allow.

### On the command line

With [mise](https://mise.jdx.dev), on macOS (Apple silicon), Linux (x64, arm64) and Windows (x64):

```sh
mise use -g github:chungjung-d/blood-map@0.7.0
```

```sh
# A picture.
blood-map --center 126.978,37.5665 -z 15 --pitch 60 -o seoul.png

# A window. Drag to pan, scroll to zoom, right-drag to turn and tilt, click for what is there.
# Keys: + and - zoom, N north, T tilt, G globe, arrows pan.
blood-map-window --center 2.35,48.86 -z 14 --pitch 60
blood-map-window --globe -z 2
blood-map-window --markers 1000000 -z 11
blood-map-window --cpu                       # without the graphics card
```

The same archives are with every [release](https://github.com/chungjung-d/blood-map/releases). On Linux they take Ubuntu 22.04
or something as new (glibc 2.34 for the pictures, 2.35 for the window), and on x64 a processor with AVX2. The window needs
Wayland or X11 there, and a Vulkan driver; the pictures need neither.

Without `--style` they show [OpenFreeMap](https://openfreemap.org)'s Liberty style. `--style` takes any address or file
of a MapLibre style, also one on a tile server of your own (`--style http://localhost:3000/…`). With `--strict` a style with
any mistake is not drawn, but every mistake listed. Downloads are kept in
`~/.cache/bloodmap`, or where `BLOODMAP_CACHE` says.

### In a Blood program

```sh
blood pkg add github:chungjung-d/blood-map@v0.7.0 --name bloodmap --caps Fs,Scheduler
blood pkg add image
```

```rust
let engine = bloodmap.host.Engine.open("style.json")?
let camera = bloodmap.scene.Camera { lng: 126.978, lat: 37.5665, zoom: 14.0, pitch: 45.0, width: 800, height: 600, scale: 2.0 }
std.sys.Fs.write("map.png", bloodmap.host.png(engine.render(camera))?)?
```

### In Python

For pictures on a server or in a notebook, without a graphics card. Every release has wheels for macOS (Apple silicon), Linux
(x64 and arm64, glibc 2.28 or newer) and Windows (x64). This is the one for Linux on x64; the others end in
`manylinux_2_28_aarch64`, `macosx_15_0_arm64` and `win_amd64`:

```sh
pip install https://github.com/chungjung-d/blood-map/releases/download/v0.7.0/blood_map_renderer-0.7.0-py3-none-manylinux_2_28_x86_64.whl
```

```python
import blood_map

map = blood_map.Map("https://tiles.openfreemap.org/styles/liberty", center=(126.978, 37.5665), zoom=14, pitch=45)
map.render().save("seoul.png")
```

[docs/python.md](docs/python.md) has the rest: data of your own, what is at a point, keys, caches and servers.

### In Go

The same for Go, with pictures as `image.Image`, `context` and an `http.Client` of your own. The module calls the library below,
which has to be downloaded beside it:

```go
m, err := bloodmap.Open(ctx, "https://tiles.openfreemap.org/styles/liberty", bloodmap.Options{Width: 800, Height: 600})
```

[docs/go.md](docs/go.md) has how.

### From other languages

The same releases have the library itself, `libbloodmap`, for any language that can call C. [docs/library.md](docs/library.md)
has how.

### From source

```sh
mise install                                # the compiler and Node, as pinned in mise.toml
blood run --release bloodmap.app.main       # the window
blood run --release bloodmap.render.main    # a picture
```

Without mise, the [Blood README](https://github.com/anomalyco/blood#get-started) says how to install the compiler. For the
window on Linux it takes [some libraries](https://github.com/anomalyco/blood/tree/main/pkg/ui#readme) as well;
[this](.github/actions/window/action.yml) installs them on Ubuntu.

## Speed

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/speed-dark.svg">
  <img src="docs/speed-light.svg" alt="Milliseconds a picture for three maps of Seoul. The whole centre: blood-map 17.4, MapLibre Native 65.2, MapLibre GL JS 182. Streets: 28.2, 106, 231. Tilted, with its buildings: 56.3, 204, 327." width="860">
</picture>

*A server without a GPU, four CPUs of an AMD EPYC 9V74, 2400x1600 pixels, the same style, data and view for all.*

Not every place that shows a map has a GPU: servers, containers and virtual machines often do without, and a browser may
have it switched off. MapLibre's renderers are written for one, so there the processor has to play the GPU. blood-map was
written to draw on the processor, and most of the work on its speed went there.

- **On one CPU** it draws these maps 3.1 to 3.3 times as fast as MapLibre Native.
- **The first picture** is there 34 to 96 ms after it starts to read the style, with four CPUs. MapLibre Native takes 243
  to 429 ms.
- **Nothing to set up**: no graphics driver, no virtual display.

That keeps a live map moving, in a window or on a page, and it can be used to make pictures of maps on a server just as
well. With a GPU, GL JS is the quicker one on a page, and 3.2 times as quick with 100,000 buildings. Where both choose all names
anew for every picture, the two are even on these maps.
[docs/benchmarks.md](docs/benchmarks.md) has those numbers too, how all of them were measured, and what they leave out.

<details>
<summary><b>More maps, and more features</b></summary>

<br>

The same server, in milliseconds a picture:

| Map | blood-map | MapLibre Native | MapLibre GL JS |
| --- | --: | --: | --: |
| Seoul, the whole centre | 17.4 | 65.2 | 182 |
| Seoul, streets | 28.2 | 106 | 231 |
| Seoul, tilted, with its buildings | 56.3 | 204 | 327 |
| 10,000 circles | 9.6 | 58.6 | 133 |
| 10,000 buildings | 29.1 | 90.7 | 166 |
| 100,000 buildings | 66.9 | 172 | 271 |

More features, on the CPU of an Apple M5 Pro (15 cores), again in milliseconds for 2400x1600 pixels:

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

</details>

## What it covers

The target is version 27.7 of the MapLibre style specification, as implemented by MapLibre GL JS 6.23.1.

- **Every layer type**: background, fill, line, symbol, circle, heatmap, fill-extrusion, raster, hillshade and
  color-relief, with their paint and layout properties, data-driven styling, transitions, feature state and
  global state. Custom layers, which the application draws itself.
- **All expressions**, legacy filters and functions, and colour interpolation in RGB, HCL, Lab, Oklab and Oklch.
- **Sources**: vector tiles (MVT and MapLibre Tiles), raster and raster-dem tiles, GeoJSON with clustering, images,
  video and canvases. Overzooming, TMS and quadkey addresses, sparse tilesets, `promoteId`.
- **Labels**: collisions, variable anchors, text along lines, vertical text, mixed formatting, icons that stretch
  around text.
- **Text in every script**: letters that join, move or merge by the rules of the font, as in Arabic, Devanagari,
  Khmer and Burmese, and text that runs to the left. Glyphs come from PBF ranges, from font files the style names
  (TrueType, OpenType, WOFF, WOFF 2), or from the fonts of the computer. In web pages and on phones,
  the fonts there draw syllables and the letters of China, Japan and Korea, of which a map would otherwise load 256 for
  every one it shows.
- **3D**: terrain, globe, sky, haze and atmosphere; buildings with roof shapes, rounded corners, shadows and
  ambient occlusion; lines and symbols in the air.
- **Mistakes**: a style with mistakes is drawn as well as can be, and `Engine.notes` tells what was left out. Where it
  should be refused instead, `--strict` lists all that is wrong with it by the specification, and where. Web pages, Blood,
  C, Python and Go have the same as an option.

Not covered:

- In the window and in pictures without one, video other than WebM with VP8, and its sound. In web pages and on phones the
  browser or the system plays it, and whatever it can play will do.
- A GPU for pictures without a window. In web pages, apps and the window it draws everything a style can ask for.

### Compared with the reference

`programs/conform` draws the render tests of MapLibre GL JS and compares the pictures with the expected ones. A
pixel counts as wrong when its colour is neither at that place nor right next to it, by the measure and with the
threshold that MapLibre uses itself. Of 1869 tests, this many are off by

| | nothing | at most 0.2% | at most 1% | at most 5% |
|---|--:|--:|--:|--:|
| on the CPU | 1179 (63.1%) | 1525 (81.6%) | 1760 (94.2%) | 1848 (98.9%) |
| on a graphics card, in Chrome | 1375 | 1685 | 1794 | 1852 |

Of the 645 expression tests of the specification 638 agree. The [website](https://chungjung-d.github.io/blood-map/#tests)
has every one of the render tests.

<details>
<summary><b>What is off, and how to repeat it</b></summary>

<br>

Four more tests are skipped: two need the network, and two have no picture to compare with. To
repeat it:

```sh
git clone --depth 1 --branch v6.23.1 https://github.com/maplibre/maplibre-gl-js
# Tiles of real places that six of the tests draw.
curl -fsSL https://registry.npmjs.org/@mapbox/mvt-fixtures/-/mvt-fixtures-4.0.0.tgz |
    tar -xz -C maplibre-gl-js/test/integration/assets --strip-components 1 package/real-world
blood run --release bloodmap.conform.main -- --tests maplibre-gl-js/test/integration
```

The graphics card draws without smoothing edges for this, the ends of lines and the borders of single pictures among
them, which the expected pictures do not either. In the seven expression tests that do not agree a distance that is zero comes
out as a millimetre or two in the reference.

Pictures that are nearly right mostly differ in how edges are smoothed. Some of the larger differences are on purpose:
dashes run on where MapLibre starts them over at the edge of a tile, and a translucent line does not get darker where it
crosses itself.

</details>

## Use it in a program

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
goes to. All of them draw on a thread of their own. Until the next picture is there they move, turn and tilt the last
one, or leave it as it is where that would bend buildings and the next is not far.
Web pages use the graphics card through WebGL 2, the apps through OpenGL ES 3; on Android that takes version 10. Where
there is none several threads draw the map together, which takes no special headers from a web server.

Buttons, popups and whatever else a page or an app is made of can stand on the map. `pin` has them go along with every
move, and hides them while their place is behind the globe or a hill.

```js
map.pin(element, [126.977, 37.5796])
```

```swift
let map = BloodMapView(style: URL(string: "https://tiles.openfreemap.org/styles/liberty")!)
map.start = .init(center: (126.978, 37.5665), zoom: 14)
map.pin(button, at: (126.977, 37.5796))
```

```java
BloodMapView map = new BloodMapView(context, "https://tiles.openfreemap.org/styles/liberty");
map.startAt(126.978, 37.5665, 14, 0, 0);
map.pin(button, 126.977, 37.5796);
```

All three go by the same names, as far as the languages let them:

| | |
|---|---|
| `jumpTo`, `easeTo`, `flyTo`, `view` or `camera` | where the map is, and where it goes: at once, gliding, or up and down again if it is far |
| `fitBounds`, or `fit` in Swift | goes to where all of an area is in view |
| `minZoom`, `maxZoom`, `maxPitch`, `maxBounds` | how far one can go; `zoomRange`, `maxPitch` and `maxArea` in Swift, `setZoomRange` and so on in Java |
| `change`, `setStyle`, `addImage` | changes the style as above, shows another one, and adds icons |
| `video`, `show` | what plays a video of the style, and what is to be seen on one of its canvases |
| `request`, or `prepare` in apps | has a last look at what is fetched, for instance to add a key |
| `featuresAt`, `featuresIn`, `cluster` | what is drawn at a point or in a part of the view, as GeoJSON, and what is in a group of points; `features(at:)` and `features(in:)` in Swift |
| `project`, `unproject` | from places to points of the view and back |

An app can bring its style along as a file: its address in the bundle on iPhones, `file:///android_asset/…` on Android.
[The small](programs/embed/ios/main.swift) [apps](programs/embed/android/java/org/bloodmap/example/MainActivity.java)
do most of it.

```sh
programs/embed/ios/build.sh                       # the app for the iPhone simulator; needs Xcode
programs/embed/android/build.sh                   # the app as an APK; needs the Android SDK and NDK
programs/embed/web/build.sh                       # the WebAssembly of the web page; needs wasm-ld, from LLVM
python3 -m http.server -d programs/embed/web      # then open http://localhost:8000
```

## How it is put together

```
style ─┐
       ├─► scene ──► gfx.List ──► gfx.Renderer ──► gfx.Frame
tile ──┘      │                   (soft.Cpu)
              └────► card.Orders ──► a graphics card
```

| Namespace | |
|---|---|
| `bloodmap.style` | reads styles; compiles and evaluates expressions |
| `bloodmap.tile` | MVT, MapLibre Tiles, GeoJSON, clustering, elevation |
| `bloodmap.font`, `bloodmap.script` | glyphs from font files, the rules by which letters join and move, and text direction |
| `bloodmap.scene` | what is seen: cameras, tile choice, label placement, terrain, globe. Turns a view into a list |
| `bloodmap.gfx` | the list of drawing commands, and the service that draws one |
| `bloodmap.soft` | the renderer that comes with it: bands of rows on all cores, exact area coverage |
| `bloodmap.card` | what a graphics card is told instead: which shapes to keep, and in a few hundred numbers how to draw them |
| `bloodmap.gl` | carries that out with OpenGL, or OpenGL ES on phones. `programs/embed/web/gl.mjs` does the same with WebGL |
| `bloodmap.host` | the engine around it: loading, caching, changing a map while it runs |
| `bloodmap.web` | bytes over HTTP |

Deciding what to draw and drawing it are separate on purpose. `scene` knows nothing about pixels, `soft` nothing
about maps, and nothing below `host` knows where bytes come from.

## Data

The programs load tiles, fonts and icons from OpenFreeMap by default: © [OpenMapTiles](https://openmaptiles.org),
data from [OpenStreetMap](https://www.openstreetmap.org/copyright). Show the attribution of whatever style you
use; sources carry it in `attribution`. The mountains in the picture above come from
[Mapterhorn](https://mapterhorn.com/attribution).

## Contributing

Reports, fixes and new things are welcome, and so are those made with AI, as long as a person has read them and answers for
them. [CONTRIBUTING.md](CONTRIBUTING.md) has the rules, and what gets the closest look: security.

## License

[MIT](LICENSE). [THIRD-PARTY.md](THIRD-PARTY.md) has what comes from others.

This project is not affiliated with MapLibre.
