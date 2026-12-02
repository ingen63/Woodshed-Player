//! #171: safe Rust over the C-API of the core (src/ffi.rs). All functions of the C-API may be called from any
//! thread except wp_create/wp_destroy (wp_core.h), so `Player` is Send and Sync; it is created and dropped once.
use std::ffi::{c_int, CStr, CString};
use std::path::Path;
use std::ptr::NonNull;
use std::sync::atomic::{AtomicI32, AtomicU64, Ordering};

use crate::ffi;

/// Error code of the core (`WP_ERR_*` or, for recording, `WP_REC_ERR_*`); always < 0.
pub type Code = i32;

pub const OK: Code = ffi::WP_OK as Code;
pub const ERR_INVALID_ARGUMENT: Code = ffi::WP_ERR_INVALID_ARGUMENT;
pub const ERR_OUT_OF_MEMORY: Code = ffi::WP_ERR_OUT_OF_MEMORY;

/// A path for the C-API; an inner NUL byte is an invalid argument.
fn c_path(path: &Path) -> Result<CString, Code> {
    CString::new(path.to_string_lossy().as_bytes()).map_err(|_| ERR_INVALID_ARGUMENT)
}

fn result(code: c_int) -> Result<(), Code> {
    if code == OK {
        Ok(())
    } else {
        Err(code)
    }
}

/// English text of a code, for logs only (`wp_error_message`).
pub fn error_message(code: Code) -> String {
    // SAFETY: wp_error_message returns a static string, never NULL.
    unsafe { CStr::from_ptr(ffi::wp_error_message(code)) }
        .to_string_lossy()
        .into_owned()
}

/// Duration of a file in seconds without loading it; < 0 if it cannot be read.
pub fn file_duration(path: &Path) -> f64 {
    match c_path(path) {
        // SAFETY: a valid C string for the duration of the call.
        Ok(p) => unsafe { ffi::wp_file_duration(p.as_ptr()) },
        Err(code) => f64::from(code),
    }
}

/// The player of the core: playback, loop, tempo, waveform and metronome.
pub struct Player(NonNull<ffi::wp_player>);

// SAFETY: every function of the C-API except wp_create/wp_destroy may be called from any thread (wp_core.h); those
// two run only in `new` and `drop`, which Rust calls once.
unsafe impl Send for Player {}
// SAFETY: as above; the core synchronises its own state.
unsafe impl Sync for Player {}

/// A ramp of the metronome by bars (#48).
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Ramp {
    pub enabled: bool,
    pub start: i32,
    pub target: i32,
    pub step: i32,
    pub every_bars: i32,
}

/// A ramp of the metronome over a time (#48).
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TimedRamp {
    pub enabled: bool,
    pub start: i32,
    pub target: i32,
    pub seconds: i32,
}

impl Player {
    /// A new player; without an audio device too (loading then reports `WP_ERR_DEVICE_UNAVAILABLE`). Err only
    /// without free memory.
    pub fn new() -> Result<Self, Code> {
        // SAFETY: no arguments; NULL only without memory.
        NonNull::new(unsafe { ffi::wp_create() })
            .map(Player)
            .ok_or(ERR_OUT_OF_MEMORY)
    }

    fn p(&self) -> *mut ffi::wp_player {
        self.0.as_ptr()
    }

    pub fn load_async(&self, path: &Path) -> Result<(), Code> {
        let path = c_path(path)?;
        // SAFETY: a live player and a valid C string; the core copies the path.
        result(unsafe { ffi::wp_load_async(self.p(), path.as_ptr()) })
    }

    pub fn load(&self, path: &Path) -> Result<(), Code> {
        let path = c_path(path)?;
        // SAFETY: as load_async; blocks until loaded.
        result(unsafe { ffi::wp_load(self.p(), path.as_ptr()) })
    }

    /// `WP_LOAD_*` or the error code of the last load.
    pub fn load_state(&self) -> i32 {
        // SAFETY: a live player (for all the methods below).
        unsafe { ffi::wp_load_state(self.p()) }
    }

    pub fn load_progress(&self) -> f64 {
        unsafe { ffi::wp_load_progress(self.p()) }
    }

    /// Waits for the running load; its result.
    pub fn load_wait(&self) -> Result<(), Code> {
        result(unsafe { ffi::wp_load_wait(self.p()) })
    }

    pub fn play(&self) {
        unsafe { ffi::wp_play(self.p()) }
    }

    pub fn pause(&self) {
        unsafe { ffi::wp_pause(self.p()) }
    }

    pub fn is_playing(&self) -> bool {
        unsafe { ffi::wp_is_playing(self.p()) != 0 }
    }

