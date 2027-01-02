// A context of OpenGL without a window on Linux and Windows, and the functions that belong to it. A program looks for all
// of it while it runs, for it to start as well where there is no graphics card.
#if (defined(__linux__) && !defined(__ANDROID__)) || defined(_WIN32)

#include "calls.h"
#include <stdlib.h>
#include <string.h>

typedef void (*Call)(void);

#define PLACE(back, name, takes, gives) AT_##name,
enum { CALLS(PLACE) COUNT };
#define NAME(back, name, takes, gives) #name,
static const char *const names[] = {CALLS(NAME)};
static Call found[COUNT];

// What the rest of the program calls by the names that they have everywhere.
#define PASS(back, name, takes, gives) back name takes { return ((back(*) takes)found[AT_##name])gives; }
CALLS(PASS)

typedef struct Desk Desk;
static Call find(const char *name);
static void let_go(Desk *desk);

static void say(uint8_t *out, size_t room, const char *what) {
    size_t n = strlen(what);
    if (!room) return;
    if (n >= room) n = room - 1;
    memcpy(out, what, n);
    out[n] = 0;
}

// Whether the processor plays the card, which is slower than drawing without one.
static int is_played(const char *card) {
    static const char *const known[] = {"llvmpipe", "softpipe", "swrast", "SwiftShader", "GDI Generic", "Microsoft Basic Render", "Software Rasterizer"};
    for (size_t i = 0; i < sizeof known / sizeof *known; i++)
        if (strstr(card, known[i])) return 1;
    return 0;
}

// Finds the functions of the context that is current. Says what is wrong, if anything is, and which card it is if not.
static int suits(int real, uint8_t *said, size_t room) {
    const char *(*about)(uint32_t) = (const char *(*)(uint32_t))find("glGetString");
    const char *card = about ? about(0x1f01) : 0;
    if (!card) return say(said, room, "the card does not say what it is"), 0;
    for (int i = 0; i < COUNT; i++) {
        found[i] = find(names[i]);
        if (!found[i]) return say(said, room, names[i]), 0;
    }
    say(said, room, card);
    return !(real && is_played(card));
}

#ifdef _WIN32

#define WIN32_LEAN_AND_MEAN
#include <windows.h>

struct Desk {
    HWND window;
    HDC paper;
    HGLRC context;
};

static HMODULE library;
static HGLRC(WINAPI *wgl_create)(HDC);
static BOOL(WINAPI *wgl_delete)(HGLRC);
static BOOL(WINAPI *wgl_enter)(HDC, HGLRC);
static PROC(WINAPI *wgl_find)(LPCSTR);

static Call find(const char *name) {
    INT_PTR at = (INT_PTR)wgl_find(name);
    // What was there from the beginning is in the library itself, and some say so with a small number.
    return at >= -1 && at <= 3 ? (Call)GetProcAddress(library, name) : (Call)at;
}

static void let_go(Desk *desk) {
    if (desk->context) {
        wgl_enter(0, 0);
        wgl_delete(desk->context);
    }
    if (desk->paper) ReleaseDC(desk->window, desk->paper);
    if (desk->window) DestroyWindow(desk->window);
    free(desk);
}

