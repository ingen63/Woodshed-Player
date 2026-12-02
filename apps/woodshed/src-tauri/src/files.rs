//! #172 (docs/UMBAUPLAN-TAURI.md, M5): the library folder of the app, as `IoFileStore` of the Flutter app
//! (app/lib/app/file_store_io.dart): the same folder (Invariante 1, docs/MIGRATION-INVENTAR.md), names relative and
//! separated by «/», a write replaces the whole file through a temporary file and a rename. The page reaches only this
//! folder (BP4): every name is checked, no absolute path, no «..».
//!
//! #172/AK4: the Flutter app locks nothing (MIGRATION-INVENTAR.md, «Dateisperre: keine gefunden»); what protects
//! `library.json` today is the atomic replace. This store keeps it and takes a temporary file of its own per write
//! (`<name>.<pid>-<n>.tmp`), so a write of this app and one of the Flutter app at the same moment never mix in one
//! temporary file: the file is always one complete version.
use std::fs;
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

/// Name of the library folder inside the data folder of the system, as platform_native.dart.
pub const LIBRARY_DIR: &str = "WoodshedPlayer";

/// A name the page may use: relative, «/»-separated, without «.», «..», empty parts or backslashes.
pub fn checked(name: &str) -> io::Result<&Path> {
    let bad = || io::Error::new(io::ErrorKind::InvalidInput, format!("invalid name: {name:?}"));
    if name.is_empty()
        || name.contains('\\')
        || name.contains('\0')
        || name.split('/').any(|p| p.is_empty() || p == "." || p == "..")
    {
        return Err(bad());
    }
    let path = Path::new(name);
    if path.components().all(|c| matches!(c, Component::Normal(_))) {
        Ok(path)
    } else {
        Err(bad())
    }
}

/// Storage used and offered, as `StorageInfo` of file_platform.dart (desktop: only `used`).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct StorageInfo {
    pub used: u64,
}

/// The library folder.
#[derive(Debug)]
pub struct FileStore {
    base: PathBuf,
    writes: AtomicU64,
}

impl FileStore {
    pub fn new(base: PathBuf) -> Self {
        FileStore {
            base,
            writes: AtomicU64::new(0),
        }
    }

    pub fn base(&self) -> &Path {
        &self.base
    }

    /// The path of `name` in the folder (device-local, for the audio core and `localPath`).
    pub fn path(&self, name: &str) -> io::Result<PathBuf> {
        Ok(self.base.join(checked(name)?))
    }

    /// Contents, or None if the file is missing.
    pub fn read(&self, name: &str) -> io::Result<Option<Vec<u8>>> {
        match fs::read(self.path(name)?) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// Creates or replaces the file (missing folders are created): a temporary file of its own, flushed, renamed.
    pub fn write(&self, name: &str, bytes: &[u8]) -> io::Result<()> {
        let path = self.path(name)?;
        if let Some(dir) = path.parent() {
            fs::create_dir_all(dir)?;
        }
        let n = self.writes.fetch_add(1, Ordering::SeqCst);
        let mut tmp = path.clone().into_os_string();
        tmp.push(format!(".{}-{n}.tmp", std::process::id()));
        let tmp = PathBuf::from(tmp);
        let result = (|| {
            let mut f = fs::File::create(&tmp)?;
            f.write_all(bytes)?;
            f.sync_all()?;
            fs::rename(&tmp, &path)
        })();
        if result.is_err() {
            let _ = fs::remove_file(&tmp);
        }
        result
    }

    pub fn exists(&self, name: &str) -> io::Result<bool> {
        Ok(self.path(name)?.is_file())
    }

    /// Deletes the file if it exists.
    pub fn delete(&self, name: &str) -> io::Result<()> {
        match fs::remove_file(self.path(name)?) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }

    pub fn rename(&self, from: &str, to: &str) -> io::Result<()> {
        let target = self.path(to)?;
        if let Some(dir) = target.parent() {
            fs::create_dir_all(dir)?;
        }
        fs::rename(self.path(from)?, target)
    }

    /// Size in bytes, or None if the file is missing.
    pub fn size(&self, name: &str) -> io::Result<Option<u64>> {
        match fs::metadata(self.path(name)?) {
            Ok(m) if m.is_file() => Ok(Some(m.len())),
            Ok(_) => Ok(None),
            Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e),
        }
    }

