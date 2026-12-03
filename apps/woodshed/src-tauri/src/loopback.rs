//! #54, #161 (#177, M10): the receiver of the sign-in answer on Windows and Linux, as the HttpServer of
//! google_auth_desktop.dart: the system browser comes back to http://127.0.0.1:<free port>/ with the code of the provider.
//! Only the loopback address of this computer and only during a sign-in (docs/KONZEPT-SYNC.md: no network without an
//! account). The page decides which request is the answer (LoopbackServer of packages/sync/src/google): it takes the
//! requests one by one and answers each. macOS uses the sign-in window of the system instead (web_auth.rs).
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
// network-free exception: loopback only (127.0.0.1), during a sign-in, as the Flutter app
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;

/// A request of the browser: its id (for the answer) and its path and query.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct Request {
    pub id: u64,
    pub target: String,
}

/// The open receiver of the running sign-in and the requests waiting for their answer.
#[derive(Default)]
pub struct Receiver {
    open: Mutex<Option<(TcpListener, Arc<AtomicBool>)>>,
    waiting: Mutex<HashMap<u64, TcpStream>>,
    next_id: AtomicU64,
}

/// The path and query of the first line of an HTTP request («GET /?code=1&state=s HTTP/1.1»).
pub fn request_target(line: &str) -> Option<&str> {
    let mut parts = line.split_whitespace();
    (parts.next()? == "GET").then_some(())?;
    parts.next().filter(|t| t.starts_with('/'))
}

/// The reason phrase of the statuses the page sends.
fn reason(status: u16) -> &'static str {
    match status {
        200 => "OK",
        404 => "Not Found",
        _ => "",
    }
}

impl Receiver {
    fn lock_waiting(&self) -> std::sync::MutexGuard<'_, HashMap<u64, TcpStream>> {
        self.waiting.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Opens the receiver on a free port of 127.0.0.1 (an open one is closed first); its port.
    pub fn open(&self) -> std::io::Result<u16> {
        self.close();
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        listener.set_nonblocking(true)?;
        let port = listener.local_addr()?.port();
        *self.open.lock().unwrap_or_else(|e| e.into_inner()) = Some((listener, Arc::new(AtomicBool::new(false))));
        Ok(port)
    }

    /// The next request of the browser; None once the receiver is closed (or none is open). A connection without a
    /// GET line is closed and skipped.
    pub fn next(&self) -> Option<Request> {
        let (listener, closed) = {
            let open = self.open.lock().unwrap_or_else(|e| e.into_inner());
            let (l, c) = open.as_ref()?;
            (l.try_clone().ok()?, Arc::clone(c))
        };
        while !closed.load(Ordering::Relaxed) {
            let Ok((stream, _)) = listener.accept() else {
                std::thread::sleep(Duration::from_millis(50));
                continue;
            };
            let _ = stream.set_nonblocking(false);
            let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
            let mut first = String::new();
            let Ok(reader) = stream.try_clone() else { continue };
            if BufReader::new(reader).read_line(&mut first).is_err() {
                continue;
            }
            let Some(target) = request_target(&first) else { continue };
            let id = self.next_id.fetch_add(1, Ordering::Relaxed);
            self.lock_waiting().insert(id, stream);
            return Some(Request {
                id,
                target: target.to_string(),
            });
        }
        None
    }

    /// Answers request `id` with `status` and the page `html`, and ends it.
    pub fn respond(&self, id: u64, status: u16, html: &str) {
        if let Some(mut stream) = self.lock_waiting().remove(&id) {
            let reply = format!(
                "HTTP/1.1 {status} {}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{html}",
                reason(status),
                html.len()
            );
            let _ = stream.write_all(reply.as_bytes());
            let _ = stream.shutdown(std::net::Shutdown::Both);
        }
    }

    /// Closes the receiver and every request still open; a waiting `next` ends with None.
    pub fn close(&self) {
        if let Some((_, closed)) = self.open.lock().unwrap_or_else(|e| e.into_inner()).take() {
            closed.store(true, Ordering::Relaxed);
        }
        for (_, stream) in self.lock_waiting().drain() {
            let _ = stream.shutdown(std::net::Shutdown::Both);
        }
    }
}

