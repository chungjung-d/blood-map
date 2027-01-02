package bloodmap

// The calls of the library. Memory is handed over in this file and nowhere else.
//
// What goes in is a slice or a string, whose length goes with it, and the library copies it before a call returns: nothing in
// C keeps memory of Go. What comes out is written into slices that are made here, as large as the library was asked for.
//
// The library is opened when it is needed, so programs are built without it. Every call goes through a function in C that
// also asks whether something went wrong inside, as that is told to the thread that called, and a goroutine may be on
// another one by its next call.

/*
#cgo linux LDFLAGS: -ldl
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifdef _WIN32
#include <windows.h>
// Not from the directory that the program happens to be in.
static void *bm_open(const char *path, char *why, size_t room) {
	wchar_t wide[4096];
	void *lib = NULL;
	DWORD how = strpbrk(path, "/\\") ? LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_DEFAULT_DIRS : LOAD_LIBRARY_SEARCH_DEFAULT_DIRS;
	if (MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, path, -1, wide, 4096)) lib = (void *)LoadLibraryExW(wide, NULL, how);
	if (!lib) snprintf(why, room, "%s: error %lu of Windows", path, GetLastError());
	return lib;
}
static void *bm_find(void *lib, const char *name) { return (void *)GetProcAddress((HMODULE)lib, name); }
#else
#include <dlfcn.h>
static void *bm_open(const char *path, char *why, size_t room) {
	void *lib = dlopen(path, RTLD_NOW | RTLD_LOCAL);
	if (!lib) snprintf(why, room, "%s", dlerror());
	return lib;
}
static void *bm_find(void *lib, const char *name) { return dlsym(lib, name); }
#endif

#ifdef __x86_64__
#include <cpuid.h>
// The library is built for processors with AVX2, and ends the program on others. Apple's translator, in containers on a Mac,
// has it and keeps that to itself.
static int bm_can(void) {
	unsigned a, maker[3];
	__builtin_cpu_init();
	return __builtin_cpu_supports("avx2") || (__get_cpuid(0, &a, &maker[0], &maker[2], &maker[1]) && !memcmp(maker, "VirtualApple", 12));
}
#else
static int bm_can(void) { return 1; }
#endif

#define CALLS(X) \
	X(int32_t, blood_last_trap_code, (void)) \
	X(const char *, blood_last_trap_msg, (void)) \
	X(uint32_t, map_abi, (void)) \
	X(uint64_t, map_new, (const uint8_t *, size_t, const uint8_t *, size_t)) \
	X(void, map_free, (uint64_t)) \
	X(void, map_size, (uint64_t, uint32_t, uint32_t, double)) \
	X(void, map_look, (uint64_t, double, double, double, double, double, double)) \
	X(uint32_t, map_asks, (uint64_t, double)) \
	X(void, map_give, (uint64_t, const uint8_t *, size_t, const uint8_t *, size_t, uint32_t)) \
	X(uint32_t, map_take, (uint64_t)) \
	X(uint32_t, map_draw, (uint64_t, double, uint32_t, uint8_t *, size_t)) \
	X(uint32_t, map_state, (uint64_t)) \
	X(uint32_t, map_find, (uint64_t, const uint8_t *, size_t)) \
	X(uint32_t, map_change, (uint64_t, const uint8_t *, size_t)) \
	X(uint32_t, map_image, (uint64_t, const uint8_t *, size_t, const uint8_t *, size_t, const uint8_t *, size_t)) \
	X(void, map_answer, (uint64_t, uint8_t *, size_t)) \
	X(void, view_fit, (double *, size_t, double, double, double, double, double, double)) \
	X(uint32_t, view_place, (const double *, size_t, double, double, double, double *, size_t)) \
	X(uint32_t, view_spot, (const double *, size_t, double, double, double, double *, size_t))

#define X(result, name, takes) static result (*name) takes;
CALLS(X)
#undef X

// The edition of the calls, or 0 and why.
static uint32_t bm_load(const char *path, char *why, size_t room) {
	void *lib = bm_open(path, why, room);
	if (!lib) return 0;
#define X(result, name, takes) if (!(name = (result (*) takes)bm_find(lib, #name))) { snprintf(why, room, "%s has no %s", path, #name); return 0; }
	CALLS(X)
#undef X
	return map_abi();
}

// What a call gave back, and whether something went wrong in it. Then `why` says what, and ends with a zero.
typedef struct { uint64_t value; int32_t wrong; } bm_said;
enum { WHY = 512 };
static bm_said bm_after(uint64_t value, char *why) {
	bm_said said = {value, blood_last_trap_code()};
	if (said.wrong) snprintf(why, WHY, "%s", blood_last_trap_msg());
	return said;
}
static bm_said bm_new(const uint8_t *a, size_t an, const uint8_t *b, size_t bn, char *why) { return bm_after(map_new(a, an, b, bn), why); }
static void bm_free(uint64_t h) { map_free(h); }
static bm_said bm_size(uint64_t h, uint32_t width, uint32_t height, double scale, char *why) { map_size(h, width, height, scale); return bm_after(0, why); }
static bm_said bm_look(uint64_t h, double lng, double lat, double zoom, double bearing, double pitch, double roll, char *why) { map_look(h, lng, lat, zoom, bearing, pitch, roll); return bm_after(0, why); }
static bm_said bm_asks(uint64_t h, double now, char *why) { return bm_after(map_asks(h, now), why); }
static bm_said bm_give(uint64_t h, const uint8_t *a, size_t an, const uint8_t *b, size_t bn, uint32_t status, char *why) { map_give(h, a, an, b, bn, status); return bm_after(0, why); }
static bm_said bm_take(uint64_t h, char *why) { return bm_after(map_take(h), why); }
static bm_said bm_draw(uint64_t h, double now, uint8_t *out, size_t n, char *why) { return bm_after(map_draw(h, now, 0, out, n), why); }
static bm_said bm_state(uint64_t h, char *why) { return bm_after(map_state(h), why); }
static bm_said bm_find_in(uint64_t h, const uint8_t *a, size_t an, char *why) { return bm_after(map_find(h, a, an), why); }
static bm_said bm_change(uint64_t h, const uint8_t *a, size_t an, char *why) { return bm_after(map_change(h, a, an), why); }
static bm_said bm_image(uint64_t h, const uint8_t *a, size_t an, const uint8_t *b, size_t bn, const uint8_t *c, size_t cn, char *why) { return bm_after(map_image(h, a, an, b, bn, c, cn), why); }
static bm_said bm_answer(uint64_t h, uint8_t *out, size_t n, char *why) { map_answer(h, out, n); return bm_after(0, why); }
static bm_said bm_fit(double cam[8], double round, const double edges[4], double room, char *why) { view_fit(cam, 8, round, edges[0], edges[1], edges[2], edges[3], room); return bm_after(0, why); }
static bm_said bm_place(const double cam[8], double round, double x, double y, double out[2], char *why) { return bm_after(view_place(cam, 8, round, x, y, out, 2), why); }
static bm_said bm_spot(const double cam[8], double round, double lng, double lat, double out[2], char *why) { return bm_after(view_spot(cam, 8, round, lng, lat, out, 2), why); }
*/
import "C"