static int start(Desk *desk, HWND parent, int real, uint8_t *said, size_t room) {
    static const int wishes[] = {0x2091, 3, 0x2092, 3, 0x9126, 1, 0}; // 3.3, and nothing of what was before
    PIXELFORMATDESCRIPTOR kind = {sizeof kind, 1, PFD_DRAW_TO_WINDOW | PFD_SUPPORT_OPENGL | PFD_DOUBLEBUFFER, PFD_TYPE_RGBA, 32};
    desk->window = CreateWindowExA(0, "bloodmap", "", WS_POPUP, 0, 0, 1, 1, parent, 0, GetModuleHandleA(0), 0);
    desk->paper = desk->window ? GetDC(desk->window) : 0;
    if (!desk->paper) return say(said, room, "no window to draw on"), 0;
    int format = ChoosePixelFormat(desk->paper, &kind);
    if (!format || !SetPixelFormat(desk->paper, format, &kind)) return say(said, room, "no window that OpenGL can draw on"), 0;
    // Only a context can tell how to make one of a certain version.
    HGLRC old = wgl_create(desk->paper);
    if (!old || !wgl_enter(desk->paper, old)) {
        if (old) wgl_delete(old);
        return say(said, room, "no context of OpenGL"), 0;
    }
    HGLRC(WINAPI * create)(HDC, HGLRC, const int *) = (HGLRC(WINAPI *)(HDC, HGLRC, const int *))wgl_find("wglCreateContextAttribsARB");
    desk->context = create ? create(desk->paper, 0, wishes) : 0;
    wgl_enter(0, 0);
    wgl_delete(old);
    if (!desk->context || !wgl_enter(desk->paper, desk->context)) return say(said, room, "no OpenGL 3.3"), 0;
    return suits(real, said, room);
}

int32_t bloodmap_desk_open(uint8_t real, uint64_t *context, uint8_t *said, size_t room) {
    if (!library) {
        WNDCLASSA kind = {.style = CS_OWNDC, .lpfnWndProc = DefWindowProcA, .hInstance = GetModuleHandleA(0), .lpszClassName = "bloodmap"};
        library = LoadLibraryA("opengl32.dll");
        if (!library) return say(said, room, "no OpenGL"), 0;
        wgl_create = (HGLRC(WINAPI *)(HDC))GetProcAddress(library, "wglCreateContext");
        wgl_delete = (BOOL(WINAPI *)(HGLRC))GetProcAddress(library, "wglDeleteContext");
        wgl_enter = (BOOL(WINAPI *)(HDC, HGLRC))GetProcAddress(library, "wglMakeCurrent");
        wgl_find = (PROC(WINAPI *)(LPCSTR))GetProcAddress(library, "wglGetProcAddress");
        RegisterClassA(&kind);
    }
    if (!wgl_create || !wgl_delete || !wgl_enter || !wgl_find) return say(said, room, "no OpenGL"), 0;
    // One that hears no messages, so that nobody waits for it to answer one. Should a card not draw there, one that is not shown.
    HWND parents[] = {HWND_MESSAGE, 0};
    for (int i = 0; i < 2; i++) {
        Desk *desk = calloc(1, sizeof *desk);
        if (!desk) return say(said, room, "no memory"), 0;
        if (start(desk, parents[i], real, said, room)) {
            *context = (uint64_t)(uintptr_t)desk;
            return 1;
        }
        let_go(desk);
    }
    return 0;
}

uint8_t bloodmap_desk_enter(uint64_t context) {
    Desk *desk = (Desk *)(uintptr_t)context;
    return desk && wgl_enter(desk->paper, desk->context);
}

#else

#include <dlfcn.h>

struct Desk {
    void *display;
    void *context;
    uint32_t kind;
};

static void *library;
static Call (*egl_find)(const char *);
static uint32_t (*egl_start)(void *, int32_t *, int32_t *);
static uint32_t (*egl_bind)(uint32_t);
static uint32_t (*egl_choose)(void *, const int32_t *, void **, int32_t, int32_t *);
static void *(*egl_create)(void *, void *, void *, const int32_t *);
static uint32_t (*egl_enter)(void *, void *, void *, void *);
static uint32_t (*egl_delete)(void *, void *);

static Call find(const char *name) { return egl_find(name); }

static void let_go(Desk *desk) {
    if (desk->context) {
        egl_bind(desk->kind);
        egl_enter(desk->display, 0, 0, 0);
        egl_delete(desk->display, desk->context);
    }
    free(desk);
}

