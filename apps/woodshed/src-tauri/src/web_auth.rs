//! #54/AK1 (#177, M10): the sign-in window of the system (macOS, ASWebAuthenticationSession in native/web_auth.m), as the
//! channel «woodshed/webauth» of the Flutter app. The page opens it with the sign-in URL of the provider and gets the
//! redirect URL back (None if the user closed the window). Elsewhere there is none: Windows and Linux sign in through the
//! system browser and a receiver on 127.0.0.1 (loopback.rs).
use tauri::{AppHandle, Runtime};

/// The answer of a sign-in: the redirect URL, None if the window was closed, or an error text.
pub type Answer = Result<Option<String>, String>;

#[cfg(target_os = "macos")]
mod mac {
    use super::Answer;
    use std::ffi::{c_char, c_int, c_void, CStr, CString};
    use std::sync::mpsc::Sender;

    extern "C" {
        fn wp_web_auth_start(
            url: *const c_char,
            scheme: *const c_char,
            done: extern "C" fn(*mut c_void, *const c_char, *const c_char),
            context: *mut c_void,
        ) -> c_int;
        fn wp_web_auth_cancel();
    }

    /// Turns the arguments of `done` into an answer.
    pub fn answer(url: Option<&str>, error: Option<&str>) -> Answer {
        match (url, error) {
            (Some(url), _) => Ok(Some(url.to_string())),
            (None, None) => Ok(None),
            (None, Some(e)) => Err(e.to_string()),
        }
    }

    fn text<'a>(p: *const c_char) -> Option<&'a str> {
        // SAFETY: NULL or a NUL-terminated string that lives during the call of `done`.
        (!p.is_null()).then(|| unsafe { CStr::from_ptr(p) }.to_str().unwrap_or(""))
    }

    extern "C" fn done(context: *mut c_void, url: *const c_char, error: *const c_char) {
        // SAFETY: `context` is the box made in `start`; web_auth.m calls `done` once per started session.
        let tx = unsafe { Box::from_raw(context.cast::<Sender<Answer>>()) };
        let _ = tx.send(answer(text(url), text(error)));
    }

    /// Starts the sign-in window; on the main thread. The answer goes to `tx`.
    pub fn start(url: &str, scheme: &str, tx: Sender<Answer>) {
        let (Ok(url), Ok(scheme)) = (CString::new(url), CString::new(scheme)) else {
            let _ = tx.send(Err("URL or scheme with a NUL byte".into()));
            return;
        };
        let context = Box::into_raw(Box::new(tx)).cast::<c_void>();
        // SAFETY: valid C strings for the call; `done` gets `context` exactly once if the start succeeds.
        let started = unsafe { wp_web_auth_start(url.as_ptr(), scheme.as_ptr(), done, context) };
        if started != 0 {
            // SAFETY: not handed on: `done` will not be called
            let tx = unsafe { Box::from_raw(context.cast::<Sender<Answer>>()) };
            let reason = if started == -1 {
                "wrong URL or scheme"
            } else {
                "the sign-in window did not open"
            };
            let _ = tx.send(Err(reason.into()));
        }
    }

    pub fn cancel() {
        // SAFETY: no arguments; on the main thread.
        unsafe { wp_web_auth_cancel() }
    }
}

/// #54/AK1: opens the sign-in window with `url` and waits for the redirect to `scheme`.
#[tauri::command]
pub async fn web_auth_start<R: Runtime>(app: AppHandle<R>, url: String, scheme: String) -> Answer {
    #[cfg(target_os = "macos")]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        app.run_on_main_thread(move || mac::start(&url, &scheme, tx))
            .map_err(|e| e.to_string())?;
        tauri::async_runtime::spawn_blocking(move || rx.recv().unwrap_or(Ok(None)))
            .await
            .map_err(|e| e.to_string())?
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, url, scheme);
        Err("no sign-in window on this system".into())
    }
}

/// Closes a sign-in window that is still open; its start answers None.
#[tauri::command]
pub fn web_auth_cancel<R: Runtime>(app: AppHandle<R>) {
    #[cfg(target_os = "macos")]
    let _ = app.run_on_main_thread(mac::cancel);
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::mac::answer;

    /// #54/AK1: the redirect URL; a closed window is no error.
    #[test]
    fn answers_of_the_sign_in_window() {
        assert_eq!(
            answer(Some("com.example:/oauth?code=1"), None),
            Ok(Some("com.example:/oauth?code=1".into()))
        );
        assert_eq!(answer(None, None), Ok(None));
        assert_eq!(answer(None, Some("no answer")), Err("no answer".into()));
    }

    /// #54/AK1: a wrong URL or scheme is answered at once (no window).
    #[test]
    fn a_wrong_start_is_answered_at_once() {
        let (tx, rx) = std::sync::mpsc::channel();
        super::mac::start("x", "", tx);
        assert_eq!(rx.recv().unwrap(), Err("wrong URL or scheme".into()));
        let (tx, rx) = std::sync::mpsc::channel();
        super::mac::start("a\0b", "s", tx);
        assert_eq!(rx.recv().unwrap(), Err("URL or scheme with a NUL byte".into()));
    }
}
