//! #140 (#176, docs/UMBAUPLAN-TAURI.md, M9, BP7): the running app listens for its command line (packages/tauri-audio/cli) on
//! a Unix domain socket, a file in its own folder, as command_server.dart of the Flutter app. A Unix domain socket never
//! leaves the computer: no TCP, no port, no network (#58, docs/KONZEPT-SYNC.md). Every connection goes to the page
//! with the events below (command-server.ts answers it), as the channel «woodshed/commands» of the Flutter app on
//! Windows. macOS and Linux; Windows has no Unix domain sockets in Rust's standard library (open, docs/UMBAUPLAN-TAURI.md).
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::FileTypeExt;
// network-free: local unix socket (AF_UNIX only), bound to a file path, never TCP
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime, State};

#[path = "../../../../packages/tauri-audio/cli/src/socket.rs"]
pub mod socket;

/// Events of the page (packages/platform/src/tauri/tauri-command-connections.ts).
pub const OPEN_EVENT: &str = "cli-open";
pub const LINE_EVENT: &str = "cli-line";
pub const CLOSED_EVENT: &str = "cli-closed";

/// One line of a connection, without the newline.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Line {
    pub id: u64,
    pub text: String,
}

/// What happens on the socket, for the page.
pub trait Sink: Send + Sync + 'static {
    fn open(&self, id: u64);
    fn line(&self, line: Line);
    fn closed(&self, id: u64);
}

/// The open connections; the page writes and closes them by their id.
#[derive(Default)]
pub struct Connections {
    open: Mutex<HashMap<u64, UnixStream>>,
    next: AtomicU64,
    listening: Mutex<bool>,
}

impl Connections {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<u64, UnixStream>> {
        self.open.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// One line to the program; a program that went away is no error.
    pub fn write(&self, id: u64, text: &str) {
        if let Some(stream) = self.lock().get_mut(&id) {
            let _ = stream.write_all(format!("{text}\n").as_bytes());
        }
    }

    /// Ends the connection.
    pub fn close(&self, id: u64) {
        if let Some(stream) = self.lock().remove(&id) {
            let _ = stream.shutdown(std::net::Shutdown::Both);
        }
    }

