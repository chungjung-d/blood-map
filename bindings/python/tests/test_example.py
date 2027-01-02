"""The server in example.py."""

import importlib.util
import os
import threading
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from unittest import mock

from made import STYLE


class Example(unittest.TestCase):
    def test_server(self):
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "example.py")
        spec = importlib.util.spec_from_file_location("example", path)
        example = importlib.util.module_from_spec(spec)
        with mock.patch("sys.argv", ["example.py", STYLE]):
            spec.loader.exec_module(example)
        with mock.patch.object(example.Pictures, "log_message"), ThreadingHTTPServer(("127.0.0.1", 0), example.Pictures) as server:
            threading.Thread(target=server.serve_forever, daemon=True).start()
            self.addCleanup(server.shutdown)
            opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

            def get(path):
                with opener.open(f"http://127.0.0.1:{server.server_port}{path}", timeout=20) as answer:
                    return answer.headers["Content-Type"], answer.read()

            kind, png = get("/126.978,37.5665,12/200x100@2x.png")
            self.assertEqual((kind, png[:4], png[16:24]), ("image/png", b"\x89PNG", (400).to_bytes(4, "big") + (200).to_bytes(4, "big")))
            for path, status in (("/", 404), ("/1,2,3/0x5.png", 400), ("/1,2,3/9000x5.png", 400), ("/1,2,3/5x5.png/..", 404), ("/nan,2,3/5x5.png", 404)):
                with self.subTest(path), self.assertRaises(urllib.error.HTTPError) as caught:
                    get(path)
                caught.exception.close()
                self.assertEqual(caught.exception.code, status)
            server.shutdown()


if __name__ == "__main__":
    unittest.main()
