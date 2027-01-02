"""The calls of the library. Memory is handed over in this file and nowhere else.

What goes in is `bytes`, whose length goes with them, and the library copies it before a call returns. What comes out is
written into buffers that are made here, as large as the library was asked for. Numbers are checked before they become
those of C, which would cut them off without a word.
"""

from __future__ import annotations

import ctypes
import math
import operator
import os
import platform
import sys
import threading
import weakref
from ctypes import c_char_p, c_double, c_int32, c_size_t, c_ubyte, c_uint32, c_uint64
from typing import Any, Sequence

#: The edition of the calls that this was written for.
ABI = 1

#: What can be drawn at once, on a side and in all. That many pixels take 256 MiB.
MOST_SIDE = 16384
MOST_PIXELS = 1 << 26

#: No text is longer than this, in or out.
MOST_TEXT = 1 << 30


class LibraryError(RuntimeError):
    """The library cannot be used here, or something went wrong inside it."""


_IN = [c_char_p, c_size_t]
_OUT = [ctypes.POINTER(c_ubyte), c_size_t]
_NUMBERS = [ctypes.POINTER(c_double), c_size_t]

_CALLS: dict[str, tuple[Any, list[Any]]] = {
    "blood_last_trap_code": (c_int32, []),
    "blood_last_trap_msg": (c_char_p, []),
    "map_abi": (c_uint32, []),
    "map_new": (c_uint64, [*_IN, *_IN]),
    "map_free": (None, [c_uint64]),
    "map_size": (None, [c_uint64, c_uint32, c_uint32, c_double]),
    "map_look": (None, [c_uint64, *[c_double] * 6]),
    "map_asks": (c_uint32, [c_uint64, c_double]),
    "map_give": (None, [c_uint64, *_IN, *_IN, c_uint32]),
    "map_take": (c_uint32, [c_uint64]),
    "map_draw": (c_uint32, [c_uint64, c_double, c_uint32, *_OUT]),
    "map_state": (c_uint32, [c_uint64]),
    "map_find": (c_uint32, [c_uint64, *_IN]),
    "map_change": (c_uint32, [c_uint64, *_IN]),
    "map_image": (c_uint32, [c_uint64, *_IN, *_IN, *_IN]),
    "map_answer": (None, [c_uint64, *_OUT]),
    "view_fit": (None, [*_NUMBERS, *[c_double] * 6]),
    "view_place": (c_uint32, [*_NUMBERS, c_double, c_double, c_double, *_NUMBERS]),
    "view_spot": (c_uint32, [*_NUMBERS, c_double, c_double, c_double, *_NUMBERS]),
}

#: What the library is built to use of a processor with the instructions of x86-64, as Linux calls it.
_X64 = {"avx2", "bmi1", "bmi2", "fma", "f16c", "movbe", "abm"}

_library: ctypes.CDLL | None = None
_loading = threading.Lock()


def _place() -> str:
    """Where the library is: beside this file, or where `BLOODMAP_LIBRARY` says."""
    given = os.environ.get("BLOODMAP_LIBRARY")
    if given:
        return os.path.abspath(given)
    name = {"darwin": "libbloodmap.dylib", "linux": "libbloodmap.so", "win32": "bloodmap.dll"}.get(sys.platform)
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), name or "")
    if not name or not os.path.isfile(path):
        raise LibraryError(
            f"there is no library for {sys.platform} on {platform.machine()} here; it comes with the wheels for macOS on "
            "Apple silicon, for Linux with glibc on x86_64 and aarch64 and for Windows on x86_64, or BLOODMAP_LIBRARY can name one"
        )
    return path


def _lacks() -> set[str]:
    """What this processor is without. Calling the library would end the program then, so it is not even loaded."""
    if platform.machine() not in ("x86_64", "AMD64"):
        return set()
    if sys.platform == "win32":
        # PF_AVX2_INSTRUCTIONS_AVAILABLE
        return set() if ctypes.windll.kernel32.IsProcessorFeaturePresent(40) else {"avx2"}
    try:
        with open("/proc/cpuinfo", encoding="ascii", errors="replace") as f:
            return _lacking(f.read(1 << 16))
    except OSError:
        return set()


