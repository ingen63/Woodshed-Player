// #168: builds the C++ core with its own CMake (BP1), the shared library wp_core, and links it.
use std::path::PathBuf;

fn main() {
    let core = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../packages/audio-core");
    println!("cargo:rerun-if-changed={}", core.join("src").display());
    println!("cargo:rerun-if-changed={}", core.join("include").display());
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
    if cfg!(target_os = "macos") {
        println!("cargo:rustc-link-arg=-Wl,-rpath,{}", build.display());
    } else if cfg!(target_os = "linux") {
        println!("cargo:rustc-link-arg=-Wl,-rpath,{}", build.display());
    }
    println!("cargo:rustc-env=WP_CORE_BUILD_DIR={}", build.display());
    tauri_build::build();
}
