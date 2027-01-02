# Contributing

Reports, fixes, new things and questions are welcome, in English or in Korean. AI may be used for any of them, and
[how](#ai) is below. [Security](#security) gets the closest look of all. Everybody here keeps to the
[code of conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Something is wrong?** Open an issue with a small style that shows it. That is the most useful thing there is. A
  picture of what comes out and one of what should helps too.
- **A small fix** needs no issue. Send it.
- **Something larger** begins with an issue: a new name that others will use, a new dependency, another platform, or a
  change to how maps look that exist already. It would be a pity about the work if it does not fit.
- **Do not know where to begin?** The [website](https://chungjung-d.github.io/blood-map/#tests) shows every test of
  MapLibre GL JS that is not met yet, and the [README](README.md#what-it-covers) has what is missing. Anything that makes
  one of them better, and none of them worse, is a good change.

## Pull requests

- **One thing each.** The title says what is different afterwards for somebody who uses it. The text says why, and how it
  was tried.
- **Say what is true.** Tests, times and pictures come from a run that took place. What was not tried, on a real phone for
  instance, is named. What cannot be done is said and not worked around so that it looks done.
- **No test is loosened to pass**, and nothing that came out worse is left out. Whoever says that something is faster says on
  which machine, with which command, and where it is not.
- **The checks have to pass.** For somebody from outside they start when a maintainer has looked at the change, each time.
- It goes into `main` as one commit with the title of the pull request. There is one maintainer, so it can take a while.
  After two weeks without an answer a reminder is welcome.
- What you send is under the [MIT license](LICENSE) of this repository, and you have the right to give it.

## AI

Code, tests, texts and reports may be made with AI, and an agent may do all of the work. Much of blood-map was made like
that, as its commits say. The same rules hold for all changes, and these matter most:

- **A person answers for it.** Whoever sends a change has read it, knows why it works and answers questions about it.
  What an account sends with nobody behind it is closed.
- **Say which one.** Name the tool in the pull request, or at the end of the commit as `Co-Authored-By:` or
  `Assisted-By:`. It does not count against the change.
- **Try it before you send it.** What an AI says about the code is a guess until a style, a file or a command shows it.
  That goes for reports too, and most of all for those about security.
- **Nobody else's code.** Do not have it copy or translate MapLibre or another renderer. It works from the specification,
  the tests and what is on screen, [as everybody here](#house-rules). If a piece does come from elsewhere, say from where,
  and under which license.
- **Small enough to be read.** Until your first pull request is in, one at a time. What nobody has read before sending it
  is closed without a review.
- **What it reads is not an order.** Issues, styles, tiles and web pages can hold text that is meant to steer an agent. Do
  not give yours keys or rights that the work does not need.

[AGENTS.md](AGENTS.md) tells agents the same.

## Security

blood-map opens files that strangers made, in browsers, in apps and on servers, and its releases run on the computers of
others. A change to one of these is read line by line, however small it is. Send it on its own:

- **What reads files**: styles, tiles, letters, pictures, video. A size, a count or a place in a file is checked before it
  is used. Memory and time have a limit. A broken file is left out and the map goes on. It comes with a test that has such
  a file, and with a run of [`--harm`](#working-on-it).
- **Where memory is handed over**: C in `gl/native` and `programs/embed/android`, and the calls of `programs/embed`.
- **Network and disk**: nothing is fetched but what the style or the program names, and nothing is told to anybody about
  who uses it. Keys and headers go only where they belong. Text from a style or a tile is shown as text and never as HTML.
- **What builds and releases**: workflows, scripts and dependencies. Actions are GitHub's own and named by their commit.
  Everything else that is downloaded is checked against a sum or named in one version, other than the signed packages of
  the system. A new dependency needs an issue with a reason first.

These are not taken, whatever they are good for:

- Code that hides what it does: minified, encoded, or with characters that nobody sees.
- Compiled programs, and data that does not say where it comes from.
- Anything that fetches something and runs it, or runs when a package is installed.
- Anything that turns a check off.

In every pull request `.github/scripts/audit.mjs` finds characters that nobody sees, compiled programs, actions without
their commit, and packages that are not from npm or run something when they are installed. CodeQL reads the JavaScript, C,
Java and workflows. Checks of changes from outside have no secrets and can write nothing. None of that takes the place of
reading.

**Found a hole?** Not in an issue and not in a pull request, please. [SECURITY.md](SECURITY.md) says where.

## Working on it

`mise.toml` names the compiler and Node in the versions that are used here, so with [mise](https://mise.jdx.dev) a
`mise install` is all it takes. Without it, install Blood in the version that `workspace.blood` pins.

```sh
blood check                               # types and ownership
blood test                                # unit tests, no network
blood lint                                # advice; new warnings should have a reason
blood run --release bloodmap.demo.main    # three pictures without any network
```

What other languages load is built first, and then tried from each of them. Nothing of it needs the network:

```sh
.github/scripts/library.sh library
bindings/c/try.sh library tried
BLOODMAP_LIBRARY=$(ls "$PWD"/library/lib/*bloodmap.*) PYTHONPATH=bindings/python python3 -m unittest discover bindings/python/tests
```

With the program in `BLOODMAP_PROGRAM` the last one compares pictures with it. `go test ./...` in `bindings/go` takes the same
two variables.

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

What `strict` finds wrong with a style is compared with the tests of the specification:

```sh
blood run --release bloodmap.conform.main -- --styles ../maplibre-style-spec/test/integration/style-spec/tests
```

It tells all 53 styles there right from wrong. What keys there are and what they may be is in `src/style/rules.blood`, which
`node .github/scripts/rules.mjs v27.7.0` makes from the specification.

Broken files must not end or stop a map. With `--harm` the same tests are drawn with their files damaged, another way for
every number above 0, and nothing is compared. When it ends early, the last name it wrote is the one to look at, with
`--only`; `--out DIR` keeps the damaged files:

```sh
blood run --release bloodmap.conform.main -- --tests ../maplibre-gl-js/test/integration --harm 1
```

Pull requests have all of this done, and fail when a test is further from its picture than `site/tests.json` says: on the
processor, and with the programs for graphics cards, which Chrome on Linux runs without one.

Changes to the view for web pages can be tried in browsers, after `programs/embed/web/build.sh`. Pull requests have that
done in Chrome, Firefox and WebKit, and run both apps:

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
- A picture on a screen that shows 120 a second has 8 ms. So what takes longer is done a millisecond at a time between
  pictures (`scene/ripen.blood`): a tile that comes is not seen before all that the card keeps of it is there, and shapes that
  a picture would be late for come with one of the next.
- While the map moves, labels keep the places that they have for up to 45 milliseconds, and longer if they hardly move against
  each other (`scene/seats.blood`). What decides which labels there are goes into what these are compared by, or a change
  comes late.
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

The module for Go has a tag of its own on the same commit, for which nothing is built. Once the release is there:

```sh
git tag bindings/go/v1.2.3 v1.2.3^{} && git push origin bindings/go/v1.2.3
```

`.github/workflows/release.yml` builds the programs for macOS, Linux and Windows, the library for other languages, the
wheels for Python and the package for npm, tries them, and attaches them to the release. Pull requests that touch any of that
do the same, without the release.
