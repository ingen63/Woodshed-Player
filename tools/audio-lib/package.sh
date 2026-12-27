#!/bin/bash
# #209, #211: the audio library for other apps (Jam at Home): the built core for macOS, iOS, Android, Linux, Windows and
# the web with the Tauri plugin and the TypeScript packages, as one archive. Used by
# .github/workflows/audio-release.yml and by hand.
#
#   tools/audio-lib/package.sh tag <tag>             checks that the tag is audio-v<VERSION>; prints the version
#   tools/audio-lib/package.sh core <system> <dir>   builds the core for macos, ios, android, linux or windows into <dir>,
#                                                    in the folders of prebuilt/ (packages/tauri-audio/src/prebuilt.rs)
#   tools/audio-lib/package.sh pack <out-dir> <cores-dir>   woodshed-audio-<version>.tar.gz and .sha256 (on macOS): builds
#                                                    the cores for macOS and iOS and takes the others from <cores-dir>
#   tools/audio-lib/package.sh pack <out-dir> --apple-only  for trying it out on a Mac, without the other cores
#
# macOS and iOS build on macOS, Linux and Windows on themselves (x64), Android everywhere with the NDK
# (ANDROID_NDK_HOME). The archive keeps the folders of this repository (packages/…), so an app changes only the path when
# it moves from a checkout to the library. It needs the WASM core in packages/audio-core/build-wasm
# (app/tool/build_web_core.sh). LAME (LGPL, #141) is not part of it. The version stands in tools/audio-lib/VERSION,
# independent of the version of the app.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
version=$(tr -d '[:space:]' <"$here/VERSION")
ANDROID_ABIS=(arm64-v8a armeabi-v7a x86_64 x86)
# every core of a complete archive, below packages/audio-core/prebuilt/
CORES=(
  macos/libwp_core.dylib
  ios/libwp_core.a
  ios-simulator/{arm64,x86_64}/libwp_core.a
  android/{arm64-v8a,armeabi-v7a,x86_64,x86}/libwp_core.so
  linux/x86_64/libwp_core.so
  windows/x86_64/wp_core.{dll,lib}
)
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

# Configures and builds wp_core in packages/audio-core/$1; the other arguments go to CMake. Called as $(build_core …),
# where bash does not inherit set -e: without «return» a failed build would go on with the library of an earlier one.
build_core() {
  local build="$root/packages/audio-core/$1"
  cmake -S "$root/packages/audio-core" -B "$build" -DCMAKE_BUILD_TYPE=Release -DWP_STRICT_WARNINGS=OFF "${@:2}" >&2 || return
  cmake --build "$build" --config Release --target wp_core -j 8 2>&1 | tail -3 >&2 || return
  echo "$build"
}

