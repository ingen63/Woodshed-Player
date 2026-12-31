//! #171 (docs/UMBAUPLAN-TAURI.md, M4): Tauri plugin of the native audio core. build.rs builds packages/audio-core
//! with its CMake (BP1); the C-API (bindings checked in, src/ffi.rs) is offered as one command per function with its
//! own permission (BP2); state over a Channel, waveform and trimmed files binary (BP3). The page side is
//! packages/tauri-audio/js (TauriAudioCore, the AudioCore of @woodshed/audio-web).
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use tauri::plugin::{Builder, TauriPlugin};
use tauri::{Manager, Runtime};

mod command_names;
pub mod commands;
pub mod core;
pub mod ffi;
pub mod licenses;
pub mod ticker;

pub use command_names::{COMMANDS, INTERNAL};

/// Name of the plugin as Tauri knows it (permissions `audio:allow-…`).
pub const PLUGIN_NAME: &str = "audio";

/// LAME as the app bundles it (#141): a resource beside the app, loaded with dlopen by the core, never linked.
pub const LAME_RESOURCE: &str = if cfg!(target_os = "macos") {
    "lame/libmp3lame.dylib"
} else if cfg!(windows) {
    "lame/libmp3lame.dll"
} else {
    "lame/libmp3lame.so"
};

/// The state of the plugin in the app.
pub struct Audio {
    player: Arc<core::Player>,
    commands: Arc<AtomicU64>,
    ticker: ticker::Ticker,
    mp3: Mutex<Option<Arc<core::Mp3Job>>>,
    lame: PathBuf,
}

impl Audio {
    /// `new` on a thread of its own (#179): on Windows the core's audio library joins COM as multithreaded on the
    /// thread that creates it; on the main thread, before the window exists, the window's drag and drop (OleInitialize,
    /// single-threaded) would then fail and the app would stop at its start.
    pub fn new_off_main_thread(lame: PathBuf) -> Result<Self, String> {
        std::thread::spawn(move || Audio::new(lame))
            .join()
            .map_err(|_| "audio core: creation panicked".to_owned())?
            .map_err(core::error_message)
    }

    /// The player of the core with its ticker; `lame` is the path of LAME (#141).
    pub fn new(lame: PathBuf) -> Result<Self, core::Code> {
        let player = Arc::new(core::Player::new()?);
        let commands = Arc::new(AtomicU64::new(0));
        let source: Arc<dyn ticker::Source> = Arc::new(PlayerSource {
            player: Arc::clone(&player),
            commands: Arc::clone(&commands),
        });
        let ticker = ticker::Ticker::start(source, ticker::TICK, ticker::SETTLE);
        Ok(Audio {
            player,
            commands,
            ticker,
            mp3: Mutex::default(),
            lame,
        })
    }

    /// A command of the page changed the state (after calling the core): counted and ticked.
    pub fn changed(&self) {
        self.commands.fetch_add(1, Ordering::SeqCst);
        self.ticker.wake();
    }

    /// Commands counted so far (`changed`), as `CoreState::commands`.
    pub fn command_count(&self) -> u64 {
        self.commands.load(Ordering::SeqCst)
    }
}

/// The state of the core as the page sees it.
pub struct PlayerSource {
    pub player: Arc<core::Player>,
    pub commands: Arc<AtomicU64>,
}

impl ticker::Source for PlayerSource {
    fn snapshot(&self) -> ticker::CoreState {
        // First the count: the rest is at least as new as the commands it counts.
        let commands = self.commands.load(Ordering::SeqCst);
        let p = &self.player;
        ticker::CoreState {
            commands,
            position: p.position(),
            duration: p.duration(),
            playing: p.is_playing(),
            load_state: p.load_state(),
            load_progress: p.load_progress(),
            loop_passes: p.loop_passes(),
            metro_running: p.metro_is_running(),
            metro_bpm: p.metro_bpm(),
            recording: core::rec::is_recording().then(|| ticker::RecState {
                seconds: core::rec::seconds(),
                kept_seconds: core::rec::kept_seconds(),
                level: core::rec::level(),
                gate: core::rec::gate_state(),
                only_silence: core::rec::only_silence(),
            }),
        }
    }
}

