#!/bin/bash
# #209: the audio library for other apps (Jam at Home): the built core for macOS and the web with the Tauri plugin and
# the TypeScript packages, as one archive. Used by .github/workflows/audio-release.yml and by hand.
#
#   tools/audio-lib/package.sh tag <tag>       checks that the tag is audio-v<VERSION>; prints the version
#   tools/audio-lib/package.sh pack <out-dir>  woodshed-audio-<version>.tar.gz and .sha256 (macOS only)
#
# The archive keeps the folders of this repository (packages/…), so an app changes only the path when it moves from a
# checkout to the library. It needs the WASM core in packages/audio-core/build-wasm (app/tool/build_web_core.sh) and
# builds the library for macOS itself (universal). LAME (LGPL, #141) is not part of it. The version stands in
# tools/audio-lib/VERSION, independent of the version of the app.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
version=$(tr -d '[:space:]' <"$here/VERSION")
PACKAGES=(audio-web tauri-audio recording platform storage ui-kit test-kit)

die() {
  echo "audio-lib: $*" >&2
  exit 1
}

[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "VERSION '$version' is not X.Y.Z"

check_tag() {
  [ "$1" = "audio-v$version" ] || die "tag '$1' does not match VERSION $version (expected audio-v$version)"
  echo "$version"
}

# Files of the repository below $1 (also new ones, never ignored ones), without tests, copied to the same place in $2.
copy_sources() {
  local file
  while IFS= read -r -d '' file; do
    case "$file" in
    *.test.ts | */wasm/*test* | packages/tauri-audio/tests/* | packages/tauri-audio/cli/*) continue ;;
    esac
    [ -f "$root/$file" ] || continue
    mkdir -p "$2/$(dirname "$file")"
    cp "$root/$file" "$2/$file"
  done < <(git -C "$root" ls-files -z --cached --others --exclude-standard -- "$1")
}

build_macos() {
  local build="$root/packages/audio-core/build-universal"
  cmake -S "$root/packages/audio-core" -B "$build" -DCMAKE_BUILD_TYPE=Release -DWP_STRICT_WARNINGS=OFF \
    "-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64" -DCMAKE_OSX_DEPLOYMENT_TARGET=14.0 >&2
  cmake --build "$build" --target wp_core -j 8 2>&1 | tail -3 >&2
  echo "$build/libwp_core.dylib"
}

pack() {
  local out=$1 name="woodshed-audio-$version" stage lib core commit archs dir package
  [ "$(uname)" = Darwin ] || die "the library for macOS builds on macOS only"
  local wasm="$root/packages/audio-core/build-wasm/wp_core_web.wasm"
  [ -f "$wasm" ] || die "WASM core missing, first: app/tool/build_web_core.sh"
  lib=$(build_macos)
  archs=$(lipo -archs "$lib")
  [[ " $archs " == *" arm64 "* && " $archs " == *" x86_64 "* ]] || die "libwp_core.dylib is not universal ($archs)"

  tmp=$(mktemp -d "${TMPDIR:-/tmp}/wp_audio_lib.XXXXXX")
  trap 'rm -rf "$tmp"' EXIT
  stage="$tmp/$name"
  core="$stage/packages/audio-core"
  for package in "${PACKAGES[@]}"; do copy_sources "packages/$package" "$stage"; done

  mkdir -p "$core/include" "$core/prebuilt/macos" "$core/build-wasm"
  cp "$root/packages/audio-core/include/wp_core.h" "$core/include/"
  cp "$lib" "$core/prebuilt/macos/libwp_core.dylib"
  codesign --force --sign - "$core/prebuilt/macos/libwp_core.dylib" 2>/dev/null
  cp "$wasm" "$core/build-wasm/"
  # the licence texts where src/licenses.rs of the plugin compiles them in
  for dir in "$root"/packages/audio-core/third_party/*/; do
    package=$(basename "$dir")
    mkdir -p "$core/third_party/$package"
    find "$dir" -maxdepth 1 -type f \( -name 'LICENSE*' -o -name 'COPYING.Xiph' \) -exec cp {} "$core/third_party/$package/" \;
    [ -n "$(ls "$core/third_party/$package")" ] || die "no licence text of $package"
  done
  # and those of the runtime of Emscripten, parts of which are linked into the WASM core (AK6)
  cp -R "$here/licenses/emscripten" "$core/third_party/"
  # LAME is not in the archive, its text is: the plugin compiles it in for apps that bring LAME themselves

  cp "$root/LICENSE" "$root/tsconfig.base.json" "$stage/"
  cp "$here/README.md" "$stage/README.md"
  commit=$(git -C "$root" rev-parse HEAD)
  [ -z "$(git -C "$root" status --porcelain)" ] || commit="$commit-dirty"
  node "$here/manifests.ts" "$root" "$stage" "$version" "$commit"

  mkdir -p "$out"
  out="$(cd "$out" && pwd)"
  COPYFILE_DISABLE=1 tar -C "$tmp" -czf "$out/$name.tar.gz" "$name"
  (cd "$out" && shasum -a 256 "$name.tar.gz" >"$name.tar.gz.sha256")
  echo "$out/$name.tar.gz"
}

case "${1:-}" in
tag)
  [ $# -eq 2 ] || die "usage: tools/audio-lib/package.sh tag <tag>"
  check_tag "$2"
  ;;
pack)
  [ $# -eq 2 ] || die "usage: tools/audio-lib/package.sh pack <out-dir>"
  pack "$2"
  ;;
*) die "usage: tools/audio-lib/package.sh tag|pack …" ;;
esac
