//! #172 (docs/UMBAUPLAN-TAURI.md, M5): the commands of the page for files, secrets and the file dialog; the page side
//! is packages/platform/src/tauri. Binary contents travel as raw bytes (BP3): `files_read` answers with one byte
//! «found» (1) or «missing» (0) and the contents, `files_write` takes the contents as body and the name in the header
//! `x-name`. Picked files (dialog) may be read once they were picked here, nothing else outside the library folder
//! (BP4).
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager, Runtime, State};
use tauri_plugin_dialog::DialogExt;

use crate::files::{FileStore, StorageInfo, LIBRARY_DIR};
use crate::secrets::{SecretStore, SERVICE};

/// Audio files the app imports (#22), as the open panels of the Flutter app.
pub const AUDIO_EXTENSIONS: [&str; 8] = ["mp3", "m4a", "aac", "wav", "aif", "aiff", "flac", "caf"];

/// State of the commands.
pub struct Platform {
    pub files: FileStore,
    pub secrets: SecretStore,
    /// Folder of the data of the app (`supportDir` of the Flutter app).
    pub support: PathBuf,
    /// Files the user picked in the dialog; only these may be read outside the library folder.
    pub picked: Mutex<HashSet<PathBuf>>,
    /// #141: folders the user picked for an export; files are written only directly in these.
    pub export_folders: Mutex<HashSet<PathBuf>>,
}

impl Platform {
    /// The folders of the Flutter app (docs/MIGRATION-INVENTAR.md): Application Support of the container on macOS,
    /// %LOCALAPPDATA% on Windows, $XDG_DATA_HOME on Linux; the library in «WoodshedPlayer» there.
    pub fn new<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Self> {
        let path = app.path();
        let support = if cfg!(windows) {
            path.local_data_dir()?
        } else {
            path.data_dir()?
        };
        Ok(Self::at(support))
    }

    pub fn at(support: PathBuf) -> Self {
        Platform {
            files: FileStore::new(support.join(LIBRARY_DIR)),
            secrets: SecretStore::new(SERVICE),
            support,
            picked: Mutex::default(),
            export_folders: Mutex::default(),
        }
    }

    /// Folder for recordings (#113, #162): Application Support/Recordings on macOS, as MainFlutterWindow.swift;
    /// WoodshedPlayer/Recordings on Windows and Linux, as files_channel.
    pub fn recordings_dir(&self) -> PathBuf {
        if cfg!(target_os = "macos") {
            self.support.join("Recordings")
        } else {
            self.support.join(LIBRARY_DIR).join("Recordings")
        }
    }

    /// #113, #162: a file in the folder for recordings (or below it); `..` never counts.
    pub fn is_recording(&self, path: &Path) -> bool {
        path.starts_with(self.recordings_dir())
            && !path.components().any(|c| matches!(c, std::path::Component::ParentDir))
    }
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

/// `files_read`: 1 and the contents, or 0 if the file is missing.
pub fn found(bytes: Option<Vec<u8>>) -> Vec<u8> {
    match bytes {
        Some(mut b) => {
            b.insert(0, 1);
            b
        }
        None => vec![0],
    }
}

#[tauri::command]
pub fn files_read(platform: State<'_, Platform>, name: String) -> Result<Response, String> {
    Ok(Response::new(found(platform.files.read(&name).map_err(err)?)))
}

#[tauri::command]
pub fn files_write(platform: State<'_, Platform>, request: Request<'_>) -> Result<(), String> {
    let name = request
        .headers()
        .get("x-name")
        .and_then(|v| v.to_str().ok())
        .ok_or("x-name missing")?;
    let name = percent_decode(name)?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("raw body expected".into());
    };
    platform.files.write(&name, bytes).map_err(err)
}

/// Header values are ASCII: the page sends the name percent-encoded (`encodeURIComponent`).
pub fn percent_decode(s: &str) -> Result<String, String> {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = s.get(i + 1..i + 3).ok_or("bad escape")?;
            out.push(u8::from_str_radix(hex, 16).map_err(err)?);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(err)
}

#[tauri::command]
pub fn files_exists(platform: State<'_, Platform>, name: String) -> Result<bool, String> {
    platform.files.exists(&name).map_err(err)
}

#[tauri::command]
pub fn files_delete(platform: State<'_, Platform>, name: String) -> Result<(), String> {
    platform.files.delete(&name).map_err(err)
}

