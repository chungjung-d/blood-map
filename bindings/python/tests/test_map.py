"""python -m unittest discover bindings/python/tests

It takes the library, from a wheel or named by `BLOODMAP_LIBRARY`, and no network. With the program `blood-map` in
`BLOODMAP_PROGRAM` the pictures are compared with those of the program.
"""

import json
import math
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
from concurrent.futures import ThreadPoolExecutor

import blood_map
from blood_map import _library
from made import STYLE, differs, directory, read_png

PROGRAM = os.environ.get("BLOODMAP_PROGRAM")
PLAIN = {"version": 8, "center": [0, 0], "zoom": 1, "sources": {}, "layers": [{"id": "sea", "type": "background", "paint": {"background-color": "#336699"}}]}


def read(path):
    with open(path, "rb") as f:
        return f.read()


def square(west, south, east, north):
    return {"type": "Polygon", "coordinates": [[[west, south], [east, south], [east, north], [west, north], [west, south]]]}


class Made(unittest.TestCase):
    """With a directory that has a style and its data."""

    def setUp(self):
        made = tempfile.TemporaryDirectory()
        self.addCleanup(made.cleanup)
        self.at = os.path.realpath(made.name)
        self.style = directory(self.at)

    def map(self, style=None, **how):
        m = blood_map.Map(self.style if style is None else style, **{"width": 400, "height": 300, "scale": 1, **how})
        self.addCleanup(m.close)
        return m


@unittest.skipUnless(PROGRAM, "BLOODMAP_PROGRAM does not name the program")
class SameAsTheProgram(Made):
    def compare(self, style, size=(400, 300), scale=1, **view):
        out = os.path.join(self.at, "program.png")
        words = [PROGRAM, "--style", style, "--size", "%dx%d" % size, "--scale", str(scale), "-o", out]
        for name, value in view.items():
            words += ["--" + name, ",".join(map(str, value)) if name == "center" else str(value)]
        subprocess.run(words, check=True, capture_output=True, cwd=self.at)
        picture = self.map(style, width=size[0], height=size[1], scale=scale, **view).render()
        self.assertEqual(differs(picture, read_png(out)), 0)
        self.assertEqual(picture.missing, {})
        # It is no comparison if there is nothing on them.
        self.assertGreater(len({picture.data[i : i + 4] for i in range(0, len(picture.data), 4)}), 100)

    def test_style_of_the_repository(self):
        self.compare(STYLE, scale=2)

    def test_tiles_icons_and_letters(self):
        self.compare(self.style)

    def test_from_elsewhere(self):
        self.compare(self.style, size=(333, 257), scale=1.5, center=(-20.5, 31.25), zoom=2.7, bearing=33, pitch=50)


