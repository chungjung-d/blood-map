"""How files and the web are read, with a server on this computer that does all that a server should not."""

import gzip
import os
import socket
import tempfile
import threading
import time
import tracemalloc
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

import blood_map
from blood_map import _fetch

MANY = 1 << 20


class Server(BaseHTTPRequestHandler):
    seen = []

    def log_message(self, *_):
        pass

    def answer(self, status, body=b"", **headers):
        self.send_response(status)
        for name, value in {"Content_Length": str(len(body)), **headers}.items():
            self.send_header(name.replace("_", "-"), value)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        Server.seen.append((self.headers["Host"], self.path, self.headers.get("X-Key")))
        here = f"http://127.0.0.1:{self.server.server_port}"
        name = self.path.strip("/").partition("?")[0]
        try:
            if name == "good":
                self.answer(200, b"good")
            elif name == "packed":
                self.answer(200, gzip.compress(b"good"), Content_Encoding="gzip")
            elif name == "in-parts":
                self.answer(200, gzip.compress(b"go") + gzip.compress(b"od"), Content_Encoding="gzip")
            elif name == "empty":
                self.answer(204)
            elif name.isdigit():
                self.answer(int(name), b"why")
            elif name == "large":
                self.answer(200, bytes(MANY + 1))
            elif name == "bomb":
                self.answer(200, gzip.compress(bytes(200 * MANY)), Content_Encoding="gzip")
            elif name == "cut":
                self.answer(200, b"go", Content_Length="4")
            elif name == "packed-and-cut":
                self.answer(200, gzip.compress(b"good" * 100)[:-9], Content_Encoding="gzip")
            elif name == "packed-wrong":
                self.answer(200, b"good", Content_Encoding="gzip")
            elif name == "packed-another-way":
                self.answer(200, b"good", Content_Encoding="br")
            elif name == "on":
                self.answer(302, bytes(1000), Location="/good")
            elif name == "elsewhere":
                self.answer(307, Location=here.replace("127.0.0.1", "localhost") + "/good")
            elif name == "round":
                self.answer(301, Location="/round")
            elif name == "to-a-file":
                self.answer(302, Location="file:///etc/hosts")
            elif name == "drip":
                self.send_response(200)
                self.end_headers()
                for _ in range(100):
                    self.wfile.write(b".")
                    time.sleep(0.05)
            elif name == "nothing":
                pass
        except OSError:
            # Who asked has gone.
            pass


