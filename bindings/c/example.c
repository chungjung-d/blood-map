/* Draws a style as a picture, with the library and nothing else. docs/library.md says how to build it.
 *
 *     ./example style.json [LONGITUDE LATITUDE ZOOM] > map.pam
 */
#include <bloodmap.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#endif

enum { WIDTH = 400, HEIGHT = 300, SCALE = 2 };

static void fail(const char *what, const char *why) {
    fprintf(stderr, "%s: %s\n", what, why);
    exit(1);
}

/* After every call: what went wrong inside is told once, to the thread that called, and the map is gone then. */
static void check(const char *what) {
    if (blood_last_trap_code() != 0) fail(what, blood_last_trap_msg());
}

/* A whole file, or NULL. */
static uint8_t *read_file(const char *name, size_t *size) {
    FILE *f = fopen(name, "rb");
    uint8_t *bytes = NULL;
    size_t room = 0;
    *size = 0;
    if (!f) return NULL;
    do {
        if (*size == room) {
            uint8_t *more = realloc(bytes, room = room ? room * 2 : 65536);
            if (!more) fail(name, "no memory");
            bytes = more;
        }
        size_t got = fread(bytes + *size, 1, room - *size, f);
        if (got == 0) break;
        *size += got;
    } while (1);
    fclose(f);
    return bytes;
}

/* What the last call said, which was `n` bytes long. */
static char *answer(uint64_t map, uint32_t n) {
    check("the library");
    char *text = malloc((size_t)n + 1);
    if (!text) fail("the answer", "no memory");
    map_answer(map, (uint8_t *)text, n);
    check("map_answer");
    text[n] = 0;
    return text;
}

/* Gets what is at `address` and hands it over. This one reads the fonts of the computer. Whatever else a style names goes
 * here too, with HTTP or from files: it is up to the program what it fetches for a style, and a style may come from anybody. */
static void fetch(uint64_t map, const char *address) {
    size_t size = 0;
    uint8_t *bytes = strncmp(address, "font:", 5) == 0 ? read_file(address + 5, &size) : NULL;
    map_give(map, (const uint8_t *)address, strlen(address), bytes, size, bytes ? 200 : 404);
    check("map_give");
    free(bytes);
}

int main(int argc, char **argv) {
    if (argc != 2 && argc != 5) fail("usage", "example STYLE.json [LONGITUDE LATITUDE ZOOM] > OUT.pam");
    if (map_abi() != 1) fail("the library", "another edition than this was written for");

    char options[256];
    const char *common = "\"scale\": %d, \"still\": true, \"clear\": true, \"fonts\": true";
    int n = snprintf(options, sizeof options, "{");
    n += snprintf(options + n, sizeof options - n, common, SCALE);
    if (argc == 5) n += snprintf(options + n, sizeof options - n, ", \"center\": [%.9g, %.9g], \"zoom\": %.9g", atof(argv[2]), atof(argv[3]), atof(argv[4]));
    n += snprintf(options + n, sizeof options - n, "}");

    /* The map has to know the address of its style: others in it are relative to that. */
    size_t size;
    uint8_t *style = read_file(argv[1], &size);
    if (!style) fail(argv[1], "cannot be read");
    uint64_t map = map_new((const uint8_t *)argv[1], strlen(argv[1]), (const uint8_t *)options, (size_t)n);
    if (!map) fail("map_new", blood_last_trap_msg());
    map_size(map, WIDTH, HEIGHT, SCALE);
    map_give(map, (const uint8_t *)argv[1], strlen(argv[1]), style, size, 200);
    check("map_give");
    free(style);

    /* What it asks for depends on what has come already, so this goes on until nothing is left. */
    for (;;) {
        char *asked = answer(map, map_asks(map, 0));
        if (!*asked) {
            free(asked);
            break;
        }
        for (char *next, *address = asked; address; address = next) {
            next = strchr(address, '\n');
            if (next) *next++ = 0;
            fetch(map, address);
        }
        free(asked);
        while (map_take(map)) {}
        check("map_take");
    }

    size_t room = (size_t)WIDTH * SCALE * HEIGHT * SCALE * 4;
    uint8_t *pixels = malloc(room);
    if (!pixels) fail("the picture", "no memory");
    uint32_t drawn = map_draw(map, 0, 0, pixels, room);
    check("map_draw");
    if (!drawn) fail("no picture", answer(map, map_state(map)));
    map_free(map);

    /* The simplest picture that can be clear in places. */
#ifdef _WIN32
    _setmode(_fileno(stdout), _O_BINARY);
#endif
    printf("P7\nWIDTH %d\nHEIGHT %d\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n", WIDTH * SCALE, HEIGHT * SCALE);
    if (fwrite(pixels, 1, room, stdout) != room || fflush(stdout) != 0) fail("the picture", "cannot be written");
    free(pixels);
    return 0;
}