class Pictures(Made):
    def test_picture(self):
        p = self.map(PLAIN, width=30, height=20, scale=1.5).render()
        self.assertEqual((p.width, p.height, p.scale, len(p.data)), (45, 30, 1.5, 45 * 30 * 4))
        self.assertEqual(p.data[:4], bytes([0x33, 0x66, 0x99, 255]))
        png, size = p._repr_png_()
        self.assertEqual((png[:8], size), (b"\x89PNG\r\n\x1a\n", {"width": 30, "height": 20}))
        p.save(os.path.join(self.at, "a.png"))
        self.assertEqual(read_png(os.path.join(self.at, "a.png")).data, p.data)

    def test_clear_picture(self):
        style = {**PLAIN, "layers": [{"id": "half", "type": "background", "paint": {"background-color": "rgba(255, 0, 0, 0.5)"}}]}
        p = self.map(style, width=8, height=8).render()
        self.assertEqual(p.data[:3], b"\xff\0\0")
        self.assertIn(p.data[3], (127, 128))
        self.assertEqual(self.map({**PLAIN, "layers": []}, width=8, height=8).render().data, bytes(256))
        p.save(os.path.join(self.at, "a.png"))
        self.assertEqual(read_png(os.path.join(self.at, "a.png")).data, p.data)

    def test_numpy(self):
        try:
            import numpy
        except ImportError:
            self.skipTest("numpy is not here")
        p = self.map(width=40, height=30).render()
        a = numpy.asarray(p)
        self.assertEqual((a.shape, a.dtype), ((30, 40, 4), numpy.uint8))
        self.assertEqual(a.tobytes(), p.data)
        m = self.map(PLAIN, width=numpy.int64(40), height=numpy.int32(30), scale=numpy.float32(1), zoom=numpy.float64(1))
        m.add_source("land", {"type": "geojson", "data": {"type": "LineString", "coordinates": numpy.array([[-90, 0], [90, 0]])}})
        m.add_layer({"id": "land", "type": "line", "source": "land", "paint": {"line-width": numpy.int64(9), "line-color": "#f00"}})
        self.assertEqual(numpy.asarray(m.render())[15, 20].tolist(), [255, 0, 0, 255])

    def test_the_way_there_does_not_matter(self):
        """A picture is the same whether the map was elsewhere before, or had another style."""
        m = self.map()
        first = m.render()
        self.assertEqual(differs(m.render(), first), 0)
        m.jump_to(center=(-50, -30), zoom=3, pitch=40)
        there = m.render()
        self.assertEqual(differs(there, self.map(center=(-50, -30), zoom=3, pitch=40).render()), 0)
        m.set_property("ground", "fill-color", "#ff0000")
        red = m.render()
        self.assertGreater(differs(red, there), 1000)
        other = json.loads(read(self.style))
        other["layers"][1]["paint"]["fill-color"] = "#ff0000"
        with open(os.path.join(self.at, "red.json"), "w") as f:
            json.dump(other, f)
        self.assertEqual(differs(red, self.map(os.path.join(self.at, "red.json"), center=(-50, -30), zoom=3, pitch=40).render()), 0)
        m.resize(200, 100, 2)
        self.assertEqual((m.render().width, m.render().height), (400, 200))

    def test_sizes(self):
        for width, height, scale in ((0, 1, 1), (-1, 1, 1), (1, 2**40, 1), (16385, 1, 1), (16384, 16384, 1), (9000, 10, 2), (1, 1, 0), (1, 1, -1), (1, 1, 17), (1, 1, math.nan), (1, 1, math.inf)):
            with self.subTest(width=width, height=height, scale=scale), self.assertRaises(ValueError):
                self.map(PLAIN, width=width, height=height, scale=scale)
        m = self.map(PLAIN)
        for width in (1.5, "4", None, True):
            with self.subTest(width=width), self.assertRaises(TypeError):
                m.resize(width, 1)
        self.assertEqual(m.render().width, 400)
        m.resize(1, 1, 0.01)
        self.assertEqual(len(m.render().data), 4)


