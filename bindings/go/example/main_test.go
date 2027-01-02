package main

import (
	"image/png"
	"net/http/httptest"
	"os"
	"testing"
)

func TestServer(t *testing.T) {
	if os.Getenv("BLOODMAP_LIBRARY") == "" {
		t.Skip("BLOODMAP_LIBRARY does not name the library")
	}
	s, err := newServer(t.Context(), "../../../programs/embed/style.json", 2)
	if err != nil {
		t.Fatal(err)
	}
	for path, want := range map[string]int{"/126.978,37.5665,12/200x100.png": 200, "/": 404, "/1,2,3/5x5": 404, "/1,2,3/0x5.png": 400, "/1,2,3/5x9000.png": 400, "/NaN,2,3/5x5.png": 502} {
		answer := httptest.NewRecorder()
		s.ServeHTTP(answer, httptest.NewRequest("GET", path, nil))
		if answer.Code != want {
			t.Errorf("%s: %d, not %d", path, answer.Code, want)
		}
		if want == 200 {
			picture, err := png.Decode(answer.Body)
			if err != nil || picture.Bounds().Dx() != 400 || picture.Bounds().Dy() != 200 {
				t.Errorf("%s: %v %v", path, picture, err)
			}
		}
	}
}
