# Laufzeit von Emscripten im WASM-Kern

`wp_core_web.wasm` enthält Teile der Laufzeit von Emscripten 7.0.0. Die Texte sind unverändert aus dessen Quellstand übernommen (<https://github.com/emscripten-core/emscripten/tree/7.0.0>). Der Kern für macOS enthält nichts davon.

| Teil | Lizenz | Text |
|---|---|---|
| Emscripten | MIT oder NCSA | `emscripten/LICENSE` |
| musl (C-Bibliothek) | MIT | `musl/COPYRIGHT` |
| libc++ | Apache-2.0 mit LLVM-Ausnahme | `libcxx/LICENSE.TXT` |
| libc++abi | Apache-2.0 mit LLVM-Ausnahme | `libcxxabi/LICENSE.TXT` |
| libunwind | Apache-2.0 mit LLVM-Ausnahme | `libunwind/LICENSE.TXT` |
| compiler-rt | Apache-2.0 mit LLVM-Ausnahme | `compiler-rt/LICENSE.TXT` |
| dlmalloc (Doug Lea) | Public Domain (CC0) | keiner nötig |

Bei einer neuen `EMSDK_VERSION` Texte und Version hier nachführen; welche Teile eingebunden sind, zeigt der Linker mit `-Wl,--Map=<Datei>`.
