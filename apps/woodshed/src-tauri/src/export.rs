//! #141 (#176, M9): the folder an export writes into, as track_export.dart does with dart:io: the names in it, the
//! part file the core encodes into, the MP3 files with their tag. Only directly in a folder the user picked for it
//! (`pick_folder`, BP4); the page side is packages/platform/src/tauri/tauri-export-folder.ts.
use std::path::{Component, Path, PathBuf};

use tauri::ipc::{InvokeBody, Request, Response};
use tauri::State;

use crate::platform::{percent_decode, Platform};

/// `path` if it names a file directly in a picked folder; never `..`, never a subfolder.
pub fn checked(platform: &Platform, path: &Path) -> Result<PathBuf, String> {
    let name_only = path.file_name().is_some() && path.components().all(|c| !matches!(c, Component::ParentDir));
    let parent = path.parent().ok_or("no folder")?;
    let folders = platform.export_folders.lock().unwrap_or_else(|e| e.into_inner());
    if name_only && folders.contains(parent) {
        Ok(path.to_path_buf())
    } else {
        Err(format!("not in a folder picked for the export: {}", path.display()))
    }
}

/// The names of the files in the picked `folder`.
#[tauri::command]
pub fn export_list(platform: State<'_, Platform>, folder: PathBuf) -> Result<Vec<String>, String> {
    list(&platform, &folder)
}

pub fn list(platform: &Platform, folder: &Path) -> Result<Vec<String>, String> {
    if !platform
        .export_folders
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .contains(folder)
    {
        return Err(format!("not a folder picked for the export: {}", folder.display()));
    }
    let mut names = Vec::new();
    for entry in std::fs::read_dir(folder).map_err(|e| e.to_string())? {
        names.push(
            entry
                .map_err(|e| e.to_string())?
                .file_name()
                .to_string_lossy()
                .into_owned(),
        );
    }
    Ok(names)
}

/// The contents of `path` (the part file the core wrote).
#[tauri::command]
pub fn export_read(platform: State<'_, Platform>, path: PathBuf) -> Result<Response, String> {
    Ok(Response::new(
        std::fs::read(checked(&platform, &path)?).map_err(|e| e.to_string())?,
    ))
}

/// Writes the body to the path in the header `x-path` (percent-encoded).
#[tauri::command]
pub fn export_write(platform: State<'_, Platform>, request: Request<'_>) -> Result<(), String> {
    let path = request
        .headers()
        .get("x-path")
        .and_then(|v| v.to_str().ok())
        .ok_or("x-path missing")?;
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("raw body expected".into());
    };
    write(&platform, Path::new(&percent_decode(path)?), bytes)
}

pub fn write(platform: &Platform, path: &Path, bytes: &[u8]) -> Result<(), String> {
    std::fs::write(checked(platform, path)?, bytes).map_err(|e| e.to_string())
}

/// Removes `path`; gone already is fine.
#[tauri::command]
pub fn export_remove(platform: State<'_, Platform>, path: PathBuf) -> Result<(), String> {
    remove(&platform, &path)
}

pub fn remove(platform: &Platform, path: &Path) -> Result<(), String> {
    match std::fs::remove_file(checked(platform, path)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picked() -> (Platform, PathBuf, PathBuf) {
        let root = std::env::temp_dir().join(format!("wp_export_{}", std::process::id()));
        let out = root.join("out");
        std::fs::create_dir_all(out.join("sub")).unwrap();
        let platform = Platform::at(root.join("support"));
        platform.export_folders.lock().unwrap().insert(out.clone());
        (platform, out, root)
    }

    /// #141 (BP4): files only directly in the picked folder.
    #[test]
    fn only_the_picked_folder() {
        let (platform, out, root) = picked();
        write(&platform, &out.join("a.mp3"), b"mp3").unwrap();
        assert_eq!(std::fs::read(out.join("a.mp3")).unwrap(), b"mp3");
        let mut names = list(&platform, &out).unwrap();
        names.sort();
        assert_eq!(names, ["a.mp3", "sub"]);
        assert!(write(&platform, &out.join("sub/b.mp3"), b"x").is_err());
        assert!(write(&platform, &out.join("../c.mp3"), b"x").is_err());
        assert!(write(&platform, &root.join("d.mp3"), b"x").is_err());
        assert!(list(&platform, &root).is_err());
        assert!(checked(&platform, Path::new("/")).is_err());
        remove(&platform, &out.join("a.mp3")).unwrap();
        remove(&platform, &out.join("a.mp3")).unwrap(); // gone already
        assert!(!out.join("a.mp3").exists());
        assert!(remove(&platform, &root.join("x")).is_err());
        assert!(remove(&platform, &out.join("sub")).is_err()); // a folder is not removed
        std::fs::remove_dir_all(root).unwrap();
    }
}
