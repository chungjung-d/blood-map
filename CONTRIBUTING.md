# Contributing

Bug reports with a small style that shows the problem are the most useful thing. A picture of what comes out and
one of what should helps too.

## Working on it

```sh
blood check                               # types and ownership
blood test                                # unit tests, no network
blood lint                                # advice; new warnings should have a reason
blood run --release bloodmap.demo.main    # three pictures without any network
```

Changes to what is drawn should not make the comparison with the reference worse:

```sh
git clone --depth 1 --branch v6.23.1 https://github.com/maplibre/maplibre-gl-js ../maplibre-gl-js
blood run --release bloodmap.conform.main -- --tests ../maplibre-gl-js/test/integration --limit 0 > after.txt
```

Compare that with the same from before the change. `--only NAME` draws some of the tests and `--out DIR` keeps the
pictures. All of them take about ten seconds.

What a graphics card makes of them takes Chrome, and `npm i playwright-core` wherever this is run from:

```sh
mkdir orders
blood run --release bloodmap.conform.main -- --tests ../maplibre-gl-js/test/integration --orders orders
SMOOTH=0 node programs/conform/replay.mjs orders
blood run --release bloodmap.conform.main -- --tests ../maplibre-gl-js/test/integration --drawn orders --limit 0
```

Changes to how things are drawn should not make it slower: `blood run --release bloodmap.bench.main`, and
`bloodmap.render.main -- --repeat 30 --explain` for a real map, which also says what each layer costs.

## House rules

- Nothing is taken from MapLibre's code. Its specification, its tests and what it puts on screen are the reference;
  how that is reached here is worked out here.
- `scene` decides what to draw and knows nothing about pixels. `soft` draws and knows nothing about maps. `gfx` is
  all they share. A new layer type belongs in `scene`, a new drawing command in `gfx` and `soft`.
- `card` is for graphics cards: `scene/order.blood` says what to keep there and how to draw it, `card/press.blood` turns
  drawing commands into the same orders, and `programs/embed/web/gl.mjs` carries them out. What the card cannot draw yet
  `soft` paints for it, so new things work there without being known to it.
- Web pages seldom may share memory between threads, so `gfx.send` writes a display list down as words, and each drawer
  (`programs/embed/web/crew.mjs`) reads them and draws every so many-th band. What a list or a texture consists of has to
  be `Plain`; `@derive(Plain)` is enough.
- Work that grows with the map runs in parallel, over tiles, features or rows, and gives the same picture whatever
  the number of cores.
- Comments say why, or what something means, in a sentence. Names do the rest.
- A fix comes with a test when it can be tested without looking at a picture.
