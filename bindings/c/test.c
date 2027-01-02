/* Calls the library the wrong way, often, and from many threads. It must neither end the program nor keep memory.
 * Run with the name of a style that needs nothing else. */
#include <bloodmap.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <windows.h>
#include <psapi.h>
#else
#include <pthread.h>
#include <sys/resource.h>
#endif

#define NEED(what) do { if (!(what)) { fprintf(stderr, "line %d: %s (%d %s)\n", __LINE__, #what, blood_last_trap_code(), blood_last_trap_msg()); exit(1); } } while (0)
#define BYTES(s) (const uint8_t *)(s), strlen(s)
enum { SIDE = 128, ROOM = SIDE * SIDE * 4 };

static uint8_t style[1 << 16], want[ROOM];
static size_t length;

static uint64_t open_map(const uint8_t *bytes, size_t n) {
    uint64_t map = map_new(BYTES("style.json"), BYTES("{\"still\":true}"));
    NEED(map);
    map_size(map, SIDE, SIDE, 1);
    map_give(map, BYTES("style.json"), bytes, n, 200);
    return map;
}

/* Threads, and the most memory there ever was, in KB. Windows has calls of its own for both. */
struct job { void (*what)(void *); void *with; };
#ifdef _WIN32
typedef HANDLE thread;
static DWORD WINAPI run(void *job) { ((struct job *)job)->what(((struct job *)job)->with); return 0; }
static int begin(thread *t, struct job *job) { return (*t = CreateThread(NULL, 0, run, job, 0, NULL)) != NULL; }
static int end(thread t) { return WaitForSingleObject(t, INFINITE) == WAIT_OBJECT_0 && CloseHandle(t); }
static long memory(void) {
    PROCESS_MEMORY_COUNTERS use;
    NEED(GetProcessMemoryInfo(GetCurrentProcess(), &use, sizeof use));
    return (long)(use.PeakWorkingSetSize / 1024);
}
#else
typedef pthread_t thread;
static void *run(void *job) { ((struct job *)job)->what(((struct job *)job)->with); return NULL; }
static int begin(thread *t, struct job *job) { return pthread_create(t, NULL, run, job) == 0; }
static int end(thread t) { return pthread_join(t, NULL) == 0; }
static long memory(void) {
    struct rusage use;
    NEED(getrusage(RUSAGE_SELF, &use) == 0);
#ifdef __APPLE__
    return use.ru_maxrss / 1024;
#else
    return use.ru_maxrss;
#endif
}
#endif

/* One map from beginning to end, which looks like all others. */
static void life(void *unused) {
    (void)unused;
    uint8_t *out = malloc(ROOM);
    NEED(out);
    uint64_t map = open_map(style, length);
    while (map_asks(map, 0)) while (map_take(map)) {}
    NEED(map_draw(map, 0, 0, out, ROOM) == 1 && blood_last_trap_code() == 0);
    NEED(memcmp(out, want, ROOM) == 0);
    map_free(map);
    free(out);
}

/* All of them at the same map: a call finds it, or finds that it is in use. */
static void crowd(void *map) {
    uint8_t *out = malloc(ROOM);
    NEED(out);
    for (int i = 0; i < 100; i++) {
        uint32_t drawn = map_draw(*(uint64_t *)map, 0, 0, out, ROOM);
        NEED(drawn <= 1 && blood_last_trap_code() == 0);
        NEED(!drawn || memcmp(out, want, ROOM) == 0);
    }
    free(out);
}

static void together(int n, void (*what)(void *), void *with) {
    thread all[64];
    struct job job = {what, with};
    NEED(n <= 64);
    for (int i = 0; i < n; i++) NEED(begin(&all[i], &job));
    for (int i = 0; i < n; i++) NEED(end(all[i]));
}

