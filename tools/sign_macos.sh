#!/bin/bash
# #212: signs the macOS app, called by tools/build_tauri.sh macos:
#
#   tools/sign_macos.sh <app> <entitlements>
#
# With a certificate macOS knows every build as the same app, so the permissions for microphone and keychain outlast an
# installation; signed ad hoc, each build is a new app. The certificate is a setting of this clone (also of its
# worktrees), a part of its name or its SHA-1:
#
#   git config woodshed.codesignIdentity "Apple Development"
#
# WOODSHED_CODESIGN_IDENTITY overrides it, «-» signs ad hoc (not WP_…: Vite takes those into the page). Without a setting
# the app is signed ad hoc, as on GitHub. The certificate carries the name or e-mail of its owner, so nothing of it is
# printed here, and tools/package.sh refuses an app signed with one.
set -euo pipefail

app=${1:?usage: tools/sign_macos.sh <app> <entitlements>}
entitlements=${2:?usage: tools/sign_macos.sh <app> <entitlements>}
root="$(cd "$(dirname "$0")/.." && pwd)"

die() {
  echo "sign_macos: $*" >&2
  exit 1
}

# SHA-1 of the one valid certificate that matches $1 (find-identity -v leaves out expired and revoked ones).
find_certificate() {
  local hashes
  hashes=$(security find-identity -v -p codesigning | grep -F -- "$1" | awk '$1 ~ /^[0-9]+\)$/ { print $2 }' | sort -u || true)
  case $(wc -w <<<"$hashes" | tr -d ' ') in
  0) die "the certificate of the setting is missing or expired (woodshed.codesignIdentity, docs/ENTWICKLUNG.md «Signatur am Mac»)" ;;
  1) echo "$hashes" ;;
  *) die "several certificates match the setting; set woodshed.codesignIdentity to the SHA-1 of one (security find-identity -v -p codesigning)" ;;
  esac
}

# The output of codesign can name the certificate, so only its failure is reported.
sign() {
  codesign --force --timestamp=none --sign "$certificate" "$@" 2>/dev/null ||
    die "codesign failed for $(basename "${!#}"); is the login keychain unlocked and codesign allowed to use the key?"
}

identity=${WOODSHED_CODESIGN_IDENTITY:-$(git -C "$root" config --get woodshed.codesignIdentity || true)}
certificate=-
if [ -n "$identity" ] && [ "$identity" != - ]; then certificate=$(find_certificate "$identity"); fi

# inside out: libraries and the command line first, the app last with its entitlements
while IFS= read -r -d '' library; do sign "$library"; done < <(
  find "$app/Contents/Frameworks" "$app/Contents/Resources" -name '*.dylib' -print0 2>/dev/null
)
sign "$app/Contents/MacOS/woodshed-player"
sign --entitlements "$entitlements" "$app"
codesign --verify --deep --strict "$app" 2>/dev/null || die "the signature is not valid"

if [ "$certificate" = - ]; then
  echo "sign_macos: signed ad hoc, macOS asks for microphone and keychain again after the installation" >&2
else
  requirement=$(codesign -d -r- "$app" 2>/dev/null)
  [[ "$requirement" == *"certificate leaf"* && "$requirement" != *cdhash* ]] || die "macOS would not know the next build again"
  echo "sign_macos: signed with the certificate of the setting" >&2
fi
