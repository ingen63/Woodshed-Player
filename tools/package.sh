#!/bin/bash
# #139, #178: installation packages of a release, used by .github/workflows/release.yml and by hand. Since #178 (M11)
# from the Tauri app, as tools/build_tauri.sh puts it together; the file names and formats stay those of the
# Flutter app (BP13), so the installation guide holds.
#
#   tools/package.sh name <platform> <tag>               file name of the package, e.g. WoodshedPlayer-0.9.0-macos.dmg
#   tools/package.sh macos <tag> <out-dir> [app]         .dmg from the built app (default: target/package/macos/
#                                                       Woodshed Player.app of `tools/build_tauri.sh macos`)
#   tools/package.sh web <tag> <out-dir> [build-dir]     .zip from the built web app (default: apps/woodshed/dist)
#   tools/package.sh windows <tag> <out-dir> [dir]       .zip from target/package/windows/WoodshedPlayer (#60)
#   tools/package.sh linux <tag> <out-dir> [dir]         .tar.gz from target/package/linux/WoodshedPlayer (#60)
#
# Before packing, the build is checked: the version of the app equals the tag's version and the tag of the build is in
# the program or the web app (#139/AK4, «About Woodshed Player»); on macOS every binary is universal (arm64 and x86_64)
# and the ad hoc signature is valid. Each package carries LICENSE and the licence texts of fonts and core libraries
# (#139/AK3, #119) in a folder «Licenses» (macOS) or «licenses». The app is not notarised (no Apple developer
# account); README «Installation» says how to open it the first time.
# #60: Windows and Linux are x64 only; the package holds the folder «WoodshedPlayer» with the program, the library of
# the core, the command line (WoodshedPlayer.com on Windows; woodshed-player on Linux, which starts the app «woodshed»
# when called without a command) and «licenses»; on Linux also
# licenses/SYSTEM-LIBRARIES.txt (WebKitGTK, GTK and the audio libraries of the system, LGPL, not in the package).
# WP_LAME_REQUIRED=1 (CI) fails the macOS package when the app carries no LAME (MP3 export, #141).
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
APP_NAME="WoodshedPlayer"

die() {
  echo "package: $*" >&2
  exit 1
}

version_of() {
  [[ "$1" =~ ^v([0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?)$ ]] || die "tag '$1' is not vX.Y.Z"
  echo "${BASH_REMATCH[1]}"
}

file_name() {
  local version
  version=$(version_of "$2")
  case "$1" in
  macos) echo "$APP_NAME-$version-macos.dmg" ;;
  web) echo "$APP_NAME-$version-web.zip" ;;
  windows) echo "$APP_NAME-$version-windows.zip" ;;
  linux) echo "$APP_NAME-$version-linux.tar.gz" ;;
  *) die "unknown platform '$1' (macos, web, windows, linux)" ;;
  esac
}

# Licence texts into $1: the app's MIT licence, the fonts (SIL OFL 1.1) and the core libraries (#119);
# LAME only with $2 = with-lame (it is in the Mac app only, #141).
copy_licenses() {
  local dest=$1 lame=$2 dir name
  mkdir -p "$dest/fonts" "$dest/core"
  cp "$root/LICENSE" "$dest/LICENSE"
  cp "$root/app/assets/fonts/README.md" "$dest/fonts/README.md"
  for dir in "$root"/app/assets/fonts/*/; do
    name=$(basename "$dir")
    mkdir -p "$dest/fonts/$name"
    cp "$dir/OFL.txt" "$dest/fonts/$name/OFL.txt"
  done
  cp "$root/app/assets/licenses/README.md" "$dest/core/README.md"
  for dir in "$root"/app/assets/licenses/*/; do
    name=$(basename "$dir")
    [ "$name" != lame ] || [ "$lame" = with-lame ] || continue
    cp -R "$dir" "$dest/core/$name"
  done
}

