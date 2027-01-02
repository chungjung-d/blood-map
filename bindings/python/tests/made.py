"""Data to test with, and how to read the pictures of the program."""

import json
import os
import struct
import zlib

from blood_map import Picture

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
STYLE = os.path.join(ROOT, "programs", "embed", "style.json")


def _number(n: int) -> bytes:
    out = bytearray()
    while n > 127:
        out.append(n & 127 | 128)
        n >>= 7
    return bytes([*out, n])


def _field(number: int, what: "int | bytes") -> bytes:
    if isinstance(what, int):
        return _number(number << 3) + _number(what)
    return _number(number << 3 | 2) + _number(len(what)) + what


def vector_tile(x: int, y: int) -> bytes:
    """A tile with a square in it, in the layer `ground`, whose `kind` is 0 or 1 as on a chessboard."""

    def zig(n: int) -> bytes:
        return _number(n << 1 if n >= 0 else -n * 2 - 1)

    low, high = 512, 3584
    steps = _number(1 << 3 | 1) + zig(low) + zig(low) + _number(3 << 3 | 2)
    for dx, dy in ((high - low, 0), (0, high - low), (low - high, 0)):
        steps += zig(dx) + zig(dy)
    steps += _number(1 << 3 | 7)
    feature = _field(1, x * 1000 + y) + _field(2, _number(0) + _number(0)) + _field(3, 3) + _field(4, steps)
    layer = _field(15, 2) + _field(1, b"ground") + _field(2, feature) + _field(3, b"kind") + _field(4, _field(4, (x + y) % 2)) + _field(5, 4096)
    return _field(3, layer)


def raster_tile(x: int, y: int) -> bytes:
    size = 64
    row = b"".join(bytes([i * 4, x * 60 % 256, y * 60 % 256, 255]) for i in range(size))
    return Picture(size, size, 1, row * size).png()


def directory(at: str) -> str:
    """Fills a directory with a style that has a bit of everything, and gives back the name of the style."""

    def put(name: str, data: bytes) -> None:
        path = os.path.join(at, *name.split("/"))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)

    for z in range(4):
        for x in range(1 << z):
            for y in range(1 << z):
                put(f"ground/{z}/{x}/{y}.pbf", vector_tile(x, y))
                put(f"photo/{z}/{x}/{y}.png", raster_tile(x, y))
    points = [{"type": "Feature", "properties": {"name": f"Stop {i}"}, "geometry": {"type": "Point", "coordinates": [i * 7 - 60, i * 5 - 40]}} for i in range(18)]
    put("stops.geojson", json.dumps({"type": "FeatureCollection", "features": points}).encode())
    dot = b"".join(bytes([200, 30, 60, 255 if (x - 7.5) ** 2 + (y - 7.5) ** 2 < 50 else 0]) for y in range(16) for x in range(16))
    for name in ("icons.png", "icons@2x.png"):
        put(name, Picture(16, 16, 1, dot).png())
    for name in ("icons.json", "icons@2x.json"):
        put(name, json.dumps({"dot": {"x": 0, "y": 0, "width": 16, "height": 16, "pixelRatio": 2 if "@" in name else 1}}).encode())
    style = {
        "version": 8,
        "center": [10, 20],
        "zoom": 2,
        "sprite": "icons",
        "sources": {
            "photo": {"type": "raster", "tiles": ["photo/{z}/{x}/{y}.png"], "tileSize": 256, "maxzoom": 3},
            "ground": {"type": "vector", "tiles": ["ground/{z}/{x}/{y}.pbf"], "maxzoom": 3, "attribution": "Made up"},
            "stops": {"type": "geojson", "data": "stops.geojson"},
            "groups": {"type": "geojson", "data": "stops.geojson", "cluster": True, "clusterRadius": 80},
        },
        "layers": [
            {"id": "photo", "type": "raster", "source": "photo"},
            {"id": "ground", "type": "fill", "source": "ground", "source-layer": "ground", "filter": ["==", ["get", "kind"], 1], "paint": {"fill-color": "#206040", "fill-opacity": 0.6}},
            {"id": "groups", "type": "circle", "source": "groups", "filter": ["has", "point_count"], "paint": {"circle-radius": 14, "circle-color": "#ffcc00"}},
            {"id": "stops", "type": "symbol", "source": "stops", "layout": {"icon-image": "dot", "text-field": ["get", "name"], "text-offset": [0, 1.2], "text-size": 13}},
        ],
    }
    put("style.json", json.dumps(style).encode())
    return os.path.join(at, "style.json")


def read_png(path: str) -> Picture:
    """A PNG with three or four bytes a pixel, whichever way its rows are packed."""
    with open(path, "rb") as f:
        png = f.read()
    at, parts, width, height, step = 8, [], 0, 0, 0
    while at < len(png):
        size, kind = struct.unpack(">I4s", png[at : at + 8])
        body = png[at + 8 : at + 8 + size]
        if kind == b"IHDR":
            width, height, depth, color = struct.unpack(">IIBB", body[:10])
            assert depth == 8
            step = {2: 3, 6: 4}[color]
        elif kind == b"IDAT":
            parts.append(body)
        at += size + 12
    packed = zlib.decompress(b"".join(parts))
    size = width * step
    above, out = bytearray(size), bytearray()
    for y in range(height):
        how, row = packed[y * (size + 1)], bytearray(packed[y * (size + 1) + 1 : (y + 1) * (size + 1)])
        for i in range(size) if how else ():
            left, up, both = (row[i - step], above[i], above[i - step]) if i >= step else (0, above[i], 0)
            a, b, c = abs(up - both), abs(left - both), abs(left + up - 2 * both)
            row[i] = row[i] + (left, up, left + up >> 1, left if a <= b and a <= c else up if b <= c else both)[how - 1] & 255
        above = row
        out += row
    if step == 3:
        full = bytearray(b"\xff" * (width * height * 4))
        for i in range(3):
            full[i::4] = out[i::3]
        out = full
    return Picture(width, height, 1, bytes(out))


def differs(a: Picture, b: Picture) -> int:
    """How many pixels of two pictures are not the same."""
    assert (a.width, a.height) == (b.width, b.height), (a, b)
    return 0 if a.data == b.data else sum(a.data[i : i + 4] != b.data[i : i + 4] for i in range(0, len(a.data), 4))
