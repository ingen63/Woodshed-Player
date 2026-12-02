//! #171/AK2: position, level and loading progress for the page, as the timer of app/lib/player/player_service.dart
//! (#15/AK2): it ticks every 33 ms only while something runs (playing, loading, metronome, recording) and once more
//! after; a command wakes it. The page gets the state over a Channel (`subscribe`).
use std::sync::{Arc, Condvar, Mutex};
use std::thread;
use std::time::Duration;

/// Period of the ticks, as `PlayerService.defaultTick`.
pub const TICK: Duration = Duration::from_millis(33);

/// Wait after a command before reading the state: the core applies commands with its next audio block (10 ms on the
/// null device, a few ms on devices; packages/test-kit/contract/audio-core.json), so the page does not get the state
/// from before the command.
pub const SETTLE: Duration = Duration::from_millis(15);

/// State of a running take (#113, #140).
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RecState {
    pub seconds: f64,
    pub kept_seconds: f64,
    /// Peak level since the last tick, 0–1.
    pub level: f32,
    pub gate: i32,
    pub only_silence: bool,
}

/// What the page shows of the core.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoreState {
    /// Commands that changed the state so far (`Audio::changed`), read before the rest: the page takes a state only
    /// once it holds all of its own commands (as `ack` of the web core).
    pub commands: u64,
    pub position: f64,
    pub duration: f64,
    pub playing: bool,
    pub load_state: i32,
    pub load_progress: f64,
    pub loop_passes: i64,
    pub metro_running: bool,
    pub metro_bpm: i32,
    /// Only while a take runs.
    pub recording: Option<RecState>,
}

impl CoreState {
    /// Whether the next tick follows: something changes on its own.
    pub fn running(&self) -> bool {
        self.playing
            || self.load_state == crate::ffi::WP_LOAD_RUNNING as i32
            || self.metro_running
            || self.recording.is_some()
    }
}

/// Where the state comes from (the player of the core; a stand-in in tests).
pub trait Source: Send + Sync + 'static {
    fn snapshot(&self) -> CoreState;
}

/// Where the state goes (the Channel of the page; a closure in tests).
pub type Sink = Box<dyn Fn(CoreState) + Send>;

#[derive(Default)]
struct Shared {
    sink: Option<Sink>,
    woken: bool,
    stopped: bool,
}

/// The ticking thread; ends with `stop` or when dropped.
pub struct Ticker {
    shared: Arc<(Mutex<Shared>, Condvar)>,
    thread: Option<thread::JoinHandle<()>>,
}

impl Ticker {
    pub fn start(source: Arc<dyn Source>, period: Duration, settle: Duration) -> Self {
        let shared = Arc::new((Mutex::new(Shared::default()), Condvar::new()));
        let inner = Arc::clone(&shared);
        let thread = thread::Builder::new()
            .name("wp-ticker".into())
            .spawn(move || run(&inner, source.as_ref(), period, settle))
            .expect("the ticker thread could not start");
        Ticker {
            shared,
            thread: Some(thread),
        }
    }

    /// The page that gets the state from now on; it gets one at once.
    pub fn subscribe(&self, sink: Sink) {
        let (lock, wake) = &*self.shared;
        let mut s = lock.lock().unwrap_or_else(|e| e.into_inner());
        s.sink = Some(sink);
        s.woken = true;
        wake.notify_one();
    }

    /// A command changed the state: tick (again).
    pub fn wake(&self) {
        let (lock, wake) = &*self.shared;
        lock.lock().unwrap_or_else(|e| e.into_inner()).woken = true;
        wake.notify_one();
    }

    pub fn stop(&mut self) {
        {
            let (lock, wake) = &*self.shared;
            lock.lock().unwrap_or_else(|e| e.into_inner()).stopped = true;
            wake.notify_one();
        }
        if let Some(t) = self.thread.take() {
            let _ = t.join();
        }
    }
}

impl Drop for Ticker {
    fn drop(&mut self) {
        self.stop();
    }
}

