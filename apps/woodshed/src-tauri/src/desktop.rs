//! #176 (docs/UMBAUPLAN-TAURI.md, M9): what the window of the desktop app needs of the system, as MainFlutterWindow.swift
//! and AppDelegate.swift of the Flutter app: the menu bar of macOS in the UI language (#144), links in the system browser
//! (#50/AK6) and one instance only (a second start brings the running window to the front).
use std::collections::HashMap;

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, Emitter, Manager, Runtime};

/// Event the page hears when an item of the app is chosen in the menu bar («about», «help», «shortcuts»).
pub const MENU_EVENT: &str = "menu-command";

/// The items of the menu bar that the app handles itself; the others belong to the system.
pub const APP_ITEMS: [&str; 3] = ["about", "help", "shortcuts"];

/// One entry of the menu bar, before it is built.
#[derive(Debug, PartialEq, Eq)]
pub enum Entry {
    /// An item of the app with its id (APP_ITEMS) and its key combination.
    App(&'static str, Option<&'static str>),
    /// An item of the system (hide, quit, copy …) by its key in the titles.
    System(&'static str),
    /// An item that sends an action of AppKit to the focused view, by its key in the titles (NATIVE_ACTIONS); Tauri
    /// has no predefined item for these.
    Native(&'static str),
    /// A submenu with its key and its entries.
    Menu(&'static str, Vec<Entry>),
    Separator,
}

/// The items that send an action of AppKit along the responder chain, as the provided items of the Flutter app
/// (Delete, Start Speaking, Stop Speaking): key and selector. Sent on macOS only (the menu bar exists only there).
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub const NATIVE_ACTIONS: [(&str, &str); 3] = [
    ("delete", "delete:"),
    ("startSpeaking", "startSpeaking:"),
    ("stopSpeaking", "stopSpeaking:"),
];

/// Prefix of the menu ids of the native items.
const NATIVE: &str = "native:";

/// A menu of the bar: the key of its title and its entries.
pub type MenuSpec = (&'static str, Vec<Entry>);

/// The menus of the Flutter app (app_menu_bar.dart): app menu, Edit, View, Window, Help. The keys are those of
/// `menuBarTitles` (apps/woodshed/src/lib/ui/app-menu-bar.ts); the title of the app menu is the name of the app.
pub fn menu_spec() -> Vec<MenuSpec> {
    use Entry::*;
    vec![
        (
            "appName",
            vec![
                App("about", None),
                Separator,
                System("services"),
                Separator,
                System("hide"),
                System("hideOthers"),
                System("showAll"),
                Separator,
                System("quit"),
            ],
        ),
        (
            "edit",
            vec![
                System("undo"),
                System("redo"),
                Separator,
                System("cut"),
                System("copy"),
                System("paste"),
                Native("delete"),
                System("selectAll"),
                Separator,
                Menu("speech", vec![Native("startSpeaking"), Native("stopSpeaking")]),
            ],
        ),
        ("view", vec![System("fullScreen")]),
        (
            "window",
            vec![System("minimize"), System("zoom"), Separator, System("bringAllToFront")],
        ),
        (
            "helpMenu",
            vec![App("help", Some("CmdOrCtrl+Shift+Slash")), App("shortcuts", None)],
        ),
    ]
}

/// The title of `key` in the UI language; the key itself if the page sent none (never an empty menu).
fn title<'a>(titles: &'a HashMap<String, String>, key: &'a str) -> &'a str {
    titles.get(key).map_or(key, String::as_str)
}

fn system_item<R: Runtime>(app: &AppHandle<R>, key: &str, text: Option<&str>) -> tauri::Result<PredefinedMenuItem<R>> {
    match key {
        "services" => PredefinedMenuItem::services(app, text),
        "hide" => PredefinedMenuItem::hide(app, text),
        "hideOthers" => PredefinedMenuItem::hide_others(app, text),
        "showAll" => PredefinedMenuItem::show_all(app, text),
        "quit" => PredefinedMenuItem::quit(app, text),
        "undo" => PredefinedMenuItem::undo(app, text),
        "redo" => PredefinedMenuItem::redo(app, text),
        "cut" => PredefinedMenuItem::cut(app, text),
        "copy" => PredefinedMenuItem::copy(app, text),
        "paste" => PredefinedMenuItem::paste(app, text),
        "selectAll" => PredefinedMenuItem::select_all(app, text),
        "fullScreen" => PredefinedMenuItem::fullscreen(app, text),
        "minimize" => PredefinedMenuItem::minimize(app, text),
        "zoom" => PredefinedMenuItem::maximize(app, text),
        "bringAllToFront" => PredefinedMenuItem::bring_all_to_front(app, text),
        _ => PredefinedMenuItem::separator(app),
    }
}

fn append<R: Runtime>(
    app: &AppHandle<R>,
    menu: &Submenu<R>,
    entries: Vec<Entry>,
    titles: &HashMap<String, String>,
) -> tauri::Result<()> {
    for entry in entries {
        match entry {
            Entry::App(id, keys) => menu.append(&MenuItem::with_id(app, id, title(titles, id), true, keys)?)?,
            Entry::System(k) => menu.append(&system_item(app, k, Some(title(titles, k)))?)?,
            Entry::Native(k) => menu.append(&MenuItem::with_id(
                app,
                format!("{NATIVE}{k}"),
                title(titles, k),
                true,
                None::<&str>,
            )?)?,
            Entry::Menu(k, items) => {
                let sub = Submenu::new(app, title(titles, k), true)?;
                append(app, &sub, items, titles)?;
                menu.append(&sub)?;
            }
            Entry::Separator => menu.append(&PredefinedMenuItem::separator(app)?)?,
        }
    }
    Ok(())
}

/// The selector of a native item by its menu id; None for other items.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub fn native_selector(id: &str) -> Option<&'static str> {
    let key = id.strip_prefix(NATIVE)?;
    NATIVE_ACTIONS.iter().find(|(k, _)| *k == key).map(|(_, sel)| *sel)
}

/// Builds the menu bar with `titles` and makes it the menu of the app; Window and Help become the menus macOS fills
/// (window list, help search), as MainFlutterWindow.swift does.
pub fn set_menu<R: Runtime>(app: &AppHandle<R>, titles: &HashMap<String, String>) -> tauri::Result<()> {
    let bar = Menu::new(app)?;
    for (key, entries) in menu_spec() {
        let menu = Submenu::new(app, title(titles, key), true)?;
        append(app, &menu, entries, titles)?;
        bar.append(&menu)?;
        #[cfg(target_os = "macos")]
        match key {
            "window" => menu.set_as_windows_menu_for_nsapp()?,
            "helpMenu" => menu.set_as_help_menu_for_nsapp()?,
            _ => {}
        }
    }
    app.set_menu(bar)?;
    Ok(())
}

/// #144/AK1: the menu bar of macOS in the UI language; elsewhere the app has none.
#[tauri::command]
pub fn set_app_menu<R: Runtime>(app: AppHandle<R>, titles: HashMap<String, String>) -> Result<(), String> {
    if !cfg!(target_os = "macos") {
        return Ok(());
    }
    set_menu(&app, &titles).map_err(|e| e.to_string())
}

/// Passes an item of the app chosen in the menu bar to the page.
pub fn on_menu<R: Runtime>(app: &AppHandle<R>, id: &str) {
    if APP_ITEMS.contains(&id) {
        let _ = app.emit(MENU_EVENT, id);
    }
    #[cfg(target_os = "macos")]
    if let Some(selector) = native_selector(id) {
        appkit::send_action(selector);
    }
}

/// AppKit through the Objective-C runtime of the system (no extra crate).
#[cfg(target_os = "macos")]
mod appkit {
    use std::ffi::{c_char, c_void, CString};

    #[link(name = "objc")]
    extern "C" {
        fn objc_getClass(name: *const c_char) -> *const c_void;
        fn sel_registerName(name: *const c_char) -> *const c_void;
        fn objc_msgSend();
    }

    /// Sends the action `selector` to the first responder that takes it (the focused text field of the page), as an
    /// item of the menu bar of AppKit does; on the main thread (menu events).
    pub fn send_action(selector: &str) {
        let (Ok(app_class), Ok(shared), Ok(send), Ok(action)) = (
            CString::new("NSApplication"),
            CString::new("sharedApplication"),
            CString::new("sendAction:to:from:"),
            CString::new(selector),
        ) else {
            return;
        };
        // SAFETY: objc_msgSend with the exact signatures of +[NSApplication sharedApplication] and
        // -[NSApplication sendAction:to:from:]; nil target and sender are allowed.
        unsafe {
            let class = objc_getClass(app_class.as_ptr());
            if class.is_null() {
                return;
            }
            let get: unsafe extern "C" fn(*const c_void, *const c_void) -> *const c_void =
                std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
            let nsapp = get(class, sel_registerName(shared.as_ptr()));
            let send_action: unsafe extern "C" fn(
                *const c_void,
                *const c_void,
                *const c_void,
                *const c_void,
                *const c_void,
            ) -> u8 = std::mem::transmute(objc_msgSend as unsafe extern "C" fn());
            send_action(
                nsapp,
                sel_registerName(send.as_ptr()),
                sel_registerName(action.as_ptr()),
                std::ptr::null(),
                std::ptr::null(),
            );
        }
    }
}

/// #50/AK6: only https leaves the app, as MainFlutterWindow.swift.
pub fn allowed_url(url: &str) -> bool {
    url.starts_with("https://") && !url.chars().any(|c| c.is_whitespace() || c.is_control() || c == '"')
}

/// #50/AK6: opens `url` in the default browser of the system.
#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    if !allowed_url(&url) {
        return Err(format!("not an https link: {url}"));
    }
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("/usr/bin/open");
    #[cfg(windows)]
    let mut command = {
        let mut c = std::process::Command::new("rundll32.exe");
        c.arg("url.dll,FileProtocolHandler");
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = std::process::Command::new("xdg-open");
    command.arg(&url).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// A second start of the app: the running window comes to the front (one instance, as the Flutter app on macOS).
pub fn focus_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// #144/AK1: the menus of the Flutter app in its order; every key has a title in the UI (app-menu-bar.ts).
    #[test]
    fn the_menu_bar_has_the_menus_of_the_flutter_app() {
        let keys: Vec<&str> = menu_spec().iter().map(|(k, _)| *k).collect();
        assert_eq!(keys, ["appName", "edit", "view", "window", "helpMenu"]);
        let spec = menu_spec();
        assert_eq!(spec[0].1[0], Entry::App("about", None));
        assert_eq!(spec[4].1[0], Entry::App("help", Some("CmdOrCtrl+Shift+Slash")));
        assert_eq!(spec[4].1[1], Entry::App("shortcuts", None));
        let app_ids: Vec<&str> = spec
            .iter()
            .flat_map(|(_, e)| e)
            .filter_map(|e| match e {
                Entry::App(id, _) => Some(*id),
                _ => None,
            })
            .collect();
        assert_eq!(app_ids, APP_ITEMS);
    }

    fn keys_of(e: &Entry) -> Vec<&'static str> {
        match e {
            Entry::App(id, _) => vec![*id],
            Entry::System(k) | Entry::Native(k) => vec![*k],
            Entry::Menu(k, items) => std::iter::once(*k).chain(items.iter().flat_map(keys_of)).collect(),
            Entry::Separator => vec![],
        }
    }

    /// #144/AK1: Delete and the speech menu of the Flutter app send their actions of AppKit; other ids are none.
    #[test]
    fn native_items_send_their_action() {
        let spec = menu_spec();
        let edit = &spec[1].1;
        assert_eq!(edit[6], Entry::Native("delete"));
        assert_eq!(
            edit[9],
            Entry::Menu(
                "speech",
                vec![Entry::Native("startSpeaking"), Entry::Native("stopSpeaking")]
            )
        );
        assert_eq!(native_selector("native:delete"), Some("delete:"));
        assert_eq!(native_selector("native:startSpeaking"), Some("startSpeaking:"));
        assert_eq!(native_selector("native:stopSpeaking"), Some("stopSpeaking:"));
        assert_eq!(native_selector("native:quit"), None);
        assert_eq!(native_selector("delete"), None);
        assert_eq!(native_selector("about"), None);
    }

    /// The keys the page must send (the test of app-menu-bar.ts checks the same list).
    #[test]
    fn the_keys_of_the_titles() {
        let mut keys: Vec<&str> = menu_spec()
            .iter()
            .flat_map(|(k, e)| std::iter::once(*k).chain(e.iter().flat_map(keys_of)))
            .collect();
        keys.sort_unstable();
        let expected = include_str!("../../src/lib/ui/menu-keys.txt");
        let mut wanted: Vec<&str> = expected
            .lines()
            .filter(|l| !l.is_empty() && !l.starts_with('#'))
            .collect();
        wanted.sort_unstable();
        assert_eq!(keys, wanted);
    }

    #[test]
    fn a_missing_title_is_the_key() {
        let titles = HashMap::from([("quit".to_string(), "Beenden".to_string())]);
        assert_eq!(title(&titles, "quit"), "Beenden");
        assert_eq!(title(&titles, "hide"), "hide");
    }

    /// #50/AK6: only https links, nothing a shell could split.
    #[test]
    fn only_https_links_leave_the_app() {
        assert!(allowed_url("https://github.com/ingen63/Woodshed-Player"));
        assert!(!allowed_url("http://example.com"));
        assert!(!allowed_url("file:///etc/passwd"));
        assert!(!allowed_url("https://a.test/x y"));
        assert!(!allowed_url("https://a.test/\"x"));
        assert!(!allowed_url("https://a.test/\nx"));
        assert!(open_url("javascript:alert(1)".into()).is_err());
    }
}
