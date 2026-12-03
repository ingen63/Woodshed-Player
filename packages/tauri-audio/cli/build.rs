// #140, #176 (BP7): builds the static library wp_cli of packages/audio-core (arguments, help and the conversation with
// the running app, packages/audio-core/src/cli*.cpp) and links it into the program of the command line.
use std::path::PathBuf;

fn main() {
    let core = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../audio-core");
    for part in [
        "src/cli.cpp",
        "src/cli.hpp",
        "src/cli_posix.cpp",
        "src/cli_win.cpp",
        "include/wp_cli.h",
        "CMakeLists.txt",
    ] {
        println!("cargo:rerun-if-changed={}", core.join(part).display());
    }
    let dst = cmake::Config::new(&core)
        .define("WP_STRICT_WARNINGS", "OFF")
        .profile("Release")
        .build_target("wp_cli")
        .build();
    let build = dst.join("build");
    // Multi-config generators (Visual Studio) put the library into a Release subfolder.
    for dir in [build.clone(), build.join("Release")] {
        println!("cargo:rustc-link-search=native={}", dir.display());
    }
    println!("cargo:rustc-link-lib=static=wp_cli");
    let target = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    match target.as_str() {
        "macos" => println!("cargo:rustc-link-lib=dylib=c++"),
        "windows" => println!("cargo:rustc-link-lib=dylib=ws2_32"),
        _ => println!("cargo:rustc-link-lib=dylib=stdc++"),
    }
}
