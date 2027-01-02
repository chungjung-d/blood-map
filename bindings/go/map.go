//go:build cgo

// Package bloodmap makes pictures of maps in MapLibre styles, without a graphics card, a browser or a display.
//
//	m, err := bloodmap.Open(ctx, "https://tiles.openfreemap.org/styles/liberty", bloodmap.Options{Width: 800, Height: 600, Scale: 2})
//	if err != nil {
//		return err
//	}
//	defer m.Close()
//	v := m.View()
//	v.Lng, v.Lat, v.Zoom = 126.978, 37.5665, 14
//	if err := m.Look(v); err != nil {
//		return err
//	}
//	picture, err := m.Render(ctx)
//
// It calls a shared library, libbloodmap, which does not come with the module: see [Load], and
// https://github.com/chungjung-d/blood-map/blob/main/docs/go.md for where to get it.
package bloodmap

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"io/fs"
	"maps"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

const (
	// most is how large an answer or a file may be, and mostFont a font.
	most     = 64 << 20
	mostFont = 256 << 20
	// long is the milliseconds after which everything that fades or glides has come to rest.
	long = 3_600_000
	// atOnce is how many things are fetched at a time.
	atOnce = 12
)

// ErrStyle is what errors are about a style, or a change to it, that cannot be used.
var ErrStyle = errors.New("bloodmap: the style cannot be used")

// IncompleteError says that a view lacks something.
type IncompleteError struct {
	// Missing is what could not be fetched, by its address without what comes after a question mark, which may be a key.
	Missing map[string]error
}

func (e *IncompleteError) Error() string {
	names := slices.Sorted(maps.Keys(e.Missing))
	text := "bloodmap: could not be fetched: "
	for i, name := range names[:min(len(names), 3)] {
		if i > 0 {
			text += "; "
		}
		text += name + ": " + e.Missing[name].Error()
	}
	if len(names) > 3 {
		text += fmt.Sprintf("; and %d more", len(names)-3)
	}
	return text
}

// Unwrap gives [errors.Is] and [errors.As] the reasons.
func (e *IncompleteError) Unwrap() []error { return slices.Collect(maps.Values(e.Missing)) }

// Options are how a map is opened. None of them is needed.
type Options struct {
	// Width and Height are the size in CSS pixels, 1024 by 768 if they are 0, and Scale is how many pixels of the picture
	// there are to one of them, 1 if it is 0.
	Width, Height int
	Scale         float64

	// Fonts are files for letters that the style brings no font for, best first; Chinese, Japanese and Korean are often among
	// them. Without any it takes those that computers usually have, and with NoFonts none.
	Fonts   []string
	NoFonts bool

	// Fetch gets what is at an address that the style names, and [Web.Fetch] of an empty [Web] is what does it otherwise. It
	// is called on several goroutines at once. An error that is [fs.ErrNotExist] says that there is nothing, which is an
	// answer too. Beside a style that is a file, files are read from its directory and below, without Fetch.
	Fetch func(ctx context.Context, address string) ([]byte, error)

	// Strict refuses a style that has any mistake, by the style specification, with an error that lists them. Without it the
	// map shows what it can of it, and [Map.Notes] tells of what it cannot.
	Strict bool
}

// View is where a map is looked at from.
type View struct {
	Lng, Lat, Zoom float64
	// Bearing is in degrees clockwise from north, Pitch the tilt in degrees, 0 to 85, and Roll how many degrees the camera is
	// turned around its own axis.
	Bearing, Pitch, Roll float64
}

// Map is a map that makes pictures of itself. Any goroutine may use it, and waits while another one does.
type Map struct {
	// turn has something in it while somebody uses the rest.
	turn          chan struct{}
	h             *handle
	width, height int
	scale         float64
	fetch         func(context.Context, string) ([]byte, error)
	files         *os.Root
	fonts         map[string]bool
	now           float64
	missing       map[string]error
}

type state struct {
	View
	Round   float64
	Open    bool
	Moving  bool
	Credit  string
	Trouble string
	Notes   []string
}