package_macos() {
  local tag=$1 out=$2 app=${3:-"$root/target/package/macos/Woodshed Player.app"}
  local version plist value stage dmg lame=without-lame file archs signature
  version=$(version_of "$tag")
  [ -d "$app" ] || die "$app missing, first: tools/build_tauri.sh macos"
  plist="$app/Contents/Info.plist"
  value=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$plist")
  [ "$value" = "$version" ] || [ "$value" = "$(printf %s "$version" | tr -cd '0-9.')" ] ||
    die "macos: app version $value, tag $tag"
  [ -f "$app/Contents/MacOS/woodshed" ] || die "macos: the program Contents/MacOS/woodshed is missing"
  grep -qaF "$tag" "$app/Contents/MacOS/woodshed" || die "macos: tag $tag not in the program (WP_GIT_TAG of the build)"
  for file in MacOS/woodshed-player Frameworks/libwp_core.dylib; do
    [ -f "$app/Contents/$file" ] || die "macos: $file missing in the app"
  done
  # every Mach-O file of the bundle for both architectures
  while IFS= read -r -d '' file; do
    file -b "$file" | grep -q '^Mach-O' || continue
    archs=$(lipo -archs "$file")
    [[ " $archs " == *" arm64 "* && " $archs " == *" x86_64 "* ]] || die "macos: not universal ($archs): ${file#"$app"/}"
    # #212/AK6: a certificate would publish the name or e-mail of its owner
    signature=$(codesign -dvv "$file" 2>&1 || true)
    [[ "$signature" != *Authority=* ]] || die "macos: signed with a certificate, a package is signed ad hoc (WOODSHED_CODESIGN_IDENTITY=- tools/build_tauri.sh macos): ${file#"$app"/}"
  done < <(find "$app/Contents" -type f -print0)
  codesign --verify --deep --strict "$app" || die "macos: signature of the app is not valid"
  if [ -f "$app/Contents/Resources/lame/libmp3lame.dylib" ]; then
    lame=with-lame
  elif [ "${WP_LAME_REQUIRED:-}" = 1 ]; then
    die "macos: no LAME in the app (tools/build-lame.sh), but WP_LAME_REQUIRED=1"
  fi
  mkdir -p "$out"
  stage=$(mktemp -d "${TMPDIR:-/tmp}/wp_package.XXXXXX")
  trap 'rm -rf "$stage"' RETURN
  ditto "$app" "$stage/Woodshed Player.app"
  ln -s /Applications "$stage/Applications"
  copy_licenses "$stage/Licenses" "$lame"
  dmg="$out/$(file_name macos "$tag")"
  rm -f "$dmg"
  hdiutil create -quiet -volname "Woodshed Player $version" -srcfolder "$stage" -fs HFS+ -format UDZO "$dmg"
  hdiutil verify -quiet "$dmg"
  echo "$dmg"
}

package_web() {
  local tag=$1 out=$2 build=${3:-"$root/apps/woodshed/dist"}
  local version name stage zip
  version=$(version_of "$tag")
  [ -f "$build/index.html" ] || die "$build/index.html missing, first: tools/build_tauri.sh web"
  # WP_GIT_TAG of the build (Vite, envPrefix WP_) ends up as a string in the scripts of the page
  grep -rqE "[\"'\`]${tag//./\\.}[\"'\`]" "$build/assets" --include='*.js' || die "web: tag $tag not in the scripts (WP_GIT_TAG of the build)"
  mkdir -p "$out"
  out="$(cd "$out" && pwd)"
  name="$APP_NAME-$version-web"
  stage=$(mktemp -d "${TMPDIR:-/tmp}/wp_package.XXXXXX")
  trap 'rm -rf "$stage"' RETURN
  cp -R "$build" "$stage/$name"
  copy_licenses "$stage/$name/licenses" without-lame
  zip="$out/$(file_name web "$tag")"
  rm -f "$zip"
  (cd "$stage" && zip -qr -X "$zip" "$name" -x "*.DS_Store")
  echo "$zip"
}

# #60: the tag of a Windows or Linux build in its program (WP_GIT_TAG, src-tauri/src/main.rs BUILD_TAG); $1 platform,
# $2 tag, $3 program.
check_stamps() {
  local platform=$1 tag=$2 program=$3
  version_of "$tag" >/dev/null
  [ -f "$program" ] || die "$platform: $program missing"
  grep -qaF "$tag" "$program" || die "$platform: tag $tag not in $(basename "$program") (WP_GIT_TAG of the build)"
}

