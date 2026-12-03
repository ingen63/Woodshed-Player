//! #130 (#176, M9): the window keeps its size and place between starts, as the Flutter app (MainFlutterWindow.swift,
//! `setFrameAutosaveName`). The frame (logical pixels) lives in a file of the app's data folder; a frame whose title bar
//! is on no screen any more (screen removed) is not used, and the window starts centred as on the first start.
use std::path::Path;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Runtime, WebviewWindow, Window};

use crate::platform::Platform;

/// The file in the data folder of the app.
pub const FILE: &str = "window-frame.json";

/// Height of the strip at the top of the window that must be on a screen (the title bar).
const TITLE_BAR: f64 = 28.0;

/// Place and size in logical pixels.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Frame {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Frame {
    fn holds(&self, x: f64, y: f64) -> bool {
        x >= self.x && x < self.x + self.width && y >= self.y && y < self.y + self.height
    }

    fn valid(&self) -> bool {
        [self.x, self.y, self.width, self.height].iter().all(|v| v.is_finite()) && self.width > 0.0 && self.height > 0.0
    }
}

/// The saved frame on the screen that shows the middle of its title bar, at least `min` and at most that screen;
/// None if no screen shows it.
pub fn restored(saved: Frame, screens: &[Frame], min: (f64, f64)) -> Option<Frame> {
    let screen = screens
        .iter()
        .find(|s| s.holds(saved.x + saved.width / 2.0, saved.y + TITLE_BAR / 2.0))?;
    let width = saved.width.min(screen.width).max(min.0);
    let height = saved.height.min(screen.height).max(min.1);
    let x = saved.x.min(screen.x + screen.width - width).max(screen.x);
    let y = saved.y.min(screen.y + screen.height - height).max(screen.y);
    Some(Frame { x, y, width, height })
}

/// The frame in `bytes`; None for anything else.
pub fn parse(bytes: &[u8]) -> Option<Frame> {
    serde_json::from_slice::<Frame>(bytes).ok().filter(Frame::valid)
}

/// The last frame of the window, written when the app ends.
#[derive(Default)]
pub struct Tracker(Mutex<Option<Frame>>);

impl Tracker {
    /// Notes the frame of `window` (not while minimized or in full screen).
    pub fn note<R: Runtime>(&self, window: &Window<R>) {
        if window.is_minimized().unwrap_or(true) || window.is_fullscreen().unwrap_or(true) {
            return;
        }
        let (Ok(scale), Ok(at), Ok(size)) = (window.scale_factor(), window.outer_position(), window.inner_size())
        else {
            return;
        };
        let at = at.to_logical::<f64>(scale);
        let size = size.to_logical::<f64>(scale);
        *self.0.lock().unwrap_or_else(|e| e.into_inner()) = Some(Frame {
            x: at.x,
            y: at.y,
            width: size.width,
            height: size.height,
        });
    }

    /// Writes the last frame into `dir`; nothing noted, nothing written.
    pub fn save(&self, dir: &Path) {
        if let Some(frame) = *self.0.lock().unwrap_or_else(|e| e.into_inner()) {
            if let Ok(json) = serde_json::to_vec(&frame) {
                let _ = std::fs::write(dir.join(FILE), json);
            }
        }
    }
}

/// Puts `window` where it was when the app last ended (read from `dir`), if a screen still shows it.
pub fn restore<R: Runtime>(window: &WebviewWindow<R>, dir: &Path, min: (f64, f64)) {
    let Some(saved) = std::fs::read(dir.join(FILE)).ok().as_deref().and_then(parse) else {
        return;
    };
    let screens: Vec<Frame> = window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let area = m.work_area();
            let at = area.position.to_logical::<f64>(m.scale_factor());
            let size = area.size.to_logical::<f64>(m.scale_factor());
            Frame {
                x: at.x,
                y: at.y,
                width: size.width,
                height: size.height,
            }
        })
        .collect();
    if let Some(f) = restored(saved, &screens, min) {
        let _ = window.set_size(LogicalSize::new(f.width, f.height));
        let _ = window.set_position(LogicalPosition::new(f.x, f.y));
    }
}