#[tauri::command]
pub fn files_rename(platform: State<'_, Platform>, from: String, to: String) -> Result<(), String> {
    platform.files.rename(&from, &to).map_err(err)
}

#[tauri::command]
pub fn files_size(platform: State<'_, Platform>, name: String) -> Result<Option<u64>, String> {
    platform.files.size(&name).map_err(err)
}

#[tauri::command]
pub fn files_storage_info(platform: State<'_, Platform>) -> Result<StorageInfo, String> {
    platform.files.storage_info().map_err(err)
}

/// The folder of the library and the folder for recordings, for `locate` and `localPath` of the page.
#[tauri::command]
pub fn files_dirs(platform: State<'_, Platform>) -> (String, String, String) {
    let s = |p: PathBuf| p.to_string_lossy().into_owned();
    (
        s(platform.files.base().to_path_buf()),
        s(platform.support.clone()),
        s(platform.recordings_dir()),
    )
}

#[tauri::command]
pub fn secret_available(platform: State<'_, Platform>) -> bool {
    platform.secrets.available()
}

#[tauri::command]
pub async fn secret_read(platform: State<'_, Platform>, key: String) -> Result<Option<String>, String> {
    platform.secrets.read(&key)
}

#[tauri::command]
pub async fn secret_write(platform: State<'_, Platform>, key: String, value: String) -> Result<(), String> {
    platform.secrets.write(&key, &value)
}

#[tauri::command]
pub async fn secret_delete(platform: State<'_, Platform>, key: String) -> Result<(), String> {
    platform.secrets.delete(&key)
}

/// Audio files (several); empty if cancelled. The paths may be read with `read_picked` from now on.
#[tauri::command]
pub async fn pick_audio_files<R: Runtime>(
    app: AppHandle<R>,
    platform: State<'_, Platform>,
) -> Result<Vec<String>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter("Audio", &AUDIO_EXTENSIONS)
        .blocking_pick_files()
        .unwrap_or_default();
    let mut paths = Vec::new();
    let mut allowed = platform.picked.lock().unwrap_or_else(|e| e.into_inner());
    for p in picked {
        let path = p.into_path().map_err(err)?;
        paths.push(path.to_string_lossy().into_owned());
        allowed.insert(path);
    }
    Ok(paths)
}

/// #22, #121: the audio files among `paths`, by extension as the filter of the dialog (MainFlutterWindow.swift reports
/// only audio files too).
pub fn audio_files(paths: &[PathBuf]) -> Vec<PathBuf> {
    paths
        .iter()
        .filter(|p| {
            p.extension()
                .and_then(|e| e.to_str())
                .is_some_and(|e| AUDIO_EXTENSIONS.contains(&e.to_ascii_lowercase().as_str()))
        })
        .cloned()
        .collect()
}

impl Platform {
    /// #22, #121: audio files dropped on the window may be read with `read_picked`, as picked ones.
    pub fn allow_dropped(&self, paths: &[PathBuf]) {
        let mut allowed = self.picked.lock().unwrap_or_else(|e| e.into_inner());
        allowed.extend(audio_files(paths));
    }
}

/// #141: a folder to export into, with `prompt` on the button; None if cancelled. The export may write into it from
/// now on (src/export.rs).
#[tauri::command]
pub async fn pick_folder<R: Runtime>(
    app: AppHandle<R>,
    platform: State<'_, Platform>,
    prompt: String,
) -> Result<Option<String>, String> {
    let Some(dir) = app.dialog().file().set_title(prompt).blocking_pick_folder() else {
        return Ok(None);
    };
    let dir = dir.into_path().map_err(err)?;
    let path = dir.to_string_lossy().into_owned();
    platform
        .export_folders
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .insert(dir);
    Ok(Some(path))
}

/// The contents of a file the user picked (`files_read` format); refused for any other path.
#[tauri::command]
pub async fn read_picked(platform: State<'_, Platform>, path: String) -> Result<Response, String> {
    let path = PathBuf::from(path);
    // a recording joins the library like a picked file (#113)
    if !platform.is_recording(&path)
        && !platform
            .picked
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .contains(&path)
    {
        return Err("not picked".into());
    }
    match std::fs::read(&path) {
        Ok(bytes) => Ok(Response::new(found(Some(bytes)))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Response::new(found(None))),
        Err(e) => Err(err(e)),
    }
}

