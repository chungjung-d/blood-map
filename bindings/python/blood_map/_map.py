"""A map, as Python has it."""

from __future__ import annotations

import json
import os
import threading
import time
from concurrent.futures import FIRST_COMPLETED, Future, ThreadPoolExecutor, wait
from typing import Any, Callable, Iterable, Mapping, NamedTuple, Sequence

from . import _library
from ._fetch import MOST, FetchError, Files, Http, data_of, is_remote, read_file, without_keys, without_query
from ._picture import Picture

#: Gets what is at an address: bytes, or `None` if there is nothing.
Fetch = Callable[[str], "bytes | None"]

#: What another try may help with: no answer, or one of a server that has too much to do.
_AGAIN = {0, 408, 425, 429, 500, 502, 503, 504}

#: The names of the fonts of the computer, which no style can bring about.
_FONT = "font:"
_MOST_FONT = 256 << 20

#: Milliseconds after which everything that fades or glides has come to rest.
_LONG = 3_600_000.0


class StyleError(ValueError):
    """A style, or a change to it, that cannot be used."""


class IncompleteError(RuntimeError):
    """Something that the view needs could not be fetched. `missing` has what, and why."""

    def __init__(self, missing: Mapping[str, str]) -> None:
        self.missing = dict(missing)
        some = "; ".join(f"{address}: {why}" for address, why in list(self.missing.items())[:3])
        more = f"; and {len(missing) - 3} more" if len(missing) > 3 else ""
        super().__init__(f"could not be fetched: {some}{more}. With partial=True the map does without")


class View(NamedTuple):
    """Where a map is looked at from."""

    #: Longitude and latitude.
    center: tuple[float, float]
    zoom: float
    #: Degrees clockwise from north.
    bearing: float
    #: Tilt in degrees, 0 to 85.
    pitch: float
    #: Degrees that the camera is turned around its own axis.
    roll: float


