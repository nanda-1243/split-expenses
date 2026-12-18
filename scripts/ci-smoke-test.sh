#!/usr/bin/env bash
# CI smoke test: install an APK on the running emulator, launch it, and collect evidence.
# Usage: scripts/ci-smoke-test.sh <apk> <out-dir>. Always exits 0; the verdict is in smoke-result.txt.
set -u
APK="$1"; OUT="$2"; PKG=app.hisaab.mobile
mkdir -p "$OUT"
adb wait-for-device
adb install -r "$APK" > "$OUT/smoke-install.txt" 2>&1
adb logcat -c
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
sleep 30
PID=$(adb shell pidof "$PKG" | tr -d '\r')
adb exec-out screencap -p > "$OUT/smoke-screen.png" || true
adb logcat -d -v threadtime > "$OUT/smoke-logcat.txt" || true
adb shell dumpsys activity exit-info "$PKG" > "$OUT/smoke-exit-info.txt" 2>&1 || true
mkdir -p "$OUT/dl" && adb pull /sdcard/Download/Hisaab "$OUT/dl" > /dev/null 2>&1 || true
find "$OUT/dl" -type f -name '*.txt' -exec sh -c 'cat "$1" >> "$2"' _ {} "$OUT/smoke-crash-files.txt" \; 2>/dev/null || true
if [ -n "$PID" ]; then
  echo "ALIVE after 30 s (pid $PID)" > "$OUT/smoke-result.txt"
else
  echo "NOT RUNNING after 30 s: the app crashed or closed. See smoke-logcat.txt (search for FATAL / AndroidRuntime / DEBUG)." > "$OUT/smoke-result.txt"
fi
grep -nE "FATAL|AndroidRuntime|Fatal signal|DEBUG  |ReactNativeJS|E/unknown|E/ReactNative" "$OUT/smoke-logcat.txt" | head -200 > "$OUT/smoke-errors.txt" || true
cat "$OUT/smoke-result.txt"
exit 0
