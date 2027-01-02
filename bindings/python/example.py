"""A server of map pictures, with nothing but blood_map and what comes with Python.

    python example.py [STYLE]

Then http://localhost:8000/126.978,37.5665,14/800x600.png is a map of Seoul, and with @2x.png it has twice the pixels.
"""

import re
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from queue import Queue

import blood_map

STYLE = sys.argv[1] if len(sys.argv) > 1 else "https://tiles.openfreemap.org/styles/liberty"
PATH = re.compile(r"/(-?\d{1,3}(?:\.\d+)?),(-?\d{1,2}(?:\.\d+)?),(\d{1,2}(?:\.\d+)?)/(\d{1,4})x(\d{1,4})(@2x)?\.png")

# A map keeps its tiles, so the next picture is there sooner than the first. While one waits for the network the others draw.
maps: "Queue[blood_map.Map]" = Queue()
for _ in range(4):
    maps.put(blood_map.Map(STYLE))


class Pictures(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        asked = PATH.fullmatch(self.path)
        if not asked:
            return self.send_error(404)
        lng, lat, zoom = map(float, asked.group(1, 2, 3))
        width, height = map(int, asked.group(4, 5))
        if not (1 <= width <= 1280 and 1 <= height <= 1280):
            return self.send_error(400, "A side has 1 to 1280 pixels")
        m = maps.get()
        try:
            m.resize(width, height, 2 if asked[6] else 1)
            m.jump_to(center=(lng, lat), zoom=zoom)
            png = m.render().png()
        except blood_map.IncompleteError as e:
            self.log_error("%s", e)
            return self.send_error(502)
        finally:
            maps.put(m)
        self.send_response(200)
        self.send_header("Content-Type", "image/png")
        self.send_header("Content-Length", str(len(png)))
        self.end_headers()
        self.wfile.write(png)


if __name__ == "__main__":
    print("http://localhost:8000/126.978,37.5665,14/800x600.png")
    ThreadingHTTPServer(("localhost", 8000), Pictures).serve_forever()
