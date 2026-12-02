#!/usr/bin/env bash
# #171 (docs/UMBAUPLAN-TAURI.md, M4): regenerates the Rust bindings of the C-API (packages/audio-core/include/wp_core.h)
# for packages/tauri-audio. bindgen is a tool here, not a build dependency: the bindings are checked in, so no build
# and no CI runner needs libclang; the test packages/tauri-audio/tests/bindings.rs checks that they match the header.
# Needs: cargo install bindgen-cli; libclang (macOS: from Xcode, found below).
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
if [ -z "${LIBCLANG_PATH:-}" ] && command -v xcrun >/dev/null; then
  LIBCLANG_PATH="$(dirname "$(xcrun --find clang)")/../lib"
  export LIBCLANG_PATH
fi
bindgen "$root/packages/audio-core/include/wp_core.h" \
  --allowlist-function 'wp_.*' --allowlist-var 'WP_.*' \
  --no-layout-tests --merge-extern-blocks --sort-semantically \
  -o "$root/packages/tauri-audio/bindings/wp_core.rs"
echo "bindings: packages/tauri-audio/bindings/wp_core.rs"