/// #54: opens the receiver; its port for the redirect URI http://127.0.0.1:<port>/.
#[tauri::command]
pub fn loopback_open(receiver: tauri::State<'_, Arc<Receiver>>) -> Result<u16, String> {
    receiver.open().map_err(|e| e.to_string())
}

/// #54: the next request of the browser, or None once closed.
#[tauri::command]
pub async fn loopback_next(receiver: tauri::State<'_, Arc<Receiver>>) -> Result<Option<Request>, String> {
    let receiver = Arc::clone(&receiver);
    tauri::async_runtime::spawn_blocking(move || receiver.next())
        .await
        .map_err(|e| e.to_string())
}

/// #54: answers a request of the browser.
#[tauri::command]
pub fn loopback_respond(receiver: tauri::State<'_, Arc<Receiver>>, id: u64, status: u16, html: String) {
    receiver.respond(id, status, &html);
}

/// #54: ends the sign-in (cancelled, or done).
#[tauri::command]
pub fn loopback_close(receiver: tauri::State<'_, Arc<Receiver>>) {
    receiver.close();
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    fn get(port: u16, target: &str) -> std::thread::JoinHandle<String> {
        let target = target.to_string();
        std::thread::spawn(move || {
            let mut s = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
            s.write_all(format!("GET {target} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").as_bytes())
                .unwrap();
            let mut reply = String::new();
            let _ = s.read_to_string(&mut reply);
            reply
        })
    }

    #[test]
    fn the_target_of_a_request() {
        assert_eq!(
            request_target("GET /?code=1&state=s HTTP/1.1\r\n"),
            Some("/?code=1&state=s")
        );
        assert_eq!(request_target("POST / HTTP/1.1"), None);
        assert_eq!(request_target("GET http://x/ HTTP/1.1"), None);
        assert_eq!(request_target(""), None);
        assert_eq!(reason(200), "OK");
        assert_eq!(reason(404), "Not Found");
        assert_eq!(reason(500), "");
    }

    /// #54/AK1, #161: the requests come one by one and get the answer the page gives.
    #[test]
    fn requests_one_by_one_with_their_answers() {
        let receiver = Receiver::default();
        let port = receiver.open().unwrap();
        let first = get(port, "/favicon.ico");
        let r = receiver.next().unwrap();
        assert_eq!(r.target, "/favicon.ico");
        receiver.respond(r.id, 404, "");
        assert!(first.join().unwrap().starts_with("HTTP/1.1 404 Not Found\r\n"));
        let second = get(port, "/?code=4%2F1&state=s1");
        let r = receiver.next().unwrap();
        assert_eq!(
            r,
            Request {
                id: 1,
                target: "/?code=4%2F1&state=s1".into()
            }
        );
        receiver.respond(r.id, 200, "<p>Done</p>");
        let reply = second.join().unwrap();
        assert!(reply.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(reply.contains("Content-Length: 11\r\n"));
        assert!(reply.ends_with("\r\n\r\n<p>Done</p>"));
        receiver.respond(r.id, 200, "again"); // answered already: nothing
        receiver.close();
        assert!(receiver.next().is_none());
        assert!(TcpStream::connect((Ipv4Addr::LOCALHOST, port)).is_err());
    }

    /// Closing ends a waiting `next` and the requests still open.
    #[test]
    fn closing_ends_everything() {
        let receiver = Arc::new(Receiver::default());
        let port = receiver.open().unwrap();
        let open = get(port, "/x");
        let r = receiver.next().unwrap();
        let waiting = {
            let receiver = Arc::clone(&receiver);
            std::thread::spawn(move || receiver.next())
        };
        std::thread::sleep(Duration::from_millis(100));
        receiver.close();
        assert_eq!(waiting.join().unwrap(), None);
        assert_eq!(open.join().unwrap(), "");
        receiver.respond(r.id, 200, "late");
        assert!(Receiver::default().next().is_none());
    }
}
