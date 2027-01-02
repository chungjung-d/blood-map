#!/bin/bash
# Starts an emulator, runs the app in it and takes pictures: programs/embed/android/try.sh BloodMap.apk
set -e
sdk=$ANDROID_HOME
# The two tools do not always agree on where emulators are kept.
export ANDROID_AVD_HOME=${ANDROID_AVD_HOME:-$HOME/.android/avd}
mkdir -p "$ANDROID_AVD_HOME"
image="system-images;android-34;google_apis;x86_64"
manager=$(ls "$sdk"/cmdline-tools/*/bin/sdkmanager | tail -1)
yes | "$manager" --install "$image" emulator platform-tools >/dev/null 2>&1 || true
echo no | "$(dirname "$manager")/avdmanager" create avd -n map -k "$image" -d pixel_6 --force
"$sdk/emulator/emulator" -avd map -no-window -no-audio -no-boot-anim -no-snapshot -gpu swiftshader_indirect -memory 4096 >android-emulator.txt 2>&1 &
adb=$sdk/platform-tools/adb
timeout 300 "$adb" wait-for-device || { cat android-emulator.txt; exit 1; }
until [ "$("$adb" shell getprop sys.boot_completed | tr -d '\r')" = 1 ]; do sleep 2; done
"$adb" install "$1"
"$adb" shell ping -c 2 tiles.openfreemap.org || true
"$adb" logcat -c
"$adb" shell am start -W --ez gpu true org.bloodmap.example/.MainActivity
sleep 60
"$adb" exec-out screencap -p >android-flat.png
"$adb" shell am start -W -S --ez gpu true --ez tilted true org.bloodmap.example/.MainActivity
sleep 75
"$adb" exec-out screencap -p >android-tilted.png
# Here the phone's fonts have to put letters together, and the view says itself what draws.
"$adb" shell am start -W -S --es at 100.501,13.756 org.bloodmap.example/.MainActivity
sleep 60
"$adb" exec-out screencap -p >android-bangkok.png
# Another style after ten seconds, which comes with the app.
"$adb" shell am start -W -S --ez own true org.bloodmap.example/.MainActivity
sleep 30
"$adb" exec-out screencap -p >android-own.png
"$adb" logcat -d -t 400 >android-log.txt
"$adb" logcat -d -s blood-map >android-map.txt
"$adb" logcat -d -b crash >android-crash.txt
"$adb" emu kill
# Nothing may have gone down, and the graphics card has to have drawn where it was asked to: in two of the four processes.
# One can say so twice, as a phone that has just started may set up the screen of the app anew.
if grep org.bloodmap android-crash.txt; then exit 1; fi
cards=$(awk '/the graphics card draws/ { print $3 }' android-map.txt | sort -u | wc -l)
if [ "$cards" -ne 2 ]; then echo "the graphics card drew in $cards of 2 processes"; exit 1; fi
if grep "failed" android-map.txt; then exit 1; fi
if ! grep "the video of pond plays" android-map.txt; then echo "the video did not play"; exit 1; fi
