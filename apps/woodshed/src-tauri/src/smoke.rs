//! #13/AK5 (#176, M9): the smoke test of the built app (tools/smoke_app.sh), as runSmokeApp of the Flutter app.
//! Started with WP_SMOKE=<mode> the app keeps its library in a temporary folder (never the real one) and gives the page
//! what the mode needs; the page runs the flow and reports the result, which ends the app with «smoke: ok» and exit
//! code 0 or «smoke: FAILED, <reason>» and 1. The modes (#179, as the Flutter app):
//! - `1`: a sine file to import and play (src/lib/app/smoke.ts);
//! - `record` (#162): the recording with the core's artificial input (src/lib/app/recording-smoke.ts);
//! - `drop` (#163): audio and other files in a folder with umlauts, dropped on a playlist through the drop handling of
//!   the window (`smoke_drop`; src/lib/app/drop-smoke.ts);
//! - `google` (#161): the Google sign-in against a simulated Google, the browser's redirect through `smoke_get`
//!   (packages/sync/src/google/google-smoke.ts).
//!
//! Any other mode ends at once as failed.
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime, State};

/// The modes of the Tauri app.
const MODES: [&str; 4] = ["1", "record", "drop", "google"];

/// The run of a smoke test.
pub struct Smoke {
    /// Temporary folder: the library («app») and the files of the mode.
    pub dir: PathBuf,
    pub mode: String,
    /// Mode `1`: the sine file to import.
    pub wav: Option<PathBuf>,
    /// Mode `drop`: the paths as the drop hands them over (two audio files, then two other files).
    pub dropped: Vec<String>,
}

/// What the page learns of the smoke test.
#[derive(Serialize, Debug, PartialEq, Eq)]
pub struct SmokeRun {
    pub mode: String,
    pub wav: Option<String>,
    pub dropped: Vec<String>,
}

impl Smoke {
    /// The smoke test the environment asks for; None without WP_SMOKE.
    pub fn from_env() -> Option<Smoke> {
        let mode = std::env::var("WP_SMOKE").ok().filter(|m| !m.is_empty())?;
        let dir = std::env::temp_dir().join(format!("wp_smoke_{}", std::process::id()));
        let _ = std::fs::create_dir_all(&dir);
        let wav = if mode == "1" {
            let path = dir.join("Smoke sine.wav");
            std::fs::write(&path, sine_wav(3.0, 440.0, 44100)).ok().map(|()| path)
        } else {
            None
        };
        let dropped = if mode == "drop" {
            drop_files(&dir, cfg!(windows)).unwrap_or_default()
        } else {
            Vec::new()
        };
        Some(Smoke {
            dir,
            mode,
            wav,
            dropped,
        })
    }

    /// The folder of the app's data in place of the real one.
    pub fn support(&self) -> PathBuf {
        self.dir.join("app")
    }

    /// What the page needs; Err for a mode the Tauri app does not have.
    pub fn run(&self) -> Result<SmokeRun, String> {
        if !MODES.contains(&self.mode.as_str()) {
            return Err(format!("mode {} is not in the Tauri app", self.mode));
        }
        Ok(SmokeRun {
            mode: self.mode.clone(),
            wav: self.wav.as_ref().map(|p| p.to_string_lossy().into_owned()),
            dropped: self.dropped.clone(),
        })
    }
}

/// 16-bit mono WAV: `seconds` of a `freq` Hz sine at about a quarter of full scale, as sineWav of smoke.dart.
pub fn sine_wav(seconds: f64, freq: f64, rate: u32) -> Vec<u8> {
    // Within the range of a WAV header: seconds and rate are the small values of the smoke test.
    #[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)]
    let n = (seconds * f64::from(rate)).round() as u32;
    let mut b = Vec::with_capacity(44 + 2 * n as usize);
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + n * 2).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes()); // size of the fmt chunk
    b.extend_from_slice(&1u16.to_le_bytes()); // PCM
    b.extend_from_slice(&1u16.to_le_bytes()); // mono
    b.extend_from_slice(&rate.to_le_bytes());
    b.extend_from_slice(&(rate * 2).to_le_bytes()); // bytes per second
    b.extend_from_slice(&2u16.to_le_bytes()); // bytes per frame
    b.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
    b.extend_from_slice(b"data");
    b.extend_from_slice(&(n * 2).to_le_bytes());
    for i in 0..n {
        let v = (2.0 * std::f64::consts::PI * freq * f64::from(i) / f64::from(rate)).sin() * 8000.0;
        // |v| <= 8000 fits an i16
        #[allow(clippy::cast_possible_truncation)]
        b.extend_from_slice(&(v.round() as i16).to_le_bytes());
    }
    b
}

/// Titles of the two audio files of the drop, as the library names them.
pub const DROP_TITLES: [&str; 2] = ["Ärger öü ß", "Zweite Datei Ä"];

