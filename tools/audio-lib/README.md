# Woodshed Audio

Der Audio-Kern von [Woodshed Player](https://github.com/ingen63/Woodshed-Player) als fertig gebaute Bibliothek für andere Apps auf Tauri 2 und TypeScript (#209, #211). Version und Commit stehen in `VERSION.json`.

| Ordner | Inhalt |
|---|---|
| `packages/audio-core/prebuilt/macos/` | `libwp_core.dylib` (arm64 und x86_64, ab macOS 14) |
| `packages/audio-core/prebuilt/ios/` | `libwp_core.a` für iPhone und iPad (arm64, ab iOS 17) |
| `packages/audio-core/prebuilt/ios-simulator/<Architektur>/` | `libwp_core.a` für den Simulator (`arm64` und `x86_64`) |
| `packages/audio-core/prebuilt/android/<ABI>/` | `libwp_core.so` für `arm64-v8a`, `armeabi-v7a`, `x86_64` und `x86` (ab Android 8, API 26, Seiten von 16 KB) |
| `packages/audio-core/prebuilt/linux/x86_64/` | `libwp_core.so` (gebaut auf Ubuntu 24.04) |
| `packages/audio-core/prebuilt/windows/x86_64/` | `wp_core.dll` und Importbibliothek `wp_core.lib` (MSVC) |
| `packages/audio-core/include/wp_core.h` | C-API |
| `packages/audio-core/build-wasm/` | `wp_core_web.wasm`, der Kern für den Browser |
| `packages/audio-web/` | TypeScript-Schnittstelle; in `wasm/` JS-Hülle, Worklet und Worker |
| `packages/tauri-audio/` | Tauri-Plugin `tauri-plugin-audio` (Rust) und seine Seite in TypeScript |
| `packages/recording`, `platform`, `storage`, `ui-kit`, `test-kit` | Pakete, die dazugehören |

## Einbinden

Das Archiv in einen Ordner der App entpacken, z. B. `vendor/woodshed-audio/`, und ihn nicht einchecken. CMake und Emscripten braucht es nicht.

**TypeScript** (pnpm): in `pnpm-workspace.yaml` unter `packages:` die Zeile `- vendor/woodshed-audio/packages/*` ergänzen und die Pakete als `"@woodshed/audio-web": "workspace:*"` eintragen.

**Rust:** im `Cargo.toml` der Tauri-App (Pfad ab diesem Ordner) und im Cargo-Workspace:

```toml
[dependencies]
tauri-plugin-audio = { path = "../../../vendor/woodshed-audio/packages/tauri-audio" }

[workspace]
exclude = ["vendor/woodshed-audio"]
```

Das Plugin wählt den Kern nach dem Ziel von Cargo. Gibt es keinen, bricht der Bau ab und nennt das Ziel. `DEP_TAURI_PLUGIN_AUDIO_CORE_BUILD_DIR` nennt im `build.rs` der App den Ordner des gewählten Kerns. Was die App damit macht:

- **macOS:** beim Entwickeln als rpath; das Bündel bringt `libwp_core.dylib` in `Contents/Frameworks` mit.
- **iOS:** nichts. Das Plugin bindet den Kern statisch ein, samt den Frameworks von Apple. Aufnehmen und Systemton kann der Kern dort nicht.
- **Android:** `libwp_core.so` für jede ABI nach `gen/android/app/src/main/jniLibs/<ABI>/` kopieren, sonst findet die App den Kern beim Start nicht. Die C++-Laufzeit steckt darin. Für das Mikrofon braucht die App die Berechtigung `RECORD_AUDIO`.
- **Linux:** beim Entwickeln als rpath; das Paket legt `libwp_core.so` in einen Ordner, den der rpath des Programms nennt (z. B. `$ORIGIN/lib`).
- **Windows:** `wp_core.dll` neben das Programm legen, auch beim Entwickeln. Sie braucht die Visual-C++-Laufzeit von Microsoft.

Auf echten Android- und iOS-Geräten ist der Kern nicht getestet; geprüft ist, dass eine App damit baut.

**Web:** `packages/audio-core/build-wasm/wp_core_web.wasm` und aus `packages/audio-web/wasm/` die Dateien `wp_core_web.mjs`, `wp_worklet.js`, `wp_loader.js` und `wp_recorder.js` neben der Seite unter `wp_core/` ausliefern.

## Lizenzen

MIT (`LICENSE`). Der Kern enthält miniaudio, Signalsmith Stretch, Signalsmith Linear und libFLAC; der WASM-Kern dazu Teile der Laufzeit von Emscripten (u. a. musl und libc++), der für Android libc++ aus dem NDK (Lizenztext derselbe, `emscripten/libcxx/`). Die Lizenztexte liegen in `packages/audio-core/third_party/`, jene der Laufzeit in `emscripten/` darin, und gehören in jede App, die den Kern mitliefert. LAME für den MP3-Export ist nicht enthalten.