# The architectures of the library $1 are the others, in any order.
check_archs() {
  local archs arch
  archs=$(lipo -archs "$1")
  [ "$(wc -w <<<"$archs")" -eq $(($# - 1)) ] || die "$1 has the architectures '$archs', not '${*:2}'"
  for arch in "${@:2}"; do
    [[ " $archs " == *" $arch "* ]] || die "$1 has the architectures '$archs', not '${*:2}'"
  done
}

# The library $1 exports the C-API; the other arguments are the nm command that lists its symbols. Read as a whole
# first: grep -q would end nm early, an error under pipefail.
check_exports() {
  local symbols
  symbols=$("${@:2}" "$1" 2>/dev/null)
  grep -Eq ' _?wp_create$' <<<"$symbols" || die "$1 does not export wp_create"
}

core_macos() {
  local build
  [ "$(uname)" = Darwin ] || die "the core for macOS builds on macOS only"
  build=$(build_core build-universal "-DCMAKE_OSX_ARCHITECTURES=arm64;x86_64" -DCMAKE_OSX_DEPLOYMENT_TARGET=14.0)
  mkdir -p "$1/macos"
  cp "$build/libwp_core.dylib" "$1/macos/"
  check_archs "$1/macos/libwp_core.dylib" arm64 x86_64
  codesign --force --sign - "$1/macos/libwp_core.dylib" 2>/dev/null
}

# #211/AK1: one static library per SDK and architecture (rustc takes no universal one): the objects of wp_core and the
# static parts it is linked from.
core_ios() {
  local folder sdk arch build lib
  [ "$(uname)" = Darwin ] || die "the core for iOS builds on macOS only"
  while read -r folder sdk arch; do
    build=$(build_core "build-${folder/\//-}" -DCMAKE_SYSTEM_NAME=iOS "-DCMAKE_OSX_SYSROOT=$sdk" \
      "-DCMAKE_OSX_ARCHITECTURES=$arch" -DCMAKE_OSX_DEPLOYMENT_TARGET=17.0)
    mkdir -p "$1/$folder"
    lib="$1/$folder/libwp_core.a"
    # only wp_core was built, so every static library in the folder is a part of it
    find "$build/CMakeFiles/wp_core.dir" "$build" -maxdepth 2 \( -name '*.o' -o -name '*.a' \) -print0 | sort -zu |
      xargs -0 xcrun libtool -static -no_warning_for_no_symbols -o "$lib"
    check_archs "$lib" "$arch"
    check_exports "$lib" xcrun nm -gU
  done <<'END'
ios iphoneos arm64
ios-simulator/arm64 iphonesimulator arm64
ios-simulator/x86_64 iphonesimulator x86_64
END
}

# #211/AK2: with the C++ runtime inside (c++_static), without debug information.
core_android() {
  local ndk=${ANDROID_NDK_HOME:-} tools abi build lib align
  [ -f "$ndk/build/cmake/android.toolchain.cmake" ] || die "ANDROID_NDK_HOME names no Android NDK"
  tools=$(echo "$ndk"/toolchains/llvm/prebuilt/*/bin)
  for abi in "${ANDROID_ABIS[@]}"; do
    build=$(build_core "build-android-$abi" "-DCMAKE_TOOLCHAIN_FILE=$ndk/build/cmake/android.toolchain.cmake" \
      "-DANDROID_ABI=$abi" -DANDROID_PLATFORM=android-26 -DANDROID_STL=c++_static \
      -DANDROID_SUPPORT_FLEXIBLE_PAGE_SIZES=ON "-DCMAKE_SHARED_LINKER_FLAGS=-Wl,--exclude-libs,ALL -Wl,-z,max-page-size=16384")
    mkdir -p "$1/android/$abi"
    lib="$1/android/$abi/libwp_core.so"
    "$tools/llvm-strip" --strip-unneeded -o "$lib" "$build/libwp_core.so"
    for align in $("$tools/llvm-readelf" -lW "$lib" | awk '$1 == "LOAD" { print $NF }'); do
      [ $((align)) -ge 16384 ] || die "$lib is not aligned to pages of 16 KB ($align)"
    done
    check_exports "$lib" "$tools/llvm-nm" -D --defined-only
  done
}

core_linux() {
  local build lib="$1/linux/x86_64/libwp_core.so"
  [ "$(uname -sm)" = 'Linux x86_64' ] || die "the core for Linux builds on Linux (x64) only"
  build=$(build_core build-linux "-DCMAKE_SHARED_LINKER_FLAGS=-Wl,--exclude-libs,ALL")
  mkdir -p "$(dirname "$lib")"
  strip --strip-unneeded -o "$lib" "$build/libwp_core.so"
  check_exports "$lib" nm -D --defined-only
  echo "audio-lib: Linux needs $(objdump -T "$lib" | grep -o 'GLIBC\(XX\)\?_[0-9.]*' | sort -uV | tr '\n' ' ')" >&2
}

core_windows() {
  local build dir="$1/windows/x86_64"
  [[ "$(uname -s)" == MINGW* || "$(uname -s)" == MSYS* ]] || die "the core for Windows builds on Windows only"
  build=$(build_core build-windows -A x64)
  mkdir -p "$dir"
  cp "$build/Release/wp_core.dll" "$build/Release/wp_core.lib" "$dir/"
}

pack() {
  local out=$1 cores=$2 name="woodshed-audio-$version" stage core commit dir package file
  [ "$(uname)" = Darwin ] || die "the archive is packed on macOS (cores for macOS and iOS)"
  local wasm="$root/packages/audio-core/build-wasm/wp_core_web.wasm"
  [ -f "$wasm" ] || die "WASM core missing, first: app/tool/build_web_core.sh"
  if [ "$cores" != --apple-only ]; then
    for file in "${CORES[@]}"; do
      case "$file" in macos/* | ios*) continue ;; esac
      [ -s "$cores/$file" ] || die "$cores/$file missing, first: tools/audio-lib/package.sh core ${file%%/*} <dir>"
    done
  fi

  tmp=$(mktemp -d "${TMPDIR:-/tmp}/wp_audio_lib.XXXXXX")
  trap 'rm -rf "$tmp"' EXIT
  stage="$tmp/$name"
  core="$stage/packages/audio-core"
  for package in "${PACKAGES[@]}"; do copy_sources "packages/$package" "$stage"; done

  mkdir -p "$core/include" "$core/prebuilt" "$core/build-wasm"
  cp "$root/packages/audio-core/include/wp_core.h" "$core/include/"
  core_macos "$core/prebuilt"
  core_ios "$core/prebuilt"
  if [ "$cores" = --apple-only ]; then
    echo "audio-lib: without the cores for Android, Linux and Windows (--apple-only)" >&2
  else
    for file in "${CORES[@]}"; do
      [ -e "$core/prebuilt/$file" ] && continue
      mkdir -p "$(dirname "$core/prebuilt/$file")"
      cp "$cores/$file" "$core/prebuilt/$file"
    done
  fi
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
core)
  [ $# -eq 3 ] || die "usage: tools/audio-lib/package.sh core <system> <dir>"
  case "$2" in macos | ios | android | linux | windows) ;; *) die "unknown system '$2'" ;; esac
  mkdir -p "$3"
  "core_$2" "$(cd "$3" && pwd)"
  ;;
pack)
  [ $# -eq 3 ] || die "usage: tools/audio-lib/package.sh pack <out-dir> <cores-dir>|--apple-only"
  pack "$2" "$3"
  ;;
*) die "usage: tools/audio-lib/package.sh tag|core|pack …" ;;
esac