import (
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"unsafe"
)

const (
	// abi is the edition of the calls that this was written for.
	abi = 1
	// What can be drawn at once, on a side and in all. That many pixels take 256 MiB.
	mostSide   = 16384
	mostPixels = 1 << 26
	// No text is longer than this, in or out.
	mostText = 1 << 30
)

// ErrLibrary is what errors are that come from the library: it is not there or not the right one, or something went wrong
// inside it. In the last case the map is gone, and others stay.
var ErrLibrary = errors.New("bloodmap: the library failed")

// ErrClosed is the error of every call to a [Map] after Close.
var ErrClosed = errors.New("bloodmap: the map is closed")

var library struct {
	sync.Mutex
	loaded bool
}

// Load opens the library at path. Without it the first map does, from where BLOODMAP_LIBRARY in the environment says, from
// beside the program, or from where the system looks for libraries. It is never looked for in the working directory.
// Once it is open nothing else can be loaded.
func Load(path string) error {
	library.Lock()
	defer library.Unlock()
	if library.loaded {
		return fmt.Errorf("%w: it is loaded already", ErrLibrary)
	}
	path, err := filepath.Abs(path)
	if err != nil {
		return fmt.Errorf("%w: %w", ErrLibrary, err)
	}
	return load(path)
}

func load(path string) error {
	if strings.ContainsRune(path, 0) {
		return fmt.Errorf("%w: a path has no zero in it", ErrLibrary)
	}
	if C.bm_can() == 0 {
		return fmt.Errorf("%w: this processor is without AVX2, which it needs", ErrLibrary)
	}
	name := C.CString(path)
	defer C.free(unsafe.Pointer(name))
	var why [C.WHY]C.char
	switch edition := C.bm_load(name, &why[0], C.WHY); edition {
	case 0:
		return fmt.Errorf("%w: %s", ErrLibrary, C.GoString(&why[0]))
	case abi:
		library.loaded = true
		return nil
	default:
		return fmt.Errorf("%w: %s has edition %d of its calls, and this needs edition %d", ErrLibrary, path, edition, abi)
	}
}