class Styles(Made):
    def test_look(self):
        m = self.map(bearing=30)
        self.assertEqual(m.view, blood_map.View((10, 20), 2, 30, 0, 0))
        m.jump_to(zoom=1.5, center=[11, 21])
        self.assertEqual(m.view, blood_map.View((11, 21), 1.5, 30, 0, 0))
        x, y = m.project((11, 21))
        self.assertAlmostEqual(x, 200)
        self.assertAlmostEqual(y, 150)
        lng, lat = m.unproject((x, y))
        self.assertAlmostEqual(lng, 11)
        self.assertAlmostEqual(lat, 21)
        m.fit_bounds((100, 10, 120, 20))
        for corner in ((100, 10), (120, 20), (100, 20), (120, 10)):
            x, y = m.project(corner)
            self.assertTrue(19 <= x <= 381 and 19 <= y <= 281, (x, y))
        m.fit_bounds((100, 10, 100.001, 10.001), max_zoom=5)
        self.assertEqual(m.view.zoom, 5)
        for wrong in ({"center": (math.nan, 0)}, {"zoom": math.inf}, {"center": (1, 2, 3)}):
            with self.subTest(wrong), self.assertRaises(ValueError):
                m.jump_to(**wrong)
        with self.assertRaises(ValueError):
            m.fit_bounds((1, 2, 3))

    def test_what_is_on_it(self):
        m = self.map()
        self.assertEqual(m.attribution, "Made up")
        self.assertEqual(m.notes, [])
        stops = m.features_in(layers=["stops"])
        self.assertIn("Stop 10", [f["properties"]["name"] for f in stops])
        x, y = m.project((10, 10))
        self.assertEqual(m.features_at(x, y, layers=["stops"])[0]["properties"]["name"], "Stop 10")
        self.assertEqual(m.features_at(x, y, layers=[]), m.features_at(x, y))
        self.assertEqual(m.features_in((0, 0, 1, 1), layers=["stops"]), [])
        group = m.features_in(layers=["groups"])[0]["properties"]
        found = m.cluster("groups", group["cluster_id"], limit=100)
        self.assertEqual(len(found["points"]), group["point_count"])
        self.assertIsNone(m.cluster("groups", 123456))
        with self.assertRaises(TypeError):
            m.features_in(layers="stops")

    def test_changes(self):
        class Shape:
            __geo_interface__ = square(-10, -10, 10, 10)

        m = self.map(PLAIN)
        sea = m.render()
        m.add_source("land", {"type": "geojson", "data": Shape()})
        m.add_layer({"id": "land", "type": "fill", "source": "land", "paint": {"fill-color": "#ff0000"}})
        land = m.render()
        self.assertEqual(land.data[(150 * 400 + 200) * 4 :][:4], b"\xff\0\0\xff")
        m.add_layer({"id": "over", "type": "background", "paint": {"background-color": "#00ff00"}}, before="land")
        self.assertEqual(m.render().data[:4], b"\0\xff\0\xff")
        m.remove_layer("over")
        self.assertEqual(differs(m.render(), land), 0)
        m.set_data("land", square(100, 50, 101, 51))
        self.assertEqual(differs(m.render(), sea), 0)
        m.set_data("land", {"type": "Feature", "properties": {"a": 1}, "geometry": Shape()})
        m.set_filter("land", ["==", ["get", "a"], 2])
        self.assertEqual(differs(m.render(), sea), 0)
        m.set_filter("land", None)
        self.assertEqual(differs(m.render(), land), 0)
        m.change("set_zoom_range", layer="land", least=5)
        self.assertEqual(differs(m.render(), sea), 0)
        m.remove_layer("land")
        m.remove_source("land")
        with self.assertRaises(blood_map.StyleError):
            m.remove_layer("land")
        with self.assertRaises(blood_map.StyleError):
            m.change("fly")
        with self.assertRaises(blood_map.StyleError):
            m.add_image("a", b"no picture")
        with self.assertRaises(ValueError):
            m.set_property("sea", "background-opacity", math.nan)
        with self.assertRaises(TypeError):
            m.set_data("land", object())
        self.assertEqual(differs(m.render(), sea), 0)

    def test_broken_styles(self):
        text = read(self.style)
        for n, broken in enumerate((b"", b"{", b"[]", b"null", b"\xff\xfe", b'{"version": 8}', text[:-5], b"[" * 100_000)):
            path = os.path.join(self.at, "broken.json")
            with open(path, "wb") as f:
                f.write(broken)
            with self.subTest(n), self.assertRaisesRegex(blood_map.StyleError, "broken.json cannot be used"):
                self.map(path)
        with self.assertRaises(blood_map.StyleError):
            self.map({})
        with self.assertRaisesRegex(blood_map.StyleError, "there is nothing at"):
            self.map(os.path.join(self.at, "nowhere.json"))
        with self.assertRaises(blood_map.FetchError):
            self.map(self.at)
        # One with a mistake is shown without what that is about, unless the map is strict.
        bad = {**PLAIN, "layers": [*PLAIN["layers"], {"id": "land", "type": "fill", "source": "nowhere", "paint": {"fill-opacity": "half"}}]}
        self.assertEqual(differs(self.map(bad).render(), self.map(PLAIN, strict=True).render()), 0)
        with self.assertRaisesRegex(blood_map.StyleError, r"(?s)nowhere.*layers\[1\]\.paint\.fill-opacity"):
            self.map(bad, strict=True)
        # A bit here and there: what comes of it is a picture or an error, and no end of the program.
        for at in range(0, len(text), 23):
            hurt = bytearray(text)
            hurt[at] ^= 1 << at % 8
            path = os.path.join(self.at, "hurt.json")
            with open(path, "wb") as f:
                f.write(hurt)
            try:
                with blood_map.Map(path, width=64, height=64, scale=1, fonts=False, partial=True) as m:
                    m.render()
            except blood_map.StyleError:
                pass

    def test_broken_data(self):
        whole = self.map().render()
        for name in ("ground/2/2/1.pbf", "photo/3/4/3.png", "stops.geojson", "icons.png", "icons.json"):
            path = os.path.join(self.at, *name.split("/"))
            good = read(path)
            for broken in (good[: len(good) // 2], b"\xff" * 1000, b""):
                with self.subTest(name, size=len(broken)):
                    with open(path, "wb") as f:
                        f.write(broken)
                    m = self.map()
                    self.assertGreater(differs(m.render(), whole), 0)
            with open(path, "wb") as f:
                f.write(good)
        self.assertEqual(differs(self.map().render(), whole), 0)


class Fetching(Made):
    def style_at(self, address):
        return {**PLAIN, "sources": {"a": {"type": "geojson", "data": address}}, "layers": [*PLAIN["layers"], {"id": "a", "type": "fill", "source": "a"}]}

    def test_a_fetch_of_ones_own(self):
        asked = []

        def fetch(address):
            asked.append((address, threading.current_thread() is threading.main_thread()))
            return json.dumps(square(-10, -10, 10, 10)).encode()

        p = self.map(self.style_at("https://example.org/a.json?key=1"), fetch=fetch).render()
        self.assertEqual(asked, [("https://example.org/a.json?key=1", False)])
        self.assertEqual(p.data[(150 * 400 + 200) * 4 :][:4], b"\0\0\0\xff")
        self.assertEqual(differs(self.map(self.style_at("https://example.org/a.json"), fetch=lambda _: bytearray(json.dumps(square(-10, -10, 10, 10)).encode())).render(), p), 0)

    def test_offline_copy(self):
        os.makedirs(os.path.join(self.at, "example.org"))
        with open(os.path.join(self.at, "example.org", "a b.json"), "w") as f:
            json.dump(square(-10, -10, 10, 10), f)
        p = self.map(self.style_at("https://example.org/a%20b.json?key=1"), fetch=blood_map.Files(self.at)).render()
        self.assertEqual(p.data[(150 * 400 + 200) * 4 :][:4], b"\0\0\0\xff")

    def test_data_in_the_address(self):
        for address in ("data:application/json,%7B%22type%22:%22Point%22,%22coordinates%22:[0,0]%7D", "data:;base64,eyJ0eXBlIjoiUG9pbnQiLCJjb29yZGluYXRlcyI6WzAsMF19"):
            m = self.map(self.style_at(address))
            m.render()
            self.assertEqual(m.notes, [])
        with self.assertRaises(blood_map.IncompleteError):
            self.map(self.style_at("data:nothing")).render()

    def test_what_does_not_come(self):
        def fetch(address):
            raise TimeoutError("nobody there")

        tries = []

        def busy(address):
            tries.append(address)
            raise blood_map.FetchError("HTTP 403", 403)

        style = self.style_at("https://example.org/a.json?key=secret")
        with self.assertRaises(blood_map.IncompleteError) as caught:
            self.map(style, fetch=fetch, timeout=0.3).render()
        self.assertEqual(caught.exception.missing, {"https://example.org/a.json": "nobody there"})
        self.assertNotIn("secret", str(caught.exception))
        # It is missing in every picture, and asked for once for each.
        m = self.map(style, fetch=busy, partial=True)
        for n in (1, 2, 3):
            self.assertEqual(m.render().missing, {"https://example.org/a.json": "HTTP 403"})
            self.assertEqual(len(tries), n)
        # Nothing is an answer.
        self.assertEqual(self.map(style, fetch=lambda _: None).render().missing, {})

    def test_another_try(self):
        tries = []

        def fetch(address):
            tries.append(address)
            if len(tries) < 3:
                raise blood_map.FetchError("HTTP 503", 503)
            return b'{"type": "FeatureCollection", "features": []}'

        self.assertEqual(self.map(self.style_at("https://example.org/a.json"), fetch=fetch).render().missing, {})
        self.assertEqual(len(tries), 3)

    def test_a_fetch_that_is_wrong(self):
        for wrong in ("text", 5, 1.5):
            m = self.map(self.style_at("https://example.org/a.json"), fetch=lambda _: wrong)
            with self.subTest(wrong), self.assertRaisesRegex(TypeError, "bytes or None"):
                m.render()
            m._fetch = lambda _: None
            self.assertEqual(m.render().missing, {})

    def test_timeout(self):
        go = threading.Event()
        self.addCleanup(go.set)

        def fetch(address):
            go.wait(20)
            return json.dumps(square(-10, -10, 10, 10)).encode()

        m = self.map(self.style_at("https://example.org/a.json"), fetch=fetch, timeout=0.2)
        began = time.monotonic()
        with self.assertRaisesRegex(blood_map.IncompleteError, "longer than 0.2 s"):
            m.render()
        self.assertLess(time.monotonic() - began, 5)
        # The next picture has what this one lacked.
        go.set()
        self.assertEqual(m.render().data[(150 * 400 + 200) * 4 :][:4], b"\0\0\0\xff")

    def test_styles_of_strangers(self):
        """A style reads no file that it is not beside of, whatever it calls it."""
        secret = os.path.join(self.at, "secret.json")
        with open(secret, "w") as f:
            json.dump(square(-10, -10, 10, 10), f)
        below = os.path.join(self.at, "below")
        os.makedirs(below)
        names = [secret, "file://" + secret, "../secret.json", "font:" + secret, "x/../../secret.json", "//localhost/secret.json", "\\\\localhost\\secret.json", "..\\secret.json"]
        if hasattr(os, "symlink") and sys.platform != "win32":
            os.symlink(secret, os.path.join(below, "link.json"))
            names.append("link.json")
        for name in names:
            path = os.path.join(below, "style.json")
            with open(path, "w") as f:
                json.dump(self.style_at(name), f)
            for style in (self.style_at(name), path):
                with self.subTest(name, file=style is path):
                    m = self.map(style, partial=True)
                    self.assertEqual(m.render().data[(150 * 400 + 200) * 4 :][:4], bytes([0x33, 0x66, 0x99, 255]))
                    self.assertEqual(m.features_in(layers=["a"]), [])


class Life(Made):
    def test_closed(self):
        m = self.map(PLAIN)
        m.close()
        m.close()
        for call in (m.render, lambda: m.view, lambda: m.jump_to(zoom=1), lambda: m.change("play"), m.features_in):
            with self.assertRaisesRegex(blood_map.LibraryError, "closed"):
                call()
        with self.map(PLAIN) as m:
            m.render()
        with self.assertRaises(blood_map.LibraryError):
            m.render()

    def test_numbers_that_are_no_maps(self):
        h = _library.Handle("a", "{}")
        h.close()
        real = _library.Handle("a", "{}")
        for wrong in (1, 12345, 2**63, 2**64 - 1):
            h._handle = wrong
            self.assertEqual((h.asks(0), h.take(), h.state(), h.find("{}")), ([], False, "", ""))
            with self.assertRaisesRegex(blood_map.LibraryError, "no style yet"):
                h.draw(0, 4, 4)
        h._handle = 0
        real.close()

    def test_processors(self):
        new = "processor\t: 0\nvendor_id\t: GenuineIntel\nflags\t\t: fpu sse abm avx avx2 bmi1 bmi2 f16c fma movbe\n\nprocessor\t: 1\n"
        self.assertEqual(_library._lacking(new), set())
        self.assertEqual(_library._lacking(new.replace(" avx2 bmi1", "")), {"avx2", "bmi1"})
        self.assertEqual(_library._lacking(new.replace(" avx2", "").replace("GenuineIntel", "VirtualApple")), set())
        self.assertEqual(_library._lacking("Features\t: fp asimd\n"), set())

    def test_something_goes_wrong_inside(self):
        """The library is called as nobody can through `Map`. That ends the map, and nothing else."""
        h = _library.Handle("a", "{}")
        with self.assertRaisesRegex(blood_map.LibraryError, "went wrong"):
            h._call("map_give", None, 5, None, 0, 200)
        with self.assertRaisesRegex(blood_map.LibraryError, "went wrong"):
            h.state()
        self.assertEqual(len(self.map(PLAIN).render().data), 400 * 300 * 4)

    def test_one_map_for_many(self):
        m = self.map(width=100, height=80)
        want = m.render().data
        with ThreadPoolExecutor(16) as pool:
            self.assertTrue(all(p.data == want for p in pool.map(lambda _: m.render(), range(200))))

    def test_closed_by_another(self):
        for _ in range(20):
            m = blood_map.Map(self.style, width=100, height=80, scale=1, fonts=False)

            def use():
                try:
                    while True:
                        m.render()
                except blood_map.LibraryError as e:
                    return str(e)

            with ThreadPoolExecutor(4) as pool:
                all = [pool.submit(use) for _ in range(4)]
                time.sleep(0.01)
                m.close()
                self.assertEqual({f.result() for f in all}, {"the map is closed"})

    def test_many_maps(self):
        """Maps that come and go on many threads, and are left to Python, keep no memory. It is measured in a process that did
        nothing else, as what there was at most says nothing after something large."""
        code = """
import ctypes, gc, sys, blood_map
from concurrent.futures import ThreadPoolExecutor

def most():
    if sys.platform == "win32":
        # PROCESS_MEMORY_COUNTERS: two numbers of 32 bits, the size of it all first, and eight of 64, PeakWorkingSetSize first.
        use = (ctypes.c_uint64 * 9)(72)
        ask = ctypes.WinDLL("kernel32", use_last_error=True).K32GetProcessMemoryInfo
        ask.argtypes = ctypes.c_void_p, ctypes.c_void_p, ctypes.c_uint32
        if not ask(ctypes.c_void_p(-1), use, 72):
            raise ctypes.WinError(ctypes.get_last_error())
        return use[1] // 1024
    if sys.platform == "linux":
        # Not `getrusage`, which goes on from what the process had that started this one.
        with open("/proc/self/status") as f:
            return next(int(line.split()[1]) for line in f if line.startswith("VmHWM:"))
    import resource
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1024

def life(_):
    return blood_map.Map(sys.argv[1], width=100, height=80, scale=1, fonts=False).render().data

want = life(0)
with ThreadPoolExecutor(8) as pool:
    def round(n):
        assert all(data == want for data in pool.map(life, range(n)))
        gc.collect()
    round(300)
    before = most()
    round(1500)
print(before, most() - before)
"""
        said = subprocess.run([sys.executable, "-c", code, self.style], check=True, capture_output=True, text=True).stdout
        before, more = map(int, said.split())
        print(f"1500 more maps: {more} KB more than the {before} before", file=sys.stderr)
        self.assertTrue(8192 < before < 131072)
        self.assertLess(more, 16384)

    @unittest.skipUnless(hasattr(os, "fork"), "there is no fork here")
    def test_fork(self):
        want = self.map(PLAIN).render().data
        code = f"""
import os, sys, blood_map
blood_map.Map({PLAIN}).render()
child = os.fork()
blood_map.Map({PLAIN}).render()
if child == 0:
    os._exit(0)
sys.exit(os.waitstatus_to_exitcode(os.waitpid(child, 0)[1]))
"""
        subprocess.run([sys.executable, "-W", "ignore", "-c", code], check=True, timeout=60)
        self.assertEqual(self.map(PLAIN).render().data, want)


if __name__ == "__main__":
    unittest.main()
