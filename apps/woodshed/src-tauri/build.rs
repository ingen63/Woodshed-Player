fn main() {
    // #176 (M9): the program of the app finds the library of the audio plugin in its build folder of the plugin tauri-audio, so
    // a build of `tauri build --no-bundle` runs as it is (tools/smoke_app.sh); the bundle brings its own (M11).
    if let Ok(dir) = std::env::var("DEP_TAURI_PLUGIN_AUDIO_CORE_BUILD_DIR") {
        let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
        if os == "macos" || os == "linux" {
            println!("cargo:rustc-link-arg-bins=-Wl,-rpath,{dir}");
        }
    }
    // #54/AK1 (#177): the sign-in window of the system (native/web_auth.m) on macOS
    if std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default() == "macos" {
        for part in ["native/CMakeLists.txt", "native/web_auth.m"] {
            println!("cargo:rerun-if-changed={part}");
        }
        // the macOS of the Flutter app (tauri.conf.json, minimumSystemVersion); CMake would keep the first one it saw
        let dst = cmake::Config::new("native")
            .profile("Release")
            .define("CMAKE_OSX_DEPLOYMENT_TARGET", "14.0")
            .build_target("wp_web_auth")
            .build();
        println!("cargo:rustc-link-search=native={}", dst.join("build").display());
        println!("cargo:rustc-link-lib=static=wp_web_auth");
        println!("cargo:rustc-link-lib=framework=AuthenticationServices");
        println!("cargo:rustc-link-lib=framework=AppKit");
    }
    tauri_build::build();
}
