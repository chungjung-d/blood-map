//go:build cgo

package bloodmap

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync"
	"syscall"
	"time"
)

// ErrPrivate is the error for an address that [Web] does not ask.
var ErrPrivate = errors.New("only https addresses of public networks are asked, unless Web.Private is set")

// StatusError is what a server said instead of an answer.
type StatusError int

func (e StatusError) Error() string { return fmt.Sprintf("HTTP %d", int(e)) }

// Web gets what is on the web. The zero value is ready.
//
// Only https addresses of public networks are asked, for a style not to reach what is in the network around this computer.
// Through a proxy of the environment it is the proxy that knows where a name leads.
type Web struct {
	// Client does the asking, if there is one. Where it connects to is up to it then, and only the addresses are looked at.
	Client *http.Client
	// Private lifts that, for a server of your own.
	Private bool
	// Headers are sent with every address that begins with their key, such as https://tiles.example.org/, and with no other,
	// also when a server sends on to another.
	Headers map[string]http.Header
	// Timeout is for one answer, and 20 seconds if it is 0.
	Timeout time.Duration
}

var usual = &Web{}

// pauses are how long to wait before another try.
var pauses = []time.Duration{500 * time.Millisecond, 1500 * time.Millisecond}

// Fetch gets what is at an address, in up to three tries if the server has too much to do or does not answer.
func (w *Web) Fetch(ctx context.Context, address string) ([]byte, error) {
	for i := 0; ; i++ {
		data, err := w.once(ctx, address)
		if err == nil || i == len(pauses) || !isPassing(err) {
			return data, err
		}
		select {
		case <-time.After(pauses[i]):
		case <-ctx.Done():
			return nil, err
		}
	}
}

// isPassing says whether another try may help.
func isPassing(err error) bool {
	var status StatusError
	if errors.As(err, &status) {
		switch status {
		case 408, 425, 429, 500, 502, 503, 504:
			return true
		}
		return false
	}
	var asking *url.Error
	return !errors.Is(err, ErrPrivate) && (errors.As(err, &asking) || errors.Is(err, io.ErrUnexpectedEOF))
}

func (w *Web) once(ctx context.Context, address string) ([]byte, error) {
	timeout := w.Timeout
	if timeout <= 0 {
		timeout = 20 * time.Second
	}
	ctx, stop := context.WithTimeout(ctx, timeout)
	defer stop()
	client := http.Client{Transport: public}
	if w.Private {
		client.Transport = nil
	}
	if w.Client != nil {
		client = *w.Client
	}
	// It goes on by the same rules as it began, and without the headers of the first.
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	for range 6 {
		request, err := w.request(ctx, address)
		if err != nil {
			return nil, err
		}
		answer, err := client.Do(request)
		if err != nil {
			return nil, bare(err)
		}
		onward := answer.Header.Get("Location")
		switch {
		case answer.StatusCode >= 300 && answer.StatusCode < 400 && answer.StatusCode != 304 && onward != "":
			answer.Body.Close()
			next, err := request.URL.Parse(onward)
			if err != nil {
				return nil, errors.New("the server sends on to no address")
			}
			address = next.String()
			continue
		case answer.StatusCode == 404 || answer.StatusCode == 410:
			answer.Body.Close()
			return nil, fs.ErrNotExist
		case answer.StatusCode != 200 && answer.StatusCode != 204:
			answer.Body.Close()
			return nil, StatusError(answer.StatusCode)
		}
		defer answer.Body.Close()
		// It is unpacked already, so this is also for little that becomes a lot.
		return readAll(answer.Body, most)
	}
	return nil, errors.New("the server sends on and on")
}

// bare is an error of http without the address, which may have a key in it.
func bare(err error) error {
	var asking *url.Error
	if errors.As(err, &asking) {
		return &url.Error{Op: asking.Op, URL: withoutQuery(asking.URL), Err: asking.Err}
	}
	return err
}

func (w *Web) request(ctx context.Context, address string) (*http.Request, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil || request.URL.Host == "" || request.URL.Scheme != "https" && request.URL.Scheme != "http" {
		return nil, errors.New("it is not an address of the web")
	}
	if !w.Private {
		// A proxy would be asked for these without anybody looking at them here.
		name := strings.TrimSuffix(strings.ToLower(request.URL.Hostname()), ".")
		ip, err := netip.ParseAddr(name)
		if request.URL.Scheme != "https" || name == "localhost" || strings.HasSuffix(name, ".localhost") || err == nil && !isPublic(ip) {
			return nil, ErrPrivate
		}
	}
	// The closest one has the last word.
	for _, begin := range slices.Sorted(maps.Keys(w.Headers)) {
		if from, err := url.Parse(begin); err == nil && from.Scheme == request.URL.Scheme && strings.EqualFold(from.Host, request.URL.Host) && strings.HasPrefix(request.URL.EscapedPath(), from.EscapedPath()) {
			for name, values := range w.Headers[begin] {
				request.Header[http.CanonicalHeaderKey(name)] = values
			}
		}
	}
	if request.Header.Get("User-Agent") == "" {
		request.Header.Set("User-Agent", "blood-map-go")
	}
	return request, nil
}

