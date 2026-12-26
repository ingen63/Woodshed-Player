// #171 (docs/UMBAUPLAN-TAURI.md, M4): builds packages/audio-core with its own CMake (BP1), the shared library wp_core
// as in the spike of M1 (with the .mm sources on macOS and the stubs per platform the CMake chooses), links it,
// and generates the permissions of the commands (BP2).
use std::path::{Path, PathBuf};

include!("src/command_names.rs");
include!("src/prebuilt.rs");

fn main() {
    // read at run time: a cached build script also finds the core after the folder has moved (#211)
    let root = std::env::var("CARGO_MANIFEST_DIR").expect("CARGO_MANIFEST_DIR");
    let core = PathBuf::from(root).join("../audio-core");
    // The core as CMake builds it here, or ready-made in the audio library (#209, tools/audio-lib/), which has no
    // sources of the core.
    let from_sources = core.join("CMakeLists.txt").exists();
    let build = if from_sources {
        build_core(&core)
    } else {
        prebuilt_core(&core)
    };
    let os = target("OS");
    // Multi-config generators (Visual Studio) put the library into a Release subfolder.
    for dir in [build.clone(), build.join("Release")] {
        println!("cargo:rustc-link-search=native={}", dir.display());
    }
    if os == "ios" && !from_sources {
        // #211/AK1: an iOS app is a static library in its Xcode project, so the core goes into it, with what it uses.
        println!("cargo:rustc-link-lib=static=wp_core");
        println!("cargo:rustc-link-lib=dylib=c++");
        for framework in ["Foundation", "AVFoundation", "CoreAudio", "AudioToolbox"] {
            println!("cargo:rustc-link-lib=framework={framework}");
        }
    } else {
        println!("cargo:rustc-link-lib=dylib=wp_core");
    }
    if os == "macos" || os == "linux" {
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

/// `CARGO_CFG_TARGET_<key>`: OS, ARCH, ABI, … of the target; empty if it has none.
fn target(key: &str) -> String {
    std::env::var(format!("CARGO_CFG_TARGET_{key}")).unwrap_or_default()
}

/// #209/AK3, #211/AK5: the folder of the ready-made library for the target.
fn prebuilt_core(core: &Path) -> PathBuf {
    let triple = std::env::var("TARGET").unwrap_or_default();
    let prebuilt = core.join("prebuilt");
    println!("cargo:rerun-if-changed={}", prebuilt.display());
    let dir = prebuilt_dir(&target("OS"), &target("ARCH"), &target("ABI"))
        .map(|dir| prebuilt.join(dir))
        .filter(|dir| dir.is_dir())
        .unwrap_or_else(|| panic!("the audio library has no core for «{triple}»"));
    // not canonicalize: the verbatim paths it returns on Windows do not work with every linker
    std::path::absolute(dir).expect("folder of the ready-made core")
}