class Web(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Server)
        cls.server.daemon_threads = True
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.at = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        Server.seen.clear()
        # A proxy of this computer would only be in the way.
        patch = mock.patch("urllib.request.getproxies", return_value={})
        patch.start()
        self.addCleanup(patch.stop)

    def fails(self, get, name, why, status=0):
        with self.subTest(name), self.assertRaisesRegex(blood_map.FetchError, why) as caught:
            get(name if "//" in name else self.at + "/" + name)
        self.assertEqual(caught.exception.status, status)

    def test_answers(self):
        get = blood_map.Http(private=True, most=MANY, timeout=5)
        for name, want in (("good", b"good"), ("packed", b"good"), ("in-parts", b"good"), ("empty", b""), ("404", None), ("410", None), ("on", b"good"), ("elsewhere", b"good")):
            with self.subTest(name):
                self.assertEqual(get(f"{self.at}/{name}"), want)
        self.fails(get, "500", "HTTP 500", 500)
        self.fails(get, "403", "HTTP 403", 403)
        self.fails(get, "304", "HTTP 304", 304)
        self.fails(get, "302", "HTTP 302", 302)
        self.fails(get, "large", "more than", 413)
        self.fails(get, "bomb", "more than", 413)
        self.fails(get, "cut", "")
        self.fails(get, "packed-and-cut", "")
        self.fails(get, "packed-wrong", "")
        self.fails(get, "packed-another-way", "packed as br")
        self.fails(get, "round", "on and on", 400)
        self.fails(get, "to-a-file", "not an address of the web", 400)
        self.fails(get, "nothing", "")
        for address in ("ftp://example.org/a", "file:///etc/hosts", "//etc/hosts", "http://", "http://[::1", "http://a b//"):
            with self.subTest(address), self.assertRaises(blood_map.FetchError):
                get(address)

    def test_time(self):
        began = time.monotonic()
        self.fails(blood_map.Http(private=True, timeout=0.3), "drip", "too long")
        self.assertLess(time.monotonic() - began, 3)

    def test_headers(self):
        get = blood_map.Http(private=True, headers={self.at + "/e": {"X-Key": "secret"}})
        host = self.at[7:]
        get(self.at + "/good")
        get(self.at + "/elsewhere")
        self.assertEqual(Server.seen, [(host, "/good", None), (host, "/elsewhere", "secret"), (host.replace("127.0.0.1", "localhost"), "/good", None)])
        for wrong in ("example.org", "https://", "file:///a"):
            with self.subTest(wrong), self.assertRaises(ValueError):
                blood_map.Http(headers={wrong: {}})

    def test_private_networks(self):
        get = blood_map.Http()
        self.fails(get, "good", "only https", 403)
        for host in ("127.0.0.1", "localhost", "a.localhost", "10.1.2.3", "192.168.0.1", "172.16.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "[::1]", "[::]", "[fe80::1]", "[fc00::1]", "[::ffff:127.0.0.1]", "[64:ff9b::a00:1]", "[2002:7f00:1::]"):
            self.fails(get, f"https://{host}:{self.server.server_port}/good", "private network", 403)
        # A name that turns out to be such a number, whoever names it, and wherever a server sends on to.
        number = [(socket.AF_INET, socket.SOCK_STREAM, 6, "", self.server.server_address)]
        with mock.patch("socket.getaddrinfo", return_value=number):
            self.fails(get, f"https://example.org:{self.server.server_port}/good", "private network", 403)
        self.assertEqual(Server.seen, [])

    def test_sent_on_to_a_private_network(self):
        get = blood_map.Http()

        def answer(request, timeout):
            raise _fetch.urllib.error.HTTPError(request.full_url, 302, "", {"Location": self.at.replace("http:", "https:") + "/good"}, None)

        with mock.patch.object(get._opener, "open", side_effect=answer) as opened:
            self.fails(get, "https://example.org/a", "private network", 403)
        self.assertEqual(opened.call_count, 1)

    def test_python_that_connects_another_way(self):
        get = blood_map.Http()
        with mock.patch("http.client.HTTPSConnection", return_value=object()):
            self.fails(get, "https://example.org/a", "connects in another way", 400)

    def test_a_map_of_the_web(self):
        m = blood_map.Map(
            {"version": 8, "sources": {"a": {"type": "vector", "url": self.at + "/404"}, "b": {"type": "geojson", "data": self.at + "/403?key=secret"}}, "layers": []},
            fetch=blood_map.Http(private=True),
            width=10,
            height=10,
        )
        with self.assertRaises(blood_map.IncompleteError) as caught:
            m.render()
        self.assertEqual(caught.exception.missing, {self.at + "/403": "HTTP 403"})
        with self.assertRaisesRegex(blood_map.StyleError, "nothing at"):
            blood_map.Map(self.at + "/404", fetch=blood_map.Http(private=True))
        with self.assertRaisesRegex(blood_map.FetchError, "only https"):
            blood_map.Map(self.at + "/good")
        with self.assertRaisesRegex(blood_map.StyleError, "/good cannot be used: the style is not valid JSON"):
            blood_map.Map(self.at + "/good?key=secret", fetch=blood_map.Http(private=True))

    def test_keys_are_not_told(self):
        style = {"version": 8, "sources": {"a": {"type": "vector", "url": self.at + "/good?key=secret"}}, "layers": [{"id": "a", "type": "line", "source": "a", "source-layer": "a"}]}
        m = blood_map.Map(style, fetch=blood_map.Http(private=True), width=10, height=10)
        m.render()
        self.assertIn(self.at + "/good", m.notes[0])
        self.assertNotIn("secret", m.notes[0])


class Files(unittest.TestCase):
    def setUp(self):
        made = tempfile.TemporaryDirectory()
        self.addCleanup(made.cleanup)
        self.at = made.name
        os.makedirs(os.path.join(self.at, "in", "side"))
        for name in ("out.txt", "in/a b.txt", "in/side/c.txt"):
            with open(os.path.join(self.at, *name.split("/")), "w") as f:
                f.write(name)
        self.get = blood_map.Files(os.path.join(self.at, "in"))

    def test_inside(self):
        for name in ("a b.txt", "./a b.txt", "side/../a b.txt", os.path.join(self.at, "in", "a b.txt")):
            with self.subTest(name):
                self.assertEqual(self.get(name), b"in/a b.txt")
        self.assertEqual(self.get("https://side/c.txt?key=1"), b"in/side/c.txt")
        for name in ("nowhere.txt", "nowhere/a.txt", "a b.txt/c"):
            with self.subTest(name):
                self.assertIsNone(self.get(name))

    def test_outside(self):
        names = ["../out.txt", "side/../../out.txt", os.path.join(self.at, "out.txt"), "https://../out.txt", "https://side/../../out.txt", "https://side/%2e%2e/%2e%2e/out.txt", "file:///etc/hosts", "//localhost/out.txt", "a\0b"]
        if hasattr(os, "symlink") and os.name == "posix":
            os.symlink(os.path.join(self.at, "out.txt"), os.path.join(self.at, "in", "link.txt"))
            os.symlink(self.at, os.path.join(self.at, "in", "up"))
            names += ["link.txt", "up/out.txt"]
        for name in names:
            with self.subTest(name), self.assertRaises(blood_map.FetchError):
                self.get(name)

    def test_room(self):
        """What may be read at most is not what there is made room for."""
        tracemalloc.start()
        self.addCleanup(tracemalloc.stop)
        self.assertEqual(self.get("a b.txt"), b"in/a b.txt")
        self.assertLess(tracemalloc.get_traced_memory()[1], 1 << 20)

    def test_what_is_no_file(self):
        names = [""]
        if hasattr(os, "mkfifo"):
            os.mkfifo(os.path.join(self.at, "in", "pipe"))
            names.append("pipe")
        for name in names:
            with self.subTest(name), self.assertRaises(blood_map.FetchError):
                self.get(name)
        with self.assertRaisesRegex(blood_map.FetchError, "more than 3 bytes"):
            _fetch.read_file(os.path.join(self.at, "out.txt"), 3)


if __name__ == "__main__":
    unittest.main()