// public connects to public networks, and to the proxies that the environment names.
var public = func() *http.Transport {
	var proxies sync.Map
	plain := &net.Dialer{Timeout: 10 * time.Second}
	guarded := &net.Dialer{Timeout: 10 * time.Second, Control: func(_, address string, _ syscall.RawConn) error {
		// This is the very number that is connected to, after all names.
		to, err := netip.ParseAddrPort(address)
		if err != nil || !isPublic(to.Addr()) {
			return ErrPrivate
		}
		return nil
	}}
	t := http.DefaultTransport.(*http.Transport).Clone()
	t.Proxy = func(r *http.Request) (*url.URL, error) {
		proxy, err := http.ProxyFromEnvironment(r)
		if proxy != nil {
			port := proxy.Port()
			if port == "" {
				port = map[string]string{"http": "80", "https": "443", "socks5": "1080", "socks5h": "1080"}[proxy.Scheme]
			}
			proxies.Store(net.JoinHostPort(proxy.Hostname(), port), true)
		}
		return proxy, err
	}
	t.DialContext = func(ctx context.Context, network, address string) (net.Conn, error) {
		if _, ok := proxies.Load(address); ok {
			return plain.DialContext(ctx, network, address)
		}
		return guarded.DialContext(ctx, network, address)
	}
	return t
}()

var notPublic = func() []netip.Prefix {
	var all []netip.Prefix
	for _, p := range []string{
		"0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24",
		"192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3",
		// Of the sixth version only what is given out, and of that not what stands for a number of the fourth, or for an example.
		"2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20",
	} {
		all = append(all, netip.MustParsePrefix(p))
	}
	return all
}()

var given = netip.MustParsePrefix("2000::/3")

// isPublic says whether anybody can get to a number of the internet.
func isPublic(ip netip.Addr) bool {
	ip = ip.Unmap().WithZone("")
	if ip.Is6() && !given.Contains(ip) {
		return false
	}
	for _, p := range notPublic {
		if p.Contains(ip) {
			return false
		}
	}
	return ip.IsValid()
}

func isRemote(address string) bool {
	scheme, _, ok := strings.Cut(address, "://")
	return ok && (strings.EqualFold(scheme, "http") || strings.EqualFold(scheme, "https"))
}

// withoutQuery is an address as it can be shown: what comes after the question mark may be a key.
func withoutQuery(address string) string {
	address, _, _ = strings.Cut(address, "?")
	return address
}

var keys = regexp.MustCompile(`(?i)(https?://[^\s?]+)\?\S*?(:?(?:\s|$))`)

// withoutKeys is the same for all addresses in a text.
func withoutKeys(text string) string { return keys.ReplaceAllString(text, "$1$2") }

// Files gives back a Fetch that reads the files in a directory and below it, and nothing else, however a style writes their
// names. Addresses of the web are looked up there as well, without https://: a copy of https://example.org/tiles/1/0/0.pbf is
// at example.org/tiles/1/0/0.pbf.
func Files(directory string) func(context.Context, string) ([]byte, error) {
	return func(_ context.Context, address string) ([]byte, error) {
		name := address
		if strings.Contains(address, "://") {
			parts, err := url.Parse(address)
			if err != nil {
				return nil, errors.New("it is no address")
			}
			name = parts.Path
			if parts.Scheme != "file" {
				name = parts.Host + parts.Path
			}
		}
		root, err := os.OpenRoot(directory)
		if err != nil {
			return nil, err
		}
		defer root.Close()
		return readIn(root, name)
	}
}

// readIn reads a file in root, which a name or a link does not lead out of.
func readIn(root *os.Root, name string) ([]byte, error) {
	name = filepath.FromSlash(name)
	if filepath.IsAbs(name) {
		in, err := filepath.Abs(root.Name())
		if err == nil {
			name, err = filepath.Rel(in, name)
		}
		if err != nil {
			return nil, fmt.Errorf("the file is not in %s", root.Name())
		}
	}
	return readFile(root.Stat, root.Open, name, most)
}

func readFile(stat func(string) (fs.FileInfo, error), open func(string) (*os.File, error), name string, most int64) ([]byte, error) {
	// A pipe would have this wait for somebody to write to it.
	about, err := stat(name)
	if errors.Is(err, syscall.ENOTDIR) {
		return nil, fs.ErrNotExist
	}
	if err != nil {
		return nil, err
	}
	if !about.Mode().IsRegular() {
		return nil, errors.New("it is not a file")
	}
	f, err := open(name)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return readAll(f, most)
}

func readAll(from io.Reader, most int64) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(from, most+1))
	if err == nil && int64(len(data)) > most {
		err = fmt.Errorf("it has more than %d bytes", most)
	}
	if err != nil {
		return nil, err
	}
	return data, nil
}
