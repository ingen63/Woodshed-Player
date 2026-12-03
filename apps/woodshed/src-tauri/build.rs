fn main() {
    // #176 (M9): the program of the app finds the library of the audio plugin in its build folder of the plugin tauri-audio, so
    // a build of `tauri build --no-bundle` runs as it is (tools/smoke_app.sh); the bundle brings its own (M11).
    if let Ok(dir) = std::env::var("DEP_TAURI_PLUGIN_AUDIO_CORE_BUILD_DIR") {
        let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
        if os == "macos" || os == "linux" {
            println!("cargo:rustc-link-arg-bins=-Wl,-rpath,{dir}");
        }
    }
    tauri_build::build();
}
