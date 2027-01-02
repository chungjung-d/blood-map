// A server of map pictures.
//
//	BLOODMAP_LIBRARY=lib/libbloodmap.so go run ./example [STYLE]
//
// Then http://localhost:8000/126.978,37.5665,14/800x600.png is a map of Seoul.
package main

import (
	"bytes"
	"context"
	"fmt"
	"image/png"
	"log"
	"net/http"
	"os"
	"time"

	bloodmap "github.com/chungjung-d/blood-map/bindings/go"
)

// server has a few maps, each of which keeps its tiles, so the next picture is there sooner than the first. While one waits
// for the network the others draw.
type server chan *bloodmap.Map

func newServer(ctx context.Context, style string, n int) (server, error) {
	s := make(server, n)
	for range n {
		m, err := bloodmap.Open(ctx, style, bloodmap.Options{})
		if err != nil {
			return nil, err
		}
		s <- m
	}
	return s, nil
}

func (s server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var v bloodmap.View
	var width, height int
	n, err := fmt.Sscanf(r.URL.Path, "/%f,%f,%f/%dx%d.png", &v.Lng, &v.Lat, &v.Zoom, &width, &height)
	if err != nil || n != 5 {
		http.NotFound(w, r)
		return
	}
	if width < 1 || width > 1280 || height < 1 || height > 1280 {
		http.Error(w, "a side has 1 to 1280 pixels", http.StatusBadRequest)
		return
	}
	ctx, stop := context.WithTimeout(r.Context(), 20*time.Second)
	defer stop()
	picture, err := s.draw(ctx, v, width, height)
	if err != nil {
		log.Print(err)
		http.Error(w, "there is no picture", http.StatusBadGateway)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Write(picture)
}

func (s server) draw(ctx context.Context, v bloodmap.View, width, height int) ([]byte, error) {
	var m *bloodmap.Map
	select {
	case m = <-s:
		defer func() { s <- m }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	if err := m.Resize(width, height, 2); err != nil {
		return nil, err
	}
	if err := m.Look(v); err != nil {
		return nil, err
	}
	picture, err := m.Render(ctx)
	if err != nil {
		return nil, err
	}
	var out bytes.Buffer
	fast := png.Encoder{CompressionLevel: png.BestSpeed}
	err = fast.Encode(&out, picture)
	return out.Bytes(), err
}

func main() {
	style := "https://tiles.openfreemap.org/styles/liberty"
	if len(os.Args) > 1 {
		style = os.Args[1]
	}
	s, err := newServer(context.Background(), style, 4)
	if err != nil {
		log.Fatal(err)
	}
	log.Print("http://localhost:8000/126.978,37.5665,14/800x600.png")
	log.Fatal(http.ListenAndServe("localhost:8000", s))
}
