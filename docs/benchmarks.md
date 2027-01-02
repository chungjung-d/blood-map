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
| Seoul, the whole centre | 20.7 (20.3–21.4) | 65.0 (64.3–66.3) · 3.1x | 179 (178–183) · 8.6x |
| Seoul, streets | 42.0 (41.8–42.3) | 106 (106–107) · 2.5x | 230 (228–233) · 5.5x |
| Seoul, tilted, with its buildings | 78.7 (77.9–79.6) | 203 (202–205) · 2.6x | 321 (319–325) · 4.1x |
| 10,000 circles | 10.4 (10.3–10.6) | 58.2 (57.5–59.0) · 5.6x | 132 (131–134) · 12.7x |
| 10,000 buildings | 42.8 (42.2–43.4) | 90.4 (89.7–90.9) · 2.1x | 165 (165–165) · 3.9x |
| 100,000 buildings | 90.3 (89.9–91.0) | 172 (171–174) · 1.9x | 267 (266–270) · 3.0x |

blood-map was the quickest on every map: about two to six times as quick as MapLibre Native, and three to thirteen
times as quick as GL JS. On **one CPU** the order and the ratios stay about the same:

| Map | blood-map | MapLibre Native | MapLibre GL JS |
| --- | --: | --: | --: |
| Seoul, the whole centre | 54.7 (53.5–54.9) | 144 (141–146) · 2.6x | 448 (444–478) · 8.2x |
| Seoul, streets | 106 (105–106) | 226 (224–227) · 2.1x | 575 (568–594) · 5.4x |
| Seoul, tilted, with its buildings | 201 (200–202) | 486 (482–491) · 2.4x | 836 (822–857) · 4.2x |
| 10,000 circles | 24.5 (24.4–24.6) | 148 (147–149) · 6.0x | 313 (310–321) · 12.8x |
| 10,000 buildings | 97.6 (97.0–97.8) | 188 (182–190) · 1.9x | 397 (395–407) · 4.1x |
| 100,000 buildings | 215 (213–216) | 384 (382–387) · 1.8x | 678 (665–696) · 3.2x |

**The first picture**, from reading the style to the finished pixels, on four CPUs. Starting the program or the
browser is left out.

| Map | blood-map | MapLibre Native | MapLibre GL JS |
| --- | --: | --: | --: |
| Seoul, the whole centre | 56.7 (56.4–59.0) | 244 (240–345) | 1,937 (1,907–2,011) |
| Seoul, streets | 79.1 (77.8–85.5) | 308 (298–385) | 2,481 (2,403–2,594) |
| Seoul, tilted, with its buildings | 123 (122–149) | 424 (419–1,066) | 2,800 (2,753–2,858) |
| 10,000 circles | 42.9 (41.1–45.3) | 246 (243–314) | 1,044 (892–1,123) |
| 10,000 buildings | 105 (99.5–108) | 433 (429–471) | 1,503 (1,361–1,710) |
| 100,000 buildings | 764 (757–768) | 2,346 (2,330–2,501) | 3,946 (3,840–3,969) |

All 180 runs were even. The machine was a runner of GitHub Actions with four virtual CPUs (two cores) of an AMD EPYC
9V74 and 16 GB of memory, with Chrome 158, Blood 0.0.30 and blood-map at `28bd0c1`, on 1 January 2027.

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
| Seoul, the whole centre | 0.19 | 0.44 |
| Seoul, streets | 2.29 | 2.16 |
| Seoul, tilted, with its buildings | 2.41 | 1.99 |
| 10,000 circles | 0.01 | 0.02 |
| 10,000 buildings | 0.09 | 0.21 |
| 100,000 buildings | 0.11 | 0.20 |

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
