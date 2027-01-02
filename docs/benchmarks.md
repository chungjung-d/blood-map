# Benchmarks

blood-map draws on the GPU or on the CPU. This compares it, first on a machine without a GPU, with the two renderers
whose style language it reads: [MapLibre GL JS](https://github.com/maplibre/maplibre-gl-js) 6.23.1 in headless Chrome, and
[MapLibre Native](https://github.com/maplibre/maplibre-native) 6.4.1, the engine behind map servers that make
pictures. Both are written for GPUs. Without one they still work, because a driver carries out the GPU's commands
on the CPU: SwiftShader, which Chrome brings along, and Mesa's llvmpipe.

## Results

Milliseconds for one picture of 2400x1600 pixels on **four CPUs and no GPU**: the middle of five rounds, with the lowest
and the highest. After the dot is how many times as long as blood-map it took.

| Map | blood-map | MapLibre Native | MapLibre GL JS |
| --- | --: | --: | --: |
| Seoul, the whole centre | 14.3 (13.5–14.9) | 52.4 (51.8–53.6) · 3.7x | 134 (122–139) · 9.4x |
| Seoul, streets | 22.6 (21.3–24.2) | 81.8 (81.2–84.0) · 3.6x | 163 (162–168) · 7.2x |
| Seoul, tilted, with its buildings | 45.7 (43.0–47.2) | 162 (155–165) · 3.5x | 234 (231–250) · 5.1x |
| 10,000 circles | 7.3 (7.1–7.5) | 47.0 (46.7–49.3) · 6.4x | 93.7 (88.7–94.7) · 12.8x |
| 10,000 buildings | 22.3 (20.7–22.5) | 67.6 (65.4–69.9) · 3.0x | 116 (111–119) · 5.2x |
| 100,000 buildings | 50.1 (48.8–52.2) | 127 (123–130) · 2.5x | 186 (183–195) · 3.7x |

blood-map was the quickest on every map: 2.5 to 6.4 times as quick as MapLibre Native, and 3.7 to 12.8 times as quick as
GL JS. On **one CPU** the order and the ratios stay about the same:

| Map | blood-map | MapLibre Native | MapLibre GL JS |
| --- | --: | --: | --: |
| Seoul, the whole centre | 36.3 (34.8–37.5) | 121 (115–124) · 3.3x | 343 (321–360) · 9.5x |
| Seoul, streets | 54.6 (52.8–54.6) | 174 (170–180) · 3.2x | 437 (414–455) · 8.0x |
| Seoul, tilted, with its buildings | 112 (108–113) | 380 (372–398) · 3.4x | 617 (594–671) · 5.5x |
| 10,000 circles | 16.1 (15.7–16.8) | 120 (116–124) · 7.5x | 223 (219–238) · 13.8x |
| 10,000 buildings | 49.5 (48.5–50.7) | 146 (144–152) · 2.9x | 284 (272–289) · 5.7x |
| 100,000 buildings | 118 (115–120) | 303 (294–313) · 2.6x | 486 (469–515) · 4.1x |

**The first picture**, from reading the style to the finished pixels, on four CPUs. Starting the program or the
browser is left out.

| Map | blood-map | MapLibre Native | MapLibre GL JS |
| --- | --: | --: | --: |
| Seoul, the whole centre | 41.3 (38.7–43.2) | 199 (187–281) | 1,448 (1,330–1,590) |
| Seoul, streets | 51.7 (49.5–54.5) | 247 (234–332) | 1,919 (1,868–1,991) |
| Seoul, tilted, with its buildings | 87.3 (79.9–102) | 337 (323–803) | 2,221 (2,175–2,358) |
| 10,000 circles | 32.3 (29.9–38.3) | 200 (195–260) | 803 (767–890) |
| 10,000 buildings | 73.4 (70.0–75.9) | 353 (350–395) | 1,193 (1,046–1,248) |
| 100,000 buildings | 607 (602–615) | 1,938 (1,907–1,976) | 2,959 (2,865–3,112) |

All 180 runs were even. The machine was a runner of GitHub Actions with four virtual CPUs of an AMD EPYC 9V45 and 16 GB
of memory, with Chrome 158, Blood 0.0.30 and blood-map at `3130622`, on 2 January 2027:
[the run](https://github.com/chungjung-d/blood-map/actions/runs/53233293334).

### With a GPU

Both on the GPU of an Apple M5 Pro, in Chrome 159. A GPU is at one picture while it is told the next, so these are the
times of pictures that follow each other:

| Map | blood-map | GL JS |
| --- | --: | --: |
| Seoul, the whole centre | 1.37 (1.36–1.37) | 1.17 (1.16–1.18) · 0.9x |
| Seoul, streets | 1.96 (1.95–2.06) | 1.64 (1.63–1.70) · 0.8x |
| Seoul, tilted, with its buildings | 4.52 (4.51–4.62) | 3.74 (3.68–3.85) · 0.8x |
| 10,000 circles | 0.43 (0.42–0.43) | 0.30 (0.28–0.32) · 0.7x |
| 10,000 buildings | 0.56 (0.56–0.57) | 0.34 (0.33–0.36) · 0.6x |
| 100,000 buildings | 1.52 (1.51–1.53) | 0.48 (0.46–0.48) · 0.3x |

**GL JS was quicker on all six**: 1.2 times on the maps of Seoul, 3.2 times with 100,000 buildings. A screen that shows
60 pictures a second leaves 16.7 ms for each.

Until the first picture was finished, from when the style began to be read, with all data on the same computer:

| Map | blood-map | GL JS |
| --- | --: | --: |
| Seoul, the whole centre | 124 | 216 |
| Seoul, streets | 151 | 323 |
| Seoul, tilted, with its buildings | 193 | 450 |
| 10,000 circles | 41 | 102 |
| 10,000 buildings | 71 | 171 |
| 100,000 buildings | 1,130 | 824 |

And the same computer without its GPU, with blood-map on its 15 CPUs and GL JS through SwiftShader:

| Map | blood-map | GL JS |
| --- | --: | --: |
| Seoul, the whole centre | 2.91 (2.81–3.20) | 32.5 (32.2–33.3) · 11.2x |
| Seoul, streets | 4.49 (4.42–4.82) | 43.9 (43.2–44.1) · 9.8x |
| Seoul, tilted, with its buildings | 8.72 (8.51–9.13) | 85.4 (84.7–87.1) · 9.8x |
| 10,000 circles | 1.29 (1.26–1.30) | 14.1 (14.1–14.8) · 10.9x |
| 10,000 buildings | 4.48 (4.35–5.19) | 27.3 (27.0–28.0) · 6.1x |
| 100,000 buildings | 9.71 (9.57–9.90) | 62.4 (60.1–63.1) · 6.4x |

All 120 runs were even. Somebody was working on this computer meanwhile. blood-map was at `3130622`, on 2 January 2027.

### The same picture?

Pixels whose colour is not found at or next to the same place in the picture of blood-map, in percent:

| Map | MapLibre Native | MapLibre GL JS |
| --- | --: | --: |
| Seoul, the whole centre | 0.20 | 0.44 |
| Seoul, streets | 2.22 | 2.04 |
| Seoul, tilted, with its buildings | 2.22 | 1.75 |
| 10,000 circles | 0.01 | 0.02 |
| 10,000 buildings | 0.06 | 0.22 |
| 100,000 buildings | 0.05 | 0.16 |

## The question

*With the data loaded and the camera set, how long until the picture is finished?*

That is what a server pays for each picture of a place it has open, and what a window pays for each frame.

## How it is measured

- **Same input.** All three read the same style files. The made-up maps have their data inside. The Seoul maps are
  [OpenFreeMap](https://openfreemap.org)'s Liberty style with its tiles, sprites and glyphs saved to disk once, so
  the network plays no part.
- **Same output.** 1200x800 at two pixels per CSS pixel, so 2400x1600.
- **Same cameras.** Thirty of them, each turned 3 degrees further than the last.
- **Same CPUs.** Everything a renderer starts is held to the same CPUs with `taskset`.
- **Warm.** Every renderer goes around once to load, compile and fill its caches. Only the second time counts.
- **Back to back.** Frames follow each other without a pause. In one, a browser comes in with work of its own, and a
  GPU slows down to save power. Trying it out, either changed the times of GL JS by up to twice.
- **On a GPU, in a row.** With a GPU most of what goes by until a single picture is done is waiting, not work. So there a
  whole turn of thirty is drawn, then waited for, and divided by thirty. Ten such turns make a run, after three that do
  not count, in which the browser makes the scripts of GL JS quick. Both draw in a page, on its own thread.
- **Finished means finished.** GL commands only queue up. For GL JS the clock stops after a pixel has been read
  back, which waits for all of them. MapLibre Native and blood-map hand over the whole picture as bytes.
- **Complete.** A run stops with an error if a tile, glyph or sprite was missing, since a frame that lacks something
  is quicker than it should be.
- **Repeated.** Five rounds, each with new processes and in another order, so that a slow spell of the machine does
  not hit one renderer only. A round gives its median frame. The tables show the middle round, with the lowest and
  the highest. A run in which a tenth of the frames took over one and a half times the median is named.
- **The same picture.** The pictures are compared pixel by pixel. A large difference would mean that the renderers
  did not do the same work.

## What to keep in mind

- **GL JS places labels over several frames**, and blood-map and MapLibre Native place all of them in every frame.
  GL JS is charged for one frame only, which favours it.
- **MapLibre Native runs in its mode for still pictures**, the one servers use. Its time includes copying the picture
  out.
- **Labels differ.** Where two collide, the renderers do not always keep the same one. That is most of the difference
  in the Seoul pictures.
- **Edges differ.** blood-map smooths all edges. MapLibre does not smooth those of buildings, unless told to.
- **A GPU changes everything.** The numbers of the machine without one say nothing about a computer that has one, and
  those of one GPU little about another.
- **The machine is a shared one**, a standard runner of GitHub Actions. Ratios carry over to other machines better than
  milliseconds do.
- **Six maps are not all maps.** Those tilted beyond 60 degrees are left out because MapLibre Native stops there, and
  those with 100,000 circles because few maps show so many and they took half of the time.

## Do it yourself

`Bench` under [Actions](https://github.com/chungjung-d/blood-map/actions/workflows/bench.yml) is where the numbers
come from: every run has its table, pictures and single frames. On a computer of your own:

```sh
blood build --release bloodmap.bench.main -o bench/bench
npm ci --prefix programs/bench/compare
mkdir -p bench/made-up
bench/bench --styles bench/made-up --max 100000
node programs/bench/compare/snapshot.mjs bench/seoul    # 130 MB from OpenFreeMap
node programs/bench/compare/compare.mjs --bench bench/bench --maps bench/made-up --maps bench/seoul \
    --only circles-10000,buildings-10000,seoul-3d --out bench/results
```

It needs Chrome and Node.js 24. `--gpu programs/embed/web` has both draw on the GPU as well, once `blood-map.wasm` is
[built](../README.md#in-web-pages-and-in-apps) there. `--cpus 1,4` holds everything to that many CPUs, on Linux. MapLibre Native
takes part on Linux, with `xvfb`.

`bloodmap.bench.main` without arguments measures blood-map alone, with up to a million features. `BLOOD_THREADS=4`
holds it to four threads.
