#!/bin/sh
# Builds the library and the small app: programs/embed/android/build.sh [DIRECTORY]
# It takes the Android SDK at ANDROID_HOME with a platform and build tools, the NDK at ANDROID_NDK_HOME, and a JDK.
# Then: adb install DIRECTORY/BloodMap.apk && adb shell am start org.bloodmap.example/.MainActivity
set -e
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-$here/build}
newest() { ls -d "$1"/* | sort -V | tail -1; }
tools=$(newest "$ANDROID_HOME/build-tools")
platform=$(newest "$ANDROID_HOME/platforms")/android.jar
clang=$(ls "$ANDROID_NDK_HOME"/toolchains/llvm/prebuilt/*/bin/aarch64-linux-android28-clang)
rm -rf "$out/classes" "$out/apk"
mkdir -p "$out/classes" "$out/apk/lib/arm64-v8a" "$out/apk/assets"
cp "$here/../style.json" "$here/../pond.mp4" "$out/apk/assets/"
cd "$here/../../.."
blood build --release bloodmap.embed --target android-arm64 --emit staticlib --emit-header "$out/bloodmap.h" -o "$out/libbloodmap.a"
"$clang" -O2 -shared -fPIC -Wl,-z,max-page-size=16384 -Wl,--no-undefined -Wl,--gc-sections -Wl,--exclude-libs,ALL -Wl,--wrap=getauxval -I"$out" "$here/jni.c" "$out/libbloodmap.a" \
  -lGLESv3 -lEGL -landroid -llog -lm -ldl -o "$out/apk/lib/arm64-v8a/libbloodmap_jni.so"
javac -Xlint:-options -source 11 -target 11 -classpath "$platform" -d "$out/classes" $(find "$here/java" -name '*.java')
"$tools/d8" --release --min-api 28 --lib "$platform" --output "$out/apk" $(find "$out/classes" -name '*.class')
"$tools/aapt2" link -I "$platform" --manifest "$here/AndroidManifest.xml" -o "$out/plain.apk"
# Videos are played from where they lie in there, so they stay as they are.
(cd "$out/apk" && zip -q -r -n .mp4 "$out/plain.apk" classes.dex lib assets)
"$tools/zipalign" -f -P 16 4 "$out/plain.apk" "$out/aligned.apk"
# A key for trying things out, not for publishing.
[ -f "$out/debug.keystore" ] || keytool -genkeypair -keystore "$out/debug.keystore" -storepass android -keypass android -alias debug -keyalg RSA -validity 10000 -dname CN=debug >/dev/null 2>&1
"$tools/apksigner" sign --ks "$out/debug.keystore" --ks-pass pass:android --out "$out/BloodMap.apk" "$out/aligned.apk"
echo "$out/BloodMap.apk"
