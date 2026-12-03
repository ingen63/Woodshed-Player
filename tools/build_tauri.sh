#!/bin/bash
# #178 (docs/UMBAUPLAN-TAURI.md, M11): builds the Tauri app (apps/woodshed) for a release and puts together what the
# package of tools/package.sh holds:
#
#   tools/build_tauri.sh macos     target/package/macos/Woodshed Player.app: universal (arm64 and x86_64), the library
#                                  of the core in Contents/Frameworks, the command line in Contents/MacOS/woodshed-player,
#                                  LAME (tools/build-lame.sh, #141) in Contents/Resources/lame; signed ad hoc, the app
#                                  with the entitlements of the Flutter app, the command line without (it runs from the
#                                  terminal, outside the sandbox, and finds the socket in the container of the app)
#   tools/build_tauri.sh windows   target/package/windows/WoodshedPlayer: WoodshedPlayer.exe (the app), WoodshedPlayer.com
#                                  (the command line, found by the shell before the .exe), wp_core.dll
#   tools/build_tauri.sh linux     target/package/linux/WoodshedPlayer: woodshed-player (the command line; without a
#                                  command it starts the app, as the program of the Flutter app), woodshed (the app),
#                                  lib/libwp_core.so
#   tools/build_tauri.sh web       apps/woodshed/dist: the web app (Vite), for a web server folder of any path
#
# The tag, the date and the commit of the build (WP_GIT_TAG, WP_BUILD_DATE, WP_GIT_COMMIT) come from git unless they are
# set; the page shows them («About Woodshed Player», #50/AK6) and the program keeps the tag (tools/package.sh checks
# it). The web app and the macOS app need the WASM core in apps/woodshed/public/wp_core (app/tool/build_web_core.sh)
# only for the browser; WP_GOOGLE_DESKTOP_SECRET (#164) goes into the Windows and Linux builds from the environment.
# Prints the path of the result.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
platform=${1:?usage: tools/build_tauri.sh macos|windows|linux|web}
cd "$root"

die() {
  echo "build_tauri: $*" >&2
  exit 1
}

export WP_GIT_TAG="${WP_GIT_TAG:-$(git describe --tags --abbrev=0 --match 'v*' HEAD 2>/dev/null || true)}"
export WP_BUILD_DATE="${WP_BUILD_DATE:-$(date -u +%Y-%m-%d)}"
export WP_GIT_COMMIT="${WP_GIT_COMMIT:-$(git rev-parse --short HEAD)}"
# the program finds the library of the core only in the package, not in the build folder (src-tauri/build.rs)
export WP_PACKAGE=1

tauri() {
  pnpm --filter @woodshed/app exec tauri "$@" >&2
}

# The library of the core of the newest build of the plugin for target $1 (the build folder of Cargo keeps old ones).
core_library() {
  local name=$2 found
  found=$(ls -t "$root"/target/"$1"/release/build/tauri-plugin-audio-*/out/build/"$name" \
    "$root"/target/"$1"/release/build/tauri-plugin-audio-*/out/build/Release/"$name" 2>/dev/null | head -1 || true)
  [ -n "$found" ] || die "$name of target $1 missing"
  echo "$found"
}

build_macos() {
  local out="$root/target/package/macos" app arch lame
  for arch in aarch64-apple-darwin x86_64-apple-darwin; do
    rustup target list --installed | grep -qx "$arch" || die "Rust target $arch missing: rustup target add $arch"
  done
  tauri build --target universal-apple-darwin --bundles app --config '{"bundle":{"active":true}}'
  for arch in aarch64-apple-darwin x86_64-apple-darwin; do
    cargo build --release --quiet -p woodshed-cli --target "$arch" >&2
  done
  rm -rf "$out"
  mkdir -p "$out"
  app="$out/Woodshed Player.app"
  ditto "$root/target/universal-apple-darwin/release/bundle/macos/Woodshed Player.app" "$app"
  lipo -create "$root"/target/{aarch64,x86_64}-apple-darwin/release/woodshed-player \
    -output "$app/Contents/MacOS/woodshed-player"
  mkdir -p "$app/Contents/Frameworks"
  lipo -create "$(core_library aarch64-apple-darwin libwp_core.dylib)" \
    "$(core_library x86_64-apple-darwin libwp_core.dylib)" -output "$app/Contents/Frameworks/libwp_core.dylib"
  lame="$root/local/lame/libmp3lame.dylib"
  if [ -f "$lame" ]; then
    mkdir -p "$app/Contents/Resources/lame"
    cp "$lame" "$app/Contents/Resources/lame/libmp3lame.dylib"
  elif [ "${WP_LAME_REQUIRED:-}" = 1 ]; then
    die "no LAME in local/lame (tools/build-lame.sh), but WP_LAME_REQUIRED=1"
  fi
  # inside out: libraries and the command line first, the app last with its entitlements
  find "$app/Contents/Frameworks" "$app/Contents/Resources" -name '*.dylib' -exec codesign --force --sign - {} \; 2>/dev/null
  codesign --force --sign - "$app/Contents/MacOS/woodshed-player"
  codesign --force --sign - --entitlements "$root/apps/woodshed/src-tauri/Entitlements.plist" "$app"
  echo "$app"
}

build_windows() {
  local out="$root/target/package/windows/WoodshedPlayer"
  tauri build --no-bundle
  cargo build --release --quiet -p woodshed-cli >&2
  rm -rf "$out"
  mkdir -p "$out"
  cp "$root/target/release/woodshed.exe" "$out/WoodshedPlayer.exe"
  cp "$root/target/release/woodshed-player.exe" "$out/WoodshedPlayer.com"
  cp "$(core_library . wp_core.dll)" "$out/wp_core.dll"
  echo "$out"
}

build_linux() {
  local out="$root/target/package/linux/WoodshedPlayer"
  tauri build --no-bundle
  cargo build --release --quiet -p woodshed-cli >&2
  rm -rf "$out"
  mkdir -p "$out/lib"
  cp "$root/target/release/woodshed" "$out/woodshed"
  cp "$root/target/release/woodshed-player" "$out/woodshed-player"
  cp "$(core_library . libwp_core.so)" "$out/lib/libwp_core.so"
  echo "$out"
}

build_web() {
  # Vite takes every WP_ variable of the environment into the page: never the secret of the desktop client (#164)
  unset WP_GOOGLE_DESKTOP_SECRET
  [ -f "$root/apps/woodshed/public/wp_core/wp_core_web.wasm" ] || die "WASM core missing, first: app/tool/build_web_core.sh"
  pnpm --filter @woodshed/app run build >&2
  echo "$root/apps/woodshed/dist"
}

case "$platform" in
macos) build_macos ;;
windows) build_windows ;;
linux) build_linux ;;
web) build_web ;;
*) die "unknown platform '$platform' (macos, windows, linux, web)" ;;
esac
