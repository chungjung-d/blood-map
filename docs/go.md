# blood-map in Go

Pictures of maps in [MapLibre styles](https://maplibre.org/maplibre-style-spec/), made on the processor: no graphics card, no
browser, no display. They come as an `*image.NRGBA`.

```go
m, err := bloodmap.Open(ctx, "https://tiles.openfreemap.org/styles/liberty", bloodmap.Options{Width: 800, Height: 600, Scale: 2})
if err != nil {
	return err
}
defer m.Close()
v := m.View()
v.Lng, v.Lat, v.Zoom = 126.978, 37.5665, 14
if err := m.Look(v); err != nil {
	return err
}
picture, err := m.Render(ctx)
if err != nil {
	return err
}
return png.Encode(w, picture)
```

It is young: version numbers below 1.0 may change what is here. What of the style specification it covers is in the
[README of the repository](https://github.com/chungjung-d/blood-map#what-it-covers), and `go doc` has all types and functions.

## Install

There are two parts, as `go get` brings Go and nothing that is compiled.

**The module** takes Go 1.24 or newer and a C compiler, as it uses cgo, and no other module:

```sh
go get github.com/chungjung-d/blood-map/bindings/go
```

**The library** is with every [release](https://github.com/chungjung-d/blood-map/releases), for macOS on Apple silicon, Linux
with glibc 2.28 or newer on x64 and arm64, and Windows on x64; [docs/library.md](library.md) has what each of them needs. Take
the one of the same release, and look whether it is what was built there:

```sh
gh release download vVERSION --repo chungjung-d/blood-map --pattern 'libbloodmap-*-linux-x64.tar.gz' --pattern SHA256SUMS.txt
sha256sum --ignore-missing -c SHA256SUMS.txt
gh attestation verify libbloodmap-*.tar.gz --repo chungjung-d/blood-map
tar -xzf libbloodmap-*.tar.gz
```

The program opens it with the first map, so it is not needed to build. It looks

1. where `bloodmap.Load` says, if that is called before,
2. where `BLOODMAP_LIBRARY` in the environment says,
3. beside the program itself,
4. and where the system looks for libraries: on Linux in `/usr/local/lib`, after an `ldconfig`.

In a container that is:

```dockerfile
FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates fonts-noto-cjk
COPY libbloodmap.so server /app/
CMD ["/app/server"]
```

**Why cgo?** Calling the library without a C compiler would take a module that reaches into the runtime of Go, and what hands
memory over should be little and easy to read. Here it is [one file](../bindings/go/library.go). The price is that building for
another system takes a C compiler for it, that a program is not static, and that it does not build with `CGO_ENABLED=0`.

## Pictures

What no layer covers is clear. A map keeps its tiles, so another picture of nearly the same place comes soon: `Look`, `Fit` and
`Resize`, and then `Render` again. On an Apple M5 Pro, with its tiles here already, Liberty at Seoul takes 5.2 ms at 1600 by 1200
pixels; the program `blood-map` takes 5.1. `png.Encoder{CompressionLevel: png.BestSpeed}` then needs 71 ms.

`Attribution` has the names that the sources ask for. It is not on the picture: show it beside.

What the fonts of the style lack is taken from the fonts of the computer, and Chinese, Japanese and Korean often are. Small
containers have none, so install some there, or name files with `Options.Fonts`.

## Data of your own

```go
err = m.AddSource("trips", map[string]any{"type": "geojson", "data": line})
err = m.AddLayer(map[string]any{"id": "trips", "type": "line", "source": "trips", "paint": map[string]any{"line-width": 4}}, "")
err = m.SetData("trips", line)                       // anything that json.Marshal makes GeoJSON of
err = m.SetProperty("trips", "line-color", "#d33")   // paint and layout
err = m.SetFilter("trips", []any{"==", []any{"get", "kind"}, "bus"})
err = m.AddImage("stop", icon, map[string]any{"pixelRatio": 2})    // the bytes of a PNG, JPEG or WebP
```

What else there is goes through `m.Change`, with values as in the style specification:

| `Change(...)` | with |
|---|---|
| `"move_layer"` | `layer`, `before` |
| `"set_zoom_range"` | `layer`, `least`, `most` |
| `"set_feature_state"` | `source`, `source_layer`, `id`, `value` |
| `"remove_feature_state"` | `source`, `source_layer`, `id`, `key` |
| `"set_global_state"` | `key`, `value` |
| `"remove_image"` | `id` |
| `"set_light"`, `"set_sky"`, `"set_terrain"`, `"set_projection"` | `value` |
| `"set_cross_source_collisions"` | `value` |

`FeaturesAt`, `FeaturesIn` and `Cluster` say what is at a point, in an area and in a group of points, and `Project` and
`Unproject` where a place is in the view and the other way round.

## Where things come from

If something could not be fetched, `Render` gives back the picture without it, and an `*IncompleteError` that says what and why.
Who sends pictures on should not take that for a whole one. That a server has nothing at an address, 404, is no error, as many
say so for empty tiles. When `ctx` ends there is no picture.

`Options.Fetch` is a function that gets what is at an address. `Web` has one, which can take a client, headers and a time:

```go
web := &bloodmap.Web{
	Headers: map[string]http.Header{"https://tiles.example.org/": {"Authorization": {"Bearer ..."}}},
	Timeout: 10 * time.Second,
}
m, err := bloodmap.Open(ctx, "https://tiles.example.org/style.json", bloodmap.Options{Fetch: web.Fetch})
```

Headers go with the addresses that they are for, and not to where a server sends on to. Nothing is kept: a cache is a function
around `web.Fetch`. `bloodmap.Files(directory)` has no network, and looks for `https://example.org/a/1.pbf` in
`directory/example.org/a/1.pbf`.

## On a server

[`example`](../bindings/go/example/main.go) is a small one.

**Goroutines.** Any of them may use a map, and waits while another one does. Maps do not get into each other's way, so have
several. Drawing is shared among all processors, whatever `GOMAXPROCS` says; the environment variable `BLOOD_THREADS` sets
another number.

**Memory.** `Close` a map that is not needed any more. One that is left to the garbage collector is freed as well, but late, as
what it takes is not in the memory of Go. After 120 000 small maps on Linux, a program that closed them had 41 MB, and one that
did not had 91; neither grew any more.

**Styles of strangers.** A style names addresses, and `Web` asks only for `https` addresses of public networks, whatever a
style, a server or a name server says. `Web{Private: true}` lifts that, for a tile server of your own, and with a `Client` of your
own it is that one which decides where it connects to. Through a proxy it is the proxy that knows where a name leads. Files are
only read for a style that is a file itself, and only from its directory and below. An answer may have 64 MiB and a picture 67
million pixels. Once it has begun, drawing cannot be stopped, also not by `ctx`: draw what strangers write in a process that can
be ended.

**Errors.** `ErrStyle` is for styles and changes that cannot be used, `ErrClosed` for a map after `Close`, and `ErrLibrary` if the
library is not there or something goes wrong in it: that map is gone then, and the others stay. `Notes` lists what in a style
cannot be used and was left out. With `Options{Strict: true}` a style with any mistake is an `ErrStyle` that lists them all, which
is for checking styles of your own before they go out.