// Open opens the style at an address of the web, or in a file.
func Open(ctx context.Context, style string, o Options) (*Map, error) {
	m, err := begin(o)
	if err != nil {
		return nil, err
	}
	if isRemote(style) {
		data, err := m.fetch(ctx, style)
		if err != nil {
			return nil, fmt.Errorf("bloodmap: %s: %w", withoutQuery(style), err)
		}
		return m.open(style, style, data, o)
	}
	m.files, err = os.OpenRoot(filepath.Dir(style))
	if err != nil {
		return nil, fmt.Errorf("bloodmap: %w", err)
	}
	data, err := readIn(m.files, filepath.Base(style))
	if err != nil {
		m.files.Close()
		return nil, fmt.Errorf("bloodmap: %w", err)
	}
	return m.open(style, here, data, o)
}

// New opens a style that is here already, as JSON. It can read no files, unless o.Fetch does.
func New(style []byte, o Options) (*Map, error) {
	m, err := begin(o)
	if err != nil {
		return nil, err
	}
	return m.open("it", here, style, o)
}

// here is the address of a style that is at none of the web. It says nothing of where it is.
const here = "style.json"

func begin(o Options) (*Map, error) {
	m := &Map{turn: make(chan struct{}, 1), width: o.Width, height: o.Height, scale: o.Scale, fetch: o.Fetch, missing: map[string]error{}}
	if m.width == 0 && m.height == 0 {
		m.width, m.height = 1024, 768
	}
	if m.scale == 0 {
		m.scale = 1
	}
	if m.fetch == nil {
		m.fetch = usual.Fetch
	}
	_, _, err := pixels(m.width, m.height, m.scale)
	return m, err
}

func (m *Map) open(name, address string, style []byte, o Options) (*Map, error) {
	options := map[string]any{"still": true, "clear": true, "scale": m.scale, "fonts": !o.NoFonts, "strict": o.Strict}
	if len(o.Fonts) > 0 && !o.NoFonts {
		m.fonts = map[string]bool{}
		for _, font := range o.Fonts {
			path, err := filepath.Abs(font)
			if err != nil {
				return nil, fmt.Errorf("bloodmap: %w", err)
			}
			m.fonts[path] = true
		}
		options["fonts"] = slices.Collect(maps.Keys(m.fonts))
	}
	text, err := json.Marshal(options)
	if err == nil {
		m.h, err = newHandle(address, string(text))
	}
	if err != nil {
		m.Close()
		return nil, err
	}
	err = m.h.size(m.width, m.height, m.scale)
	if err == nil {
		err = m.h.give(address, style, 200)
	}
	var s state
	if err == nil {
		s, err = m.state()
	}
	if err == nil && !s.Open {
		err = fmt.Errorf("%w: %s: %s", ErrStyle, withoutQuery(name), withoutKeys(strings.TrimPrefix(s.Trouble, address+": ")))
	}
	if err != nil {
		m.Close()
		return nil, err
	}
	return m, nil
}

// Close gives the memory of the map back. Without it that happens some time after nobody has the map any more.
func (m *Map) Close() error {
	m.turn <- struct{}{}
	defer m.leave()
	if m.h != nil {
		m.h.close(ErrClosed)
	}
	if m.files != nil {
		m.files.Close()
	}
	return nil
}

