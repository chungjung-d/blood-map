package bloodmap

import (
	"bytes"
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"
)

func packed(data []byte) []byte {
	var out bytes.Buffer
	w := gzip.NewWriter(&out)
	w.Write(data)
	w.Close()
	return out.Bytes()
}

var bomb = sync.OnceValue(func() []byte { return packed(make([]byte, 2*most)) })

// wicked is a server that does all that a server should not.
func wicked(t *testing.T, seen *[]string) *httptest.Server {
	tries := 0
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if seen != nil {
			*seen = append(*seen, r.Host+r.URL.Path+" "+r.Header.Get("X-Key"))
		}
		elsewhere := strings.Replace(r.Host, "127.0.0.1", "localhost", 1)
		switch name := r.URL.Path[1:]; name {
		case "good":
			w.Write([]byte("good"))
		case "packed":
			w.Header().Set("Content-Encoding", "gzip")
			w.Write(packed([]byte("good")))
		case "bomb":
			w.Header().Set("Content-Encoding", "gzip")
			w.Write(bomb())
		case "empty":
			w.WriteHeader(204)
		case "404", "410", "403", "304", "302":
			var status int
			fmt.Sscan(name, &status)
			w.WriteHeader(status)
		case "third":
			if tries++; tries%3 != 0 {
				w.WriteHeader(503)
			}
			w.Write([]byte("good"))
		case "cut":
			w.Header().Set("Content-Length", "9")
			w.Write([]byte("good"))
		case "packed-and-cut":
			w.Header().Set("Content-Encoding", "gzip")
			w.Write(packed(bytes.Repeat([]byte("good"), 100))[:20])
		case "on":
			http.Redirect(w, r, "/good", 302)
		case "elsewhere":
			http.Redirect(w, r, "http://"+elsewhere+"/good", 307)
		case "round":
			http.Redirect(w, r, "/round", 301)
		case "to-a-file":
			w.Header().Set("Location", "file:///etc/hosts")
			w.WriteHeader(302)
		case "drip":
			for range 100 {
				w.Write([]byte("."))
				w.(http.Flusher).Flush()
				time.Sleep(20 * time.Millisecond)
			}
		case "nothing":
			panic(http.ErrAbortHandler)
		}
	}))
	t.Cleanup(s.Close)
	return s
}

func inAHurry(t *testing.T) {
	old := pauses
	pauses = []time.Duration{time.Millisecond, time.Millisecond}
	t.Cleanup(func() { pauses = old })
}

func TestWeb(t *testing.T) {
	inAHurry(t)
	s := wicked(t, nil)
	bomb()
	w := &Web{Private: true}
	for name, want := range map[string]string{"good": "good", "packed": "good", "empty": "", "third": "good", "on": "good", "elsewhere": "good"} {
		if data, err := w.Fetch(t.Context(), s.URL+"/"+name); err != nil || string(data) != want {
			t.Errorf("%s: %q %v", name, data, err)
		}
	}
	for name, want := range map[string]string{"404": "not exist", "410": "not exist", "403": "HTTP 403", "304": "HTTP 304", "302": "HTTP 302", "bomb": "more than", "cut": "unexpected EOF", "packed-and-cut": "unexpected EOF", "round": "on and on", "to-a-file": "not an address of the web", "nothing": "EOF"} {
		if _, err := w.Fetch(t.Context(), s.URL+"/"+name+"?key=secret"); err == nil || !strings.Contains(err.Error(), want) || strings.Contains(err.Error(), "secret") {
			t.Errorf("%s: %v", name, err)
		}
	}
	for _, address := range []string{"", "a", "ftp://example.org/a", "file:///etc/hosts", "//etc/hosts", "http://", "http://[::1", "http://a b/"} {
		if _, err := w.Fetch(t.Context(), address); err == nil {
			t.Error(address)
		}
	}
	if _, err := (&Web{Private: true, Timeout: 100 * time.Millisecond}).Fetch(t.Context(), s.URL+"/drip"); !errors.Is(err, context.DeadlineExceeded) {
		t.Error(err)
	}
	// A client of one's own.
	w = &Web{Private: true, Client: s.Client()}
	if data, err := w.Fetch(t.Context(), s.URL+"/on"); err != nil || string(data) != "good" {
		t.Error(string(data), err)
	}
}

func TestHeaders(t *testing.T) {
	var seen []string
	s := wicked(t, &seen)
	w := &Web{Private: true, Headers: map[string]http.Header{s.URL + "/e": {"x-key": {"secret"}}}}
	for _, name := range []string{"good", "elsewhere"} {
		if _, err := w.Fetch(t.Context(), s.URL+"/"+name); err != nil {
			t.Error(err)
		}
	}
	host := strings.TrimPrefix(s.URL, "http://")
	want := []string{host + "/good ", host + "/elsewhere secret", strings.Replace(host, "127.0.0.1", "localhost", 1) + "/good "}
	if fmt.Sprint(seen) != fmt.Sprint(want) {
		t.Error(seen, want)
	}
}