/// #147: whether a recording is there (a cancelled armed take may have left none); only in the folder for recordings.
#[tauri::command]
pub fn recording_exists(platform: State<'_, Platform>, path: String) -> Result<bool, String> {
    let path = PathBuf::from(path);
    if !platform.is_recording(&path) {
        return Err("not a recording".into());
    }
    Ok(path.is_file())
}

/// #147: removes a recording (a cancelled take); gone already is fine; only in the folder for recordings.
#[tauri::command]
pub fn recording_delete(platform: State<'_, Platform>, path: String) -> Result<(), String> {
    let path = PathBuf::from(path);
    if !platform.is_recording(&path) {
        return Err("not a recording".into());
    }
    match std::fs::remove_file(&path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(err(e)),
        _ => Ok(()),
    }
}

/// Registers the state; called in `setup`.
/// `support` replaces the folder of the app's data and `picked` is a file that may be read (the smoke test).
pub fn manage<R: Runtime>(app: &AppHandle<R>, support: Option<PathBuf>, picked: Option<PathBuf>) -> tauri::Result<()> {
    let platform = match support {
        Some(dir) => Platform::at(dir),
        None => Platform::new(app)?,
    };
    platform.picked.lock().unwrap_or_else(|e| e.into_inner()).extend(picked);
    // the core writes a take into this folder; it does not make it (as the runners of the Flutter app)
    let _ = std::fs::create_dir_all(platform.recordings_dir());
    app.manage(platform);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// #22, #121: dropped audio files may be read, other dropped files not.
    #[test]
    fn dropped_audio_files_may_be_read() {
        let platform = Platform::at(PathBuf::from("/nowhere"));
        let dropped = [
            PathBuf::from("/x/a.MP3"),
            PathBuf::from("/x/b.txt"),
            PathBuf::from("/x/c"),
            PathBuf::from("/x/d.flac"),
        ];
        assert_eq!(
            audio_files(&dropped),
            [PathBuf::from("/x/a.MP3"), PathBuf::from("/x/d.flac")]
        );
        platform.allow_dropped(&dropped);
        let allowed = platform.picked.lock().unwrap();
        assert!(allowed.contains(&PathBuf::from("/x/a.MP3")));
        assert!(allowed.contains(&PathBuf::from("/x/d.flac")));
        assert!(!allowed.contains(&PathBuf::from("/x/b.txt")));
        assert_eq!(allowed.len(), 2);
    }

    /// #172: the binary answer of `files_read`.
    #[test]
    fn found_or_missing() {
        assert_eq!(found(None), vec![0]);
        assert_eq!(found(Some(vec![7, 8])), vec![1, 7, 8]);
        assert_eq!(found(Some(vec![])), vec![1]);
    }

    /// #172: names with any characters reach the store unchanged.
    #[test]
    fn names_are_percent_decoded() {
        assert_eq!(percent_decode("Tracks%2Fa%20b.wav").unwrap(), "Tracks/a b.wav");
        assert_eq!(percent_decode("%C3%A4.json").unwrap(), "ä.json");
        assert_eq!(percent_decode("library.json").unwrap(), "library.json");
        assert!(percent_decode("%zz").is_err());
        assert!(percent_decode("%2").is_err());
        assert!(percent_decode("%FF").is_err());
    }

    /// #113, #147: only files below the folder for recordings are recordings.
    #[test]
    fn recordings_stay_in_their_folder() {
        let dir = std::env::temp_dir().join(format!("wp-rec-test-{}", std::process::id()));
        let p = Platform::at(dir.clone());
        let rec = p.recordings_dir();
        assert!(p.is_recording(&rec.join("2026-12-03/Take 1.flac")));
        assert!(!p.is_recording(&rec.join("../secret.txt")));
        assert!(!p.is_recording(&dir.join("other.flac")));
        assert!(!p.is_recording(Path::new("/etc/passwd")));
    }

    /// #172, Invariante 1: the folders of the Flutter app below the data folder of the system.
    #[test]
    fn folders_of_the_flutter_app() {
        let p = Platform::at(PathBuf::from("/data"));
        assert_eq!(p.files.base(), PathBuf::from("/data/WoodshedPlayer"));
        let rec = p.recordings_dir();
        if cfg!(target_os = "macos") {
            assert_eq!(rec, PathBuf::from("/data/Recordings"));
        } else {
            assert_eq!(rec, PathBuf::from("/data/WoodshedPlayer/Recordings"));
        }
        assert_eq!(AUDIO_EXTENSIONS.len(), 8);
    }
}