    pub fn seek(&self, seconds: f64) {
        unsafe { ffi::wp_seek(self.p(), seconds) }
    }

    pub fn set_rate(&self, rate: f64) {
        unsafe { ffi::wp_set_rate(self.p(), rate) }
    }

    /// Loop from `a` to `b` seconds; `b <= a + 1` clears it.
    pub fn set_loop(&self, a: f64, b: f64) {
        unsafe { ffi::wp_set_loop(self.p(), a, b) }
    }

    pub fn set_volume(&self, volume: f32) {
        unsafe { ffi::wp_set_volume(self.p(), volume) }
    }

    pub fn position(&self) -> f64 {
        unsafe { ffi::wp_position(self.p()) }
    }

    pub fn duration(&self) -> f64 {
        unsafe { ffi::wp_duration(self.p()) }
    }

    pub fn loop_passes(&self) -> i64 {
        unsafe { ffi::wp_loop_passes(self.p()) }
    }

    /// `count` sections from `start` to `end` seconds: (mins, maxs); Err without a loaded title.
    pub fn waveform(&self, start: f64, end: f64, count: usize) -> Result<(Vec<f32>, Vec<f32>), Code> {
        let n = c_int::try_from(count).map_err(|_| ERR_INVALID_ARGUMENT)?;
        let mut mins = vec![0.0_f32; count];
        let mut maxs = vec![0.0_f32; count];
        // SAFETY: both buffers hold `count` floats, as the core writes.
        result(unsafe { ffi::wp_waveform(self.p(), start, end, n, mins.as_mut_ptr(), maxs.as_mut_ptr()) })?;
        Ok((mins, maxs))
    }

    pub fn metro_start(&self) {
        unsafe { ffi::wp_metro_start(self.p()) }
    }

    pub fn metro_stop(&self) {
        unsafe { ffi::wp_metro_stop(self.p()) }
    }

    pub fn metro_is_running(&self) -> bool {
        unsafe { ffi::wp_metro_is_running(self.p()) != 0 }
    }

    pub fn metro_set_bpm(&self, bpm: i32) {
        unsafe { ffi::wp_metro_set_bpm(self.p(), bpm) }
    }

    pub fn metro_bpm(&self) -> i32 {
        unsafe { ffi::wp_metro_bpm(self.p()) }
    }

    pub fn metro_set_meter(&self, beats: i32) {
        unsafe { ffi::wp_metro_set_meter(self.p(), beats) }
    }

    pub fn metro_set_subdivision(&self, clicks: i32) {
        unsafe { ffi::wp_metro_set_subdivision(self.p(), clicks) }
    }

    pub fn metro_set_volume(&self, volume: f32) {
        unsafe { ffi::wp_metro_set_volume(self.p(), volume) }
    }

    pub fn metro_set_ramp(&self, r: Ramp) {
        unsafe {
            ffi::wp_metro_set_ramp(
                self.p(),
                c_int::from(r.enabled),
                r.start,
                r.target,
                r.step,
                r.every_bars,
            )
        }
    }

    pub fn metro_set_ramp_timed(&self, r: TimedRamp) {
        unsafe { ffi::wp_metro_set_ramp_timed(self.p(), c_int::from(r.enabled), r.start, r.target, r.seconds) }
    }
}

impl Drop for Player {
    fn drop(&mut self) {
        // SAFETY: created by wp_create, dropped once.
        unsafe { ffi::wp_destroy(self.p()) }
    }
}

/// A file cut by `trim` (#116): its bytes and where it starts and ends in the old file.
#[derive(Debug, Clone, PartialEq)]
pub struct Trimmed {
    pub bytes: Vec<u8>,
    pub start: f64,
    pub end: f64,
}

/// Keeps `start` … `end` seconds of the file `data` (#116, #120), with the code of the core.
pub fn trim(data: &[u8], start: f64, end: f64) -> Result<Trimmed, Code> {
    let mut out: *mut ffi::wp_trim_result = std::ptr::null_mut();
    // SAFETY: `data` is valid for its length; the core writes a result to `out` or leaves it NULL.
    result(unsafe { ffi::wp_trim(data.as_ptr().cast(), data.len(), start, end, &mut out) })?;
    let Some(r) = NonNull::new(out) else {
        return Err(ERR_OUT_OF_MEMORY);
    };
    // SAFETY: a result of wp_trim, read and then freed once.
    unsafe {
        let r = r.as_ptr();
        let size = ffi::wp_trim_size(r);
        let bytes = if size == 0 {
            Vec::new()
        } else {
            std::slice::from_raw_parts(ffi::wp_trim_data(r).cast::<u8>(), size).to_vec()
        };
        let trimmed = Trimmed {
            bytes,
            start: ffi::wp_trim_start(r),
            end: ffi::wp_trim_end(r),
        };
        ffi::wp_trim_free(r);
        Ok(trimmed)
    }
}