func ready() error {
	library.Lock()
	defer library.Unlock()
	if library.loaded {
		return nil
	}
	if path := os.Getenv("BLOODMAP_LIBRARY"); path != "" {
		path, err := filepath.Abs(path)
		if err != nil {
			return fmt.Errorf("%w: %w", ErrLibrary, err)
		}
		return load(path)
	}
	name := "libbloodmap.so"
	switch runtime.GOOS {
	case "darwin":
		name = "libbloodmap.dylib"
	case "windows":
		name = "bloodmap.dll"
	}
	if program, err := os.Executable(); err == nil {
		if beside := filepath.Join(filepath.Dir(program), name); isFile(beside) {
			return load(beside)
		}
	}
	return load(name)
}

func isFile(path string) bool {
	about, err := os.Stat(path)
	return err == nil && about.Mode().IsRegular()
}

// said is what a call gave back, or an error if something went wrong in it.
func said(s C.bm_said, why *[C.WHY]C.char) (uint64, error) {
	if s.wrong != 0 {
		return 0, fmt.Errorf("%w: %s", ErrLibrary, C.GoString(&why[0]))
	}
	return uint64(s.value), nil
}

func bytesOf(b []byte) (*C.uint8_t, C.size_t) {
	return (*C.uint8_t)(unsafe.SliceData(b)), C.size_t(len(b))
}

// handle is a map in the library. Who has it sees to it that one goroutine at a time calls.
type handle struct {
	id uint64
	// gone is why there is no map any more.
	gone error
	end  runtime.Cleanup
}

func newHandle(address, options string) (*handle, error) {
	if err := ready(); err != nil {
		return nil, err
	}
	a, an := bytesOf([]byte(address))
	b, bn := bytesOf([]byte(options))
	var why [C.WHY]C.char
	id, err := said(C.bm_new(a, an, b, bn, &why[0]), &why)
	if err != nil {
		return nil, err
	}
	if id == 0 {
		return nil, fmt.Errorf("%w: there is no room for another map", ErrLibrary)
	}
	h := &handle{id: id}
	// A map that nobody has any more is freed, closed or not.
	h.end = runtime.AddCleanup(h, func(id uint64) { C.bm_free(C.uint64_t(id)) }, id)
	return h, nil
}

func (h *handle) close(why error) {
	if h.gone == nil {
		h.gone = why
		h.end.Stop()
		C.bm_free(C.uint64_t(h.id))
		h.id = 0
	}
}

// call makes a call, unless the map is gone, and takes the map for gone if something goes wrong in it.
func (h *handle) call(f func(id C.uint64_t, why *C.char) C.bm_said) (uint64, error) {
	if h.gone != nil {
		return 0, h.gone
	}
	var why [C.WHY]C.char
	n, err := said(f(C.uint64_t(h.id), &why[0]), &why)
	runtime.KeepAlive(h)
	if err != nil {
		h.close(err)
	}
	return n, err
}

// text is what a call says that answers with how long that is.
func (h *handle) text(f func(id C.uint64_t, why *C.char) C.bm_said) ([]byte, error) {
	n, err := h.call(f)
	if err != nil {
		return nil, err
	}
	if n > mostText {
		return nil, fmt.Errorf("%w: it has too much to say", ErrLibrary)
	}
	out := make([]byte, n)
	p, size := bytesOf(out)
	_, err = h.call(func(id C.uint64_t, why *C.char) C.bm_said { return C.bm_answer(id, p, size, why) })
	return out, err
}

func (h *handle) size(width, height int, scale float64) error {
	if _, _, err := pixels(width, height, scale); err != nil {
		return err
	}
	_, err := h.call(func(id C.uint64_t, why *C.char) C.bm_said {
		return C.bm_size(id, C.uint32_t(width), C.uint32_t(height), C.double(scale), why)
	})
	return err
}

func (h *handle) look(v View) error {
	if err := finite(v.Lng, v.Lat, v.Zoom, v.Bearing, v.Pitch, v.Roll); err != nil {
		return err
	}
	_, err := h.call(func(id C.uint64_t, why *C.char) C.bm_said {
		return C.bm_look(id, C.double(v.Lng), C.double(v.Lat), C.double(v.Zoom), C.double(v.Bearing), C.double(v.Pitch), C.double(v.Roll), why)
	})
	return err
}

func (h *handle) asks(now float64) ([]string, error) {
	text, err := h.text(func(id C.uint64_t, why *C.char) C.bm_said { return C.bm_asks(id, C.double(now), why) })
	if err != nil || len(text) == 0 {
		return nil, err
	}
	return strings.Split(string(text), "\n"), nil
}

