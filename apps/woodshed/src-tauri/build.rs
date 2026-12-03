fn main() {
    // #176 (M9): the program of the app finds the library of the audio plugin in its build folder of the plugin tauri-audio, so
    // a build of `tauri build --no-bundle` runs as it is (tools/smoke_app.sh); the package brings its own (#178).
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    // not in a package (WP_PACKAGE of tools/build_tauri.sh): it would name the build folder of this computer
    println!("cargo:rerun-if-env-changed=WP_PACKAGE");
    if let (Ok(dir), None) = (
        std::env::var("DEP_TAURI_PLUGIN_AUDIO_CORE_BUILD_DIR"),
        std::env::var_os("WP_PACKAGE"),
    ) {
        if os == "macos" || os == "linux" {
            println!("cargo:rustc-link-arg-bins=-Wl,-rpath,{dir}");
        }
    }
    // #178 (M11): in the packages of tools/build_tauri.sh the library lies in Contents/Frameworks (macOS) or in lib/
    // beside the program (Linux); on Windows beside the program, where the system looks anyway
    match os.as_str() {
        "macos" => println!("cargo:rustc-link-arg-bins=-Wl,-rpath,@executable_path/../Frameworks"),
        "linux" => println!("cargo:rustc-link-arg-bins=-Wl,-rpath,$ORIGIN/lib"),
        _ => {}
    }
    // #139/AK4 (#178): the tag of the build goes into the program (main.rs, BUILD_TAG)
    println!("cargo:rerun-if-env-changed=WP_GIT_TAG");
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