/// Whether LAME can be loaded from `lame` (#141; dlopen, never linked).
pub fn mp3_available(lame: &Path) -> bool {
    // SAFETY: a valid C string for the duration of the call.
    c_path(lame).is_ok_and(|l| unsafe { ffi::wp_mp3_available(l.as_ptr()) } != 0)
}

/// Cancel flag and progress (0 … 1) of an MP3 export, read and written while it runs.
#[derive(Debug, Default)]
pub struct Mp3Job {
    cancel: AtomicI32,
    progress: AtomicU64,
}

impl Mp3Job {
    pub fn cancel(&self) {
        self.cancel.store(1, Ordering::Relaxed);
    }

    pub fn progress(&self) -> f64 {
        f64::from_bits(self.progress.load(Ordering::Relaxed))
    }
}

/// Exports `input` as MP3 to `output` with `kbps` (#141); blocks until done, `job` cancels and reports progress.
pub fn mp3_export(lame: &Path, input: &Path, output: &Path, kbps: i32, job: &Mp3Job) -> Result<(), Code> {
    let (lame, input, output) = (c_path(lame)?, c_path(input)?, c_path(output)?);
    // SAFETY: valid C strings; the core reads *cancel and writes *progress between blocks while this call runs, and
    // AtomicI32/AtomicU64 have the layout of int and double.
    result(unsafe {
        ffi::wp_mp3_export(
            lame.as_ptr(),
            input.as_ptr(),
            output.as_ptr(),
            kbps,
            job.cancel.as_ptr(),
            job.progress.as_ptr().cast::<f64>(),
        )
    })
}

/// Options of an armed take (#147): starts above `threshold_db`, ends after `silence_seconds`, keeps `tail_seconds`.
#[derive(Debug, Clone, Copy, PartialEq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Armed {
    pub source: i32,
    pub threshold_db: f64,
    pub silence_seconds: f64,
    pub tail_seconds: Option<f64>,
}

/// Recording (#113, #140, #147, #162): one take at a time, as the C-API.
pub mod rec {
    use super::*;

    pub fn available() -> bool {
        // SAFETY: no arguments (for all the functions without a path below).
        unsafe { ffi::wp_rec_available() != 0 }
    }

    pub fn source_available(source: i32) -> bool {
        unsafe { ffi::wp_rec_source_available(source) != 0 }
    }

    pub fn start(path: &Path) -> Result<(), Code> {
        let path = c_path(path)?;
        // SAFETY: a valid C string; the core copies it (for the starts below).
        result(unsafe { ffi::wp_rec_start(path.as_ptr()) })
    }

    pub fn start_source(path: &Path, source: i32) -> Result<(), Code> {
        let path = c_path(path)?;
        result(unsafe { ffi::wp_rec_start_source(path.as_ptr(), source) })
    }

    pub fn start_armed(path: &Path, a: Armed) -> Result<(), Code> {
        let path = c_path(path)?;
        result(match a.tail_seconds {
            None => unsafe { ffi::wp_rec_start_armed(path.as_ptr(), a.source, a.threshold_db, a.silence_seconds) },
            Some(tail) => unsafe {
                ffi::wp_rec_start_armed_tail(path.as_ptr(), a.source, a.threshold_db, a.silence_seconds, tail)
            },
        })
    }

    pub fn gate_state() -> i32 {
        unsafe { ffi::wp_rec_gate_state() }
    }

    pub fn kept_seconds() -> f64 {
        unsafe { ffi::wp_rec_kept_seconds() }
    }

    pub fn stop() {
        unsafe { ffi::wp_rec_stop() }
    }

    pub fn is_recording() -> bool {
        unsafe { ffi::wp_rec_is_recording() != 0 }
    }

    pub fn seconds() -> f64 {
        unsafe { ffi::wp_rec_seconds() }
    }

    pub fn level() -> f32 {
        unsafe { ffi::wp_rec_level() }
    }

    pub fn only_silence() -> bool {
        unsafe { ffi::wp_rec_only_silence() != 0 }
    }

    pub fn os_status() -> i32 {
        unsafe { ffi::wp_rec_os_status() }
    }

    pub fn error() -> String {
        // SAFETY: never NULL (wp_core.h).
        unsafe { CStr::from_ptr(ffi::wp_rec_error()) }
            .to_string_lossy()
            .into_owned()
    }

    /// Test input of the recorder (#140): device, silence, tone, denied, none.
    pub fn set_input(input: i32) -> Result<(), Code> {
        result(unsafe { ffi::wp_rec_set_input(input) })
    }
}