fn run(shared: &(Mutex<Shared>, Condvar), source: &dyn Source, period: Duration, settle: Duration) {
    let (lock, wake) = shared;
    let mut running = false;
    loop {
        let woken = {
            let mut s = lock.lock().unwrap_or_else(|e| e.into_inner());
            while !s.stopped && (s.sink.is_none() || !(running || s.woken)) {
                s = wake.wait(s).unwrap_or_else(|e| e.into_inner());
            }
            if s.stopped {
                return;
            }
            std::mem::take(&mut s.woken)
        };
        if woken {
            thread::sleep(settle);
        }
        let state = source.snapshot();
        running = state.running();
        let s = lock.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(sink) = &s.sink {
            sink(state);
        }
        // Until the next tick; `stop` ends the wait at once.
        let _ = wake
            .wait_timeout_while(s, period, |s| !s.stopped)
            .unwrap_or_else(|e| e.into_inner());
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc;

    struct Fake(AtomicBool);

    impl Source for Fake {
        fn snapshot(&self) -> CoreState {
            CoreState {
                commands: 0,
                position: 0.0,
                duration: 0.0,
                playing: self.0.load(Ordering::SeqCst),
                load_state: 0,
                load_progress: 0.0,
                loop_passes: 0,
                metro_running: false,
                metro_bpm: 120,
                recording: None,
            }
        }
    }

    fn state() -> CoreState {
        Fake(AtomicBool::new(false)).snapshot()
    }

    /// #171/AK2: ticks only while something runs, once more after, and again when woken.
    #[test]
    fn ticks_while_running_and_once_after() {
        let fake = Arc::new(Fake(AtomicBool::new(false)));
        let mut ticker = Ticker::start(fake.clone(), Duration::from_millis(2), Duration::ZERO);
        let (tx, rx) = mpsc::channel();
        ticker.subscribe(Box::new(move |s| tx.send(s.playing).unwrap()));
        assert!(!rx.recv_timeout(Duration::from_secs(2)).unwrap()); // at once on subscribe
        assert!(rx.recv_timeout(Duration::from_millis(100)).is_err()); // idle: no ticks
        fake.0.store(true, Ordering::SeqCst);
        ticker.wake();
        for _ in 0..5 {
            assert!(rx.recv_timeout(Duration::from_secs(2)).unwrap()); // ticks while playing
        }
        fake.0.store(false, Ordering::SeqCst);
        // the tick after the end reports it, then nothing more
        while rx.recv_timeout(Duration::from_secs(2)).unwrap() {}
        assert!(rx.recv_timeout(Duration::from_millis(100)).is_err());
        ticker.stop();
    }

    /// #171/AK2: after a command the state is read only once the core has applied it (SETTLE).
    #[test]
    fn reads_the_state_after_a_command_settles() {
        struct Later(std::time::Instant, AtomicBool);
        impl Source for Later {
            fn snapshot(&self) -> CoreState {
                // «applied» only 50 ms after the command
                let applied = self.1.load(Ordering::SeqCst) && self.0.elapsed() >= Duration::from_millis(50);
                CoreState {
                    playing: applied,
                    ..state()
                }
            }
        }
        let later = Arc::new(Later(std::time::Instant::now(), AtomicBool::new(false)));
        let mut ticker = Ticker::start(later.clone(), Duration::from_secs(60), Duration::from_millis(80));
        let (tx, rx) = mpsc::channel();
        later.1.store(true, Ordering::SeqCst);
        ticker.subscribe(Box::new(move |s| tx.send(s.playing).unwrap()));
        assert!(rx.recv_timeout(Duration::from_secs(2)).unwrap());
        ticker.stop();
        assert_eq!((SETTLE, TICK), (Duration::from_millis(15), Duration::from_millis(33)));
    }

    /// #171/AK2: what counts as running.
    #[test]
    fn running_states() {
        assert!(!state().running());
        assert!(CoreState {
            playing: true,
            ..state()
        }
        .running());
        assert!(CoreState {
            load_state: crate::ffi::WP_LOAD_RUNNING as i32,
            ..state()
        }
        .running());
        assert!(!CoreState {
            load_state: crate::ffi::WP_LOAD_READY as i32,
            ..state()
        }
        .running());
        assert!(CoreState {
            metro_running: true,
            ..state()
        }
        .running());
        let rec = RecState {
            seconds: 1.0,
            kept_seconds: 1.0,
            level: 0.5,
            gate: 0,
            only_silence: false,
        };
        assert!(CoreState {
            recording: Some(rec),
            ..state()
        }
        .running());
    }

    /// #171/AK2: the state reaches the page as camelCase JSON.
    #[test]
    fn state_as_json() {
        let json = serde_json::to_value(state()).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "commands": 0, "position": 0.0, "duration": 0.0, "playing": false, "loadState": 0, "loadProgress": 0.0,
                "loopPasses": 0, "metroRunning": false, "metroBpm": 120, "recording": null
            })
        );
    }
}
