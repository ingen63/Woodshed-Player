#!/bin/sh
# #13/AK5: smoke test of the built app. Starts the app with WP_SMOKE=1: it opens its window, imports a
# sine file it generates itself into a temporary library, plays it offline (local file, no network)
# until the position has moved, pauses and quits. Passed when the app ends with exit code 0 and prints
# «smoke: ok»; nothing needs a click. Flow in app/lib/app/smoke.dart.
# Without an audio device (GitHub's runners) set WP_AUDIO_BACKEND=null: the core then plays to its
# silent null device at real-time pace.
# Usage: tools/smoke_app.sh [app], default the release build of `flutter build macos`. #60: [app] may
# also be the program of the Windows or Linux build (WoodshedPlayer.exe, woodshed-player); on Linux
# without a display run it inside xvfb-run.
# #161: [mode] «google» runs the smoke test of the Google sign-in instead (WP_SMOKE=google,
# app/lib/sync/providers/google_smoke.dart): sign-in in the «browser» of a simulated Google on 127.0.0.1,
# the token in the token store of the system (Credential Manager, libsecret, keychain), found again,
# removed on sign-out. Only loopback connections; on Linux it needs a running Secret Service.
# #162: [mode] «record» runs the smoke test of the recording instead (WP_SMOKE=record,
# app/lib/app/recording_smoke.dart): the core's artificial input in place of a microphone, one
# recording, «Armed» with three play phases (three takes in Recordings › date), a refused
# microphone; every take FLAC with 24 bit. For Windows and Linux (macOS would ask for the
# microphone permission).
# #163: [mode] «drop» runs the smoke test of dropping files instead (WP_SMOKE=drop,
# app/lib/app/drop_smoke.dart): the runner's drop code takes a drop put together like one from Explorer
# (CF_HDROP) or the file manager (text/uri-list) on a playlist: audio files with drive letter, UNC
# path and umlauts (Windows) or escapes in the URI (Linux) land there, other files stay out. For
# Windows and Linux; a real drag from Explorer or a file manager is not part of it.
# #179: the Tauri app (target/release/woodshed, woodshed.exe) has the same modes: its flows in
# apps/woodshed/src/lib/app/smoke.ts, recording-smoke.ts, drop-smoke.ts and
# packages/sync/src/google/google-smoke.ts, the files of the mode from src-tauri/src/smoke.rs; its drop goes
# through the window's drop handling of Tauri, its Google sign-in through the real receiver on 127.0.0.1.
# Usage: tools/smoke_app.sh [app [mode]]
set -u
cd "$(dirname "$0")/.." || exit 2
app=${1:-"app/build/macos/Build/Products/Release/Woodshed Player.app"}
mode=${2:-1}
case "$mode" in
  1 | google | record | drop) ;;
  *) echo "smoke_app: unknown mode $mode (google, record, drop)"; exit 2 ;;
esac
case "$app" in
  *.app | *.app/) bin="$app/Contents/MacOS/Woodshed Player" ;;
  *) bin="$app" ;;
esac
if [ ! -f "$bin" ]; then
  echo "smoke_app: $bin missing, first: cd app && flutter build macos --release (windows, linux)"
  exit 2
fi
log=$(mktemp "${TMPDIR:-/tmp}/wp_smoke.XXXXXX")
# the Tauri app on Windows: a WebView2 folder of its own per run; the WebView2 processes of the run before may still
# hold the app's folder («The requested resource is in use»)
webview=$(mktemp -d "${TMPDIR:-/tmp}/wp_smoke_webview2.XXXXXX")
WEBVIEW2_USER_DATA_FOLDER=$webview WP_SMOKE=$mode "$bin" >"$log" 2>&1
rc=$?
rm -rf "$webview" 2>/dev/null
grep '^smoke:' "$log" || tail -20 "$log"
ok=$(tr -d '\r' <"$log" | grep -c '^smoke: ok$')
rm -f "$log"
if [ "$rc" -ne 0 ] || [ "$ok" -ne 1 ]; then
  echo "smoke_app: failed, exit code $rc"
  exit 1
fi
echo "smoke_app: passed, exit code 0"
