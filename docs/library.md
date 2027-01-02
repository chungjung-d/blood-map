# The library

blood-map as a shared library, for programs in other languages that make pictures of maps. It draws on the processor and
needs no graphics card, no driver and no display. This page is for who calls it from C, or writes a binding. There are
bindings for [Python](python.md) and [Go](go.md).

## Get it

Every [release](https://github.com/chungjung-d/blood-map/releases) has it as `libbloodmap-VERSION-PLATFORM.tar.gz`, with its
header and a small example:

| | needs | is tried on |
|---|---|---|
| `macos-arm64` | macOS 15 on Apple silicon | macOS 26 |
| `linux-x64` | glibc 2.28, and a processor with AVX2 | AlmaLinux 8, Ubuntu 24.04 |
| `linux-arm64` | glibc 2.28 | AlmaLinux 8, Ubuntu 24.04 |
| `windows-x64` | the Visual C++ runtime (`VCRUNTIME140.dll`), and a processor with AVX2 | Windows Server 2025 |

With glibc 2.28 or newer come Debian 10, Ubuntu 20.04, RHEL 8 and Amazon Linux 2023. There is none for Alpine, which has
another C library, and none for Macs with Intel processors. On a processor without AVX2 a program that calls it ends with an
illegal instruction, so look for that first: for `avx2` in `/proc/cpuinfo`, or with `IsProcessorFeaturePresent` on Windows.
In an x86-64 container on a Mac with Apple silicon it works, although `avx2` is not listed there.

`SHA256SUMS.txt` in the release has the sums, and GitHub knows which workflow built the files:

```sh
sha256sum --ignore-missing -c SHA256SUMS.txt
gh attestation verify libbloodmap-*.tar.gz --repo chungjung-d/blood-map
```

To build it from this repository instead:

```sh
.github/scripts/library.sh library      # makes library/include/bloodmap.h and library/lib/libbloodmap.so, .dylib or bloodmap.dll
```

## Try it

```sh
cc example.c -Iinclude -Llib -lbloodmap -Wl,-rpath,"$PWD/lib" -o example
./example style.json > map.pam
```

On Windows that is `clang example.c -Iinclude -Llib -lbloodmap -o example.exe`, with `bloodmap.dll` beside `example.exe`.

[`example.c`](../bindings/c/example.c) is all there is to making a picture, and the best place to begin.

## How it goes

The library opens no files and no connections. It says what it needs, and the program that calls it decides what to fetch.

1. `map_new` opens a map. It takes the address of a style, to which others in it are relative, and options as JSON.
   `map_size` gives it its size in CSS pixels, and how many pixels of the picture there are to one of them.
2. `map_asks` names addresses, one a line, that were not named before. Fetch them and hand over what came with `map_give`,
   together with the status of HTTP: 200, 404, or 0 for no answer. Then `map_take` works it into the map, one thing each
   time, until it answers 0.
3. What is asked for depends on what has come, so go on with 2 until `map_asks` names nothing and nothing is being fetched.
   What came with 0, 408, 429 or from 500 on is named again later: when the `now` of `map_asks` is a second or more, and longer
   every time, after the `now` of a call since that was handed over and worked in. So also when you give up waiting, hand over 0
   for the rest, call `map_take`, and ask once more. Otherwise the next picture lacks it, and nothing says so.
4. `map_draw` draws into memory of yours: red, green, blue and alpha, a byte each, from the top left.
5. `map_free`.

Between pictures `map_look` moves the camera, and `map_change` changes the style. After either go back to 2. `map_find` says
what is in the view, and `map_state` how the map is doing. [`exports.blood`](../programs/embed/src/exports.blood) has all
calls with what they take.

Calls that have more to say than a number answer how many bytes that is, and `map_answer` copies them out. Text is UTF-8 and
has no zero at its end.

### For single pictures

Three options of `map_new` are for programs that make pictures instead of showing a map that moves:

- `"still": true` asks for no more tiles than the view needs.
- `"clear": true` leaves clear what no layer covers. Colours are not multiplied by their alpha.
- `"fonts": true` has letters that the style brings no fonts for taken from those of the computer, and
  `"fonts": ["a.ttf", "b.ttf"]` from these. They are asked for as `font:` and the name of a file. That is the one kind of
  address that is never from a style.

Time, `now`, is in milliseconds and may begin anywhere. Tiles fade in and properties glide by it. To have a picture as it is
when all of that is over, draw it at a `now` some minutes after the last one.

## What to know

**Memory.** What you hand over is copied before the call returns, and you keep it. The library keeps nothing of yours and
gives you nothing to free.

**Mistakes.** After every call ask `blood_last_trap_code`, on the same thread. If it is not 0, something went wrong inside,
`blood_last_trap_msg` says what, and the map may be gone: free it and open another one. A map that is not there, was freed
or is in use elsewhere is no mistake but answers 0. Broken styles, tiles, fonts and pictures are neither: the map goes on
without them, and `trouble` and `notes` of `map_state` tell. With the option `"strict": true` a style with any mistake is refused,
and `trouble` lists them all.

**Threads.** Any thread may call, and maps do not get into each other's way. For the same map it is one call at a time; if a
second one comes, it finds no map. Drawing is shared among as many threads as there are processors, for all maps together;
in a container with fewer (`docker run --cpus 2`) it is that many. The environment variable `BLOOD_THREADS` sets another
number, and has to be there before the first call.

**After a fork** the child can open maps of its own.

**Styles of strangers.** A style names addresses, and whoever fetches them for it should not be talked into reading files or
asking servers that are none of its business. It can also ask for a lot: limit how large a picture, an answer and the whole
may get. A call cannot be stopped once it has begun.

**Editions.** `map_abi` answers 1. It will go up when a call changes so that programs made for the one before no longer
work. Calls and options may be added without that.
