#!/usr/bin/env bash
# CI smoke test: for each APK, install it on the running emulator, launch it, and collect evidence.
#
#   scripts/ci-smoke-test.sh <out-dir> <apk>:<label> [<apk>:<label> ...]
#
# Per label: <out-dir>/<label>/ holds install output, logcat, exit info, a screenshot, crash files
# from Downloads/Hisaab and a grep of likely errors. <out-dir>/smoke-result.txt gets one line per
# label ("<label>: ALIVE…" or "<label>: NOT RUNNING…"). Copies named smoke-<label>-* are placed in
# <out-dir>/ for the release. Always exits 0: the verdict is data, not a gate.
set -u
OUT="$1"; shift
PKG=app.maarugang.mobile
mkdir -p "$OUT"
: > "$OUT/smoke-result.txt"
adb wait-for-device

for pair in "$@"; do
  APK="${pair%%:*}"; LABEL="${pair##*:}"; D="$OUT/$LABEL"
  mkdir -p "$D"
  adb uninstall "$PKG" > /dev/null 2>&1 || true
  adb shell rm -rf /sdcard/Download/Hisaab > /dev/null 2>&1 || true
  adb install -r "$APK" > "$D/install.txt" 2>&1
  adb logcat -c
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 > /dev/null 2>&1
  sleep 30
  PID=$(adb shell pidof "$PKG" | tr -d '\r')
  adb exec-out screencap -p > "$D/screen.png" || true
  adb logcat -d -v threadtime > "$D/logcat.txt" || true
  adb shell dumpsys activity exit-info "$PKG" > "$D/exit-info.txt" 2>&1 || true
  mkdir -p "$D/dl" && adb pull /sdcard/Download/Hisaab "$D/dl" > /dev/null 2>&1 || true
  find "$D/dl" -type f -name '*.txt' -exec sh -c 'cat "$1" >> "$2"' _ {} "$D/crash-files.txt" \; 2>/dev/null || true
  grep -nE "FATAL|AndroidRuntime: |Fatal signal|ReactNativeJS|E ReactNative" "$D/logcat.txt" | head -200 > "$D/errors.txt" || true
  if [ -n "$PID" ]; then
    echo "$LABEL: ALIVE after 30 s (pid $PID)" >> "$OUT/smoke-result.txt"
  else
    echo "$LABEL: NOT RUNNING after 30 s (crashed or closed; see smoke-$LABEL-errors.txt / smoke-$LABEL-logcat.txt)" >> "$OUT/smoke-result.txt"
  fi
  for f in install.txt logcat.txt exit-info.txt errors.txt crash-files.txt screen.png; do
    [ -f "$D/$f" ] && cp "$D/$f" "$OUT/smoke-$LABEL-$f"
  done
done
cat "$OUT/smoke-result.txt"
exit 0