# #60: the machine of a PE file (Windows): 8664 for x64.
pe_machine() {
  local offset
  offset=$(od -An -tu4 -j60 -N4 "$1" | tr -d ' ')
  od -An -tx2 -j"$((offset + 4))" -N2 "$1" | tr -d ' '
}

package_windows() {
  local tag=$1 out=$2 build=${3:-"$root/target/package/windows/WoodshedPlayer"}
  local name stage zip file
  [ -d "$build" ] || die "$build missing, first: tools/build_tauri.sh windows"
  check_stamps windows "$tag" "$build/$APP_NAME.exe"
  for file in "$APP_NAME.exe" "$APP_NAME.com" wp_core.dll; do
    [ -f "$build/$file" ] || die "windows: $file missing in $build"
    [ "$(pe_machine "$build/$file")" = 8664 ] || die "windows: $file is not x64"
  done
  mkdir -p "$out"
  out="$(cd "$out" && pwd)"
  name="$APP_NAME"
  stage=$(mktemp -d "${TMPDIR:-/tmp}/wp_package.XXXXXX")
  trap 'rm -rf "$stage"' RETURN
  cp -R "$build" "$stage/$name"
  copy_licenses "$stage/$name/licenses" without-lame
  zip="$out/$(file_name windows "$tag")"
  rm -f "$zip"
  if command -v zip >/dev/null; then
    (cd "$stage" && zip -qr -X "$zip" "$name")
  else
    # GitHub's Windows runners have no zip in Git Bash; PowerShell packs the folder
    powershell -NoProfile -Command "Compress-Archive -Path '$(cygpath -w "$stage/$name")' -DestinationPath '$(cygpath -w "$zip")'"
  fi
  echo "$zip"
}

package_linux() {
  local tag=$1 out=$2 bundle=${3:-"$root/target/package/linux/WoodshedPlayer"}
  local name stage tgz file
  [ -d "$bundle" ] || die "$bundle missing, first: tools/build_tauri.sh linux"
  check_stamps linux "$tag" "$bundle/woodshed"
  for file in woodshed-player woodshed lib/libwp_core.so; do
    [ -f "$bundle/$file" ] || die "linux: $file missing in $bundle"
    file -b "$bundle/$file" | grep -q 'ELF 64-bit.*x86-64' || die "linux: $file is not x86-64"
  done
  mkdir -p "$out"
  out="$(cd "$out" && pwd)"
  name="$APP_NAME"
  stage=$(mktemp -d "${TMPDIR:-/tmp}/wp_package.XXXXXX")
  trap 'rm -rf "$stage"' RETURN
  cp -R "$bundle" "$stage/$name"
  copy_licenses "$stage/$name/licenses" without-lame
  cp "$root/apps/woodshed/src-tauri/linux/SYSTEM-LIBRARIES.txt" "$stage/$name/licenses/SYSTEM-LIBRARIES.txt"
  tgz="$out/$(file_name linux "$tag")"
  rm -f "$tgz"
  tar -C "$stage" -czf "$tgz" "$name"
  echo "$tgz"
}

case "${1:-}" in
name)
  [ $# -eq 3 ] || die "usage: tools/package.sh name <platform> <tag>"
  file_name "$2" "$3"
  ;;
macos)
  [ $# -ge 3 ] || die "usage: tools/package.sh macos <tag> <out-dir> [app]"
  package_macos "${@:2}"
  ;;
web)
  [ $# -ge 3 ] || die "usage: tools/package.sh web <tag> <out-dir> [build-dir]"
  package_web "${@:2}"
  ;;
windows)
  [ $# -ge 3 ] || die "usage: tools/package.sh windows <tag> <out-dir> [build-dir]"
  package_windows "${@:2}"
  ;;
linux)
  [ $# -ge 3 ] || die "usage: tools/package.sh linux <tag> <out-dir> [bundle]"
  package_linux "${@:2}"
  ;;
*) die "usage: tools/package.sh name|macos|web|windows|linux …" ;;
esac
