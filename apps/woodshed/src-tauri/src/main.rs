//! #169 (docs/UMBAUPLAN-TAURI.md, M2): the Tauri app; #172 (M5): the commands of the platform (files, secrets,
//! dialog) in `platform`. #176 (M9): the audio core as the plugin `audio`; menu bar, links and one instance in
//! `desktop`.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg_attr(not(unix), path = "cli_none.rs")]
mod cli;
mod desktop;
mod export;
mod files;
mod platform;
mod secrets;
mod smoke;

/// Configuration and assets of the app; generated once (the macro embeds symbols that may exist only once).
fn context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

fn main() {
    use platform::*;
    // #13/AK5: the smoke test runs beside a running app, on a library of its own
    let smoke = smoke::Smoke::from_env();
    let support = smoke.as_ref().map(smoke::Smoke::support);
    let wav = smoke.as_ref().and_then(|s| s.wav.clone());
    let mut builder = tauri::Builder::default();
    if smoke.is_none() {
        // first, so a second start ends before it sets anything up
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            desktop::focus_main(app)
        }));
    }
    builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_audio::init())
        .manage(smoke)
        .manage(std::sync::Arc::new(cli::Connections::default()))
        .setup(move |app| Ok(platform::manage(app.handle(), support.clone(), wav.clone())?))
        .on_menu_event(|app, event| desktop::on_menu(app, event.id().as_ref()))
        .on_window_event(|window, event| {
            // #22, #121: dropped files may be read like picked ones (BP4); the page hears the drop itself
            if let tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) = event {
                use tauri::Manager;
                window.state::<platform::Platform>().allow_dropped(paths);
            }
        })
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
            recording_exists,
            recording_delete,
            desktop::set_app_menu,
            desktop::open_url,
            export::export_list,
            export::export_read,
            export::export_write,
            export::export_remove,
            cli::cli_listen,
            cli::cli_write,
            cli::cli_close,
            smoke::smoke_file,
            smoke::smoke_done,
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

    /// #6 (#176): the icon of the Flutter app (Waveform Loop, source in app/assets/icons/README.md): the 1024 px image of
    /// its asset catalog, from which the bundle makes its sizes, and the icon of its Windows program.
    #[test]
    fn icons_of_the_flutter_app() {
        assert_eq!(
            include_bytes!("../icons/icon.png").as_slice(),
            include_bytes!("../../../../app/macos/Runner/Assets.xcassets/AppIcon.appiconset/app_icon_1024.png")
                .as_slice()
        );
        assert_eq!(
            include_bytes!("../icons/icon.ico").as_slice(),
            include_bytes!("../../../../app/windows/runner/resources/app_icon.ico").as_slice()
        );
        let conf = include_str!("../tauri.conf.json");
        assert!(conf.contains(r#""icon": ["icons/icon.png", "icons/icon.ico"]"#));
    }

    /// #176/AK4 (BP5): the entitlements of the Flutter app, so both run in the same container.
    #[test]
    fn entitlements_as_the_flutter_app() {
        assert_eq!(
            include_str!("../Entitlements.plist"),
            include_str!("../../../../app/macos/Runner/Release.entitlements")
        );
        // the context leaves the bundle settings out, so the file itself
        let config = include_str!("../tauri.conf.json");
        assert!(config.contains(r#""entitlements": "Entitlements.plist""#));
        assert!(config.contains(r#""identifier": "ch.woodshed-player-app.desktop""#));
    }

    /// #49, #113 (#176/AK4): the texts of the permission dialogs as in the Flutter app, German in de.lproj.
    #[test]
    fn permission_texts_as_the_flutter_app() {
        let flutter = include_str!("../../../../app/macos/Runner/Info.plist");
        let ours = include_str!("../Info.plist");
        for key in ["NSMicrophoneUsageDescription", "NSAudioCaptureUsageDescription"] {
            let text = |plist: &str| {
                let rest = &plist[plist.find(&format!("<key>{key}</key>")).expect(key)..];
                let start = rest.find("<string>").unwrap() + 8;
                rest[start..start + rest[start..].find("</string>").unwrap()].to_string()
            };
            assert_eq!(text(ours), text(flutter), "{key}");
        }
        assert_eq!(
            include_str!("../macos/de.lproj/InfoPlist.strings"),
            include_str!("../../../../app/macos/Runner/de.lproj/InfoPlist.strings")
        );
    }
}
