//! #13/AK5 (#176, M9): the smoke test of the built app (tools/smoke_app.sh), as runSmokeApp of the Flutter app.
//! Started with WP_SMOKE=1 the app keeps its library in a temporary folder (never the real one), makes a sine file
//! there and gives the page its path; the page runs the flow (src/lib/app/smoke.ts) and reports the result, which ends
//! the app with «smoke: ok» and exit code 0 or «smoke: FAILED, <reason>» and 1. Other modes of the Flutter app (google,
//! record, drop, bench) are not in the Tauri app: they end at once as failed.
use std::io::Write;
use std::path::PathBuf;

use tauri::{AppHandle, Runtime, State};

/// The run of a smoke test.
pub struct Smoke {
    /// Temporary folder: the library («app») and the sine file.
    pub dir: PathBuf,
    /// The sine file to import; None for a mode the Tauri app does not have.
    pub wav: Option<PathBuf>,
    /// The mode that is not there.
    pub mode: String,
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
        Some(Smoke { dir, wav, mode })
    }

    /// The folder of the app's data in place of the real one.
    pub fn support(&self) -> PathBuf {
        self.dir.join("app")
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

/// The sine file of a smoke test for the page; None in normal use. Err for a mode the Tauri app does not have.
#[tauri::command]
pub fn smoke_file(smoke: State<'_, Option<Smoke>>) -> Result<Option<String>, String> {
    match smoke.inner() {
        None => Ok(None),
        Some(Smoke { wav: Some(wav), .. }) => Ok(Some(wav.to_string_lossy().into_owned())),
        Some(s) => Err(format!("mode {} is not in the Tauri app", s.mode)),
    }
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
}
