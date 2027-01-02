"""A picture, and how it becomes a PNG."""

from __future__ import annotations

import os
import struct
import zlib
from dataclasses import dataclass, field
from typing import Any, Mapping


@dataclass(frozen=True, repr=False)
class Picture:
    """A picture of a map. Notebooks show it, and `numpy.asarray` makes an array of it, height by width by 4."""

    #: In pixels.
    width: int
    height: int
    #: How many pixels there are to one of CSS.
    scale: float
    #: Red, green, blue and alpha, a byte each, from the top left. Colours are not multiplied by their alpha.
    data: bytes
    #: What could not be fetched, and why. Empty, unless the map takes that.
    missing: Mapping[str, str] = field(default_factory=dict)

    def __post_init__(self) -> None:
        if len(self.data) != self.width * self.height * 4:
            raise ValueError("a picture has four bytes for every pixel")

    def __repr__(self) -> str:
        return f"<Picture, {self.width} by {self.height} pixels>"

    def png(self, level: int = 1) -> bytes:
        """It as a PNG. A higher `level`, up to 9, takes longer and makes that a little smaller."""
        kind, step, data = 6, 4, self.data
        if data[3::4].count(b"\xff") == self.width * self.height:
            # Nothing is clear, so nobody needs to be told.
            kind, step = 2, 3
            dense = bytearray(self.width * self.height * 3)
            for i in range(3):
                dense[i::3] = data[i::4]
            data = bytes(dense)
        row = self.width * step
        rows = b"".join(b"\0" + data[at : at + row] for at in range(0, len(data), row))

        def part(name: bytes, body: bytes) -> bytes:
            return struct.pack(">I", len(body)) + name + body + struct.pack(">I", zlib.crc32(name + body))

        head = struct.pack(">IIBBBBB", self.width, self.height, 8, kind, 0, 0, 0)
        return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", head) + part(b"IDAT", zlib.compress(rows, level)) + part(b"IEND", b"")

    def save(self, path: str | os.PathLike[str]) -> None:
        """Writes it to a file as a PNG."""
        with open(path, "wb") as f:
            f.write(self.png())

    def _repr_png_(self) -> tuple[bytes, dict[str, int]]:
        return self.png(), {"width": round(self.width / self.scale), "height": round(self.height / self.scale)}

    @property
    def __array_interface__(self) -> dict[str, Any]:
        return {"version": 3, "shape": (self.height, self.width, 4), "typestr": "|u1", "data": self.data}
