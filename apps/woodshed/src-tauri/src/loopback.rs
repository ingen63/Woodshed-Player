//! #54, #161 (#177, M10): the receiver of the sign-in answer on Windows and Linux, as the HttpServer of
//! google_auth_desktop.dart: the system browser comes back to http://127.0.0.1:<free port>/ with the code of the provider.
//! Only the loopback address of this computer, only during a sign-in, only the one request whose `state` matches
//! (docs/KONZEPT-SYNC.md: no network without an account). macOS uses the sign-in window of the system instead (web_auth.rs).
use std::io::{BufRead, BufReader, Write};
// network-free exception: loopback only (127.0.0.1), during a sign-in, as the Flutter app
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// The open receiver of the running sign-in.
#[derive(Default)]
pub struct Receiver {
    open: Mutex<Option<(TcpListener, Arc<AtomicBool>)>>,
}

/// The path and query of the first line of an HTTP request («GET /?code=1&state=s HTTP/1.1»).
pub fn request_target(line: &str) -> Option<&str> {
    let mut parts = line.split_whitespace();
    (parts.next()? == "GET").then_some(())?;
    parts.next().filter(|t| t.starts_with('/'))
}

/// The value of `key` in the query of `target`, not decoded (the state is URL-safe).
pub fn query_value<'a>(target: &'a str, key: &str) -> Option<&'a str> {
    let (_, query) = target.split_once('?')?;
    query
        .split('&')
        .find_map(|pair| pair.strip_prefix(key)?.strip_prefix('='))
}

/// The page for the browser, with `text` escaped, as `_page` of google_auth_desktop.dart.
pub fn page(text: &str) -> String {
    let escaped = text
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;");
    format!(
        "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>Woodshed Player</title></head>\
         <body style=\"font-family:sans-serif;margin:3em\"><p>{escaped}</p></body></html>"
    )
}

/// Answers one request: the page for the matching state (and returns its target), 404 for any other.
fn answer(stream: TcpStream, state: &str, text: &str) -> Option<String> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut first = String::new();
    let mut reader = BufReader::new(stream);
    reader.read_line(&mut first).ok()?;
    let target = request_target(&first).map(str::to_string);
    let mine = target.as_deref().and_then(|t| query_value(t, "state")) == Some(state);
    let body = if mine { page(text) } else { String::new() };
    let status = if mine { "200 OK" } else { "404 Not Found" };
    let reply = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = reader.get_mut().write_all(reply.as_bytes());
    if mine {
        target
    } else {
        None
    }
}

impl Receiver {
    /// Opens the receiver on a free port of 127.0.0.1 (an open one is closed first); its port.
    pub fn open(&self) -> std::io::Result<u16> {
        self.close();
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        listener.set_nonblocking(true)?;
        let port = listener.local_addr()?.port();
        *self.open.lock().unwrap_or_else(|e| e.into_inner()) = Some((listener, Arc::new(AtomicBool::new(false))));
        Ok(port)
    }

    /// Waits up to `wait` for the request with `state` and answers it with a page showing `text`; its path and query,
    /// or None (closed, timed out, nothing open). Other requests get 404 and do not end the wait.
    pub fn wait(&self, state: &str, text: &str, wait: Duration) -> Option<String> {
        let (listener, closed) = {
            let open = self.open.lock().unwrap_or_else(|e| e.into_inner());
            let (l, c) = open.as_ref()?;
            (l.try_clone().ok()?, Arc::clone(c))
        };
        let until = Instant::now() + wait;
        while !closed.load(Ordering::Relaxed) && Instant::now() < until {
            match listener.accept() {
                Ok((stream, _)) => {
                    let _ = stream.set_nonblocking(false);
                    if let Some(target) = answer(stream, state, text) {
                        self.close();
                        return Some(target);
                    }
                }
                Err(_) => std::thread::sleep(Duration::from_millis(50)),
            }
        }
        None
    }