func (m *Map) enter(ctx context.Context) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	select {
	case m.turn <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (m *Map) leave() { <-m.turn }

// Render fetches what the view needs and is not here yet, and draws it. What no layer covers is clear.
//
// If something could not be fetched there is a picture without it, and the error is an [*IncompleteError]. Who sends
// pictures on should not take that for a whole one. The next Render asks for it again. If ctx ends there is no picture.
func (m *Map) Render(ctx context.Context) (*image.NRGBA, error) {
	if err := m.enter(ctx); err != nil {
		return nil, err
	}
	defer m.leave()
	// By now what was missing may have come, and whatever moves has arrived.
	m.now += long
	clear(m.missing)
	if err := m.load(ctx); err != nil {
		return nil, err
	}
	width, height, err := pixels(m.width, m.height, m.scale)
	if err != nil {
		return nil, err
	}
	picture := image.NewNRGBA(image.Rect(0, 0, width, height))
	if err := m.h.draw(m.now, picture.Pix); err != nil {
		return nil, err
	}
	s, err := m.state()
	if err == nil && s.Moving {
		// What has just come fades in from there on.
		m.now += long
		err = m.h.draw(m.now, picture.Pix)
	}
	if err != nil {
		return nil, err
	}
	return picture, m.incomplete()
}

func (m *Map) incomplete() error {
	if len(m.missing) == 0 {
		return nil
	}
	return &IncompleteError{Missing: maps.Clone(m.missing)}
}

// Resize gives the pictures another size in CSS pixels, and another scale.
func (m *Map) Resize(width, height int, scale float64) error {
	m.turn <- struct{}{}
	defer m.leave()
	if err := m.h.size(width, height, scale); err != nil {
		return err
	}
	m.width, m.height, m.scale = width, height, scale
	return nil
}

// View is where the map is looked at from, which the style says at first. It is the zero one if the map is closed.
func (m *Map) View() View {
	m.turn <- struct{}{}
	defer m.leave()
	s, _ := m.state()
	return s.View
}

// Look looks at the map from elsewhere.
func (m *Map) Look(v View) error {
	m.turn <- struct{}{}
	defer m.leave()
	return m.h.look(v)
}

// Fit goes to where all between west, south, east and north is in view, turned and tilted as the map is, with padding CSS
// pixels left at every edge.
func (m *Map) Fit(west, south, east, north, padding float64) error {
	m.turn <- struct{}{}
	defer m.leave()
	c, round, err := m.camera()
	if err != nil {
		return err
	}
	c, err = c.fit(round, [4]float64{west, south, east, north}, padding)
	if err != nil {
		return err
	}
	return m.h.look(View{c[0], c[1], c[2], c[3], c[4], c[5]})
}

// Project says where the ground at a longitude and latitude is in the view, in CSS pixels from its top left. It is not ok if
// that is behind the camera or the globe, or the map is closed. Hills are not taken into account.
func (m *Map) Project(lng, lat float64) (x, y float64, ok bool) {
	m.turn <- struct{}{}
	defer m.leave()
	c, round, err := m.camera()
	if err != nil || finite(lng, lat) != nil {
		return 0, 0, false
	}
	return c.spot(round, lng, lat)
}

// Unproject says which longitude and latitude are at a point of the view. It is not ok for the sky.
func (m *Map) Unproject(x, y float64) (lng, lat float64, ok bool) {
	m.turn <- struct{}{}
	defer m.leave()
	c, round, err := m.camera()
	if err != nil || finite(x, y) != nil {
		return 0, 0, false
	}
	return c.place(round, x, y)
}

func (m *Map) camera() (camera, float64, error) {
	s, err := m.state()
	return camera{s.Lng, s.Lat, s.Zoom, s.Bearing, s.Pitch, s.Roll, float64(m.width), float64(m.height)}, s.Round, err
}

// Attribution is whom the sources ask to name, without links. It is not on the picture: show it beside.
func (m *Map) Attribution() string {
	m.turn <- struct{}{}
	defer m.leave()
	s, _ := m.state()
	return s.Credit
}

// Notes say what in the style, or of what it names, cannot be used and was left out.
func (m *Map) Notes() []string {
	m.turn <- struct{}{}
	defer m.leave()
	s, _ := m.state()
	for i, note := range s.Notes {
		s.Notes[i] = withoutKeys(note)
	}
	return s.Notes
}

func (m *Map) state() (s state, err error) {
	text, err := m.h.state()
	if err == nil {
		err = json.Unmarshal(text, &s)
	}
	return s, err
}

// Feature is a GeoJSON feature on the map, and which layer shows it.
type Feature struct {
	// ID is a number or a text, or nil.
	ID                         any
	Layer, Source, SourceLayer string
	Properties                 map[string]any
	// State is what was said about it with the change set_feature_state.
	State map[string]any
	// Geometry is GeoJSON: what of the feature is in the tile that it comes from.
	Geometry json.RawMessage
}

// FeaturesAt is what is drawn within reach CSS pixels of a point of the view, topmost first; 3 is a good reach for a mouse.
// With layers, it is only what those draw. If something could not be fetched the error is as with [Map.Render].
func (m *Map) FeaturesAt(ctx context.Context, x, y, reach float64, layers ...string) ([]Feature, error) {
	var found []Feature
	return found, m.find(ctx, map[string]any{"x": x, "y": y, "reach": reach}, layers, &found)
}

// FeaturesIn is the same for all that is in an area of the view, or in all of it if area is empty. A feature that is in
// several tiles comes several times, each time as what of it is in one.
func (m *Map) FeaturesIn(ctx context.Context, area image.Rectangle, layers ...string) ([]Feature, error) {
	what := map[string]any{}
	if !area.Empty() {
		what["area"] = [4]int{area.Min.X, area.Min.Y, area.Max.X, area.Max.Y}
	}
	var found []Feature
	return found, m.find(ctx, what, layers, &found)
}

// Cluster is a group of points.
type Cluster struct {
	// Zoom is the zoom level from which on it is shown as several.
	Zoom   float64
	Points []Feature
}

// Cluster is what is in the group of points whose cluster_id, which is among its properties, is id: at most limit points
// after the first offset. It is nil if there is no such group.
func (m *Map) Cluster(ctx context.Context, source string, id, limit, offset int) (*Cluster, error) {
	var found *Cluster
	return found, m.find(ctx, map[string]any{"source": source, "cluster": id, "limit": limit, "offset": offset}, nil, &found)
}

func (m *Map) find(ctx context.Context, what map[string]any, layers []string, found any) error {
	if len(layers) > 0 {
		what["layers"] = layers
	}
	text, err := json.Marshal(what)
	if err != nil {
		return fmt.Errorf("bloodmap: %w", err)
	}
	if err := m.enter(ctx); err != nil {
		return err
	}
	defer m.leave()
	if err := m.load(ctx); err != nil {
		return err
	}
	text, err = m.h.find(text)
	if err == nil {
		err = json.Unmarshal(text, found)
	}
	if err != nil {
		return err
	}
	return m.incomplete()
}

// Change changes the style: Change("set_zoom_range", map[string]any{"layer": "roads", "least": 5}). docs/go.md has all there
// are. Values are as in the style specification, and anything that [json.Marshal] makes that of.
func (m *Map) Change(do string, with map[string]any) error {
	what := maps.Clone(with)
	if what == nil {
		what = map[string]any{}
	}
	what["do"] = do
	text, err := json.Marshal(what)
	if err != nil {
		return fmt.Errorf("%w: %w", ErrStyle, err)
	}
	m.turn <- struct{}{}
	defer m.leave()
	return wrong(m.h.change(text))
}

func wrong(text []byte, err error) error {
	if err == nil && len(text) > 0 {
		err = fmt.Errorf("%w: %s", ErrStyle, withoutKeys(string(text)))
	}
	return err
}

// AddSource adds a source, as it is in a style: {"type": "geojson", "data": ...}.
func (m *Map) AddSource(source string, value any) error {
	return m.Change("add_source", map[string]any{"source": source, "value": value})
}

// RemoveSource removes a source.
func (m *Map) RemoveSource(source string) error {
	return m.Change("remove_source", map[string]any{"source": source})
}

// SetData gives a GeoJSON source other data, or the address of some.
func (m *Map) SetData(source string, data any) error {
	return m.Change("set_data", map[string]any{"source": source, "value": data})
}

// AddLayer adds a layer, as it is in a style, below the layer before, or on top if that is empty.
func (m *Map) AddLayer(layer any, before string) error {
	return m.Change("add_layer", map[string]any{"value": layer, "before": before})
}

// RemoveLayer removes a layer.
func (m *Map) RemoveLayer(layer string) error {
	return m.Change("remove_layer", map[string]any{"layer": layer})
}

// SetFilter has a layer show only what filter lets through, or all if it is nil.
func (m *Map) SetFilter(layer string, filter any) error {
	return m.Change("set_filter", map[string]any{"layer": layer, "value": filter})
}

// SetProperty sets what is in paint or layout of a layer. With nil it is as if the style had never said.
func (m *Map) SetProperty(layer, key string, value any) error {
	return m.Change("set_property", map[string]any{"layer": layer, "key": key, "value": value})
}

// AddImage has a PNG, JPEG or WebP be the icon name for symbols and patterns. The options, which can be nil, are as in the
// index of a sprite: pixelRatio, sdf, stretchX, stretchY and content.
func (m *Map) AddImage(name string, picture []byte, options map[string]any) error {
	text, err := json.Marshal(options)
	if err != nil {
		return fmt.Errorf("%w: %w", ErrStyle, err)
	}
	m.turn <- struct{}{}
	defer m.leave()
	return wrong(m.h.image(name, picture, text))
}

type got struct {
	address string
	data    []byte
	err     error
}

// load gets what the view needs. What that is depends on what has come, so it goes on until nothing is left.
func (m *Map) load(ctx context.Context) error {
	names, err := m.h.asks(m.now)
	if err != nil || len(names) == 0 {
		return err
	}
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	waiting := map[string]bool{}
	defer func() { m.giveUp(slices.Collect(maps.Keys(waiting))) }()
	came := make(chan got)
	room := make(chan struct{}, atOnce)
	for {
		for _, address := range names {
			waiting[address] = true
			go func() {
				g := got{address: address}
				select {
				case room <- struct{}{}:
					g.data, g.err = m.get(ctx, address)
					<-room
				case <-ctx.Done():
					return
				}
				select {
				case came <- g:
				case <-ctx.Done():
				}
			}()
		}
		if len(waiting) == 0 {
			return nil
		}
		select {
		case g := <-came:
			delete(waiting, g.address)
			if err := m.give(g); err != nil {
				return err
			}
		case <-ctx.Done():
			return fmt.Errorf("bloodmap: %d things did not come in time: %w", len(waiting), ctx.Err())
		}
		if names, err = m.takeAll(); err != nil {
			return err
		}
	}
}

// takeAll works what has come into the map, and says what it needs then.
func (m *Map) takeAll() ([]string, error) {
	for {
		more, err := m.h.take()
		if err != nil {
			return nil, err
		}
		if !more {
			return m.h.asks(m.now)
		}
	}
}

// giveUp has the library know that these are not coming, and whatever it asks for then. It does again in the next picture,
// but only if it was asked once more after that.
func (m *Map) giveUp(names []string) {
	for len(names) > 0 {
		for _, address := range names {
			if m.h.give(address, nil, 0) != nil {
				return
			}
		}
		names, _ = m.takeAll()
	}
}

func (m *Map) give(g got) error {
	switch {
	case g.err == nil:
		return m.h.give(g.address, g.data, 200)
	case errors.Is(g.err, fs.ErrNotExist):
		return m.h.give(g.address, nil, 404)
	}
	m.missing[withoutQuery(g.address)] = g.err
	// The library takes some answers for final, and would not ask again in the next picture.
	return m.h.give(g.address, nil, 0)
}

// get is what is at an address, which a style may have thought up.
func (m *Map) get(ctx context.Context, address string) ([]byte, error) {
	if font, ok := strings.CutPrefix(address, "font:"); ok {
		return m.font(font)
	}
	if len(address) > 5 && strings.EqualFold(address[:5], "data:") {
		return dataOf(address[5:])
	}
	if m.files != nil {
		name, isFile := strings.CutPrefix(address, "file://")
		if isFile || !strings.Contains(address, "://") {
			return readIn(m.files, name)
		}
	}
	data, err := m.fetch(ctx, address)
	if err == nil && len(data) > most {
		err = fmt.Errorf("it has more than %d bytes", most)
	}
	return data, err
}

// font is a font of the computer, or one that was named. The library says which, and this still looks.
func (m *Map) font(path string) ([]byte, error) {
	kind := strings.ToLower(filepath.Ext(path))
	if m.fonts != nil && !m.fonts[path] || kind != ".ttf" && kind != ".ttc" && kind != ".otf" {
		return nil, fs.ErrNotExist
	}
	data, err := readFile(os.Stat, func(name string) (*os.File, error) { return os.Open(name) }, path, mostFont)
	if err != nil {
		// There are others.
		return nil, fs.ErrNotExist
	}
	return data, nil
}

// dataOf is what is in an address after its data:.
func dataOf(address string) ([]byte, error) {
	about, text, ok := strings.Cut(address, ",")
	if !ok {
		return nil, errors.New("the address has no data in it")
	}
	text, err := url.PathUnescape(text)
	if err != nil {
		return nil, errors.New("the data in the address is damaged")
	}
	if !strings.HasSuffix(strings.ToLower(about), ";base64") {
		return []byte(text), nil
	}
	// What is missing at its end is often left out.
	data, err := base64.RawStdEncoding.DecodeString(strings.TrimRight(text, "="))
	if err != nil {
		return nil, fmt.Errorf("the data in the address is damaged: %w", err)
	}
	return data, nil
}
