//! #169 (docs/UMBAUPLAN-TAURI.md, M2): the Tauri app; #172 (M5): the commands of the platform (files, secrets,
//! dialog) in `platform`. #176 (M9): the audio core as the plugin `audio`; menu bar, links and one instance in
//! `desktop`.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg_attr(not(unix), path = "cli_none.rs")]
mod cli;
mod desktop;
mod export;
mod files;
mod loopback;
mod mic;
mod platform;
mod secrets;
mod smoke;
mod web_auth;
mod window_frame;

/// #139/AK4 (#178): the tag of the build (WP_GIT_TAG, as the page has it from Vite), kept in the program so that
/// tools/package.sh can check it; the page shows its own copy.
#[used]
static BUILD_TAG: &str = match option_env!("WP_GIT_TAG") {
    Some(tag) => tag,
    None => "",
};

/// Configuration and assets of the app; generated once (the macro embeds symbols that may exist only once).
fn context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

/// What happens to a window that matters to the app.
fn on_window_event<R: tauri::Runtime>(window: &tauri::Window<R>, event: &tauri::WindowEvent) {
    use tauri::{Manager, WindowEvent};
    match event {
        // #22, #121: dropped files may be read like picked ones (BP4); the page hears the drop itself
        WindowEvent::DragDrop(tauri::DragDropEvent::Drop { paths, .. }) => {
            window.state::<platform::Platform>().allow_dropped(paths);
        }
        // #130: the frame of the main window, written when it closes or the app ends
        WindowEvent::Moved(_) | WindowEvent::Resized(_) if window.label() == "main" => {
            window.state::<window_frame::Tracker>().note(window);
        }
        WindowEvent::CloseRequested { .. } if window.label() == "main" => {
            window
                .state::<window_frame::Tracker>()
                .save(&window.state::<platform::Platform>().support);
        }
        _ => {}
    }
}

/// The builder with the state of the app; one instance only, unless the smoke test runs beside the app.
fn builder(single: bool) -> tauri::Builder<tauri::Wry> {
    let builder = tauri::Builder::default()
        .manage(std::sync::Arc::new(cli::Connections::default()))
        .manage(window_frame::Tracker::default())
        .manage(std::sync::Arc::new(loopback::Receiver::default()));
    if !single {
        return builder;
    }
    // first, so a second start ends before it sets anything up
    builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        desktop::focus_main(app)
    }))
}

fn main() {
    use platform::*;
    // #178: read once at run time, so no linker (MSVC with /OPT:REF) drops the tag that tools/package.sh looks for
    std::hint::black_box(BUILD_TAG);
    // #13/AK5: the smoke test runs beside a running app, on a library of its own
    let smoke = smoke::Smoke::from_env();
    let support = smoke.as_ref().map(smoke::Smoke::support);
    let wav = smoke.as_ref().and_then(|s| s.wav.clone());
    builder(smoke.is_none())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_audio::init())
        .manage(smoke)
        .setup(move |app| {
            platform::manage(app.handle(), support.clone(), wav.clone())?;
            window_frame::restore_main(app.handle());
            Ok(())
        })
        .on_menu_event(|app, event| desktop::on_menu(app, event.id().as_ref()))
        .on_window_event(on_window_event)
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
            mic::microphone_access,
            web_auth::web_auth_start,
            web_auth::web_auth_cancel,
            loopback::loopback_open,
            loopback::loopback_next,
            loopback::loopback_respond,
            loopback::loopback_close,
            smoke::smoke_file,
            smoke::smoke_drop,
            smoke::smoke_get,
            smoke::smoke_done,
        ])
        .build(context())
        .expect("Tauri could not start the app")
        .run(on_run_event);
}

/// #130: the frame of the main window is written when the app ends.
fn on_run_event(app: &tauri::AppHandle, event: tauri::RunEvent) {
    if let tauri::RunEvent::Exit = event {
        window_frame::save_main(app);
    }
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

    /// #195/AK2: the page inserts its styles (the variables of @woodshed/ui-kit in main.ts, Svelte's style
    /// attributes), which `'unsafe-inline'` allows only while `style-src` has no nonce and no hash. Tauri adds both to
    /// `style-src` of the delivered CSP when it may modify the directive and the HTML has a `<style>` (index.html has
    /// one); the browser then drops every inserted style. So the configuration Tauri builds the package from must
    /// leave `style-src` alone.
    #[test]
    fn style_src_keeps_unsafe_inline() {
        let context = super::context();
        let security = &context.config().app.security;
        let csp = security.csp.as_ref().expect("CSP").to_string();
        let style_src = csp
            .split(';')
            .map(str::trim)
            .find(|d| d.starts_with("style-src "))
            .expect("style-src");
        assert!(style_src.split(' ').any(|s| s == "'unsafe-inline'"), "{style_src}");
        assert!(
            !style_src.contains("'nonce-") && !style_src.contains("'sha"),
            "{style_src}"
        );
        let html_has_style = include_str!("../../index.html").contains("<style");
        let tauri_adds_nonce = security
            .dangerous_disable_asset_csp_modification
            .can_modify("style-src");
        assert!(
            !(html_has_style && tauri_adds_nonce),
            "Tauri would add a nonce or hash to style-src and drop the inserted styles"
        );
    }

    /// #139/AK4 (#178): the version of the app is the one of package.json, the same as the Flutter app's until the
    /// switch (M12); tools/changelog.py checks it against the tag.
    #[test]
    fn version_as_the_flutter_app() {
        let conf = include_str!("../tauri.conf.json");
        assert!(conf.contains(r#""version": "../package.json""#));
        let field = |text: &str, key: &str| {
            let rest = &text[text.find(key).expect(key) + key.len()..];
            rest.trim_start_matches([' ', ':', '"'])
                .split(['"', '+', '\n'])
                .next()
                .unwrap()
                .to_string()
        };
        let ours = field(include_str!("../../package.json"), "\"version\"");
        assert_eq!(ours, field(include_str!("../../../../app/pubspec.yaml"), "\nversion"));
        assert!(!ours.is_empty());
        let _ = super::BUILD_TAG;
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
        assert!(conf.contains(r#""icon": ["icons/icon.png", "icons/icon.icns", "icons/icon.ico"]"#));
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
        // #177: the macOS of the Flutter app (14.0); the sign-in window (web_auth.m) needs 10.15 at least
        let flutter = include_str!("../../../../app/macos/Runner.xcodeproj/project.pbxproj");
        assert!(flutter.contains("MACOSX_DEPLOYMENT_TARGET = 14.0;"));
        assert!(config.contains(r#""minimumSystemVersion": "14.0""#));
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