int main(int argc, char **argv) {
    FILE *f = argc == 2 ? fopen(argv[1], "rb") : NULL;
    NEED(f);
    length = fread(style, 1, sizeof style, f);
    fclose(f);
    NEED(map_abi() == 1);

    /* Maps that are not there, or not any more. */
    uint8_t out[16] = {0};
    uint64_t gone = open_map(style, length);
    map_free(gone);
    uint64_t wrong[] = {0, 1, 12345, UINT64_MAX, (uint64_t)1 << 63, gone};
    for (size_t i = 0; i < sizeof wrong / sizeof *wrong; i++) {
        map_give(wrong[i], BYTES("a"), BYTES("b"), 200);
        NEED(!map_state(wrong[i]) && !map_asks(wrong[i], 0) && !map_take(wrong[i]) && !map_draw(wrong[i], 0, 0, out, sizeof out) && !map_find(wrong[i], BYTES("{}")));
        map_free(wrong[i]);
        NEED(blood_last_trap_code() == 0);
    }

    /* Buffers that do not fit, text that is none, and JSON that is none. */
    uint64_t map = open_map(style, length);
    NEED(!map_draw(map, 0, 0, out, sizeof out) && !map_draw(map, 0, 0, NULL, 0) && blood_last_trap_code() == 0);
    uint32_t n = map_state(map);
    NEED(n > 3);
    map_answer(map, out, 3);
    NEED(out[0] == '{' && out[3] == 0 && blood_last_trap_code() == 0);
    map_give(map, (const uint8_t *)"\xff\xfe", 2, NULL, 0, 200);
    NEED(blood_last_trap_code() == 0 && map_change(map, BYTES("{")) > 0 && map_change(map, BYTES("{\"do\":\"add_layer\",\"value\":5}")) > 0);
    map_find(map, BYTES("[[["));
    map_image(map, BYTES("dot"), BYTES("not a picture"), BYTES("{"));
    NEED(blood_last_trap_code() == 0 && map_state(map));

    /* A length without bytes is a mistake of who calls, and told. The map is still there, as it was not touched. */
    map_give(map, NULL, 5, NULL, 0, 200);
    NEED(blood_last_trap_code() != 0 && strlen(blood_last_trap_msg()) > 0);
    NEED(map_state(map) && blood_last_trap_code() == 0);
    map_free(map);

    /* Time that is not a number goes wrong inside. That is told too, and nothing else happens. */
    map = open_map(style, length);
    static uint8_t room[ROOM];
    map_look(map, NAN, INFINITY, NAN, 0, 1e300, 0);
    map_draw(map, NAN, 0, room, ROOM);
    map_free(map);

    /* Styles that are broken, all of them and bit by bit. */
    const char *broken[] = {"", "{", "[]", "null", "{\"version\":8}", "{\"version\":8,\"sources\":5,\"layers\":7}", "\xff\xff"};
    for (size_t i = 0; i < sizeof broken / sizeof *broken; i++) {
        map = open_map(BYTES(broken[i]));
        NEED(blood_last_trap_code() == 0 && map_state(map) > 0);
        map_free(map);
    }
    for (size_t at = 0; at < length; at += 7) {
        static uint8_t hurt[sizeof style];
        memcpy(hurt, style, length);
        hurt[at] ^= 1 << at % 8;
        map = open_map(hurt, length);
        map_draw(map, 0, 0, room, ROOM);
        map_free(map);
    }

    map = open_map(style, length);
    while (map_asks(map, 0)) while (map_take(map)) {}
    NEED(map_draw(map, 0, 0, want, ROOM) == 1);
    together(16, crowd, &map);
    NEED(map_draw(map, 0, 0, room, ROOM) == 1 && memcmp(room, want, ROOM) == 0);
    map_free(map);

    /* Maps and threads that come and go. */
    for (int i = 0; i < 200; i++) life(NULL);
    for (int i = 0; i < 20; i++) together(32, life, NULL);
    long before = memory();
    for (int i = 0; i < 2000; i++) life(NULL);
    for (int i = 0; i < 100; i++) together(32, life, NULL);
    long more = memory() - before;
    printf("5200 more maps, 3200 of them on threads of their own: %ld KB more than the %ld before\n", more, before);
    NEED(more < 65536);
    return 0;
}
