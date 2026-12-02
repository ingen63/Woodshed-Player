#!/bin/sh
# Baut den WASM-Kern (#33) und legt ihn mit JS-Hülle und Worklet nach app/web/wp_core/ (#34), von wo
# `flutter build web` und `flutter run -d chrome` ihn ausliefern. Braucht Emscripten (emcmake).
# Aufruf: app/tool/build_web_core.sh, danach cd app && flutter build web
set -e
cd "$(dirname "$0")/../.."
[ -f packages/audio-core/build-wasm/CMakeCache.txt ] || emcmake cmake -S packages/audio-core -B packages/audio-core/build-wasm -DCMAKE_BUILD_TYPE=Release >/dev/null
cmake --build packages/audio-core/build-wasm --target wp_core_web 2>&1 | tail -3
mkdir -p app/web/wp_core
cp packages/audio-core/build-wasm/wp_core_web.wasm packages/audio-core/web/wp_core_web.mjs packages/audio-core/web/wp_worklet.js packages/audio-core/web/wp_loader.js \
  packages/audio-core/web/wp_recorder.js app/web/wp_core/
echo "Core is in app/web/wp_core/"