def _lacking(about: str) -> set[str]:
    """The same from what Linux says `about` its processors."""
    said: dict[str, str] = {}
    for line in about.splitlines():
        name, _, what = line.partition(":")
        said.setdefault(name.strip(), what.strip())
    # In containers on a Mac, Apple's translator has all of it and keeps some to itself.
    if "flags" not in said or said.get("vendor_id") == "VirtualApple":
        return set()
    return _X64 - set(said["flags"].split())


def library() -> ctypes.CDLL:
    """The library, which is loaded when it is first needed."""
    global _library
    with _loading:
        if _library is None:
            path = _place()
            if lacks := _lacks():
                raise LibraryError(f"this processor is without {', '.join(sorted(lacks))}, which the library needs")
            try:
                lib = ctypes.CDLL(path)
                for name, (result, arguments) in _CALLS.items():
                    call = getattr(lib, name)
                    call.restype = result
                    call.argtypes = arguments
            except (OSError, AttributeError) as e:
                raise LibraryError(f"the library cannot be used: {e}") from None
            if (abi := lib.map_abi()) != ABI:
                raise LibraryError(f"{path} has edition {abi} of its calls, and this needs edition {ABI}")
            _library = lib
        return _library


def _wrong(lib: ctypes.CDLL) -> str | None:
    """What went wrong in the last call of this thread, if anything did."""
    if lib.blood_last_trap_code() == 0:
        return None
    return (lib.blood_last_trap_msg() or b"").decode("utf-8", "replace") or "something went wrong in the library"


def _text(s: str | bytes) -> tuple[bytes, int]:
    b = s.encode("utf-8") if isinstance(s, str) else s
    if type(b) is not bytes:
        raise TypeError(f"bytes are needed, not {type(b).__name__}")
    if len(b) > MOST_TEXT:
        raise ValueError("that is too much at once")
    return b, len(b)


def finite(*numbers: float) -> list[float]:
    """These as floats, all of which have to be finite."""
    out = [float(n) for n in numbers]
    if not all(map(math.isfinite, out)):
        raise ValueError("a number is not finite")
    return out


def whole(n: int) -> int:
    """This as a whole number, also if it is one of numpy's. `True` is none."""
    if isinstance(n, bool):
        raise TypeError("a whole number is needed")
    return operator.index(n)


def _doubles(numbers: Sequence[float]) -> tuple[Any, int]:
    return (c_double * len(numbers))(*finite(*numbers)), len(numbers)


def pixels(width: int, height: int, scale: float) -> tuple[int, int]:
    """How many pixels wide and high a picture of `width` by `height` at `scale` is, if it can be drawn."""
    width, height, (scale,) = whole(width), whole(height), finite(scale)
    if width < 1 or height < 1 or not 0 < scale <= 16:
        raise ValueError("a picture is at least 1 by 1, and its scale above 0 and at most 16")
    # As the library rounds, which goes up at a half.
    w, h = (max(math.floor(side * scale + 0.5), 1) for side in (width, height))
    if max(width, height, w, h) > MOST_SIDE or w * h > MOST_PIXELS:
        raise ValueError(f"{w} by {h} pixels are more than can be drawn at once: {MOST_SIDE} on a side, {MOST_PIXELS} in all")
    return w, h


def _free(handle: int) -> None:
    library().map_free(handle)