func TestPrivateNetworks(t *testing.T) {
	inAHurry(t)
	var seen []string
	s := wicked(t, &seen)
	w := &Web{}
	if _, err := w.Fetch(t.Context(), s.URL+"/good"); !errors.Is(err, ErrPrivate) {
		t.Error(err)
	}
	_, port, _ := strings.Cut(strings.TrimPrefix(s.URL, "http://"), ":")
	for _, host := range []string{"127.0.0.1", "localhost", "localhost.", "a.localhost", "10.1.2.3", "192.168.0.1", "172.16.0.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "224.0.0.1", "[::1]", "[::]", "[fe80::1]", "[fc00::1]", "[::ffff:127.0.0.1]", "[64:ff9b::a00:1]", "[2002:7f00:1::]"} {
		if _, err := w.Fetch(t.Context(), "https://"+host+":"+port+"/good"); !errors.Is(err, ErrPrivate) {
			t.Error(host, err)
		}
	}
	// What no address tells: the number that a name leads to. Here the one of this computer, past the look at the address.
	request, err := http.NewRequestWithContext(t.Context(), "GET", strings.Replace(s.URL, "127.0.0.1", "localhost", 1)+"/good", nil)
	must(t, err)
	if answer, err := public.RoundTrip(request); !errors.Is(err, ErrPrivate) {
		t.Error(answer, err)
	}
	if len(seen) != 0 {
		t.Error(seen)
	}
	for number, want := range map[string]bool{"8.8.8.8": true, "1.1.1.1": true, "172.32.0.1": true, "2606:4700::1111": true, "::ffff:8.8.8.8": true, "::ffff:10.0.0.1": false, "2001:db8::1": false, "255.255.255.255": false} {
		if isPublic(netip.MustParseAddr(number)) != want {
			t.Error(number, !want)
		}
	}
}

func TestOpenFromTheWeb(t *testing.T) {
	s := wicked(t, nil)
	o := small
	o.Fetch = (&Web{Private: true}).Fetch
	if _, err := Open(t.Context(), s.URL+"/404?key=secret", o); !errors.Is(err, fs.ErrNotExist) || strings.Contains(err.Error(), "secret") {
		t.Error(err)
	}
	if _, err := Open(t.Context(), s.URL+"/good?key=secret", o); !errors.Is(err, ErrStyle) || strings.Contains(err.Error(), "secret") {
		t.Error(err)
	}
	if _, err := Open(t.Context(), s.URL+"/good", small); !errors.Is(err, ErrPrivate) {
		t.Error(err)
	}
	m := made(t, plain(object{"a": object{"type": "vector", "url": s.URL + "/good?key=secret"}}, object{"id": "a", "type": "line", "source": "a", "source-layer": "a"}), o)
	render(t, m)
	if n := m.Notes(); len(n) != 1 || !strings.Contains(n[0], s.URL+"/good cannot") {
		t.Error(n)
	}
}

func TestFiles(t *testing.T) {
	at := t.TempDir()
	must(t, os.MkdirAll(filepath.Join(at, "in", "side"), 0o755))
	for _, name := range []string{"out.txt", "in/a b.txt", "in/side/c.txt"} {
		must(t, os.WriteFile(filepath.Join(at, filepath.FromSlash(name)), []byte(name), 0o644))
	}
	get := Files(filepath.Join(at, "in"))
	for name, want := range map[string]string{"a b.txt": "in/a b.txt", "./a b.txt": "in/a b.txt", "side/../a b.txt": "in/a b.txt", filepath.Join(at, "in", "a b.txt"): "in/a b.txt", "https://side/c.txt?key=1": "in/side/c.txt"} {
		if data, err := get(t.Context(), name); err != nil || string(data) != want {
			t.Error(name, string(data), err)
		}
	}
	for _, name := range []string{"nowhere.txt", "nowhere/a.txt", "a b.txt/c"} {
		if _, err := get(t.Context(), name); !errors.Is(err, fs.ErrNotExist) {
			t.Error(name, err)
		}
	}
	names := []string{"", "../out.txt", "side/../../out.txt", filepath.Join(at, "out.txt"), "https://../out.txt", "https://side/../../out.txt", "https://side/%2e%2e/%2e%2e/out.txt", "file:///etc/hosts", "//localhost/out.txt", "a\x00b"}
	if runtime.GOOS != "windows" {
		must(t, os.Symlink(filepath.Join(at, "out.txt"), filepath.Join(at, "in", "link.txt")))
		must(t, os.Symlink(at, filepath.Join(at, "in", "up")))
		names = append(names, "link.txt", "up/out.txt")
	}
	for _, name := range names {
		if data, err := get(context.Background(), name); err == nil {
			t.Errorf("%q: %q", name, data)
		}
	}
	if _, err := readFile(os.Stat, os.Open, filepath.Join(at, "out.txt"), 3); err == nil {
		t.Error("it has more than 3 bytes")
	}
}
