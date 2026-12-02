//! #169 (docs/UMBAUPLAN-TAURI.md, M2): placeholder of the Tauri plugin of the native audio core. M4 (#171) builds
//! packages/audio-core through its CMake (BP1) and offers the C-API as commands.

/// Name of the plugin as Tauri knows it.
pub const PLUGIN_NAME: &str = "audio";

#[cfg(test)]
mod tests {
    use super::*;

    /// #169/AK3: placeholder test.
    #[test]
    fn plugin_has_its_name() {
        assert_eq!(PLUGIN_NAME, "audio");
    }
}
