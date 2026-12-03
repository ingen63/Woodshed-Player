# ADR 0001: Audio-Kern in C++ mit C-API, im Web als WASM

- **Status:** Angenommen (gesammelt am 02.12.2026, freigegeben am 03.12.2026)
- **Quelle:** `CLAUDE.md` (Technik), `docs/UMBAUPLAN-FLUTTER.md`, `docs/UMBAUPLAN-TAURI.md` (Ziel: Kern bleibt)

## Kontext

Tempo ohne Tonhöhenänderung, Loops und Metronom müssen auf allen Plattformen gleich klingen.

## Entscheid

Ein C++17-Kern (`packages/audio-core/`, ab M2 `packages/audio-core/`) mit C-API `wp_core.h`; nativ über FFI bzw. Tauri-Plugin, im Browser mit Emscripten in einem AudioWorklet. Portierung nach Rust ist ein späterer, eigener Plan.

## Folgen

Zwei Bauarten desselben Kerns, die gleich rechnen müssen.

## Prüfung

`make test-wasm` (WASM gegen nativen Kern), ctest, Fuzz, Sanitizer.
