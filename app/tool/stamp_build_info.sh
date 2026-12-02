#!/bin/sh
# Writes the latest Git tag and the build date into the built Info.plist (#50/AK6, About dialog).
# Called by a build phase of the macOS and iOS Runner targets; Dart reads the values over «woodshed/files».
# WPGitTag stays empty without a tag (the dialog then says «no tag»); WPBuildDate is YYYY-MM-DD (UTC).
# WPGitCommit is the short hash of HEAD, with «+» if tracked files had changes (window title).
set -e
plist="${TARGET_BUILD_DIR}/${INFOPLIST_PATH}"
[ -f "$plist" ] || { echo "warning: no Info.plist at $plist"; exit 0; }
tag=$(git -C "${SRCROOT}" describe --tags --abbrev=0 2>/dev/null || true)
date=$(date -u +%Y-%m-%d)
commit=$(git -C "${SRCROOT}" rev-parse --short HEAD 2>/dev/null || true)
# Podfile.lock is left out: CocoaPods rewrites it in every build, its podspec checksum depends on the
# folder of the checkout (absolute path in wp_core.podspec).
if [ -n "$commit" ] && ! git -C "${SRCROOT}" diff --quiet HEAD -- ':(top)' ':(top,exclude)app/macos/Podfile.lock' 2>/dev/null; then
  commit="$commit+"
fi
for entry in "WPGitTag:$tag" "WPBuildDate:$date" "WPGitCommit:$commit"; do
  key=${entry%%:*}
  value=${entry#*:}
  /usr/libexec/PlistBuddy -c "Delete :$key" "$plist" >/dev/null 2>&1 || true
  /usr/libexec/PlistBuddy -c "Add :$key string $value" "$plist"
done