    /// Bytes of all files in the folder, as `IoFileStore.storageInfo` (links are not followed).
    pub fn storage_info(&self) -> io::Result<StorageInfo> {
        fn sum(dir: &Path) -> io::Result<u64> {
            let mut used = 0;
            for entry in fs::read_dir(dir)? {
                let entry = entry?;
                let kind = entry.file_type()?;
                if kind.is_dir() {
                    used += sum(&entry.path())?;
                } else if kind.is_file() {
                    used += entry.metadata()?.len();
                }
            }
            Ok(used)
        }
        Ok(StorageInfo {
            used: if self.base.is_dir() { sum(&self.base)? } else { 0 },
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicBool;
    use std::sync::Arc;
    use std::thread;

    /// A fresh folder of its own under the temporary folder, removed when dropped; never the real library.
    pub struct TempDir(pub PathBuf);

    impl TempDir {
        pub fn new(tag: &str) -> Self {
            static N: AtomicU64 = AtomicU64::new(0);
            let dir = std::env::temp_dir().join(format!(
                "wp-{tag}-{}-{}",
                std::process::id(),
                N.fetch_add(1, Ordering::SeqCst)
            ));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).unwrap();
            TempDir(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn fixtures() -> PathBuf {
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../packages/test-kit/fixtures")
    }

    /// Every file below `dir`, as names relative to it.
    fn files(dir: &Path) -> Vec<String> {
        let mut out = Vec::new();
        let mut todo = vec![dir.to_path_buf()];
        while let Some(d) = todo.pop() {
            for e in fs::read_dir(&d).unwrap() {
                let p = e.unwrap().path();
                if p.is_dir() {
                    todo.push(p);
                } else {
                    out.push(p.strip_prefix(dir).unwrap().to_string_lossy().replace('\\', "/"));
                }
            }
        }
        out.sort();
        out
    }

    /// #35/AK1: write, read, rename, delete and size in the file system, as IoFileStore.
    #[test]
    fn write_read_rename_delete() {
        let tmp = TempDir::new("files");
        let store = FileStore::new(tmp.0.join(LIBRARY_DIR));
        assert_eq!(store.read("library.json").unwrap(), None);
        assert!(!store.exists("library.json").unwrap());
        store.write("Tracks/a.wav", b"abc").unwrap();
        assert_eq!(store.read("Tracks/a.wav").unwrap().as_deref(), Some(&b"abc"[..]));
        assert_eq!(store.size("Tracks/a.wav").unwrap(), Some(3));
        store.write("Tracks/a.wav", b"de").unwrap(); // replaces the whole file
        assert_eq!(store.read("Tracks/a.wav").unwrap().as_deref(), Some(&b"de"[..]));
        store.rename("Tracks/a.wav", "Tracks/b.wav").unwrap();
        assert!(!store.exists("Tracks/a.wav").unwrap());
        assert!(store.exists("Tracks/b.wav").unwrap());
        assert_eq!(store.storage_info().unwrap(), StorageInfo { used: 2 });
        store.delete("Tracks/b.wav").unwrap();
        store.delete("Tracks/b.wav").unwrap(); // already gone: no error
        assert_eq!(store.size("Tracks/b.wav").unwrap(), None);
        assert_eq!(files(store.base()), Vec::<String>::new()); // no temporary file left
        assert_eq!(
            store.path("library.json").unwrap(),
            tmp.0.join("WoodshedPlayer/library.json")
        );
    }

    /// #172, BP4: the page reaches nothing outside the library folder.
    #[test]
    fn names_stay_in_the_folder() {
        for bad in [
            "",
            "/etc/passwd",
            "../x",
            "a/../../x",
            "a//b",
            "./a",
            "a/.",
            "a\\b",
            "C:/x",
            "x\0",
        ] {
            if bad == "C:/x" && !cfg!(windows) {
                continue; // a normal name elsewhere
            }
            assert!(checked(bad).is_err(), "{bad:?}");
        }
        for good in ["library.json", "Tracks/0a1b.wav", "Recordings/take 1.m4a", "a.b..c"] {
            assert!(checked(good).is_ok(), "{good:?}");
        }
        let tmp = TempDir::new("names");
        let store = FileStore::new(tmp.0.clone());
        assert!(store.write("../outside", b"x").is_err());
        assert!(!tmp.0.parent().unwrap().join("outside").exists());
    }

    /// #172/AK2: the fixtures of M0 are read and written back unchanged (byte for byte).
    #[test]
    fn fixtures_round_trip() {
        let source = fixtures().join("opfs/WoodshedPlayer");
        let names = files(&source);
        assert!(names.contains(&"library.json".to_string()), "{names:?}");
        let tmp = TempDir::new("fixtures");
        let store = FileStore::new(tmp.0.join(LIBRARY_DIR));
        for name in &names {
            let bytes = fs::read(source.join(name)).unwrap();
            store.write(name, &bytes).unwrap();
            let back = store.read(name).unwrap().unwrap();
            assert_eq!(back, bytes, "{name}");
            store.write(name, &back).unwrap(); // written back unchanged
        }
        assert_eq!(files(store.base()), names);
        for name in &names {
            assert_eq!(
                fs::read(source.join(name)).unwrap(),
                fs::read(store.base().join(name)).unwrap(),
                "{name}"
            );
        }
        // the libraries of every format version (goldens of #36) as well
        let goldens = fixtures().join("library");
        for name in files(&goldens) {
            let bytes = fs::read(goldens.join(&name)).unwrap();
            store.write("library.json", &bytes).unwrap();
            assert_eq!(store.read("library.json").unwrap().unwrap(), bytes, "{name}");
        }
    }

    /// Writes `library.json` as the Flutter app does (file_store_io.dart): always the same `.tmp`, then rename.
    fn flutter_write(base: &Path, bytes: &[u8]) {
        let tmp = base.join("library.json.tmp");
        let mut f = fs::File::create(&tmp).unwrap();
        f.write_all(bytes).unwrap();
        f.sync_all().unwrap();
        // the other writer may have renamed it already: then this version is simply not the last one
        let _ = fs::rename(&tmp, base.join("library.json"));
    }

    /// #172/AK4: both apps write the library at the same time; a reader always gets one complete version, never a
    /// mix of the two (as today: no lock, the atomic replace protects the file).
    #[test]
    fn both_apps_write_at_once() {
        let tmp = TempDir::new("both");
        let store = Arc::new(FileStore::new(tmp.0.clone()));
        let flutter: Vec<u8> = [b"{\"by\":\"flutter\",\"x\":\"".as_slice(), &[b'f'; 200_000], b"\"}"].concat();
        let tauri: Vec<u8> = [b"{\"by\":\"tauri\",\"x\":\"".as_slice(), &[b't'; 150_000], b"\"}"].concat();
        store.write("library.json", &tauri).unwrap();
        let stop = Arc::new(AtomicBool::new(false));
        let writers = [
            {
                let (base, bytes, stop) = (tmp.0.clone(), flutter.clone(), Arc::clone(&stop));
                thread::spawn(move || {
                    while !stop.load(Ordering::SeqCst) {
                        flutter_write(&base, &bytes);
                    }
                })
            },
            {
                let (store, bytes, stop) = (Arc::clone(&store), tauri.clone(), Arc::clone(&stop));
                thread::spawn(move || {
                    while !stop.load(Ordering::SeqCst) {
                        store.write("library.json", &bytes).unwrap();
                    }
                })
            },
        ];
        let mut seen = (0, 0);
        for _ in 0..400 {
            let got = store.read("library.json").unwrap().unwrap();
            if got == flutter {
                seen.0 += 1;
            } else if got == tauri {
                seen.1 += 1;
            } else {
                panic!("a mixed or partial library.json ({} bytes)", got.len());
            }
        }
        stop.store(true, Ordering::SeqCst);
        for w in writers {
            w.join().unwrap();
        }
        assert_eq!(seen.0 + seen.1, 400);
        // what is left: the library, at most the temporary file of the Flutter app, none of this app
        let left: Vec<String> = files(&tmp.0).into_iter().filter(|n| n != "library.json").collect();
        assert!(left.iter().all(|n| n == "library.json.tmp"), "{left:?}");
    }
}