    /// Connections that are open now.
    #[cfg(test)]
    pub fn count(&self) -> usize {
        self.lock().len()
    }
}

/// Opens the socket at `path`: a socket file left by an earlier run is replaced, any other file stays and the socket is
/// not opened. None if it cannot be opened (the app works without it).
pub fn bind(path: &Path) -> Option<UnixListener> {
    if path.as_os_str().len() > socket::MAX_SOCKET_PATH {
        eprintln!("Command line: socket path too long: {}", path.display());
        return None;
    }
    if let Ok(meta) = std::fs::symlink_metadata(path) {
        if !meta.file_type().is_socket() {
            eprintln!("Command line: {} is not a socket", path.display());
            return None;
        }
        let _ = std::fs::remove_file(path);
    }
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    // network-free: local unix socket, a file path, never TCP
    match UnixListener::bind(path) {
        Ok(listener) => Some(listener),
        Err(e) => {
            eprintln!("Command line: socket not available: {e}");
            None
        }
    }
}

/// Accepts the connections of `listener` until it fails; each one is read line by line on its own thread.
pub fn serve(listener: UnixListener, connections: Arc<Connections>, sink: Arc<dyn Sink>) {
    for stream in listener.incoming() {
        let Ok(stream) = stream else { continue };
        let Ok(reader) = stream.try_clone() else { continue };
        let id = connections.next.fetch_add(1, Ordering::Relaxed);
        connections.lock().insert(id, stream);
        sink.open(id);
        let sink = Arc::clone(&sink);
        std::thread::spawn(move || {
            for text in BufReader::new(reader).lines() {
                let Ok(text) = text else { break };
                sink.line(Line { id, text });
            }
            sink.closed(id);
        });
    }
}

/// The page, through the events of Tauri.
struct Page<R: Runtime>(AppHandle<R>);

impl<R: Runtime> Sink for Page<R> {
    fn open(&self, id: u64) {
        let _ = self.0.emit(OPEN_EVENT, id);
    }
    fn line(&self, line: Line) {
        let _ = self.0.emit(LINE_EVENT, line);
    }
    fn closed(&self, id: u64) {
        let _ = self.0.emit(CLOSED_EVENT, id);
    }
}

/// The socket file of this system.
pub fn socket_path() -> Option<PathBuf> {
    socket::socket_path(&socket::process_env)
}

/// Starts listening once the page hears the events (it asks only then); true while listening.
#[tauri::command]
pub fn cli_listen<R: Runtime>(app: AppHandle<R>, connections: State<'_, Arc<Connections>>) -> bool {
    let mut listening = connections.listening.lock().unwrap_or_else(|e| e.into_inner());
    if *listening {
        return true;
    }
    let Some(listener) = socket_path().as_deref().and_then(bind) else {
        return false;
    };
    let connections = Arc::clone(&connections);
    let sink: Arc<dyn Sink> = Arc::new(Page(app));
    std::thread::spawn(move || serve(listener, connections, sink));
    *listening = true;
    true
}

#[tauri::command]
pub fn cli_write(connections: State<'_, Arc<Connections>>, id: u64, text: String) {
    connections.write(id, &text);
}

#[tauri::command]
pub fn cli_close(connections: State<'_, Arc<Connections>>, id: u64) {
    connections.close(id);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;
    use std::sync::mpsc;
    use std::time::Duration;

    /// The events as messages.
    struct Events(Mutex<mpsc::Sender<String>>);

    impl Sink for Events {
        fn open(&self, id: u64) {
            let _ = self.0.lock().unwrap().send(format!("open {id}"));
        }
        fn line(&self, line: Line) {
            let _ = self.0.lock().unwrap().send(format!("line {} {}", line.id, line.text));
        }
        fn closed(&self, id: u64) {
            let _ = self.0.lock().unwrap().send(format!("closed {id}"));
        }
    }

    /// A short path: a socket path holds at most 103 bytes, the temp folder of macOS is long.
    fn short_path(tag: &str) -> PathBuf {
        PathBuf::from(format!("/tmp/wp_cli_{tag}_{}.sock", std::process::id()))
    }

    fn next(rx: &mpsc::Receiver<String>) -> String {
        rx.recv_timeout(Duration::from_secs(10)).expect("event")
    }

    /// #140/AK1, AK19: a call of the program goes to the page line by line; the page answers and closes.
    #[test]
    fn a_call_is_served_line_by_line() {
        let path = short_path("serve");
        let listener = bind(&path).expect("socket");
        let connections = Arc::new(Connections::default());
        let (tx, rx) = mpsc::channel();
        let c = Arc::clone(&connections);
        std::thread::spawn(move || serve(listener, c, Arc::new(Events(Mutex::new(tx)))));

        let mut program = UnixStream::connect(&path).unwrap();
        assert_eq!(next(&rx), "open 0");
        program
            .write_all(b"{\"version\":1,\"command\":\"play\"}\nstop\n")
            .unwrap();
        assert_eq!(next(&rx), "line 0 {\"version\":1,\"command\":\"play\"}");
        assert_eq!(next(&rx), "line 0 stop");
        assert_eq!(connections.count(), 1);
        connections.write(0, "err No title \"x\" in the library.");
        connections.write(0, "exit 1");
        connections.close(0);
        connections.close(0);
        connections.write(0, "gone");
        let mut answer = String::new();
        program.read_to_string(&mut answer).unwrap();
        assert_eq!(answer, "err No title \"x\" in the library.\nexit 1\n");
        assert_eq!(connections.count(), 0);
        assert_eq!(next(&rx), "closed 0");

        // a program that goes away (closed terminal) ends its connection for the page
        let second = UnixStream::connect(&path).unwrap();
        assert_eq!(next(&rx), "open 1");
        drop(second);
        assert_eq!(next(&rx), "closed 1");
        let _ = std::fs::remove_file(&path);
    }

    /// #140/AK16: a socket file left by an earlier run is replaced; another file stays, and no socket is opened.
    #[test]
    fn a_stale_socket_is_replaced_but_no_other_file() {
        let path = short_path("stale");
        let _ = std::fs::remove_file(&path);
        drop(UnixListener::bind(&path).unwrap()); // a crashed app leaves its socket file behind
        assert!(bind(&path).is_some());
        std::fs::remove_file(&path).unwrap();
        std::fs::write(&path, b"not a socket").unwrap();
        assert!(bind(&path).is_none());
        assert_eq!(std::fs::read(&path).unwrap(), b"not a socket");
        std::fs::remove_file(&path).unwrap();
    }

    /// #140: 103 bytes is the longest path that fits, 104 does not.
    #[test]
    fn no_socket_where_the_path_is_too_long() {
        let stem = format!("/tmp/wp{}_", std::process::id());
        let fits = format!("{stem}{}.sock", "x".repeat(socket::MAX_SOCKET_PATH - 5 - stem.len()));
        assert_eq!(fits.len(), 103);
        let listener = bind(Path::new(&fits));
        assert!(listener.is_some());
        drop(listener);
        let _ = std::fs::remove_file(&fits);
        assert!(bind(Path::new(&format!("{fits}x"))).is_none());
        assert_eq!(socket::MAX_SOCKET_PATH, 103);
    }

    /// The app and its program name the same file.
    #[test]
    fn the_socket_of_this_system() {
        if let Some(p) = socket_path() {
            assert!(p.to_string_lossy().ends_with(".sock"));
        }
    }
}
