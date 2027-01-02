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
| Seoul, the whole centre | 21.0 (20.9–21.5) | 85.1 (84.6–87.5) · 4.0x | 215 (213–217) · 10.2x |
| Seoul, streets | 34.1 (33.8–34.1) | 137 (137–138) · 4.0x | 277 (277–279) · 8.1x |
| Seoul, tilted, with its buildings | 66.8 (66.3–67.2) | 259 (257–263) · 3.9x | 404 (402–407) · 6.1x |
| 10,000 circles | 12.2 (12.1–12.2) | 94.1 (93.5–94.7) · 7.7x | 155 (154–157) · 12.7x |
| 10,000 buildings | 36.4 (36.1–36.8) | 110 (110–112) · 3.0x | 201 (200–202) · 5.5x |
| 100,000 buildings | 81.9 (81.1–82.1) | 210 (208–212) · 2.6x | 340 (339–343) · 4.1x |

blood-map was the quickest on every map: 2.6 to 7.7 times as quick as MapLibre Native, and 4.1 to 12.7 times as quick as
GL JS. On **one CPU** the order and the ratios stay about the same:

| Map | blood-map | MapLibre Native | MapLibre GL JS |
| --- | --: | --: | --: |
| Seoul, the whole centre | 52.6 (52.4–52.9) | 185 (184–189) · 3.5x | 541 (540–553) · 10.3x |
| Seoul, streets | 82.6 (81.9–83.1) | 287 (284–290) · 3.5x | 701 (696–703) · 8.5x |
| Seoul, tilted, with its buildings | 166 (165–166) | 605 (604–607) · 3.7x | 1,028 (1,020–1,031) · 6.2x |
| 10,000 circles | 27.6 (27.5–27.8) | 245 (242–247) · 8.9x | 377 (376–378) · 13.7x |
| 10,000 buildings | 82.5 (81.6–82.8) | 227 (224–231) · 2.7x | 504 (503–504) · 6.1x |
| 100,000 buildings | 189 (188–191) | 465 (464–467) · 2.5x | 875 (866–885) · 4.6x |

**The first picture**, from reading the style to the finished pixels, on four CPUs. Starting the program or the
browser is left out.

| Map | blood-map | MapLibre Native | MapLibre GL JS |
| --- | --: | --: | --: |
| Seoul, the whole centre | 40.2 (39.6–40.7) | 302 (299–461) | 2,401 (2,335–2,490) |
| Seoul, streets | 73.8 (71.4–76.0) | 373 (368–501) | 3,138 (3,117–3,152) |
| Seoul, tilted, with its buildings | 125 (125–129) | 514 (505–1,470) | 3,566 (3,513–3,670) |
| 10,000 circles | 24.9 (24.5–27.4) | 310 (300–397) | 1,309 (1,249–1,348) |
| 10,000 buildings | 54.3 (54.0–55.1) | 506 (503–558) | 2,117 (1,732–2,122) |
| 100,000 buildings | 297 (294–302) | 2,830 (2,790–2,834) | 4,896 (4,835–4,968) |

