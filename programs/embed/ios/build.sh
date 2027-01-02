#!/bin/sh
# Builds the library and the small app for the simulator: programs/embed/ios/build.sh [DIRECTORY]
# Then: xcrun simctl install booted DIRECTORY/BloodMap.app && xcrun simctl launch booted org.bloodmap.example
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-$here/build}
mkdir -p "$out/BloodMap.app"
cd "$here/../../.."
blood build --release bloodmap.embed --target ios-sim-arm64 --emit staticlib --emit-header "$out/bloodmap.h" -o "$out/libbloodmap.a"
xcrun --sdk iphonesimulator swiftc -O -Xcc -DGLES_SILENCE_DEPRECATION -target arm64-apple-ios17.4-simulator -import-objc-header "$out/bloodmap.h" \
  "$here/BloodMapView.swift" "$here/Pen.swift" "$here/Reel.swift" "$here/main.swift" "$out/libbloodmap.a" -o "$out/BloodMap.app/BloodMap"
cp "$here/Info.plist" "$here/../style.json" "$here/../pond.mp4" "$out/BloodMap.app/"
echo "$out/BloodMap.app"
