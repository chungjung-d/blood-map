package bloodmap

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"io/fs"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"runtime"
	"runtime/pprof"
	"strings"
	"sync"
	"testing"
	"time"
	"unsafe"
)

// The tests take the library, which BLOODMAP_LIBRARY names, and no network. With the program blood-map in BLOODMAP_PROGRAM
// pictures are compared with its own.
func TestMain(m *testing.M) {
	if os.Getenv("BLOODMAP_LIBRARY") == "" {
		fmt.Println("nothing is tested, as BLOODMAP_LIBRARY does not name the library")
		return
	}
	if style := os.Getenv("BLOODMAP_TEST_LIVES"); style != "" {
		lives(style)
		return
	}
	if os.Getenv("BLOODMAP_TEST_LOAD") != "" {
		_, err := New(plain(nil), small)
		fmt.Println(errors.Is(err, ErrLibrary), err)
		return
	}
	os.Exit(m.Run())
}

var small = Options{Width: 400, Height: 300}

func open(t testing.TB, style string, o Options) *Map {
	t.Helper()
	m, err := Open(t.Context(), style, o)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { m.Close() })
	return m
}

func made(t testing.TB, style []byte, o Options) *Map {
	t.Helper()
	m, err := New(style, o)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { m.Close() })
	return m
}

