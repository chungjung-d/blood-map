#!/usr/bin/env python3
"""Packs the binding with the library for this machine as a wheel.

    python3 bindings/python/wheel.py LIBRARY OUT

`LIBRARY` is a directory that .github/scripts/library.sh has filled, and `OUT` the one where the wheel goes. Nothing in a
wheel runs when it is installed, and none of it is compiled there.
"""

import base64
import hashlib
import os
import platform
import re
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..", "..")
# PyPI has a `bloodmap` of somebody else's, and takes no name that looks like it.
NAME = "blood-map-renderer"

ABOUT = """\
Metadata-Version: 2.4
Name: {name}
Version: {version}
Summary: Pictures of maps in MapLibre styles, without a graphics card, a browser or a display
License-Expression: MIT
{licenses}
Project-URL: Homepage, https://github.com/chungjung-d/blood-map
Project-URL: Documentation, https://github.com/chungjung-d/blood-map/blob/main/docs/python.md
Project-URL: Issues, https://github.com/chungjung-d/blood-map/issues
Keywords: map,maps,maplibre,vector-tiles,static-maps,gis,renderer
Classifier: Development Status :: 4 - Beta
Classifier: Operating System :: MacOS :: MacOS X
Classifier: Operating System :: Microsoft :: Windows
Classifier: Operating System :: POSIX :: Linux
Classifier: Programming Language :: Python :: 3
Classifier: Topic :: Multimedia :: Graphics :: Graphics Conversion
Classifier: Topic :: Scientific/Engineering :: GIS
Classifier: Typing :: Typed
Requires-Python: >=3.10
Description-Content-Type: text/markdown

{page}"""


def read(*path: str) -> bytes:
    with open(os.path.join(*path), "rb") as f:
        return f.read()


def main(library: str, out: str) -> None:
    machine = platform.machine().lower()
    file, system = {
        # No older than what the library is built on, which .github/workflows/release.yml says.
        "linux": ("libbloodmap.so", f"manylinux_2_28_{machine}"),
        "darwin": ("libbloodmap.dylib", f"macosx_15_0_{machine}"),
        "win32": ("bloodmap.dll", f"win_{machine}"),
    }[sys.platform]
    said = re.search(r'^ *version: "([0-9.]+)"', read(ROOT, "package.blood").decode(), re.MULTILINE)
    if not said:
        sys.exit("package.blood has no version")
    version = said[1]
    about = f"{NAME.replace('-', '_')}-{version}.dist-info"

    files = {f"blood_map/{name}": read(HERE, "blood_map", name) for name in sorted(os.listdir(os.path.join(HERE, "blood_map"))) if name.endswith((".py", ".typed"))}
    files[f"blood_map/{file}"] = read(library, "lib", file)
    licenses = {"LICENSE": read(ROOT, "LICENSE"), "THIRD-PARTY.md": read(ROOT, "THIRD-PARTY.md")}
    # What the compiler puts in comes with licenses of its own.
    for name in sorted(os.listdir(os.path.join(library, "licenses"))):
        licenses[name] = read(library, "licenses", name)
    for name, text in licenses.items():
        files[f"{about}/licenses/{name}"] = text
    page = read(ROOT, "docs", "python.md").decode()
    files[f"{about}/METADATA"] = ABOUT.format(name=NAME, version=version, licenses="\n".join(f"License-File: {name}" for name in licenses), page=page).encode()
    files[f"{about}/WHEEL"] = f"Wheel-Version: 1.0\nGenerator: blood-map\nRoot-Is-Purelib: false\nTag: py3-none-{system}\n".encode()
    sums = [f"{name},sha256={base64.urlsafe_b64encode(hashlib.sha256(data).digest()).decode().rstrip('=')},{len(data)}\n" for name, data in files.items()]
    files[f"{about}/RECORD"] = "".join([*sums, f"{about}/RECORD,,\n"]).encode()

    os.makedirs(out, exist_ok=True)
    wheel = os.path.join(out, f"{NAME.replace('-', '_')}-{version}-py3-none-{system}.whl")
    with zipfile.ZipFile(wheel, "w", zipfile.ZIP_DEFLATED) as z:
        for name, data in files.items():
            # The same files make the same wheel, whenever that is.
            entry = zipfile.ZipInfo(name, (2020, 1, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            entry.external_attr = 0o100644 << 16
            z.writestr(entry, data)
    print(wheel)


if __name__ == "__main__":
    main(*sys.argv[1:])
