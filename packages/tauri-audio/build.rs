// #171 (docs/UMBAUPLAN-TAURI.md, M4): builds packages/audio-core with its own CMake (BP1), the shared library wp_core
// as in the spike of M1 (with the .mm sources on macOS and the stubs per platform the CMake chooses), links it,
// and generates the permissions of the commands (BP2).
use std::path::{Path, PathBuf};

include!("src/command_names.rs");

fn main() {
    let core = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../audio-core");
    // The core as CMake builds it here, or ready-made in the audio library (#209, tools/audio-lib/), which has no
    // sources of the core.
    let build = if core.join("CMakeLists.txt").exists() {
        build_core(&core)
    } else {
        prebuilt_core(&core)
    };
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

/// Builds the core from its sources; returns the folder of the library.
fn build_core(core: &Path) -> PathBuf {
    for part in ["src", "include", "CMakeLists.txt", "third_party"] {
        println!("cargo:rerun-if-changed={}", core.join(part).display());
    }
    cmake::Config::new(core)
        .define("WP_STRICT_WARNINGS", "OFF")
        .profile("Release")
        .build_target("wp_core")
        .build()
        .join("build")
}

/// #209/AK3: the folder of the ready-made library for the target system.
fn prebuilt_core(core: &Path) -> PathBuf {
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let dir = core.join("prebuilt").join(&os);
    println!("cargo:rerun-if-changed={}", dir.display());
    assert!(
        dir.is_dir(),
        "the audio library has no core for «{os}» ({} is missing)",
        dir.display()
    );
    dir.canonicalize().expect("folder of the ready-made core")
}
