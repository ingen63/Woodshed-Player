// Throwaway prototype of M1 (#168): a Tauri window that plays a generated test file through the native
// C++ core (only load, play, set_rate, set_loop, position) and reports measurements as lines
// «BENCH <name> <json>» on stdout (tools/spike_bench.py). Not shipped.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::ffi::{c_char, c_double, c_int, c_longlong, CString};
use std::io::Write;
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[repr(C)]
struct WpPlayer {
    _private: [u8; 0],
}

extern "C" {
    fn wp_create() -> *mut WpPlayer;
    fn wp_load(p: *mut WpPlayer, path: *const c_char) -> c_int;
    fn wp_play(p: *mut WpPlayer);
    fn wp_pause(p: *mut WpPlayer);
    fn wp_seek(p: *mut WpPlayer, seconds: c_double);
    fn wp_set_rate(p: *mut WpPlayer, rate: c_double);
    fn wp_set_loop(p: *mut WpPlayer, a: c_double, b: c_double);
    fn wp_position(p: *mut WpPlayer) -> c_double;
    fn wp_loop_passes(p: *mut WpPlayer) -> c_longlong;
}

struct Core(*mut WpPlayer);
// The C-API may be called from any thread (wp_core.h); wp_create/wp_destroy only in main.
unsafe impl Send for Core {}
unsafe impl Sync for Core {}

struct State(Mutex<Core>);

fn epoch_ms() -> f64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs_f64() * 1000.0).unwrap_or(0.0)
}

fn report(name: &str, json: &str) {
    let mut out = std::io::stdout().lock();
    let _ = writeln!(out, "BENCH {name} {json}");
    let _ = out.flush();
}

/// A 30 s stereo sine (440 Hz, 44.1 kHz, 16 bit) in the temp folder; generated, no foreign audio.
#[tauri::command]
fn test_file() -> Result<String, String> {
    let rate = 44_100u32;
    let frames = rate * 30;
    let mut data = Vec::with_capacity(44 + frames as usize * 4);
    let bytes = frames * 4;
    data.extend_from_slice(b"RIFF");
    data.extend_from_slice(&(36 + bytes).to_le_bytes());
    data.extend_from_slice(b"WAVEfmt ");
    data.extend_from_slice(&16u32.to_le_bytes());
    data.extend_from_slice(&1u16.to_le_bytes());
    data.extend_from_slice(&2u16.to_le_bytes());
    data.extend_from_slice(&rate.to_le_bytes());
    data.extend_from_slice(&(rate * 4).to_le_bytes());
    data.extend_from_slice(&4u16.to_le_bytes());
    data.extend_from_slice(&16u16.to_le_bytes());
    data.extend_from_slice(b"data");
    data.extend_from_slice(&bytes.to_le_bytes());
    for i in 0..frames {
        let v = (0.3 * (2.0 * std::f64::consts::PI * 440.0 * i as f64 / rate as f64).sin() * 32767.0) as i16;
        data.extend_from_slice(&v.to_le_bytes());
        data.extend_from_slice(&v.to_le_bytes());
    }
    let path = std::env::temp_dir().join("wp-spike-sine.wav");
    std::fs::write(&path, data).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().into_owned())
}

#[tauri::command]
fn load(state: tauri::State<State>, path: String) -> Result<i32, String> {
    let c = CString::new(path).map_err(|e| e.to_string())?;
    let core = state.0.lock().unwrap();
    Ok(unsafe { wp_load(core.0, c.as_ptr()) })
}

#[tauri::command]
fn play(state: tauri::State<State>) {
    unsafe { wp_play(state.0.lock().unwrap().0) }
}

#[tauri::command]
fn pause(state: tauri::State<State>) {
    unsafe { wp_pause(state.0.lock().unwrap().0) }
}

#[tauri::command]
fn seek(state: tauri::State<State>, seconds: f64) {
    unsafe { wp_seek(state.0.lock().unwrap().0, seconds) }
}

#[tauri::command]
fn set_rate(state: tauri::State<State>, rate: f64) {
    unsafe { wp_set_rate(state.0.lock().unwrap().0, rate) }
}

#[tauri::command]
fn set_loop(state: tauri::State<State>, a: f64, b: f64) {
    unsafe { wp_set_loop(state.0.lock().unwrap().0, a, b) }
}

/// Position and loop passes in one call (the UI polls them together).
#[tauri::command]
fn position(state: tauri::State<State>) -> (f64, i64) {
    let core = state.0.lock().unwrap();
    unsafe { (wp_position(core.0), wp_loop_passes(core.0)) }
}

/// Seconds of the long run: WP_BENCH_SECONDS, 0 = no measurement (interactive).
#[tauri::command]
fn bench_seconds() -> f64 {
    std::env::var("WP_BENCH_SECONDS").ok().and_then(|v| v.parse().ok()).unwrap_or(0.0)
}

/// The page is shown and the core is ready.
#[tauri::command]
fn ready() {
    report("ready", &format!("{{\"epochMs\":{:.0}}}", epoch_ms()));
}

#[tauri::command]
fn bench_done(app: tauri::AppHandle, json: String) {
    report("result", &json);
    app.exit(0);
}

fn main() {
    let started = Instant::now();
    report("start", &format!("{{\"epochMs\":{:.0}}}", epoch_ms()));
    let core = unsafe { wp_create() };
    if core.is_null() {
        eprintln!("wp_create failed");
        std::process::exit(1);
    }
    report("core", &format!("{{\"ms\":{:.1}}}", started.elapsed().as_secs_f64() * 1000.0));
    let limit = bench_seconds();
    if limit > 0.0 {
        // Watchdog: a hanging run ends with an error instead of blocking CI.
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs_f64(limit + 120.0));
            eprintln!("spike: no result in time");
            std::process::exit(3);
        });
    }
    tauri::Builder::default()
        .manage(State(Mutex::new(Core(core))))
        .invoke_handler(tauri::generate_handler![
            test_file, load, play, pause, seek, set_rate, set_loop, position, bench_seconds, ready,
            bench_done
        ])
        .run(tauri::generate_context!())
        .expect("tauri");
}