class Map:
    """A map in a MapLibre style, which makes pictures of itself.

    `style` is the address of a style, a file, or a style as a dictionary. Where the map is looked at from is up to the
    style, unless `center`, `zoom`, `bearing`, `pitch` and `roll` say. The size is in CSS pixels, and `scale` is how many
    pixels of the picture there are to one of them.

    `fonts` are for letters that the style brings no font for: `True` takes those that computers usually have, `False` none,
    and a list names files, best first. Chinese, Japanese and Korean are often among them.

    `fetch` gets what the style names, and `blood_map.Http()` is what does it otherwise. It is called with an address, on
    several threads at once, gives back bytes, or `None` if there is nothing, and raises `FetchError` or an `OSError` if
    that did not work. Beside a style that is a file, files are read from its directory and below, without `fetch`.

    A picture, or an answer, for which something could not be fetched in `timeout` seconds raises `IncompleteError`, unless
    `partial` is `True`. That a server says there is nothing, 404, is no reason: many do for tiles that are empty.

    With `strict` a style that has any mistake, by the style specification, raises a `StyleError` that lists them. Without it
    the map shows what it can of it, and `notes` tells of what it cannot.

    Any thread may use a map, and waits while another one does. `close` it, or use it in `with`, to have its memory back at
    once.
    """

    def __init__(
        self,
        style: str | os.PathLike[str] | Mapping[str, Any],
        *,
        center: Sequence[float] | None = None,
        zoom: float | None = None,
        bearing: float | None = None,
        pitch: float | None = None,
        roll: float | None = None,
        width: int = 1024,
        height: int = 768,
        scale: float = 2.0,
        fonts: bool | Sequence[str | os.PathLike[str]] = True,
        fetch: Fetch | None = None,
        partial: bool = False,
        timeout: float = 60.0,
        at_once: int = 12,
        strict: bool = False,
    ) -> None:
        _library.pixels(width, height, scale)
        options: dict[str, Any] = {"still": True, "clear": True, "scale": scale, "strict": bool(strict)}
        for name, value in (("zoom", zoom), ("bearing", bearing), ("pitch", pitch), ("roll", roll)):
            if value is not None:
                (options[name],) = _library.finite(value)
        if center is not None:
            options["center"] = _pair(center)
        options["fonts"] = fonts if isinstance(fonts, bool) else [os.path.abspath(f) for f in fonts]
        self._named = None if isinstance(fonts, bool) else set(options["fonts"])
        self._lock = threading.RLock()
        self._size = (_library.whole(width), _library.whole(height), float(scale))
        self._partial = partial
        self._timeout = float(timeout)
        self._at_once = at_once
        self._fetch: Fetch = fetch or _from_the_web
        self._files: Files | None = None
        self._now = 0.0
        self._missing: dict[str, str] = {}

        # A style that is at no address of the web has one that says nothing of where it is.
        address, name = "style.json", "the style"
        given: bytes | None
        if isinstance(style, Mapping):
            given = _json(style).encode()
        elif is_remote(name := os.fspath(style)):
            address = name
            given = self._get(address, time.monotonic() + self._timeout)
        else:
            given = read_file(name)
            self._files = Files(os.path.dirname(os.path.abspath(name)))
        if given is None:
            raise StyleError(f"there is nothing at {without_query(name)}")
        self._handle = _library.Handle(address, _json(options))
        try:
            self._handle.size(width, height, scale)
            self._handle.give(address, given, 200)
            state = self._state()
            if not state["open"]:
                why = state["trouble"].removeprefix(f"{address}: ")
                raise StyleError(f"{without_query(name)} cannot be used: {without_keys(why) or 'it is no style'}")
        except BaseException:
            self._handle.close()
            raise

    def close(self) -> None:
        """Gives its memory back. It cannot be used any more after that."""
        with self._lock:
            self._handle.close()

    def __enter__(self) -> Map:
        return self

    def __exit__(self, *_: object) -> None:
        self.close()

    def _repr_png_(self) -> tuple[bytes, dict[str, int]]:
        return self.render()._repr_png_()

    # Pictures

    def render(self) -> Picture:
        """Fetches what the view needs and is not here yet, and draws it."""
        with self._lock:
            # By now what was missing may have come, and whatever moves has arrived.
            self._now += _LONG
            self._missing = {}
            self._load()
            width, height, scale = self._size
            wide, high = _library.pixels(width, height, scale)
            data = self._handle.draw(self._now, wide, high)
            if self._state()["moving"]:
                # What has just come fades in from there on.
                self._now += _LONG
                data = self._handle.draw(self._now, wide, high)
            return Picture(wide, high, scale, data, dict(self._missing))

    def resize(self, width: int, height: int, scale: float | None = None) -> None:
        """Gives the pictures another size in CSS pixels, and another `scale` if there is one."""
        with self._lock:
            size = (_library.whole(width), _library.whole(height), self._size[2] if scale is None else float(scale))
            self._handle.size(*size)
            self._size = size

    # Where it is looked at from

    @property
    def view(self) -> View:
        s = self._state()
        return View((s["lng"], s["lat"]), s["zoom"], s["bearing"], s["pitch"], s["roll"])

    def jump_to(
        self,
        *,
        center: Sequence[float] | None = None,
        zoom: float | None = None,
        bearing: float | None = None,
        pitch: float | None = None,
        roll: float | None = None,
    ) -> None:
        """Looks at the map from elsewhere. What is left out stays."""
        with self._lock:
            old = self.view
            lng, lat = old.center if center is None else _pair(center)
            rest = [b if a is None else a for a, b in zip((zoom, bearing, pitch, roll), old[1:])]
            self._handle.look(lng, lat, *rest)

    def fit_bounds(self, bounds: Sequence[float], *, padding: float = 20.0, max_zoom: float | None = None) -> None:
        """Goes to where all of `bounds`, which is west, south, east and north, is in view, turned and tilted as the map is,
        with `padding` CSS pixels left at every edge, and no closer than `max_zoom`."""
        if len(bounds) != 4:
            raise ValueError("bounds are west, south, east and north")
        with self._lock:
            lng, lat, zoom, *rest = _library.fit(*self._camera(), bounds, padding)[:6]
            self._handle.look(lng, lat, zoom if max_zoom is None else min(zoom, max_zoom), *rest)

    def project(self, place: Sequence[float]) -> tuple[float, float] | None:
        """Where the ground at a longitude and latitude is in the view, in CSS pixels from its top left. `None` if that is
        behind the camera or the globe. Hills are not taken into account."""
        return _library.spot(*self._camera(), *_pair(place))

    def unproject(self, point: Sequence[float]) -> tuple[float, float] | None:
        """The longitude and latitude at a point of the view, or `None` for the sky."""
        return _library.place(*self._camera(), *_pair(point))

    # What is on it

    def features_at(self, x: float, y: float, *, layers: Iterable[str] | None = None, reach: float = 3.0) -> list[dict[str, Any]]:
        """What is drawn within `reach` CSS pixels of a point of the view, as GeoJSON features, topmost first. With `layers`,
        only what those draw."""
        x, y, reach = _library.finite(x, y, reach)
        return self._find({"x": x, "y": y, "reach": reach}, layers) or []

    def features_in(self, area: Sequence[float] | None = None, *, layers: Iterable[str] | None = None) -> list[dict[str, Any]]:
        """The same for all that is in an area of the view, which is left, top, right and bottom, or in all of it. A feature
        that is in several tiles comes several times, each time as what of it is in one."""
        if area is not None and len(area) != 4:
            raise ValueError("an area is left, top, right and bottom")
        return self._find({} if area is None else {"area": _library.finite(*area)}, layers) or []

    def cluster(self, source: str, id: int, *, limit: int = 10, offset: int = 0) -> dict[str, Any] | None:
        """Of a group of points, by the `cluster_id` among its properties: from which `zoom` on it is shown as several, and
        the `points` in it. `None` if there is no such group."""
        found: dict[str, Any] | None = self._find({"source": source, "cluster": id, "limit": limit, "offset": offset}, None)
        return found

    # The style

    def change(self, do: str, **what: Any) -> None:
        """Changes the style: `change("set_zoom_range", layer="roads", least=5)`. docs/python.md has all there are."""
        # Shapes of shapely and others say what they are in GeoJSON.
        wrong = self._handle.change(_json({"do": do, **{k: v for k, v in what.items() if v is not None}}))
        if wrong:
            raise StyleError(without_keys(wrong))

    def add_source(self, source: str, value: Mapping[str, Any]) -> None:
        """Adds a source, as it is in a style: `{"type": "geojson", "data": ...}`."""
        self.change("add_source", source=source, value=value)

    def remove_source(self, source: str) -> None:
        self.change("remove_source", source=source)

    def set_data(self, source: str, data: Any) -> None:
        """Gives a GeoJSON source other data: a dictionary, an address, or anything with a `__geo_interface__`."""
        self.change("set_data", source=source, value=data)

    def add_layer(self, layer: Mapping[str, Any], *, before: str | None = None) -> None:
        """Adds a layer, as it is in a style, on top or below the layer `before`."""
        self.change("add_layer", value=layer, before=before)

    def remove_layer(self, layer: str) -> None:
        self.change("remove_layer", layer=layer)

    def set_filter(self, layer: str, filter: Sequence[Any] | None) -> None:
        """Has a layer show only what `filter` lets through, or all with `None`."""
        self.change("set_filter", layer=layer, value=filter)

    def set_property(self, layer: str, key: str, value: Any) -> None:
        """Sets what is in `paint` or `layout` of a layer: `set_property("water", "fill-color", "#9ebdff")`. With `None` it is
        as if the style had never said."""
        self.change("set_property", layer=layer, key=key, value=value)

    def add_image(self, name: str, image: bytes, **options: Any) -> None:
        """Has a PNG, JPEG or WebP be the icon `name` for symbols and patterns. `options` are as in the index of a sprite:
        `pixelRatio`, `sdf`, `stretchX`, `stretchY` and `content`."""
        wrong = self._handle.image(name, image, _json(options))
        if wrong:
            raise StyleError(wrong)

    @property
    def attribution(self) -> str:
        """Whom the sources ask to name, without links. It is not on the picture: show it beside."""
        credit: str = self._state()["credit"]
        return credit

    @property
    def notes(self) -> list[str]:
        """What in the style, or of what it names, cannot be used."""
        return [without_keys(note) for note in self._state()["notes"]]

    # Inside

    def _state(self) -> dict[str, Any]:
        state: dict[str, Any] = json.loads(self._handle.state())
        return state

    def _camera(self) -> tuple[list[float], float]:
        with self._lock:
            s = self._state()
            return [s["lng"], s["lat"], s["zoom"], s["bearing"], s["pitch"], s["roll"], *self._size[:2]], s["round"]

    def _find(self, what: dict[str, Any], layers: Iterable[str] | None) -> Any:
        if layers is not None:
            if isinstance(layers, str):
                raise TypeError("layers is a list of names")
            what["layers"] = list(layers)
        with self._lock:
            self._load()
            return json.loads(self._handle.find(_json(what)))

    def _load(self) -> None:
        """Gets what the view needs. What that is depends on what has come, so it goes on until nothing is left."""
        end = time.monotonic() + self._timeout
        names = self._handle.asks(self._now)
        if names:
            pool = ThreadPoolExecutor(self._at_once, thread_name_prefix="blood-map")
            waiting: dict[Future[bytes | None], str] = {}
            try:
                while names or waiting:
                    for address in names:
                        waiting[pool.submit(self._get, address, end)] = address
                    done, _ = wait(waiting, max(end - time.monotonic(), 0.0), FIRST_COMPLETED)
                    if not done:
                        for address in waiting.values():
                            self._missing[without_query(address)] = f"it took longer than {self._timeout:g} s"
                        break
                    for f in done:
                        self._give(waiting[f], f)
                        del waiting[f]
                    while self._handle.take():
                        pass
                    names = self._handle.asks(self._now)
            finally:
                pool.shutdown(wait=False, cancel_futures=True)
                self._give_up(list(waiting.values()))
        if self._missing and not self._partial:
            raise IncompleteError(self._missing)

    def _give_up(self, names: list[str]) -> None:
        """Has the library know that these are not coming, and whatever it asks for then. It does again in the next picture,
        but only if it was asked once more after that."""
        while names:
            for address in names:
                self._handle.give(address, None, 0)
            while self._handle.take():
                pass
            names = self._handle.asks(self._now)

    def _give(self, address: str, got: Future[bytes | None]) -> None:
        try:
            data = got.result()
        except FetchError as e:
            self._missing[without_query(address)] = str(e)
            # The library takes some answers for final, and would not ask again in the next picture.
            self._handle.give(address, None, 0)
        else:
            self._handle.give(address, data, 404 if data is None else 200)

    def _get(self, address: str, end: float) -> bytes | None:
        """What is at `address`, which a style may have thought up. On a thread of its own."""
        if address.startswith(_FONT):
            return self._font(address[len(_FONT) :])
        if address[:5].lower() == "data:":
            return data_of(address)
        if self._files and ("://" not in address or address.startswith("file://")):
            return self._files(address)
        for pause in (0.5, 1.5, None):
            try:
                try:
                    data = self._fetch(address)
                except OSError as e:
                    raise FetchError(str(e) or type(e).__name__) from e
                if data is None:
                    return None
                if not isinstance(data, (bytes, bytearray, memoryview)):
                    raise TypeError(f"fetch gives back bytes or None, not {type(data).__name__}")
                if len(data) > MOST:
                    raise FetchError(f"it has more than {MOST} bytes", 413)
                return bytes(data)
            except FetchError as e:
                if pause is None or e.status not in _AGAIN or time.monotonic() + pause > end:
                    raise
            time.sleep(pause)
        raise AssertionError

    def _font(self, path: str) -> bytes | None:
        """A font of the computer, or one that was named. The library says which, and this still looks."""
        if self._named is not None and path not in self._named or not path.lower().endswith((".ttf", ".ttc", ".otf")):
            return None
        try:
            return read_file(path, _MOST_FONT)
        except FetchError:
            # There are others.
            return None


_http: Http | None = None


def _from_the_web(address: str) -> bytes | None:
    """What gets things for maps without a `fetch`. It is made when it is needed: on a Mac, Python looks up the proxies of the
    system for it, which ends a process that was forked from another one."""
    global _http
    if _http is None:
        _http = Http()
    return _http(address)


def _pair(of: Sequence[float]) -> list[float]:
    if len(of) != 2:
        raise ValueError("a place is a longitude and a latitude, and a point is x and y")
    return _library.finite(*of)


def _json(what: Any) -> str:
    def other(o: Any) -> Any:
        if hasattr(o, "__geo_interface__"):
            return o.__geo_interface__
        if hasattr(o, "tolist"):
            # Numbers and arrays of numpy.
            return o.tolist()
        if isinstance(o, Mapping):
            return dict(o)
        raise TypeError(f"{type(o).__name__} cannot be part of a style")

    return json.dumps(what, allow_nan=False, default=other)