func render(t testing.TB, m *Map) *image.NRGBA {
	t.Helper()
	p, err := m.Render(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	return p
}

func must(t testing.TB, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func TestSameAsTheProgram(t *testing.T) {
	program := os.Getenv("BLOODMAP_PROGRAM")
	if program == "" {
		t.Skip("BLOODMAP_PROGRAM does not name the program")
	}
	own, err := filepath.Abs(repository)
	must(t, err)
	style := directory(t)
	for name, c := range map[string]struct {
		style string
		o     Options
		v     *View
	}{
		"style of the repository":  {own, Options{Width: 400, Height: 300, Scale: 2}, nil},
		"tiles, icons and letters": {style, small, nil},
		"from elsewhere":           {style, Options{Width: 333, Height: 257, Scale: 1.5}, &View{Lng: -20.5, Lat: 31.25, Zoom: 2.7, Bearing: 33, Pitch: 50}},
	} {
		t.Run(name, func(t *testing.T) {
			m := open(t, c.style, c.o)
			scale := c.o.Scale
			if scale == 0 {
				scale = 1
			}
			out := filepath.Join(t.TempDir(), "program.png")
			words := []string{"--style", c.style, "--size", fmt.Sprintf("%dx%d", c.o.Width, c.o.Height), "--scale", fmt.Sprint(scale), "-o", out}
			if c.v != nil {
				must(t, m.Look(*c.v))
				words = append(words, "--center", fmt.Sprintf("%v,%v", c.v.Lng, c.v.Lat), "--zoom", fmt.Sprint(c.v.Zoom), "--bearing", fmt.Sprint(c.v.Bearing), "--pitch", fmt.Sprint(c.v.Pitch))
			}
			command := exec.Command(program, words...)
			command.Dir = filepath.Dir(c.style)
			if said, err := command.CombinedOutput(); err != nil {
				t.Fatal(err, string(said))
			}
			data, err := os.ReadFile(out)
			must(t, err)
			want, err := png.Decode(bytes.NewReader(data))
			must(t, err)
			got := render(t, m)
			if n := differs(t, got, want); n != 0 {
				t.Errorf("%d pixels differ", n)
			}
			colors := map[[4]byte]bool{}
			for i := 0; i < len(got.Pix); i += 4 {
				colors[[4]byte(got.Pix[i:])] = true
			}
			if len(colors) < 100 {
				t.Error("it is no comparison if there is nothing on them")
			}
		})
	}
}

func TestLoad(t *testing.T) {
	render(t, made(t, plain(nil), small))
	if err := Load(os.Getenv("BLOODMAP_LIBRARY")); !errors.Is(err, ErrLibrary) || !strings.Contains(err.Error(), "already") {
		t.Error(err)
	}
	for _, path := range []string{"nowhere", t.TempDir(), repository, os.Args[0]} {
		command := exec.Command(os.Args[0])
		command.Env = append(os.Environ(), "BLOODMAP_TEST_LOAD=1", "BLOODMAP_LIBRARY="+path)
		said, err := command.CombinedOutput()
		if err != nil || !strings.HasPrefix(string(said), "true ") {
			t.Error(path, err, string(said))
		}
	}
}

func TestPicture(t *testing.T) {
	p := render(t, made(t, plain(nil), Options{Width: 30, Height: 20, Scale: 1.5}))
	if p.Bounds() != image.Rect(0, 0, 45, 30) || p.NRGBAAt(3, 3) != (color.NRGBA{0x33, 0x66, 0x99, 255}) {
		t.Error(p.Bounds(), p.NRGBAAt(3, 3))
	}
	// What no layer covers is clear, and colors are not multiplied by that.
	half := []byte(`{"version": 8, "sources": {}, "layers": [{"id": "half", "type": "background", "paint": {"background-color": "rgba(255, 0, 0, 0.5)"}}]}`)
	c := render(t, made(t, half, Options{Width: 8, Height: 8})).NRGBAAt(3, 3)
	if c.R != 255 || c.G != 0 || c.A < 127 || c.A > 128 {
		t.Error(c)
	}
	if c := render(t, made(t, []byte(`{"version": 8, "sources": {}, "layers": []}`), Options{Width: 8, Height: 8})).NRGBAAt(3, 3); c != (color.NRGBA{}) {
		t.Error(c)
	}
}

func TestTheWayThereDoesNotMatter(t *testing.T) {
	style := directory(t)
	there := View{Lng: -50, Lat: -30, Zoom: 3, Pitch: 40}
	m := open(t, style, small)
	first := render(t, m)
	if n := differs(t, render(t, m), first); n != 0 {
		t.Errorf("%d pixels differ the second time", n)
	}
	must(t, m.Look(there))
	fresh := open(t, style, small)
	must(t, fresh.Look(there))
	if n := differs(t, render(t, m), render(t, fresh)); n != 0 {
		t.Errorf("%d pixels differ elsewhere", n)
	}
	must(t, m.SetProperty("ground", "fill-color", "#ff0000"))
	red := render(t, m)
	if differs(t, red, render(t, fresh)) < 1000 {
		t.Error("nothing became red")
	}
	must(t, m.SetProperty("ground", "fill-color", "#206040"))
	if n := differs(t, render(t, m), render(t, fresh)); n != 0 {
		t.Errorf("%d pixels differ after a change and back", n)
	}
	must(t, m.Resize(200, 100, 2))
	if p := render(t, m); p.Bounds() != image.Rect(0, 0, 400, 200) {
		t.Error(p.Bounds())
	}
}

func TestSizes(t *testing.T) {
	type size struct {
		width, height int
		scale         float64
	}
	wrong := []size{{0, 1, 1}, {-1, 1, 1}, {1, 1 << 40, 1}, {16385, 1, 1}, {16384, 16384, 1}, {9000, 10, 2}, {1, 1, 0}, {1, 1, -1}, {1, 1, 17}, {1, 1, math.NaN()}, {1, 1, math.Inf(1)}}
	m := made(t, plain(nil), small)
	for _, s := range wrong {
		if m.Resize(s.width, s.height, s.scale) == nil {
			t.Error(s)
		}
		if _, err := New(plain(nil), Options{Width: s.width, Height: s.height, Scale: s.scale}); err == nil && s.scale != 0 {
			t.Error(s)
		}
	}
	if p := render(t, m); p.Bounds() != image.Rect(0, 0, 400, 300) {
		t.Error(p.Bounds())
	}
	must(t, m.Resize(1, 1, 0.01))
	if p := render(t, m); len(p.Pix) != 4 {
		t.Error(p.Bounds())
	}
}

func TestLook(t *testing.T) {
	m := open(t, directory(t), small)
	if v := m.View(); v != (View{Lng: 10, Lat: 20, Zoom: 2}) {
		t.Error(v)
	}
	must(t, m.Look(View{Lng: 11, Lat: 21, Zoom: 1.5, Bearing: 30}))
	x, y, ok := m.Project(11, 21)
	if !ok || math.Abs(x-200) > 1e-6 || math.Abs(y-150) > 1e-6 {
		t.Error(x, y, ok)
	}
	lng, lat, ok := m.Unproject(x, y)
	if !ok || math.Abs(lng-11) > 1e-6 || math.Abs(lat-21) > 1e-6 {
		t.Error(lng, lat, ok)
	}
	must(t, m.Fit(100, 10, 120, 20, 20))
	for _, c := range [][2]float64{{100, 10}, {120, 20}, {100, 20}, {120, 10}} {
		if x, y, ok := m.Project(c[0], c[1]); !ok || x < 19 || x > 381 || y < 19 || y > 281 {
			t.Error(c, x, y, ok)
		}
	}
	for _, v := range []View{{Lng: math.NaN()}, {Zoom: math.Inf(1)}} {
		if m.Look(v) == nil {
			t.Error(v)
		}
	}
	if m.Fit(1, 2, 3, math.NaN(), 0) == nil {
		t.Error("it went nowhere")
	}
	if _, _, ok := m.Project(math.NaN(), 0); ok {
		t.Error("it is nowhere")
	}
}

func TestWhatIsOnIt(t *testing.T) {
	m := open(t, directory(t), small)
	if a, n := m.Attribution(), m.Notes(); a != "Made up" || len(n) != 0 {
		t.Error(a, n)
	}
	x, y, _ := m.Project(10, 10)
	at, err := m.FeaturesAt(t.Context(), x, y, 3, "stops")
	must(t, err)
	if len(at) == 0 || at[0].Properties["name"] != "Stop 10" || at[0].Layer != "stops" || at[0].Source != "stops" || !strings.Contains(string(at[0].Geometry), "Point") {
		t.Error(at)
	}
	if all, err := m.FeaturesIn(t.Context(), image.Rectangle{}, "stops"); err != nil || len(all) < 5 {
		t.Error(all, err)
	}
	if none, err := m.FeaturesIn(t.Context(), image.Rect(0, 0, 1, 1), "stops"); err != nil || len(none) != 0 {
		t.Error(none, err)
	}
	groups, err := m.FeaturesIn(t.Context(), image.Rectangle{}, "groups")
	must(t, err)
	if len(groups) == 0 {
		t.Fatal("there are no groups")
	}
	id, count := groups[0].Properties["cluster_id"].(float64), groups[0].Properties["point_count"].(float64)
	if c, err := m.Cluster(t.Context(), "groups", int(id), 100, 0); err != nil || c == nil || len(c.Points) != int(count) {
		t.Error(c, err)
	}
	if c, err := m.Cluster(t.Context(), "groups", 123456, 10, 0); err != nil || c != nil {
		t.Error(c, err)
	}
}

func TestChanges(t *testing.T) {
	m := made(t, plain(nil), small)
	sea := render(t, m)
	same := func(want *image.NRGBA) {
		t.Helper()
		if n := differs(t, render(t, m), want); n != 0 {
			t.Errorf("%d pixels differ", n)
		}
	}
	must(t, m.AddSource("land", object{"type": "geojson", "data": square(-10, -10, 10, 10)}))
	must(t, m.AddLayer(object{"id": "land", "type": "fill", "source": "land", "paint": object{"fill-color": "#ff0000"}}, ""))
	land := render(t, m)
	if c := land.NRGBAAt(200, 150); c != (color.NRGBA{255, 0, 0, 255}) {
		t.Error(c)
	}
	must(t, m.AddLayer(object{"id": "over", "type": "background", "paint": object{"background-color": "#00ff00"}}, "land"))
	if c := render(t, m).NRGBAAt(0, 0); c != (color.NRGBA{0, 255, 0, 255}) {
		t.Error(c)
	}
	must(t, m.RemoveLayer("over"))
	same(land)
	must(t, m.SetData("land", square(100, 50, 101, 51)))
	same(sea)
	must(t, m.SetData("land", object{"type": "Feature", "properties": object{"a": 1}, "geometry": square(-10, -10, 10, 10)}))
	must(t, m.SetFilter("land", list{"==", list{"get", "a"}, 2}))
	same(sea)
	must(t, m.SetFilter("land", nil))
	same(land)
	must(t, m.Change("set_zoom_range", object{"layer": "land", "least": 5}))
	same(sea)
	must(t, m.AddImage("dot", pngOf(8, func(_, _ int) color.NRGBA { return color.NRGBA{1, 2, 3, 255} }), nil))
	must(t, m.RemoveLayer("land"))
	must(t, m.RemoveSource("land"))
	for name, err := range map[string]error{
		"a layer that is gone": m.RemoveLayer("land"),
		"no change":            m.Change("fly", nil),
		"no picture":           m.AddImage("a", []byte("no picture"), nil),
		"no number":            m.SetProperty("sea", "background-opacity", math.NaN()),
		"no data":              m.SetData("land", func() {}),
	} {
		if !errors.Is(err, ErrStyle) {
			t.Errorf("%s: %v", name, err)
		}
	}
	same(sea)
}

func TestBrokenStyles(t *testing.T) {
	style := directory(t)
	text, err := os.ReadFile(style)
	must(t, err)
	broken := filepath.Join(filepath.Dir(style), "broken.json")
	for _, b := range [][]byte{nil, []byte("{"), []byte("[]"), []byte("null"), []byte("\xff\xfe"), []byte(`{"version": 8}`), text[:len(text)-5], bytes.Repeat([]byte("["), 100_000)} {
		must(t, os.WriteFile(broken, b, 0o644))
		if _, err := Open(t.Context(), broken, small); !errors.Is(err, ErrStyle) || !strings.Contains(err.Error(), "broken.json") {
			t.Errorf("%.20q: %v", b, err)
		}
		if _, err := New(b, small); !errors.Is(err, ErrStyle) {
			t.Errorf("%.20q: %v", b, err)
		}
	}
	if _, err := Open(t.Context(), filepath.Join(filepath.Dir(style), "nowhere.json"), small); !errors.Is(err, fs.ErrNotExist) {
		t.Error(err)
	}
	if _, err := Open(t.Context(), filepath.Dir(style), small); err == nil {
		t.Error("a directory is no style")
	}
	// One with a mistake is shown without what that is about, unless the map is strict.
	strict := small
	strict.Strict = true
	open(t, style, strict)
	bad := []byte(`{"version": 8, "sources": {}, "layers": [{"id": "land", "type": "background", "paint": {"background-opacity": "half"}}]}`)
	if m, err := New(bad, small); err != nil {
		t.Error(err)
	} else {
		m.Close()
	}
	if _, err := New(bad, strict); !errors.Is(err, ErrStyle) || !strings.Contains(err.Error(), "layers[0].paint.background-opacity") {
		t.Error(err)
	}
	// A bit here and there: what comes of it is a picture or an error, and no end of the program.
	for at := 0; at < len(text); at += 23 {
		hurt := bytes.Clone(text)
		hurt[at] ^= 1 << (at % 8)
		must(t, os.WriteFile(broken, hurt, 0o644))
		m, err := Open(t.Context(), broken, Options{Width: 64, Height: 64, NoFonts: true})
		if err != nil {
			if !errors.Is(err, ErrStyle) {
				t.Error(at, err)
			}
			continue
		}
		var lacks *IncompleteError
		if _, err := m.Render(t.Context()); err != nil && !errors.As(err, &lacks) {
			t.Error(at, err)
		}
		m.Close()
	}
}

func TestBrokenData(t *testing.T) {
	style := directory(t)
	whole := render(t, open(t, style, small))
	for _, name := range []string{"ground/2/2/1.pbf", "photo/3/4/3.png", "stops.geojson", "icons.png", "icons.json"} {
		path := filepath.Join(filepath.Dir(style), filepath.FromSlash(name))
		good, err := os.ReadFile(path)
		must(t, err)
		for _, b := range [][]byte{good[:len(good)/2], bytes.Repeat([]byte{255}, 1000), nil} {
			must(t, os.WriteFile(path, b, 0o644))
			if differs(t, render(t, open(t, style, small)), whole) == 0 {
				t.Errorf("%s with %d bytes is as good as the whole", name, len(b))
			}
		}
		must(t, os.WriteFile(path, good, 0o644))
	}
	if n := differs(t, render(t, open(t, style, small)), whole); n != 0 {
		t.Errorf("%d pixels differ", n)
	}
}

func styleAt(address string) []byte {
	return plain(object{"a": object{"type": "geojson", "data": address}}, object{"id": "a", "type": "fill", "source": "a"})
}

func TestFetch(t *testing.T) {
	o := small
	var asked []string
	o.Fetch = func(_ context.Context, address string) ([]byte, error) {
		asked = append(asked, address)
		return encoded(square(-10, -10, 10, 10)), nil
	}
	if c := render(t, made(t, styleAt("https://example.org/a.json?key=1"), o)).NRGBAAt(200, 150); c != (color.NRGBA{0, 0, 0, 255}) {
		t.Error(c)
	}
	if !reflect.DeepEqual(asked, []string{"https://example.org/a.json?key=1"}) {
		t.Error(asked)
	}

	// What does not come is missing in every picture, and asked for once for each.
	why := errors.New("not today")
	tries := 0
	o.Fetch = func(context.Context, string) ([]byte, error) { tries++; return nil, why }
	m := made(t, styleAt("https://example.org/a.json?key=secret"), o)
	for n := 1; n < 4; n++ {
		p, err := m.Render(t.Context())
		var lacks *IncompleteError
		if p == nil || !errors.As(err, &lacks) || !errors.Is(err, why) || lacks.Missing["https://example.org/a.json"] != why || strings.Contains(err.Error(), "secret") || tries != n {
			t.Error(p == nil, err, tries)
		}
	}
	if _, err := m.FeaturesAt(t.Context(), 1, 1, 3); !errors.Is(err, why) {
		t.Error(err)
	}

	// That there is nothing is an answer.
	o.Fetch = func(context.Context, string) ([]byte, error) { return nil, fmt.Errorf("a: %w", fs.ErrNotExist) }
	render(t, made(t, styleAt("https://example.org/a.json"), o))

	for _, address := range []string{"data:application/json,%7B%22type%22:%22Point%22,%22coordinates%22:[0,0]%7D", "data:;base64,eyJ0eXBlIjoiUG9pbnQiLCJjb29yZGluYXRlcyI6WzAsMF19", "data:;base64,eyJ0eXBlIjoiUG9pbnQiLCJjb29yZGluYXRlcyI6WzAsMF0gfQ=="} {
		m := made(t, styleAt(address), small)
		render(t, m)
		if n := m.Notes(); len(n) != 0 {
			t.Error(address, n)
		}
	}
	for _, address := range []string{"data:nothing", "data:;base64,?", "data:,%"} {
		if _, err := made(t, styleAt(address), small).Render(t.Context()); err == nil {
			t.Error(address)
		}
	}
}

func TestContext(t *testing.T) {
	o := small
	begun, comes := make(chan struct{}, 9), make(chan struct{})
	o.Fetch = func(ctx context.Context, _ string) ([]byte, error) {
		begun <- struct{}{}
		select {
		case <-comes:
			return encoded(square(-10, -10, 10, 10)), nil
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	m := made(t, styleAt("https://example.org/a.json"), o)
	ctx, stop := context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer stop()
	if p, err := m.Render(ctx); p != nil || !errors.Is(err, context.DeadlineExceeded) {
		t.Error(p, err)
	}
	<-begun
	// Somebody else waits for the map, and not for ever.
	long, end := context.WithCancel(t.Context())
	done := make(chan error)
	go func() {
		_, err := m.Render(long)
		done <- err
	}()
	<-begun
	ctx, stop = context.WithTimeout(t.Context(), 50*time.Millisecond)
	defer stop()
	if _, err := m.Render(ctx); !errors.Is(err, context.DeadlineExceeded) {
		t.Error(err)
	}
	end()
	if err := <-done; !errors.Is(err, context.Canceled) {
		t.Error(err)
	}
	if _, err := m.Render(long); !errors.Is(err, context.Canceled) {
		t.Error(err)
	}
	// The next picture has what those lacked.
	close(comes)
	if c := render(t, m).NRGBAAt(200, 150); c != (color.NRGBA{0, 0, 0, 255}) {
		t.Error(c)
	}
}

// A style reads no file that it is not beside of, whatever it calls it.
func TestStylesOfStrangers(t *testing.T) {
	at := t.TempDir()
	secret := filepath.Join(at, "secret.json")
	must(t, os.WriteFile(secret, encoded(square(-10, -10, 10, 10)), 0o644))
	below := filepath.Join(at, "below")
	must(t, os.Mkdir(below, 0o755))
	names := []string{secret, "file://" + filepath.ToSlash(secret), "../secret.json", "font:" + secret, "x/../../secret.json", "//localhost/secret.json", `\\localhost\secret.json`, `..\secret.json`}
	if runtime.GOOS != "windows" {
		must(t, os.Symlink(secret, filepath.Join(below, "link.json")))
		names = append(names, "link.json")
	}
	for _, name := range names {
		style := filepath.Join(below, "style.json")
		must(t, os.WriteFile(style, styleAt(name), 0o644))
		for where, m := range map[string]*Map{"beside": open(t, style, small), "nowhere": made(t, styleAt(name), small)} {
			p, err := m.Render(t.Context())
			var lacks *IncompleteError
			if err != nil && !errors.As(err, &lacks) {
				t.Fatal(err)
			}
			if c := p.NRGBAAt(200, 150); c != (color.NRGBA{0x33, 0x66, 0x99, 255}) {
				t.Errorf("%s, %s: %v", name, where, c)
			}
		}
	}
}

func TestClosed(t *testing.T) {
	m := made(t, plain(nil), small)
	must(t, m.Close())
	must(t, m.Close())
	_, rendered := m.Render(t.Context())
	_, found := m.FeaturesAt(t.Context(), 1, 1, 3)
	for _, err := range []error{rendered, found, m.Look(View{}), m.Fit(1, 2, 3, 4, 5), m.Resize(1, 1, 1), m.SetData("a", nil), m.AddImage("a", nil, nil)} {
		if !errors.Is(err, ErrClosed) {
			t.Error(err)
		}
	}
	if _, _, ok := m.Project(0, 0); ok || m.View() != (View{}) || m.Attribution() != "" || m.Notes() != nil {
		t.Error("something is left")
	}
}

func TestNumbersThatAreNoMaps(t *testing.T) {
	h, err := newHandle("a", "{}")
	must(t, err)
	h.close(ErrClosed)
	for _, id := range []uint64{0, 1, 12345, 1 << 63, math.MaxUint64} {
		wrong := &handle{id: id}
		names, err := wrong.asks(0)
		if len(names) != 0 || err != nil {
			t.Error(names, err)
		}
		if err := wrong.draw(0, make([]byte, 64)); !errors.Is(err, ErrLibrary) {
			t.Error(err)
		}
	}
}

// The library is called as nobody can through Map. That ends the map, and nothing else.
func TestSomethingGoesWrongInside(t *testing.T) {
	h, err := newHandle("a", "{}")
	must(t, err)
	nothing := struct {
		at       unsafe.Pointer
		len, cap int
	}{nil, 5, 5}
	if err := h.give("a", *(*[]byte)(unsafe.Pointer(&nothing)), 200); !errors.Is(err, ErrLibrary) || len(err.Error()) < 40 {
		t.Error(err)
	}
	if _, err := h.state(); !errors.Is(err, ErrLibrary) {
		t.Error(err)
	}
	render(t, made(t, plain(nil), small))
}

func TestOneMapForMany(t *testing.T) {
	m := open(t, directory(t), Options{Width: 100, Height: 80})
	want := render(t, m)
	// Profiles interrupt threads, those of the library too.
	var profile bytes.Buffer
	must(t, pprof.StartCPUProfile(&profile))
	defer pprof.StopCPUProfile()
	var all sync.WaitGroup
	for range 16 {
		all.Add(1)
		go func() {
			defer all.Done()
			for range 20 {
				p, err := m.Render(t.Context())
				if err != nil || !bytes.Equal(p.Pix, want.Pix) {
					t.Error(err)
				}
			}
		}()
	}
	all.Wait()
}

func TestClosedByAnother(t *testing.T) {
	style := directory(t)
	for range 20 {
		m := open(t, style, Options{Width: 100, Height: 80, NoFonts: true})
		done := make(chan error)
		for range 4 {
			go func() {
				for {
					if _, err := m.Render(t.Context()); err != nil {
						done <- err
						return
					}
				}
			}()
		}
		time.Sleep(10 * time.Millisecond)
		m.Close()
		for range 4 {
			if err := <-done; !errors.Is(err, ErrClosed) {
				t.Error(err)
			}
		}
	}
}

// Maps that come and go on many goroutines, and are left to Go, keep no memory. It is measured in a process that did nothing
// else, as what there was at most says nothing after something large.
func TestManyMaps(t *testing.T) {
	command := exec.Command(os.Args[0])
	command.Env = append(os.Environ(), "BLOODMAP_TEST_LIVES="+directory(t))
	said, err := command.CombinedOutput()
	if err != nil {
		t.Fatal(err, string(said))
	}
	var before, more int
	if _, err := fmt.Sscan(string(said), &before, &more); err != nil {
		t.Fatal(err, string(said))
	}
	t.Logf("1500 more maps: %d KB more than the %d before", more, before)
	if before < 8192 || more > 32768 {
		t.Error("that is too much, or was not measured")
	}
}

func lives(style string) {
	life := func() []byte {
		m, err := Open(context.Background(), style, Options{Width: 100, Height: 80, NoFonts: true})
		if err != nil {
			panic(err)
		}
		p, err := m.Render(context.Background())
		if err != nil {
			panic(err)
		}
		return p.Pix
	}
	want := life()
	round := func(n int) {
		var all sync.WaitGroup
		for range 8 {
			all.Add(1)
			go func() {
				defer all.Done()
				for i := range n / 8 {
					if !bytes.Equal(life(), want) {
						panic("it is another picture")
					}
					if i%10 == 0 {
						runtime.GC()
					}
				}
			}()
		}
		all.Wait()
	}
	round(304)
	before := mostMemory()
	round(1504)
	fmt.Println(before, mostMemory()-before)
}
