// The program finds the library of the core in the folder the plugin names; a bundle brings its own.
fn main() {
    let dir = std::env::var("DEP_TAURI_PLUGIN_AUDIO_CORE_BUILD_DIR").expect("folder of the core");
    println!("cargo:rustc-link-arg-bins=-Wl,-rpath,{dir}");
}
