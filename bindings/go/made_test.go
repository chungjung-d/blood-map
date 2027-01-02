package bloodmap

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
)

const repository = "../../programs/embed/style.json"

type object = map[string]any
type list = []any

func field(number uint64, what any) []byte {
	if n, ok := what.(int); ok {
		return binary.AppendUvarint(binary.AppendUvarint(nil, number<<3), uint64(n))
	}
	b := what.([]byte)
	return append(binary.AppendUvarint(binary.AppendUvarint(nil, number<<3|2), uint64(len(b))), b...)
}

// vectorTile has a square in the layer ground, whose kind is 0 or 1 as on a chessboard.
func vectorTile(x, y int) []byte {
	steps := binary.AppendUvarint(nil, 1<<3|1)
	for i, d := range []int64{512, 512, 3072, 0, 0, 3072, -3072, 0} {
		if i == 2 {
			steps = binary.AppendUvarint(steps, 3<<3|2)
		}
		// It writes signed numbers the way that tiles do.
		steps = binary.AppendVarint(steps, d)
	}
	steps = binary.AppendUvarint(steps, 1<<3|7)
	feature := bytes.Join([][]byte{field(1, x*1000+y), field(2, []byte{0, 0}), field(3, 3), field(4, steps)}, nil)
	return field(3, bytes.Join([][]byte{field(15, 2), field(1, []byte("ground")), field(2, feature), field(3, []byte("kind")), field(4, field(4, (x+y)%2)), field(5, 4096)}, nil))
}

func pngOf(size int, at func(x, y int) color.NRGBA) []byte {
	p := image.NewNRGBA(image.Rect(0, 0, size, size))
	for y := range size {
		for x := range size {
			p.SetNRGBA(x, y, at(x, y))
		}
	}
	var out bytes.Buffer
	if err := png.Encode(&out, p); err != nil {
		panic(err)
	}
	return out.Bytes()
}

// directory has a style with a bit of everything, and its data. It gives back the name of the style.
func directory(t testing.TB) string {
	at := t.TempDir()
	put := func(name string, data []byte) {
		path := filepath.Join(at, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for z := range 4 {
		for x := range 1 << z {
			for y := range 1 << z {
				put(fmt.Sprintf("ground/%d/%d/%d.pbf", z, x, y), vectorTile(x, y))
				put(fmt.Sprintf("photo/%d/%d/%d.png", z, x, y), pngOf(64, func(px, _ int) color.NRGBA { return color.NRGBA{uint8(px * 4), uint8(x * 60), uint8(y * 60), 255} }))
			}
		}
	}
	points := list{}
	for i := range 18 {
		points = append(points, object{"type": "Feature", "properties": object{"name": fmt.Sprint("Stop ", i)}, "geometry": object{"type": "Point", "coordinates": list{i*7 - 60, i*5 - 40}}})
	}
	put("stops.geojson", encoded(object{"type": "FeatureCollection", "features": points}))
	dot := pngOf(16, func(x, y int) color.NRGBA {
		if (2*x-15)*(2*x-15)+(2*y-15)*(2*y-15) < 200 {
			return color.NRGBA{200, 30, 60, 255}
		}
		return color.NRGBA{}
	})
	for ratio, name := range map[int]string{1: "icons", 2: "icons@2x"} {
		put(name+".png", dot)
		put(name+".json", encoded(object{"dot": object{"x": 0, "y": 0, "width": 16, "height": 16, "pixelRatio": ratio}}))
	}
	put("style.json", encoded(object{
		"version": 8, "center": list{10, 20}, "zoom": 2, "sprite": "icons",
		"sources": object{
			"photo":  object{"type": "raster", "tiles": list{"photo/{z}/{x}/{y}.png"}, "tileSize": 256, "maxzoom": 3},
			"ground": object{"type": "vector", "tiles": list{"ground/{z}/{x}/{y}.pbf"}, "maxzoom": 3, "attribution": "Made up"},
			"stops":  object{"type": "geojson", "data": "stops.geojson"},
			"groups": object{"type": "geojson", "data": "stops.geojson", "cluster": true, "clusterRadius": 80},
		},
		"layers": list{
			object{"id": "photo", "type": "raster", "source": "photo"},
			object{"id": "ground", "type": "fill", "source": "ground", "source-layer": "ground", "filter": list{"==", list{"get", "kind"}, 1}, "paint": object{"fill-color": "#206040", "fill-opacity": 0.6}},
			object{"id": "groups", "type": "circle", "source": "groups", "filter": list{"has", "point_count"}, "paint": object{"circle-radius": 14, "circle-color": "#ffcc00"}},
			object{"id": "stops", "type": "symbol", "source": "stops", "layout": object{"icon-image": "dot", "text-field": list{"get", "name"}, "text-offset": list{0, 1.2}, "text-size": 13}},
		},
	}))
	return filepath.Join(at, "style.json")
}

func encoded(what any) []byte {
	text, err := json.Marshal(what)
	if err != nil {
		panic(err)
	}
	return text
}

// plain is a style of one color, with more sources and layers.
func plain(sources object, layers ...any) []byte {
	if sources == nil {
		sources = object{}
	}
	return encoded(object{"version": 8, "center": list{0, 0}, "zoom": 1, "sources": sources, "layers": append(list{object{"id": "sea", "type": "background", "paint": object{"background-color": "#336699"}}}, layers...)})
}

func square(west, south, east, north float64) object {
	return object{"type": "Polygon", "coordinates": list{list{list{west, south}, list{east, south}, list{east, north}, list{west, north}, list{west, south}}}}
}

// differs is how many pixels of two pictures are not the same.
func differs(t testing.TB, a, b image.Image) int {
	t.Helper()
	if a.Bounds() != b.Bounds() {
		t.Fatalf("%v is not as large as %v", a.Bounds(), b.Bounds())
	}
	n := 0
	for y := range a.Bounds().Dy() {
		for x := range a.Bounds().Dx() {
			if color.NRGBAModel.Convert(a.At(x, y)) != color.NRGBAModel.Convert(b.At(x, y)) {
				n++
			}
		}
	}
	return n
}
