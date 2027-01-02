# Contributing

Bug reports with a small style that shows the problem are the most useful thing. A picture of what comes out and
one of what should helps too.

## Working on it

`mise.toml` names the compiler and Node in the versions that are used here, so with [mise](https://mise.jdx.dev) a
`mise install` is all it takes. Without it, install Blood in the version that `workspace.blood` pins.

```sh
blood check                               # types and ownership
blood test                                # unit tests, no network
blood lint                                # advice; new warnings should have a reason
blood run --release bloodmap.demo.main    # three pictures without any network
```

Changes to what is drawn should not make the comparison with the reference worse:

```sh
node .github/scripts/reference.mjs ../maplibre-gl-js
blood run --release bloodmap.conform.main -- --tests ../maplibre-gl-js/test/integration --limit 0 > after.txt
```

Compare that with the same from before the change. `--only NAME` draws some of the tests and `--out DIR` keeps the
pictures. All of them take about ten seconds. When they come out better, the README has the sums, and the website shows
every test:

```sh
blood run --release bloodmap.conform.main -- --tests ../maplibre-gl-js/test/integration --limit -1 | node .github/scripts/tests.mjs
```

With `--queries` the program does not draw: it asks what is at places on screen, as the query tests of the reference do, and
lists the answers that differ. Four do, by less than a pixel or in the order of what does not touch.

Broken files must not end or stop a map. With `--harm` the same tests are drawn with their files damaged, another way for
every number above 0, and nothing is compared. When it ends early, the last name it wrote is the one to look at, with
`--only`; `--out DIR` keeps the damaged files:

```sh
blood run --release bloodmap.conform.main -- --tests ../maplibre-gl-js/test/integration --harm 1
```

Pull requests have all of this done, and fail when a test is further from its picture than `site/tests.json` says.

Changes to the view for web pages can be tried in browsers, after building `programs/embed/web/blood-map.wasm` as the
README says. Pull requests have that done in Chrome, Firefox and WebKit, and run both apps:

```sh
npm install --no-save playwright-core && npx playwright-core install firefox webkit
node programs/embed/web/browsers.mjs chrome firefox webkit
```

What a graphics card makes of them takes Chrome, and `npm i playwright-core` wherever this is run from:

```sh
mkdir orders
blood run --release bloodmap.conform.main -- --tests ../maplibre-gl-js/test/integration --orders orders
SMOOTH=0 node programs/conform/replay.mjs orders
blood run --release bloodmap.conform.main -- --tests ../maplibre-gl-js/test/integration --drawn orders --limit 0
```

On a Mac `blood run --release bloodmap.replay.main -- --dir orders --samples 0` does the same as `replay.mjs` without
either. Both should draw the same, but for a few pixels on hills.

Changes to how things are drawn should not make it slower: `blood run --release bloodmap.bench.main`, and
`bloodmap.render.main -- --repeat 30 --explain` for a real map, which also says what each layer costs.

## House rules

- Nothing is taken from MapLibre's code. Its specification, its tests and what it puts on screen are the reference;
  how that is reached here is worked out here.
- `scene` decides what to draw and knows nothing about pixels. `soft` draws and knows nothing about maps. `gfx` is
  all they share. A new layer type belongs in `scene`, a new drawing command in `gfx` and `soft`.
- `card` is for graphics cards: `scene/order.blood` says what to keep there and how to draw it, `card/press.blood` turns
  drawing commands into the same orders. `programs/embed/web/gl.mjs` carries them out in web pages and the package in `gl`
  elsewhere, so a new order belongs in both. What the card cannot draw yet `soft` paints for it, so new things work there
  without being known to it.
- In shaders nothing is asked about neighbouring pixels (`dFdx`, `texture` with smaller copies) after a `discard`. What
  comes of that differs from card to card.
- On a globe and on hills the card draws what is flat aside, as one picture from above, and `card/ground.blood` shows that
  on a mesh its shader bends. Nothing about the mesh depends on the view, so moving loads nothing new. While the camera
  moves, that picture is a little larger than the view and laid over the ground again as long as it will do, and there is
  one made for just the view when it rests (`scene/cloth.blood`). Whatever a flat layer depends on has to be known there,
  or the change shows late.
- Buildings on hills are shapes that the card keeps, as they are on level ground: the table that goes with them says how
  high the ground under each is, and is made again when better heights arrive.
- Web pages seldom may share memory between threads, so `gfx.send` writes a display list down as words, and each drawer
  (`programs/embed/web/crew.mjs`) reads them and draws every so many-th band. What a list or a texture consists of has to
  be `Plain`; `@derive(Plain)` is enough.
- Work that grows with the map runs in parallel, over tiles, features or rows, and gives the same picture whatever
  the number of cores.
- Comments say why, or what something means, in a sentence. Names do the rest.
- A fix comes with a test when it can be tested without looking at a picture.

## Releasing

`.github/scripts/version.sh 1.2.3` writes a version down in every place that names it. Once that is on `main`, a tag with
the notes of the release in its message does the rest:

```sh
git tag -a v1.2.3 --cleanup=whitespace -F notes.md    # the first line is the title; without the option # headings go
git push origin v1.2.3
```

`.github/workflows/release.yml` then builds the programs for macOS, Linux and Windows and the package for npm, tries
them, and attaches them to the release. Pull requests that touch any of that do the same, without the release.
