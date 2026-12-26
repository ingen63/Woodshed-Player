// The program finds the library of the core in the folder the plugin names; a bundle brings its own.
fn main() {
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    let dir = std::env::var("DEP_TAURI_PLUGIN_AUDIO_CORE_BUILD_DIR").expect("folder of the core");
    if os == "macos" || os == "linux" {
        println!("cargo:rustc-link-arg-bins=-Wl,-rpath,{dir}");
    }
    if os == "windows" {
        // Tauri uses the dialogs of the common controls 6, which a program asks for in its manifest; tauri_build does
        // that in a real app.
        println!("cargo:rustc-link-arg-bins=/MANIFEST:EMBED");
        println!(
            "cargo:rustc-link-arg-bins=/MANIFESTDEPENDENCY:type='win32' name='Microsoft.Windows.Common-Controls' \
             version='6.0.0.0' processorArchitecture='*' publicKeyToken='6595b64144ccf1df' language='*'"
        );
    }
}