// What there is to draw on without a window on `display`: 1 is OpenGL 3.3, and 2 OpenGL ES 3, which small computers have.
static int start(Desk *desk, void *display, int real, uint8_t *said, size_t room) {
    static const int32_t whole[] = {0x3098, 3, 0x30fb, 3, 0x30fd, 1, 0x3038}, small[] = {0x3098, 3, 0x3038};
    if (!display || !egl_start(display, 0, 0)) return 0;
    for (int i = 1; i <= 2; i++) {
        const int32_t wishes[] = {0x3033, 0, 0x3040, i == 1 ? 0x8 : 0x40, 0x3038};
        void *config = 0;
        int32_t n = 0;
        desk->display = display;
        desk->kind = i == 1 ? 0x30a2 : 0x30a0;
        if (!egl_bind(desk->kind) || !egl_choose(display, wishes, &config, 1, &n) || n < 1) continue;
        desk->context = egl_create(display, config, 0, i == 1 ? whole : small);
        if (!desk->context) continue;
        if (egl_enter(display, 0, 0, desk->context)) {
            if (suits(real, said, room)) return i;
            egl_enter(display, 0, 0, 0);
        }
        egl_delete(display, desk->context);
        desk->context = 0;
    }
    return 0;
}

int32_t bloodmap_desk_open(uint8_t real, uint64_t *context, uint8_t *said, size_t room) {
    say(said, room, "no OpenGL 3.3 without a window");
    if (!library) library = dlopen("libEGL.so.1", RTLD_NOW | RTLD_LOCAL);
    if (!library) return say(said, room, "no libEGL.so.1"), 0;
    egl_find = (Call(*)(const char *))dlsym(library, "eglGetProcAddress");
    egl_start = (uint32_t(*)(void *, int32_t *, int32_t *))dlsym(library, "eglInitialize");
    egl_bind = (uint32_t(*)(uint32_t))dlsym(library, "eglBindAPI");
    egl_choose = (uint32_t(*)(void *, const int32_t *, void **, int32_t, int32_t *))dlsym(library, "eglChooseConfig");
    egl_create = (void *(*)(void *, void *, void *, const int32_t *))dlsym(library, "eglCreateContext");
    egl_enter = (uint32_t(*)(void *, void *, void *, void *))dlsym(library, "eglMakeCurrent");
    egl_delete = (uint32_t(*)(void *, void *))dlsym(library, "eglDestroyContext");
    if (!egl_find || !egl_start || !egl_bind || !egl_choose || !egl_create || !egl_enter || !egl_delete) return say(said, room, "libEGL.so.1 is not whole"), 0;
    Desk *desk = calloc(1, sizeof *desk);
    if (!desk) return say(said, room, "no memory"), 0;
    void *(*display_of)(uint32_t, void *, const int32_t *) = (void *(*)(uint32_t, void *, const int32_t *))find("eglGetPlatformDisplayEXT");
    uint32_t (*cards)(int32_t, void **, int32_t *) = (uint32_t(*)(int32_t, void **, int32_t *))find("eglQueryDevicesEXT");
    int got = 0;
    if (display_of && cards) {
        void *all[16];
        int32_t n = 0;
        if (cards(16, all, &n))
            for (int32_t i = 0; i < n && !got; i++) got = start(desk, display_of(0x313f, all[i], 0), real, said, room);
    }
    // Mesa on its own, and whatever else there is.
    if (!got && display_of) got = start(desk, display_of(0x31dd, 0, 0), real, said, room);
    if (!got) {
        void *(*usual)(void *) = (void *(*)(void *))dlsym(library, "eglGetDisplay");
        if (usual) got = start(desk, usual(0), real, said, room);
    }
    if (got) *context = (uint64_t)(uintptr_t)desk;
    else let_go(desk);
    return got;
}

uint8_t bloodmap_desk_enter(uint64_t context) {
    Desk *desk = (Desk *)(uintptr_t)context;
    return desk && egl_bind(desk->kind) && egl_enter(desk->display, 0, 0, desk->context);
}

#endif

void bloodmap_desk_close(uint64_t context) {
    if (context) let_go((Desk *)(uintptr_t)context);
}

#endif
