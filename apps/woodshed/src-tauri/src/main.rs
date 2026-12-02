//! #169 (docs/UMBAUPLAN-TAURI.md, M2): the empty Tauri app; views and commands follow from M5 on.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

/// Configuration and assets of the app; generated once (the macro embeds symbols that may exist only once).
fn context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

fn main() {
    tauri::Builder::default()
        .run(context())
        .expect("Tauri could not start the app");
}

#[cfg(test)]
mod tests {
    /// #169/AK3: placeholder test; the configuration of the app parses (identifier, window, CSP).
    #[test]
    fn context_is_valid() {
        let context = super::context();
        assert_eq!(context.config().identifier, "ch.woodshed-player-app.tauri");
        assert!(context.config().app.security.csp.is_some());
    }
}