/// #130: the main window where it was when the app last ended; called once at the start.
pub fn restore_main<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        restore(&window, &app.state::<Platform>().support, (1010.0, 650.0));
    }
}

/// #130: writes the last frame of the main window (it closes, or the app ends).
pub fn save_main<R: Runtime>(app: &AppHandle<R>) {
    app.state::<Tracker>().save(&app.state::<Platform>().support);
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Frame = Frame {
        x: 0.0,
        y: 25.0,
        width: 1440.0,
        height: 875.0,
    };
    const RIGHT: Frame = Frame {
        x: 1440.0,
        y: 0.0,
        width: 1920.0,
        height: 1080.0,
    };
    const MIN: (f64, f64) = (1010.0, 650.0);

    fn frame(x: f64, y: f64, width: f64, height: f64) -> Frame {
        Frame { x, y, width, height }
    }

    /// #130: a frame that fits stays as it was, on either screen.
    #[test]
    fn a_frame_on_a_screen_stays() {
        let saved = frame(100.0, 60.0, 1100.0, 700.0);
        assert_eq!(restored(saved, &[SCREEN, RIGHT], MIN), Some(saved));
        let right = frame(1600.0, 40.0, 1200.0, 900.0);
        assert_eq!(restored(right, &[SCREEN, RIGHT], MIN), Some(right));
    }

    /// #130: the screen it was on is gone: the window starts centred (no saved frame).
    #[test]
    fn no_frame_where_no_screen_shows_its_title_bar() {
        assert_eq!(restored(frame(1600.0, 40.0, 1200.0, 900.0), &[SCREEN], MIN), None);
        // the middle of the title bar above the screen
        assert_eq!(restored(frame(100.0, 0.0, 1100.0, 700.0), &[SCREEN], MIN), None);
        assert_eq!(restored(frame(100.0, 60.0, 1100.0, 700.0), &[], MIN), None);
    }

    /// #130/AK3: at least the minimum size, at most the screen; moved onto the screen.
    #[test]
    fn kept_within_the_screen_and_the_minimum() {
        assert_eq!(
            restored(frame(-200.0, 30.0, 500.0, 300.0), &[SCREEN], MIN),
            Some(frame(0.0, 30.0, 1010.0, 650.0))
        );
        assert_eq!(
            restored(frame(-600.0, 400.0, 3000.0, 2000.0), &[SCREEN], MIN),
            Some(frame(0.0, 25.0, 1440.0, 875.0))
        );
        assert_eq!(
            restored(frame(600.0, 500.0, 1100.0, 700.0), &[SCREEN], MIN),
            Some(frame(340.0, 200.0, 1100.0, 700.0))
        );
    }

    #[test]
    fn only_a_whole_frame_is_read() {
        let saved = frame(1.5, 2.0, 1100.0, 700.0);
        assert_eq!(parse(&serde_json::to_vec(&saved).unwrap()), Some(saved));
        assert_eq!(parse(b"{\"x\":1,\"y\":2,\"width\":0,\"height\":700}"), None);
        assert_eq!(parse(b"{\"x\":1,\"y\":2,\"width\":10,\"height\":-1}"), None);
        assert_eq!(parse(b"{\"x\":1,\"y\":2,\"width\":10}"), None);
        assert_eq!(parse(b"not json"), None);
    }

    #[test]
    fn written_and_read_again() {
        let dir = std::env::temp_dir().join(format!("wp_frame_{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let tracker = Tracker::default();
        tracker.save(&dir); // nothing noted
        assert!(!dir.join(FILE).exists());
        *tracker.0.lock().unwrap() = Some(frame(10.0, 40.0, 1100.0, 700.0));
        tracker.save(&dir);
        assert_eq!(
            parse(&std::fs::read(dir.join(FILE)).unwrap()),
            Some(frame(10.0, 40.0, 1100.0, 700.0))
        );
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