/// The plugin; the app adds it with `.plugin(tauri_plugin_audio::init())` and grants its permissions.
#[expect(
    clippy::too_many_lines,
    reason = "one line per command of the C-API (#171/AK2), checked against COMMANDS"
)]
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    use commands::*;
    Builder::new(PLUGIN_NAME)
        .invoke_handler(tauri::generate_handler![
            error_message,
            load_async,
            load_state,
            load_progress,
            load_wait,
            load,
            file_duration,
            play,
            pause,
            is_playing,
            seek,
            set_rate,
            set_loop,
            set_volume,
            position,
            duration,
            loop_passes,
            waveform,
            metro_start,
            metro_stop,
            metro_is_running,
            metro_set_bpm,
            metro_bpm,
            metro_set_meter,
            metro_set_subdivision,
            metro_set_volume,
            metro_set_ramp,
            metro_set_ramp_timed,
            seq_sample_load,
            seq_sample_load_memory,
            seq_sample_load_pcm,
            seq_sample_free,
            seq_schedule,
            seq_clear_from,
            seq_start,
            seq_stop,
            seq_is_running,
            seq_set_bpm,
            seq_bpm,
            seq_set_loop,
            seq_loop_passes,
            seq_set_ramp,
            seq_track_volume,
            seq_track_mute,
            seq_track_envelope,
            seq_position_beats,
            seq_timing,
            trim,
            mp3_available,
            mp3_export,
            mp3_cancel,
            rec_available,
            rec_source_available,
            rec_start_source,
            rec_start,
            rec_start_armed,
            rec_start_armed_tail,
            rec_gate_state,
            rec_kept_seconds,
            rec_start_time,
            rec_stop,
            rec_is_recording,
            rec_seconds,
            rec_level,
            rec_only_silence,
            rec_os_status,
            rec_error,
            rec_set_input,
            rec_inputs,
            rec_choose_input,
            subscribe,
        ])
        .setup(|app, _api| {
            let lame = app
                .path()
                .resource_dir()
                .map(|d| d.join(LAME_RESOURCE))
                .unwrap_or_default();
            let audio = Audio::new_off_main_thread(lame)?;
            app.manage(audio);
            Ok(())
        })
        .build()
}

#[cfg(test)]
mod tests {
    use super::*;

    include!("prebuilt.rs");

    /// #211/AK5: each target has its own core; device and simulator differ.
    #[test]
    fn prebuilt_core_of_each_target() {
        for (os, arch, abi, dir) in [
            ("macos", "aarch64", "", "macos"),
            ("macos", "x86_64", "", "macos"),
            ("ios", "aarch64", "", "ios"),
            ("ios", "aarch64", "sim", "ios-simulator/arm64"),
            ("ios", "x86_64", "", "ios-simulator/x86_64"),
            ("ios", "x86_64", "sim", "ios-simulator/x86_64"),
            ("android", "aarch64", "", "android/arm64-v8a"),
            ("android", "arm", "eabi", "android/armeabi-v7a"),
            ("android", "x86_64", "", "android/x86_64"),
            ("android", "x86", "", "android/x86"),
            ("linux", "x86_64", "", "linux/x86_64"),
            ("windows", "x86_64", "", "windows/x86_64"),
        ] {
            assert_eq!(prebuilt_dir(os, arch, abi), Some(dir), "{os} {arch} {abi}");
        }
    }

    /// #211/AK5: no core of another target where there is none.
    #[test]
    fn no_prebuilt_core_for_other_targets() {
        for (os, arch, abi) in [
            ("linux", "aarch64", ""),
            ("linux", "x86_64", "x32"),
            ("windows", "aarch64", ""),
            ("ios", "aarch64", "macabi"),
            ("freebsd", "x86_64", ""),
            ("", "", ""),
        ] {
            assert_eq!(prebuilt_dir(os, arch, abi), None, "{os} {arch} {abi}");
        }
    }

    /// #169/AK3, #171: the plugin keeps its name.
    #[test]
    fn plugin_has_its_name() {
        assert_eq!(PLUGIN_NAME, "audio");
    }

    /// #171/AK2: every command of the list is registered in `init` (the list generates the permissions).
    #[test]
    fn every_command_is_registered() {
        let source = include_str!("lib.rs");
        let handler = &source[source.find("generate_handler![").unwrap()..];
        let handler = &handler[..handler.find(']').unwrap()];
        let registered: Vec<&str> = handler["generate_handler![".len()..]
            .split(',')
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .collect();
        assert_eq!(registered, COMMANDS);
    }

    /// #171/AK2: each command has its own permission (allow and deny), generated by build.rs.
    #[test]
    fn every_command_has_its_permission() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("permissions/autogenerated/commands");
        for command in COMMANDS {
            let text = std::fs::read_to_string(dir.join(format!("{command}.toml"))).unwrap();
            let name = command.replace('_', "-");
            assert!(text.contains(&format!("identifier = \"allow-{name}\"")), "{command}");
            assert!(text.contains(&format!("identifier = \"deny-{name}\"")), "{command}");
        }
    }

    /// #179: the core is created on a thread of its own and stays usable from the calling thread.
    #[test]
    fn audio_is_created_off_the_main_thread() {
        let audio = Audio::new_off_main_thread(PathBuf::from("no-lame")).expect("audio");
        assert_eq!(audio.lame, PathBuf::from("no-lame"));
        assert!(audio.player.duration() >= 0.0);
    }

    /// #141, #171/AK4: LAME is a resource of the app, the library of the platform.
    #[test]
    fn lame_is_a_resource() {
        assert!(LAME_RESOURCE.starts_with("lame/libmp3lame."));
        #[cfg(target_os = "macos")]
        assert_eq!(LAME_RESOURCE, "lame/libmp3lame.dylib");
    }
}
