//! #169 (docs/UMBAUPLAN-TAURI.md, M2): the Tauri app; #172 (M5): the commands of the platform (files, secrets,
//! dialog) in `platform`. #176 (M9): the audio core as the plugin `audio`.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod files;
mod platform;
mod secrets;

/// Configuration and assets of the app; generated once (the macro embeds symbols that may exist only once).
fn context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

fn main() {
    use platform::*;
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_audio::init())
        .setup(|app| Ok(platform::manage(app.handle())?))
        .invoke_handler(tauri::generate_handler![
            files_read,
            files_write,
            files_exists,
            files_delete,
            files_rename,
            files_size,
            files_storage_info,
            files_dirs,
            secret_available,
            secret_read,
            secret_write,
            secret_delete,
            pick_audio_files,
            pick_folder,
            read_picked,
        ])
        .run(context())
        .expect("Tauri could not start the app");
}

#[cfg(test)]
mod tests {
    /// #169/AK3: the configuration of the app parses (identifier, window, CSP). #172 (BP5): the bundle identifier
    /// of the Flutter app, so both share the container and the keychain service.
    #[test]
    fn context_is_valid() {
        let context = super::context();
        assert_eq!(context.config().identifier, crate::secrets::SERVICE);
        assert!(context.config().app.security.csp.is_some());
    }
}