/// #163/AK2: the same file as UNC path over the administrative share of this computer (`\\localhost\C$\…`) for a
/// Windows path with a drive letter; other paths stay.
pub fn unc_path(drive_path: &str) -> String {
    let b = drive_path.as_bytes();
    if b.len() > 2 && b[0].is_ascii_alphabetic() && b[1] == b':' {
        format!(r"\\localhost\{}${}", &drive_path[..1], &drive_path[2..])
    } else {
        drive_path.to_owned()
    }
}

/// #163: two audio files (the second with its type in capitals) and two other files (a text file and one without a
/// type) in a folder with umlauts, a dot and characters a URI escapes, as dropSmokeFiles of the Flutter app. On
/// `windows` the second audio file is named by its UNC path. The audio files come first.
pub fn drop_files(dir: &Path, windows: bool) -> std::io::Result<Vec<String>> {
    let folder = dir.join("Übungen Café #1 50% v1.2");
    std::fs::create_dir_all(&folder)?;
    let create = |name: String, bytes: &[u8]| -> std::io::Result<String> {
        let path = folder.join(name);
        std::fs::write(&path, bytes)?;
        Ok(path.to_string_lossy().into_owned())
    };
    let first = create(format!("{}.wav", DROP_TITLES[0]), &sine_wav(1.0, 440.0, 44100))?;
    let second = create(format!("{}.WAV", DROP_TITLES[1]), &sine_wav(1.0, 660.0, 44100))?;
    let text = create("Notiz.txt".into(), b"no audio")?;
    let bare = create("Liesmich".into(), b"no audio")?;
    let second = if windows { unc_path(&second) } else { second };
    Ok(vec![first, second, text, bare])
}

/// What the page learns of the smoke test; None in normal use. Err for a mode the Tauri app does not have.
#[tauri::command]
pub fn smoke_file(smoke: State<'_, Option<Smoke>>) -> Result<Option<SmokeRun>, String> {
    smoke.inner().as_ref().map(Smoke::run).transpose()
}

/// The position of a drop: CSS pixels of the page in physical pixels of the window, as Tauri reports them.
#[derive(Serialize, Clone, Copy)]
struct Position {
    x: f64,
    y: f64,
}

#[derive(Serialize, Clone)]
struct DragPayload {
    paths: Vec<String>,
    position: Position,
}

/// #163 (mode `drop`): `paths` dropped at `x`, `y` (CSS pixels), as a drop from Explorer or the file manager reaches
/// the app: the window's event (which lets the page read the dropped audio files, main.rs) and Tauri's events of the
/// page (enter, over, drop). A real drag from Explorer or a file manager is not part of it.
#[tauri::command]
pub fn smoke_drop<R: Runtime>(
    app: AppHandle<R>,
    window: tauri::Window<R>,
    smoke: State<'_, Option<Smoke>>,
    paths: Vec<String>,
    x: f64,
    y: f64,
) -> Result<(), String> {
    if !matches!(smoke.inner(), Some(s) if s.mode == "drop") {
        return Err("not the smoke test of dropping files".into());
    }
    let scale = window.scale_factor().map_err(|e| e.to_string())?;
    let position = Position {
        x: x * scale,
        y: y * scale,
    };
    let event = tauri::WindowEvent::DragDrop(tauri::DragDropEvent::Drop {
        paths: paths.iter().map(PathBuf::from).collect(),
        position: tauri::PhysicalPosition::new(position.x, position.y),
    });
    crate::on_window_event(&window, &event);
    let payload = DragPayload { paths, position };
    app.emit("tauri://drag-enter", payload.clone())
        .map_err(|e| e.to_string())?;
    app.emit("tauri://drag-over", serde_json::json!({ "position": position }))
        .map_err(|e| e.to_string())?;
    app.emit("tauri://drag-drop", payload).map_err(|e| e.to_string())
}

/// The host and port of an `http://127.0.0.1:<port>/…` URL with its request target; None for any other URL.
pub fn loopback_target(url: &str) -> Option<(u16, String)> {
    let rest = url.strip_prefix("http://127.0.0.1:")?;
    let (port, target) = rest.split_at(rest.find('/').unwrap_or(rest.len()));
    let port = port.parse().ok()?;
    Some((port, if target.is_empty() { "/".into() } else { target.into() }))
}

/// The status code of the first line of an HTTP answer.
pub fn status_of(answer: &str) -> Option<u16> {
    answer.lines().next()?.split_whitespace().nth(1)?.parse().ok()
}