All 180 runs were even. The machine was a runner of GitHub Actions with four virtual CPUs of an AMD EPYC 7763 and 16 GB
of memory, with Chrome 158, Blood 0.0.30 and blood-map at `76b72b2`, on 3 January 2027:
[the run](https://github.com/chungjung-d/blood-map/actions/runs/53326676056). GitHub gives out runners of more than one kind,
and this one is slower than the one of version 0.7.0, for all three.

### With a GPU

This and the flight below were measured with version 0.7.0.

Both on the GPU of an Apple M5 Pro, in Chrome 159, with every name on the map chosen anew for every picture. A GPU is at one
picture while it is told the next, so these are the times of pictures that follow each other:

| Map | blood-map | GL JS |
| --- | --: | --: |
| Seoul, the whole centre | 1.17 (1.13–1.38) | 1.20 (1.18–1.32) · 1.0x |
| Seoul, streets | 1.61 (1.60–1.65) | 1.66 (1.64–1.78) · 1.0x |
| Seoul, tilted, with its buildings | 3.79 (3.59–3.89) | 3.85 (3.71–4.13) · 1.0x |
| 10,000 circles | 0.43 (0.42–0.58) | 0.29 (0.29–0.33) · 0.7x |
| 10,000 buildings | 0.57 (0.56–0.72) | 0.33 (0.32–0.34) · 0.6x |
| 100,000 buildings | 1.52 (1.51–1.86) | 0.48 (0.47–0.51) · 0.3x |

**On the maps of Seoul the two are even, and GL JS was quicker on the other three**, 3.2 times with 100,000 buildings. A
screen that shows 60 pictures a second leaves 16.7 ms for each.

On a page both keep names for a while as the map moves, and so have less to do. With that, **GL JS was quicker on the maps of
Seoul, too**: about 0.9, 1.1 and 2.4 ms, and blood-map 1.2, 1.2 and 2.7, in two and three runs.

Until the first picture was finished, from when the style began to be read, with all data on the same computer:

| Map | blood-map | GL JS |
| --- | --: | --: |
| Seoul, the whole centre | 99 | 232 |
| Seoul, streets | 136 | 346 |
| Seoul, tilted, with its buildings | 180 | 477 |
| 10,000 circles | 44 | 106 |
| 10,000 buildings | 75 | 175 |
| 100,000 buildings | 1,231 | 869 |

Fetching and starting the code of either is not in there.

And the same computer without its GPU, with blood-map on its 15 CPUs and GL JS through SwiftShader:

| Map | blood-map | GL JS |
| --- | --: | --: |
| Seoul, the whole centre | 3.13 (2.91–3.29) | 33.7 (32.9–34.7) · 10.8x |
| Seoul, streets | 4.67 (4.52–4.84) | 46.0 (44.7–46.5) · 9.8x |
| Seoul, tilted, with its buildings | 9.11 (8.30–9.48) | 87.2 (86.9–89.5) · 9.6x |
| 10,000 circles | 1.33 (1.27–1.38) | 15.6 (14.2–16.2) · 11.7x |
| 10,000 buildings | 4.93 (4.57–5.29) | 28.5 (26.3–29.9) · 5.8x |
| 100,000 buildings | 10.6 (9.60–11.6) | 63.6 (61.7–64.6) · 6.0x |

All 120 runs were even. Somebody was working on this computer meanwhile. blood-map was at `550d7be`, on 2 January 2027.

### A flight over new ground

The tables above have all data loaded before the clock starts. This is the other case: a flight of six seconds to a place
whose tiles have yet to come, then a jump to another city, each in a fresh Chrome 159 with the GPU of an Apple M5 Pro. Every
file comes 40 ms after it was asked for, from a server on the same computer, and there are 120 pictures a second. In
milliseconds, the middle of five runs, with the lowest and the highest:

| | blood-map | GL JS |
| --- | --: | --: |
| Pictures in 6 seconds | 720 (718–720) | 721 (720–721) |
| From one to the next, half of them within | 8.4 (8.2–8.4) | 8.3 (8.3–8.3) |
| From one to the next, 99 of 100 within | 12.3 (11.5–12.6) | 11.3 (11.1–12.0) |
| From one to the next, the longest | 20.8 (13.2–24.7) | 12.8 (12.0–13.6) |
| Work of the processors, all threads | 3,412 (3,101–3,493) | 4,101 (3,676–4,157) |
| Complete after the end of the flight | 31 (30–39) | 288 (272–304) |
| Complete after a jump to another city | 180 (167–184) | 309 (300–311) |
| The first complete picture, with fetching the code | 459 (458–467) | 521 (513–529) |

**GL JS flies more evenly**: both leave out next to no picture, but ours come less regularly, and once in a flight one is
late by about a picture. **blood-map is complete sooner.** Complete is when the map says that no tile is missing. `flight.mjs`
measured this, with blood-map at `d123fad`, on 2 January 2027.

### The same picture?

Pixels whose colour is not found at or next to the same place in the picture of blood-map, in percent:

| Map | MapLibre Native | MapLibre GL JS |
| --- | --: | --: |
| Seoul, the whole centre | 0.34 | 0.09 |
| Seoul, streets | 1.42 | 0.23 |
| Seoul, tilted, with its buildings | 1.32 | 0.25 |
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

- **Every picture has all its names.** GL JS is told not to fade them in, and then its picture right after a turn is the same
  as a second later. blood-map keeps names where they are for up to 45 ms while a map moves on a GPU, so there its clock goes
  on by 50 ms from one picture to the next. Until version 0.6.0 this page said that GL JS places names over several frames
  here and that this favours it. That was wrong: it does so on a page, and not in this comparison.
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

`node programs/bench/compare/flight.mjs programs/embed/web --hz 120` is the flight over new ground, and gets 50 MB from
OpenFreeMap. Nothing else should be busy on the computer meanwhile.

`bloodmap.bench.main` without arguments measures blood-map alone, with up to a million features. `BLOOD_THREADS=4`
holds it to four threads.
