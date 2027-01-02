# blood-map in Python

Pictures of maps in [MapLibre styles](https://maplibre.org/maplibre-style-spec/), made on the processor: no graphics card, no
browser, no display, and nothing else to install.

```python
import blood_map

map = blood_map.Map("https://tiles.openfreemap.org/styles/liberty", center=(126.978, 37.5665), zoom=14, pitch=45)
map.render().save("seoul.png")
```

It is for servers that send map pictures, for notebooks, reports and tests. It is young: version numbers below 1.0 may change
what is here. What of the style specification it covers is in the
[README of the repository](https://github.com/chungjung-d/blood-map#what-it-covers).

## Install

It takes Python 3.10 or newer. Every [release](https://github.com/chungjung-d/blood-map/releases) has a wheel for

- macOS 15 or newer on Apple silicon,
- Linux with glibc 2.28 or newer, on x86_64 and aarch64,
- Windows on x86_64,

and `pip install` takes its address. On x86_64 the processor has to have AVX2. There is none for Alpine and for Macs with Intel
processors, and no package with the source to build there.

The library inside is the one that [docs/library.md](https://github.com/chungjung-d/blood-map/blob/main/docs/library.md) is
about, called through `ctypes`. Nothing is compiled or run when it is installed.

## Pictures

```python
map = blood_map.Map(
    "style.json",               # an address, a file, or a style as a dictionary
    center=(2.35, 48.86),       # longitude and latitude; where the style starts unless said
    zoom=12, bearing=30, pitch=60,
    width=800, height=600,      # in CSS pixels
    scale=2,                    # pixels of the picture to one of them
)
picture = map.render()
picture.width, picture.height   # 1600, 1200
picture.data                    # bytes: red, green, blue and alpha, from the top left
picture.png()                   # bytes of a PNG
picture.save("map.png")
```

In notebooks a picture shows itself, and so does a map. `numpy.asarray(picture)` is an array of height by width by 4. What no
layer covers is clear.

A map keeps its tiles, so another picture of nearly the same place comes soon:

```python
map.jump_to(center=(2.29, 48.858), zoom=15)         # what is left out stays
map.fit_bounds((2.22, 48.81, 2.47, 48.91), padding=40)
map.resize(400, 400)
```

On an Apple M5 Pro, with its tiles here already, Liberty at Seoul takes 5.4 ms at 1600 by 1200 pixels, and 36 more as a PNG.
The program `blood-map` takes 5.1 and 40 for the same.

Close a map that is not needed any more, or open it in `with`, and its memory is free at once.

**Attribution.** `map.attribution` has the names that the sources ask for, as text without links. It is not on the picture:
show it beside.

**Letters.** What the fonts of the style lack is taken from the fonts of the computer, and Chinese, Japanese and Korean often
are. Small containers have none, so install some there (`fonts-noto-cjk` on Debian), or name files:
`Map(..., fonts=["NotoSansKR.ttf"])`.

## Data of your own

```python
map.add_source("trips", {"type": "geojson", "data": {"type": "FeatureCollection", "features": []}})
map.add_layer({"id": "trips", "type": "line", "source": "trips", "paint": {"line-color": "#d33", "line-width": 4}})
map.set_data("trips", {"type": "LineString", "coordinates": [[2.33, 48.86], [2.36, 48.85]]})
map.add_image("stop", open("stop.png", "rb").read(), pixelRatio=2)
map.set_property("trips", "line-width", 6)          # paint and layout
map.set_filter("trips", ["==", ["get", "kind"], "bus"])
```

Shapes of shapely, geopandas and others can be given as they are, by their `__geo_interface__`. `add_layer` takes `before`, the
layer above which it does not go.

What else there is goes through `map.change`, with values as in the style specification:

| `change(...)` | with |
|---|---|
| `"move_layer"` | `layer`, `before` |
| `"set_zoom_range"` | `layer`, `least`, `most` |
| `"set_feature_state"` | `source`, `source_layer`, `id`, `value` |
| `"remove_feature_state"` | `source`, `source_layer`, `id`, `key` |
| `"set_global_state"` | `key`, `value` |
| `"remove_image"` | `id` |
| `"set_light"`, `"set_sky"`, `"set_terrain"`, `"set_projection"` | `value` |
| `"set_cross_source_collisions"` | `value` |

## What is on it

```python
map.features_at(400, 300)                           # GeoJSON features at a point of the view, topmost first
map.features_in((0, 0, 200, 200), layers=["poi"])   # in an area of it, or without one in all of it
map.project((2.35, 48.86))                          # where a place is in the view
map.unproject((400, 300))                           # and the other way round
map.cluster("stops", 12)                            # what is in a group of points
```

## Where things come from

A map that lacks something does not pass for a whole one: if anything cannot be fetched within `timeout` seconds, 60 by
default, after up to three tries, `render` raises `IncompleteError`, and its `missing` says what and why. With
`Map(..., partial=True)` there is a picture all the same, and `picture.missing` has the list. That a server has nothing at an
address, 404, counts as an answer, as many say so for empty tiles.

Keys and other headers go with the addresses that they are for, and not to where a server sends on to:

```python
http = blood_map.Http(headers={"https://tiles.example.org/": {"Authorization": "Bearer ..."}}, timeout=10)
map = blood_map.Map("https://tiles.example.org/style.json", fetch=http)
```

Nothing is kept on disk. `fetch` can be anything that takes an address and gives back bytes, or `None` if there is nothing, so a
cache is a few lines:

```python
import functools

http = functools.lru_cache(maxsize=2000)(blood_map.Http())
maps = [blood_map.Map(style, fetch=http) for style in styles]
```

It is called on several threads at once, and raises `blood_map.FetchError` or any `OSError` if something went wrong, as the
errors of `requests` are. `blood_map.Files(directory)` is one that has no network: it looks for
`https://example.org/a/1.pbf` in `directory/example.org/a/1.pbf`.

## On a server

[`example.py`](https://github.com/chungjung-d/blood-map/blob/main/bindings/python/example.py) is a small one.

**Threads.** Any thread may use a map, and waits while another one does. Maps do not get into each other's way, and Python goes
on while one draws. Drawing is shared among all processors; the environment variable `BLOOD_THREADS` sets another number. With
`asyncio`, call `await asyncio.to_thread(map.render)`.

**Styles of strangers.** A style names addresses, and `Http` asks only for `https` addresses of other computers, whatever a
style, a server or a name server says. `Http(private=True)` lifts that, for a tile server of your own. Through a proxy it is
the proxy that knows where a name leads. Files are only read for a style that is a file itself, and only from its directory
and below. An answer may have 64 MiB and a picture 67 million pixels. How long the drawing itself takes has no limit, so draw
what strangers write in a process that can be ended.

**Processes.** After a `fork` the child can open maps. On a Mac Python itself may crash there when it looks for the proxies of
the system, which it does with the first address; `multiprocessing` does not fork there, unless told to.

**Errors.** `StyleError` is for styles and changes that cannot be used. If the style itself does not come, `Map` raises
`FetchError`, and `render` raises `IncompleteError` for the rest. `LibraryError` says that something went wrong in the library:
that map is gone then, and the others stay. `map.notes` lists what in a style cannot be used and was left out. With
`Map(..., strict=True)` a style with any mistake raises a `StyleError` that lists them all, which is for checking styles of your
own before they go out.