func (h *handle) give(address string, data []byte, status int) error {
	if len(data) > mostText {
		return fmt.Errorf("bloodmap: %d bytes are too much at once", len(data))
	}
	a, an := bytesOf([]byte(address))
	b, bn := bytesOf(data)
	_, err := h.call(func(id C.uint64_t, why *C.char) C.bm_said {
		return C.bm_give(id, a, an, b, bn, C.uint32_t(status), why)
	})
	return err
}

func (h *handle) take() (bool, error) {
	n, err := h.call(func(id C.uint64_t, why *C.char) C.bm_said { return C.bm_take(id, why) })
	return n != 0, err
}

// draw fills out, which has four bytes for every pixel of the map.
func (h *handle) draw(now float64, out []byte) error {
	p, size := bytesOf(out)
	n, err := h.call(func(id C.uint64_t, why *C.char) C.bm_said { return C.bm_draw(id, C.double(now), p, size, why) })
	if err == nil && n != 1 {
		err = fmt.Errorf("%w: there is no style yet, or the map has another size", ErrLibrary)
	}
	return err
}

func (h *handle) state() ([]byte, error) {
	return h.text(func(id C.uint64_t, why *C.char) C.bm_said { return C.bm_state(id, why) })
}

func (h *handle) find(what []byte) ([]byte, error) {
	a, an := bytesOf(what)
	return h.text(func(id C.uint64_t, why *C.char) C.bm_said { return C.bm_find_in(id, a, an, why) })
}

func (h *handle) change(what []byte) ([]byte, error) {
	if len(what) > mostText {
		return nil, fmt.Errorf("bloodmap: %d bytes are too much at once", len(what))
	}
	a, an := bytesOf(what)
	return h.text(func(id C.uint64_t, why *C.char) C.bm_said { return C.bm_change(id, a, an, why) })
}

func (h *handle) image(name string, data, options []byte) ([]byte, error) {
	if len(data) > mostText {
		return nil, fmt.Errorf("bloodmap: %d bytes are too much at once", len(data))
	}
	a, an := bytesOf([]byte(name))
	b, bn := bytesOf(data)
	c, cn := bytesOf(options)
	return h.text(func(id C.uint64_t, why *C.char) C.bm_said { return C.bm_image(id, a, an, b, bn, c, cn, why) })
}

// camera is longitude, latitude, zoom, bearing, pitch, roll, width and height.
type camera [8]float64

// fit gives back the camera with all between the west, south, east and north of edges in view.
func (c camera) fit(round float64, edges [4]float64, room float64) (camera, error) {
	if err := finite(append(edges[:], room)...); err != nil {
		return c, err
	}
	var why [C.WHY]C.char
	_, err := said(C.bm_fit((*C.double)(&c[0]), C.double(round), (*C.double)(&edges[0]), C.double(room), &why[0]), &why)
	return c, err
}

// place is the longitude and latitude at a point of the view, unless that is sky.
func (c camera) place(round, x, y float64) (lng, lat float64, ok bool) {
	var out [2]float64
	var why [C.WHY]C.char
	n, err := said(C.bm_place((*C.double)(&c[0]), C.double(round), C.double(x), C.double(y), (*C.double)(&out[0]), &why[0]), &why)
	return out[0], out[1], err == nil && n == 1
}

// spot is where in the view a place is, unless that is behind the camera or the globe.
func (c camera) spot(round, lng, lat float64) (x, y float64, ok bool) {
	var out [2]float64
	var why [C.WHY]C.char
	n, err := said(C.bm_spot((*C.double)(&c[0]), C.double(round), C.double(lng), C.double(lat), (*C.double)(&out[0]), &why[0]), &why)
	return out[0], out[1], err == nil && n == 1
}

func finite(numbers ...float64) error {
	for _, n := range numbers {
		if math.IsNaN(n) || math.IsInf(n, 0) {
			return errors.New("bloodmap: a number is not finite")
		}
	}
	return nil
}

// pixels says how many pixels wide and high a picture is, if it can be drawn.
func pixels(width, height int, scale float64) (int, int, error) {
	if width < 1 || height < 1 || width > mostSide || height > mostSide || !(scale > 0 && scale <= 16) {
		return 0, 0, fmt.Errorf("bloodmap: a picture has 1 to %d pixels on a side, and a scale above 0 and at most 16", mostSide)
	}
	// As the library rounds, which goes up at a half.
	w, h := max(int(math.Floor(float64(width)*scale+0.5)), 1), max(int(math.Floor(float64(height)*scale+0.5)), 1)
	if w > mostSide || h > mostSide || w*h > mostPixels {
		return 0, 0, fmt.Errorf("bloodmap: %d by %d pixels are more than can be drawn at once: %d on a side, %d in all", w, h, mostSide, mostPixels)
	}
	return w, h, nil
}