/// #161 (mode `google`): the system browser after the consent of the simulated Google: one GET to the app's receiver
/// on 127.0.0.1, without keep-alive; the status of the answer. Only loopback, only in this mode.
#[tauri::command]
pub async fn smoke_get(smoke: State<'_, Option<Smoke>>, url: String) -> Result<u16, String> {
    if !matches!(smoke.inner(), Some(s) if s.mode == "google") {
        return Err("not the smoke test of the Google sign-in".into());
    }
    let (port, target) = loopback_target(&url).ok_or("only http://127.0.0.1 is allowed")?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut s = std::net::TcpStream::connect(("127.0.0.1", port)).map_err(|e| e.to_string())?;
        s.set_read_timeout(Some(std::time::Duration::from_secs(30)))
            .map_err(|e| e.to_string())?;
        write!(
            s,
            "GET {target} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n"
        )
        .map_err(|e| e.to_string())?;
        let mut answer = Vec::new();
        s.read_to_end(&mut answer).map_err(|e| e.to_string())?;
        status_of(&String::from_utf8_lossy(&answer)).ok_or_else(|| "no HTTP answer".to_owned())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The line the script reads.
pub fn verdict(failure: &str) -> String {
    if failure.is_empty() {
        "smoke: ok".into()
    } else {
        format!("smoke: FAILED, {failure}")
    }
}

/// Ends the smoke test: prints the verdict, removes the temporary folder and quits with 0 or 1.
#[tauri::command]
pub fn smoke_done<R: Runtime>(app: AppHandle<R>, smoke: State<'_, Option<Smoke>>, failure: String) {
    let Some(s) = smoke.inner() else { return };
    let mut out = std::io::stdout();
    let _ = writeln!(out, "{}", verdict(&failure));
    let _ = out.flush();
    let _ = std::fs::remove_dir_all(&s.dir);
    app.exit(i32::from(!failure.is_empty()));
}

#[cfg(test)]
mod tests {
    use super::*;

    /// #13/AK5: PCM header and samples of the rule, as the test of sineWav.
    #[test]
    fn sine_wav_header_and_samples() {
        let b = sine_wav(0.5, 440.0, 8000);
        // 0.5 s at 8000 Hz = 4000 frames of 2 bytes, plus 44 bytes of header
        assert_eq!(b.len(), 44 + 8000);
        assert_eq!(&b[0..4], b"RIFF");
        let u32_at = |i: usize| u32::from_le_bytes([b[i], b[i + 1], b[i + 2], b[i + 3]]);
        let i16_at = |i: usize| i16::from_le_bytes([b[i], b[i + 1]]);
        assert_eq!(u32_at(4), 36 + 8000);
        assert_eq!(&b[8..16], b"WAVEfmt ");
        assert_eq!(u32_at(24), 8000);
        assert_eq!(u32_at(28), 16000);
        assert_eq!(u32_at(40), 8000);
        // sample 0 is sin(0) = 0; sample 5 at 440 Hz: 8000 · sin(2π · 0.275) = 7901.5 → 7902
        assert_eq!(i16_at(44), 0);
        assert_eq!(i16_at(54), 7902);
    }

    #[test]
    fn the_verdict_the_script_reads() {
        assert_eq!(verdict(""), "smoke: ok");
        assert_eq!(verdict("import failed"), "smoke: FAILED, import failed");
    }

    fn smoke(mode: &str) -> Smoke {
        Smoke {
            dir: PathBuf::from("/x"),
            mode: mode.into(),
            wav: None,
            dropped: Vec::new(),
        }
    }

    /// #179: the modes of the Flutter app the Tauri app has; others fail at once.
    #[test]
    fn the_modes_of_the_tauri_app() {
        for mode in MODES {
            assert_eq!(smoke(mode).run().unwrap().mode, mode);
        }
        assert_eq!(smoke("bench").run(), Err("mode bench is not in the Tauri app".into()));
    }

    /// #163/AK2: the UNC path of a path with a drive letter.
    #[test]
    fn unc_path_of_a_drive_path() {
        assert_eq!(unc_path(r"C:\Users\a\b.WAV"), r"\\localhost\C$\Users\a\b.WAV");
        assert_eq!(unc_path("/tmp/b.WAV"), "/tmp/b.WAV");
    }

    /// #163: the files of the drop, audio first, in a folder with umlauts, «#» and «%».
    #[test]
    fn the_files_of_the_drop() {
        let dir = std::env::temp_dir().join(format!("wp-smoke-drop-{}", std::process::id()));
        let files = drop_files(&dir, false).unwrap();
        assert_eq!(files.len(), 4);
        assert!(files[0].contains("Übungen Café #1 50% v1.2"));
        assert!(files[0].ends_with("Ärger öü ß.wav"));
        assert!(files[1].ends_with("Zweite Datei Ä.WAV"));
        assert!(files[2].ends_with("Notiz.txt"));
        assert!(files[3].ends_with("Liesmich"));
        assert!(files.iter().all(|f| Path::new(f).is_file()));
        assert_eq!(std::fs::read(&files[0]).unwrap()[..4], *b"RIFF");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    /// #161: the «browser» reaches only the receiver on 127.0.0.1.
    #[test]
    fn only_loopback_targets() {
        assert_eq!(
            loopback_target("http://127.0.0.1:5123/?code=a&state=b"),
            Some((5123, "/?code=a&state=b".into()))
        );
        assert_eq!(loopback_target("http://127.0.0.1:80"), Some((80, "/".into())));
        assert_eq!(loopback_target("http://localhost:5123/"), None);
        assert_eq!(loopback_target("https://127.0.0.1:5123/"), None);
        assert_eq!(loopback_target("http://127.0.0.1:x/"), None);
        assert_eq!(status_of("HTTP/1.1 200 OK\r\n\r\n"), Some(200));
        assert_eq!(status_of(""), None);
    }
}