    /// Closes the receiver; a running wait ends with None.
    pub fn close(&self) {
        if let Some((_, closed)) = self.open.lock().unwrap_or_else(|e| e.into_inner()).take() {
            closed.store(true, Ordering::Relaxed);
        }
    }
}

/// #54: opens the receiver; its port for the redirect URI http://127.0.0.1:<port>/.
#[tauri::command]
pub fn loopback_open(receiver: tauri::State<'_, Arc<Receiver>>) -> Result<u16, String> {
    receiver.open().map_err(|e| e.to_string())
}

/// #54: waits for the answer of the browser (at most `wait_ms`); its path and query, or None.
#[tauri::command]
pub async fn loopback_wait(
    receiver: tauri::State<'_, Arc<Receiver>>,
    state: String,
    text: String,
    wait_ms: u64,
) -> Result<Option<String>, String> {
    let receiver = Arc::clone(&receiver);
    tauri::async_runtime::spawn_blocking(move || receiver.wait(&state, &text, Duration::from_millis(wait_ms)))
        .await
        .map_err(|e| e.to_string())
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

    fn get(port: u16, target: &str) -> String {
        let mut s = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).unwrap();
        s.write_all(format!("GET {target} HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n").as_bytes())
            .unwrap();
        let mut reply = String::new();
        s.read_to_string(&mut reply).unwrap();
        reply
    }

    #[test]
    fn the_target_and_the_state_of_a_request() {
        assert_eq!(
            request_target("GET /?code=1&state=s HTTP/1.1\r\n"),
            Some("/?code=1&state=s")
        );
        assert_eq!(request_target("POST / HTTP/1.1"), None);
        assert_eq!(request_target("GET http://x/ HTTP/1.1"), None);
        assert_eq!(request_target(""), None);
        assert_eq!(query_value("/?code=1&state=s", "state"), Some("s"));
        assert_eq!(query_value("/?code=1&xstate=s", "state"), None);
        assert_eq!(query_value("/?code=1", "state"), None);
        assert_eq!(query_value("/", "state"), None);
    }

    #[test]
    fn the_page_escapes_its_text() {
        assert!(page("a <b> & \"c\" 'd'").contains("<p>a &lt;b&gt; &amp; &quot;c&quot; &#39;d&#39;</p>"));
        assert!(page("").starts_with("<!DOCTYPE html>"));
    }

    /// #54/AK1, #161: only the request with the state of this sign-in ends the wait; others get 404.
    #[test]
    fn only_the_matching_answer_counts() {
        let receiver = Arc::new(Receiver::default());
        let port = receiver.open().unwrap();
        let r = Arc::clone(&receiver);
        let waiting = std::thread::spawn(move || r.wait("s1", "Done <now>", Duration::from_secs(10)));
        let foreign = get(port, "/?code=9&state=other");
        assert!(foreign.starts_with("HTTP/1.1 404"));
        let reply = get(port, "/?code=4%2F1&state=s1");
        assert!(reply.starts_with("HTTP/1.1 200 OK"));
        assert!(reply.contains("<p>Done &lt;now&gt;</p>"));
        assert_eq!(waiting.join().unwrap(), Some("/?code=4%2F1&state=s1".to_string()));
        // closed after the answer
        assert!(TcpStream::connect((Ipv4Addr::LOCALHOST, port)).is_err());
        assert_eq!(receiver.wait("s1", "", Duration::from_millis(10)), None);
    }

    /// A cancelled sign-in or no answer in time ends the wait with None.
    #[test]
    fn closed_or_too_late() {
        let receiver = Arc::new(Receiver::default());
        receiver.open().unwrap();
        assert_eq!(receiver.wait("s", "", Duration::from_millis(100)), None);
        let r = Arc::clone(&receiver);
        let waiting = std::thread::spawn(move || r.wait("s", "", Duration::from_secs(10)));
        std::thread::sleep(Duration::from_millis(100));
        receiver.close();
        assert_eq!(waiting.join().unwrap(), None);
    }
}
