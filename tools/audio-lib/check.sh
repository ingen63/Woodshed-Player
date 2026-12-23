#!/bin/bash
# #209/AK4: builds the example app (tools/audio-lib/example) in a folder outside the repository, with nothing of
# Woodshed Player but the archive: the web page with Vite, the program for macOS with Cargo (and runs it). CMake is
# switched off (#209/AK3), so the plugin has to take the ready-made core.
#
#   tools/audio-lib/check.sh <woodshed-audio-X.Y.Z.tar.gz> [web|macos]   both without the second argument
#
# WP_AUDIO_CHECK_TARGET keeps the build folder of Cargo between runs.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
archive=${1:?usage: tools/audio-lib/check.sh <archive> [web|macos]}
part=${2:-all}
case "$part" in all | web | macos) ;; *) echo "check: unknown part '$part' (web, macos)" >&2; exit 1 ;; esac
archive="$(cd "$(dirname "$archive")" && pwd)/$(basename "$archive")"

(cd "$(dirname "$archive")" && shasum -a 256 -c "$(basename "$archive").sha256")
tmp=$(mktemp -d "${TMPDIR:-/tmp}/wp_audio_check.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
app="$tmp/app"
cp -R "$here/example" "$app"
mkdir "$app/woodshed-audio"
tar -xzf "$archive" -C "$app/woodshed-audio" --strip-components 1
cat "$app/woodshed-audio/VERSION.json"

# the same versions of the tools as here
sed -e '/^packages:/,/^$/d' "$root/pnpm-workspace.yaml" >"$app/pnpm-workspace.yaml"
printf 'packages:\n  - .\n  - woodshed-audio/packages/*\n' >>"$app/pnpm-workspace.yaml"
cp "$root/Cargo.lock" "$app/Cargo.lock"

cd "$app"
check_web() {
  local file
  pnpm install --no-frozen-lockfile --reporter=append-only | tail -3
  pnpm exec vite build --logLevel warn
  for file in index.html wp_core/{wp_core_web.wasm,wp_core_web.mjs,wp_worklet.js,wp_loader.js,wp_recorder.js}; do
    [ -f "dist/$file" ] || { echo "check: dist/$file missing" >&2; exit 1; }
  done
  node "$root/packages/audio-web/wasm/wp_core_web_test.mjs" dist/wp_core/wp_core_web.wasm \
    "$root/packages/audio-core/tests/audio" | tail -1
}

check_macos() {
  CMAKE=/usr/bin/false CARGO_TARGET_DIR="${WP_AUDIO_CHECK_TARGET:-$tmp/target}" cargo run --quiet
}

[ "$part" = macos ] || check_web
[ "$part" = web ] || check_macos
echo "check: $part ok"
