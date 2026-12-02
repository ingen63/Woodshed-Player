// #171 (docs/UMBAUPLAN-TAURI.md, M4): builds packages/audio-core with its own CMake (BP1), the shared library wp_core
// as in the spike of M1 (with the .mm sources on macOS and the stubs per platform the CMake chooses), links it,
// and generates the permissions of the commands (BP2).
use std::path::PathBuf;

include!("src/command_names.rs");

fn main() {
    let core = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../audio-core");
    for part in ["src", "include", "CMakeLists.txt", "third_party"] {
        println!("cargo:rerun-if-changed={}", core.join(part).display());
    }
    let dst = cmake::Config::new(&core)
        .define("WP_STRICT_WARNINGS", "OFF")
        .profile("Release")
        .build_target("wp_core")
        .build();
    let build = dst.join("build");
    // Multi-config generators (Visual Studio) put the library into a Release subfolder.
    for dir in [build.clone(), build.join("Release")] {
        println!("cargo:rustc-link-search=native={}", dir.display());
    }
    println!("cargo:rustc-link-lib=dylib=wp_core");
    if cfg!(any(target_os = "macos", target_os = "linux")) {
        // Tests and the app in development find the library in the build folder; the bundle brings its own (M11).
        println!("cargo:rustc-link-arg=-Wl,-rpath,{}", build.display());
    }
    println!("cargo:rustc-env=WP_CORE_BUILD_DIR={}", build.display());
    // For the app (links metadata): DEP_TAURI_PLUGIN_AUDIO_CORE_BUILD_DIR, to find the library in development.
    println!("cargo:core_build_dir={}", build.display());
    let _ = INTERNAL;
    tauri_plugin::Builder::new(COMMANDS).build();
}
