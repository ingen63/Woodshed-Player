#!/bin/sh
# Baut den WASM-Kern (#33) und legt ihn mit JS-Hülle und Worklet nach app/web/wp_core/ (#34), von wo
# `flutter build web` und `flutter run -d chrome` ihn ausliefern, und nach apps/woodshed/public/wp_core/ für die
# Svelte-App (#176, `vite build` und `vite dev`). Braucht Emscripten (emcmake).
# Aufruf: app/tool/build_web_core.sh, danach cd app && flutter build web
set -e
cd "$(dirname "$0")/../.."
[ -f packages/audio-core/build-wasm/CMakeCache.txt ] || emcmake cmake -S packages/audio-core -B packages/audio-core/build-wasm -DCMAKE_BUILD_TYPE=Release >/dev/null
cmake --build packages/audio-core/build-wasm --target wp_core_web 2>&1 | tail -3
for dir in app/web/wp_core apps/woodshed/public/wp_core; do
  mkdir -p "$dir"
  cp packages/audio-core/build-wasm/wp_core_web.wasm packages/audio-web/wasm/wp_core_web.mjs packages/audio-web/wasm/wp_worklet.js \
    packages/audio-web/wasm/wp_loader.js packages/audio-web/wasm/wp_recorder.js "$dir/"
done
echo "Core is in app/web/wp_core/ and apps/woodshed/public/wp_core/"
