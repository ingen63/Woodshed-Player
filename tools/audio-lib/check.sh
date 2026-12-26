#!/bin/bash
# #209/AK4, #211/AK6: builds the example app (tools/audio-lib/example) in a folder outside the repository, with nothing
# of Woodshed Player but the archive: the web page with Vite, the program with Cargo for each system. On macOS, Linux and
# Windows it runs the program too; for iOS and Android it links it. CMake is switched off (#209/AK3), so the plugin has to
# take the ready-made core.
#
#   tools/audio-lib/check.sh <woodshed-audio-X.Y.Z.tar.gz> [web|macos|ios|android|linux|windows]
#
# Without the second argument: everything that builds on a Mac (web, macos, ios). android needs the NDK
# (ANDROID_NDK_HOME); ios and android need the Rust targets (rustup target add). WP_AUDIO_CHECK_TARGET keeps the build
# folder of Cargo between runs.
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
archive=${1:?usage: tools/audio-lib/check.sh <archive> [web|macos|ios|android|linux|windows]}
part=${2:-all}
case "$part" in
all | web | macos | ios | android | linux | windows) ;;
*) echo "check: unknown part '$part' (web, macos, ios, android, linux, windows)" >&2; exit 1 ;;
esac
archive="$(cd "$(dirname "$archive")" && pwd)/$(basename "$archive")"

# Git Bash on Windows has sha256sum only, macOS shasum
sha256=(shasum -a 256)
command -v shasum >/dev/null || sha256=(sha256sum)
(cd "$(dirname "$archive")" && "${sha256[@]}" -c "$(basename "$archive").sha256")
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
cp "$root/Cargo.lock" "$root/rust-toolchain.toml" "$app/"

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

build_env() {
  CMAKE=/usr/bin/false CARGO_TARGET_DIR="${WP_AUDIO_CHECK_TARGET:-$tmp/target}" "$@"
}

check_ios() {
  local target
  for target in aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios; do
    # by hand only what is installed, on GitHub everything
    if [ -z "${CI:-}" ] && ! rustup target list --installed | grep -x "$target" >/dev/null; then
      echo "$target: SKIPPED, not installed (rustup target add $target)"
      continue
    fi
    IPHONEOS_DEPLOYMENT_TARGET=17.0 build_env cargo build --quiet --target "$target"
    echo "$target: linked with the core of the audio library"
  done
}

check_android() {
  local target clang key bin
  bin=$(echo "${ANDROID_NDK_HOME:?names the Android NDK}"/toolchains/llvm/prebuilt/*/bin)
  for target in aarch64-linux-android armv7-linux-androideabi x86_64-linux-android i686-linux-android; do
    clang="$bin/${target/armv7-/armv7a-}26-clang"
    key=$(tr 'a-z-' 'A-Z_' <<<"$target")
    env "CARGO_TARGET_${key}_LINKER=$clang" "CC_${target//-/_}=$clang" "CXX_${target//-/_}=$clang++" \
      "AR_${target//-/_}=$bin/llvm-ar" CMAKE=/usr/bin/false "CARGO_TARGET_DIR=${WP_AUDIO_CHECK_TARGET:-$tmp/target}" \
      cargo build --quiet --target "$target"
    echo "$target: linked with the core of the audio library"
  done
}

case "$part" in
all)
  check_web
  build_env cargo run --quiet
  check_ios
  ;;
web) check_web ;;
ios) check_ios ;;
android) check_android ;;
windows)
  # Windows has no rpath: the program finds the library over the PATH here, beside itself in a package
  PATH="$PWD/woodshed-audio/packages/audio-core/prebuilt/windows/x86_64:$PATH" build_env cargo run --quiet
  ;;
*)
  build_env cargo run --quiet
  ;;
esac
echo "check: $part ok"