class Handle:
    """A map in the library. One thread at a time gets at it, others wait.

    When something goes wrong inside, the map is gone, and every call from there on says so.
    """

    def __init__(self, address: str, options: str) -> None:
        lib = library()
        self._lock = threading.RLock()
        self._why = "the map is closed"
        self._handle: int = lib.map_new(*_text(address), *_text(options))
        if (why := _wrong(lib)) or not self._handle:
            self._handle = 0
            raise LibraryError(why or "there is no room for another map")
        self._end = weakref.finalize(self, _free, self._handle)

    def close(self) -> None:
        with self._lock:
            self._handle = 0
            self._end()

    def _call(self, name: str, *arguments: Any) -> Any:
        with self._lock:
            if not self._handle:
                raise LibraryError(self._why)
            lib = library()
            result = getattr(lib, name)(self._handle, *arguments)
            # Of the same thread, and before it calls anything else.
            if why := _wrong(lib):
                self._why = f"the map is gone, as something went wrong in the library: {why}"
                self.close()
                raise LibraryError(self._why)
            return result

    def _said(self, name: str, *arguments: Any) -> str:
        """What a call says that answers with how long that is. Nobody gets in between the two."""
        with self._lock:
            n = self._call(name, *arguments)
            if n > MOST_TEXT:
                raise LibraryError("the library has too much to say")
            room = (c_ubyte * n)()
            self._call("map_answer", room, n)
            return bytes(room).decode("utf-8", "replace")

    def size(self, width: int, height: int, scale: float) -> None:
        pixels(width, height, scale)
        self._call("map_size", whole(width), whole(height), *finite(scale))

    def look(self, lng: float, lat: float, zoom: float, bearing: float, pitch: float, roll: float) -> None:
        self._call("map_look", *finite(lng, lat, zoom, bearing, pitch, roll))

    def asks(self, now: float) -> list[str]:
        return [address for address in self._said("map_asks", *finite(now)).split("\n") if address]

    def give(self, address: str, data: bytes | None, status: int) -> None:
        if not 0 <= status <= 999:
            raise ValueError(f"{status} is no status")
        self._call("map_give", *_text(address), *_text(data or b""), status)

    def take(self) -> bool:
        return bool(self._call("map_take"))

    def draw(self, now: float, width: int, height: int) -> bytes:
        """A picture of so many pixels, four bytes each, which has to be the size of the map."""
        if not (1 <= width <= MOST_SIDE and 1 <= height <= MOST_SIDE and width * height <= MOST_PIXELS):
            raise ValueError("a picture of that size cannot be drawn")
        room = bytearray(width * height * 4)
        drawn = self._call("map_draw", *finite(now), 0, (c_ubyte * len(room)).from_buffer(room), len(room))
        if drawn != 1:
            raise LibraryError("there is no style yet, or the map has another size")
        return bytes(room)

    def state(self) -> str:
        return self._said("map_state")

    def find(self, what: str) -> str:
        return self._said("map_find", *_text(what))

    def change(self, what: str) -> str:
        return self._said("map_change", *_text(what))

    def image(self, name: str, data: bytes, options: str) -> str:
        return self._said("map_image", *_text(name), *_text(data), *_text(options))


def fit(cam: Sequence[float], round: float, edges: Sequence[float], room: float) -> list[float]:
    """The camera `cam`, which is longitude, latitude, zoom, bearing, pitch, roll, width and height, with all between the
    west, south, east and north of `edges` in view."""
    lib = library()
    west, south, east, north = finite(*edges)
    numbers, n = _doubles(_camera(cam))
    lib.view_fit(numbers, n, *finite(round), west, south, east, north, *finite(room))
    if why := _wrong(lib):
        raise LibraryError(why)
    return list(numbers)


def place(cam: Sequence[float], round: float, x: float, y: float) -> tuple[float, float] | None:
    """The longitude and latitude at a point of the view, unless that is sky."""
    return _two("view_place", cam, round, x, y)


def spot(cam: Sequence[float], round: float, lng: float, lat: float) -> tuple[float, float] | None:
    """Where in the view a longitude and latitude are, unless that is behind the camera or the globe."""
    return _two("view_spot", cam, round, lng, lat)


def _camera(cam: Sequence[float]) -> Sequence[float]:
    if len(cam) != 8:
        raise ValueError("a camera is eight numbers")
    return cam


def _two(name: str, cam: Sequence[float], round: float, a: float, b: float) -> tuple[float, float] | None:
    lib = library()
    numbers, n = _doubles(_camera(cam))
    out = (c_double * 2)()
    found = getattr(lib, name)(numbers, n, *finite(round, a, b), out, 2)
    if why := _wrong(lib):
        raise LibraryError(why)
    return (out[0], out[1]) if found == 1 else None
