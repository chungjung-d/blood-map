"""Where the bytes come from that a style names."""

from __future__ import annotations

import base64
import gzip
import http.client
import ipaddress
import os
import re
import socket
import stat
import time
import urllib.error
import urllib.request
import zlib
from typing import Any, Mapping
from urllib.parse import unquote, unquote_to_bytes, urljoin, urlsplit

#: No answer and no file may be larger.
MOST = 64 << 20


class FetchError(Exception):
    """Something could not be fetched. `status` is what the server said, or 0 when it said nothing."""

    def __init__(self, why: str, status: int = 0) -> None:
        super().__init__(why)
        self.status = status


def is_remote(address: str) -> bool:
    return address[:8].lower().startswith(("http://", "https://"))


def without_query(address: str) -> str:
    """An address as it can be shown: what comes after the `?` may be a key."""
    return address.partition("?")[0]


def without_keys(text: str) -> str:
    """The same for all addresses in a text."""
    return re.sub(r"(?i)(https?://[^\s?]+)\?\S*?(?=:?(?:\s|$))", r"\1", text)


def read_file(path: str, most: int = MOST) -> bytes | None:
    """A file, or `None` if there is none."""
    try:
        # A pipe would have this wait for somebody to write to it. Windows has no such way to open one, but other files than
        # those with text in them.
        at = os.open(path, os.O_RDONLY | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_CLOEXEC", 0) | getattr(os, "O_BINARY", 0))
    except (FileNotFoundError, NotADirectoryError):
        return None
    except (OSError, ValueError) as e:
        raise FetchError(f"the file cannot be read: {e}") from None
    try:
        about = os.fstat(at)
        if not stat.S_ISREG(about.st_mode):
            raise FetchError("it is not a file")
        if about.st_size <= most:
            with open(at, "rb", closefd=False) as f:
                # Python makes room for as much as it is asked for, so that is what there seems to be, and not `most`.
                data = f.read(about.st_size + 1)
                while len(data) <= most and (more := f.read(1 << 16)):
                    data += more
            if len(data) <= most:
                return data
        raise FetchError(f"the file has more than {most} bytes")
    except OSError as e:
        raise FetchError(f"the file cannot be read: {e}") from None
    finally:
        os.close(at)


class Files:
    """Reads the files in a directory and below it, and nothing else, however a style writes their names.

    Given to a map as `fetch`, it also has addresses of the web looked up there, without `https://`: a copy of
    `https://example.org/tiles/1/0/0.pbf` is at `example.org/tiles/1/0/0.pbf`.
    """

    def __init__(self, directory: str | os.PathLike[str]) -> None:
        self.directory = os.path.abspath(directory)
        self._real = os.path.realpath(directory)

    def __call__(self, address: str) -> bytes | None:
        name = address
        if "://" in address:
            parts = urlsplit(address)
            name = unquote(parts.path) if parts.scheme == "file" else f"{parts.netloc}{unquote(parts.path)}"
        try:
            # First by its name alone: on Windows a name can be that of another computer, and looking is asking it.
            path = os.path.abspath(os.path.join(self.directory, name))
            if _is_in(self.directory, path) or _is_in(self._real, path):
                path = os.path.realpath(path)
                if _is_in(self._real, path):
                    return read_file(path)
        except ValueError as e:
            raise FetchError(f"it is no name of a file: {e}", 400) from None
        raise FetchError(f"the file is not in {self.directory}", 403)


def _is_in(directory: str, path: str) -> bool:
    return os.path.splitdrive(directory)[0] == os.path.splitdrive(path)[0] and os.path.commonpath([directory, path]) == directory


class Http:
    """Gets what is on the web. It goes through the proxies that the environment names, as everything in Python does.

    `headers` are sent with what begins with an address, and with nothing else, also when a server sends on to another:
    `{"https://tiles.example.org/": {"Authorization": "Bearer ..."}}`.

    Only `https` addresses of other computers are asked, for a style not to reach what is in the network around this one.
    `private=True` lifts that, for a server of your own.
    """

    def __init__(
        self,
        *,
        headers: Mapping[str, Mapping[str, str]] | None = None,
        timeout: float = 20.0,
        private: bool = False,
        most: int = MOST,
    ) -> None:
        self.timeout = timeout
        self.private = private
        self.most = most
        self._headers = []
        for begin, sent in (headers or {}).items():
            parts = urlsplit(begin)
            if not is_remote(begin) or not parts.netloc:
                raise ValueError(f"headers go with an address like https://example.org/, not {begin!r}")
            self._headers.append((parts.scheme, parts.netloc.lower(), parts.path or "/", dict(sent)))
        proxies = urllib.request.getproxies()
        self._proxies = {urlsplit(p if "://" in p else f"http://{p}").hostname for p in proxies.values()}
        self._opener = urllib.request.OpenerDirector()
        for handler in (
            urllib.request.ProxyHandler(proxies),
            _Plain(self),
            _Secure(self),
            urllib.request.HTTPErrorProcessor(),
            urllib.request.HTTPDefaultErrorHandler(),
            urllib.request.UnknownHandler(),
        ):
            self._opener.add_handler(handler)

    def __call__(self, address: str) -> bytes | None:
        end = time.monotonic() + self.timeout
        try:
            for _ in range(6):
                try:
                    with self._opener.open(self._request(address), timeout=self.timeout) as answer:
                        return self._read(answer, end)
                except urllib.error.HTTPError as e:
                    e.close()
                    if e.code in (404, 410):
                        return None
                    onward = e.headers.get("Location") if e.code in (301, 302, 303, 307, 308) else None
                    if not onward:
                        raise FetchError(f"HTTP {e.code}", e.code) from None
                    # By the same rules as the first, and without its headers.
                    address = urljoin(address, onward)
            raise FetchError("the server sends on and on", 400)
        except urllib.error.URLError as e:
            raise FetchError(str(e.reason)) from None
        except (OSError, EOFError, http.client.HTTPException, zlib.error, ValueError) as e:
            raise FetchError(str(e) or type(e).__name__) from None

    def _request(self, address: str) -> urllib.request.Request:
        parts = urlsplit(address)
        host = parts.hostname
        if not is_remote(address) or not host:
            raise FetchError("it is not an address of the web", 400)
        if not self.private:
            if parts.scheme != "https":
                raise FetchError("only https addresses are asked; blood_map.Http(private=True) lifts that", 403)
            # A proxy would be asked for these without anybody looking at them here.
            if host == "localhost" or host.endswith(".localhost") or not _is_public(host, unless=True):
                raise _private(host)
        sent = {"User-Agent": "blood-map-python", "Accept-Encoding": "gzip"}
        for scheme, netloc, begin, headers in self._headers:
            if (scheme, netloc) == (parts.scheme, parts.netloc.lower()) and (parts.path or "/").startswith(begin):
                sent.update(headers)
        return urllib.request.Request(address, headers=sent)

    def _read(self, answer: Any, end: float) -> bytes:
        packed = answer.headers.get("Content-Encoding", "").lower()
        if packed not in ("", "identity", "gzip"):
            raise FetchError(f"the answer is packed as {packed}")
        # Little that is packed can become a lot, but never more than this much at a time.
        source = gzip.GzipFile(fileobj=answer) if packed == "gzip" else answer
        out = bytearray()
        while part := source.read1(1 << 16):
            out += part
            if len(out) > self.most:
                raise FetchError(f"the answer has more than {self.most} bytes", 413)
            if time.monotonic() > end:
                raise FetchError("the answer took too long")
        if answer.length:
            raise FetchError("the answer ended too early")
        return bytes(out)

    def _guarded(self, made: http.client.HTTPConnection) -> http.client.HTTPConnection:
        """Has `made` connect in the way below. That is not a promise of Python, so without it there is no connection."""
        if not callable(getattr(made, "_create_connection", None)):
            raise FetchError("this edition of Python connects in another way; give the map a fetch of your own", 400)
        made._create_connection = self._connect  # type: ignore[attr-defined]
        return made

    def _connect(self, at: tuple[str, int], timeout: Any = None, source: Any = None) -> socket.socket:
        """Connects to a computer that may be asked. Its number is looked at, and then that very number is taken."""
        host, port = at
        if self.private or host in self._proxies:
            return socket.create_connection(at, timeout, source)
        last: Exception = OSError(f"nothing is known of {host}")
        for family, kind, protocol, _, where in socket.getaddrinfo(host, port, 0, socket.SOCK_STREAM):
            if not _is_public(str(where[0])):
                last = _private(host)
                continue
            s = socket.socket(family, kind, protocol)
            try:
                s.settimeout(timeout if isinstance(timeout, (int, float)) else self.timeout)
                s.connect(where)
                return s
            except OSError as e:
                s.close()
                last = e
        raise last


def _private(host: str) -> FetchError:
    return FetchError(f"{host} is in a private network; blood_map.Http(private=True) allows that", 403)


def _is_public(number: str, unless: bool = False) -> bool:
    """Whether anybody can get to a number of the internet. What is no number is a name, and `unless` is the answer then."""
    try:
        ip = ipaddress.ip_address(number.partition("%")[0])
    except ValueError:
        return unless
    if isinstance(ip, ipaddress.IPv6Address):
        # Some numbers of the sixth version stand for one of the fourth.
        inner = ip.ipv4_mapped or ip.sixtofour
        if ip in ipaddress.ip_network("64:ff9b::/96"):
            inner = ipaddress.IPv4Address(int(ip) & 0xFFFFFFFF)
        if inner:
            return _is_public(str(inner))
        if ip.teredo:
            return False
    return ip.is_global and not ip.is_multicast


class _Plain(urllib.request.HTTPHandler):
    def __init__(self, by: Http) -> None:
        super().__init__()
        self.by = by

    def http_open(self, req: urllib.request.Request) -> Any:
        return self.do_open(lambda host, **how: self.by._guarded(http.client.HTTPConnection(host, **how)), req)


class _Secure(urllib.request.HTTPSHandler):
    def __init__(self, by: Http) -> None:
        super().__init__()
        self.by = by

    def https_open(self, req: urllib.request.Request) -> Any:
        return self.do_open(lambda host, **how: self.by._guarded(http.client.HTTPSConnection(host, **how)), req)


def data_of(address: str) -> bytes:
    """What is in an address that begins with `data:`."""
    about, comma, text = address[5:].partition(",")
    if not comma:
        raise FetchError("the address has no data in it", 400)
    raw = unquote_to_bytes(text)
    try:
        # What is missing at its end is often left out, and too much of that does not matter.
        return base64.b64decode(raw + b"==") if about.lower().endswith(";base64") else raw
    except ValueError as e:
        raise FetchError(f"the data in the address is damaged: {e}", 400) from None
