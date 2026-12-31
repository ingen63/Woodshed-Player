//! #171/AK2: one command per function of the C-API (src/command_names.rs), each with its own permission. Errors are
//! the codes of the core (< 0). The waveform and trimmed files travel as binary data (BP3), the state of the core
//! over a Channel (src/ticker.rs). Short calls run on the main thread, blocking ones (loading, trimming, MP3 export)
//! on the blocking pool.
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use tauri::ipc::{Channel, InvokeBody, Request, Response};
use tauri::{async_runtime, State};

use crate::core::{
    self, rec, Armed, Code, Mp3Job, Ramp, SeqEvent, SeqRamp, SeqTiming, TimedRamp, ERR_INVALID_ARGUMENT,
};
use crate::ticker::CoreState;
use crate::Audio;

type Result<T> = std::result::Result<T, Code>;

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> T {
    async_runtime::spawn_blocking(f)
        .await
        .expect("a blocking call of the core panicked")
}

#[tauri::command]
pub fn error_message(code: i32) -> String {
    core::error_message(code)
}

#[tauri::command]
pub fn load_async(audio: State<'_, Audio>, path: PathBuf) -> Result<()> {
    let r = audio.player.load_async(&path);
    audio.changed();
    r
}

#[tauri::command]
pub fn load_state(audio: State<'_, Audio>) -> i32 {
    audio.player.load_state()
}

#[tauri::command]
pub fn load_progress(audio: State<'_, Audio>) -> f64 {
    audio.player.load_progress()
}

#[tauri::command]
pub async fn load_wait(audio: State<'_, Audio>) -> Result<()> {
    let player = Arc::clone(&audio.player);
    blocking(move || player.load_wait()).await
}

#[tauri::command]
pub async fn load(audio: State<'_, Audio>, path: PathBuf) -> Result<()> {
    let player = Arc::clone(&audio.player);
    let r = blocking(move || player.load(&path)).await;
    audio.changed();
    r
}

#[tauri::command]
pub async fn file_duration(path: PathBuf) -> f64 {
    blocking(move || core::file_duration(&path)).await
}

#[tauri::command]
pub fn play(audio: State<'_, Audio>) {
    audio.player.play();
    audio.changed();
}

#[tauri::command]
pub fn pause(audio: State<'_, Audio>) {
    audio.player.pause();
    audio.changed();
}

#[tauri::command]
pub fn is_playing(audio: State<'_, Audio>) -> bool {
    audio.player.is_playing()
}

#[tauri::command]
pub fn seek(audio: State<'_, Audio>, seconds: f64) {
    audio.player.seek(seconds);
    audio.changed();
}

#[tauri::command]
pub fn set_rate(audio: State<'_, Audio>, rate: f64) {
    audio.player.set_rate(rate);
    audio.changed();
}

#[tauri::command]
pub fn set_loop(audio: State<'_, Audio>, a: f64, b: f64) {
    audio.player.set_loop(a, b);
    audio.changed();
}

#[tauri::command]
pub fn set_volume(audio: State<'_, Audio>, volume: f32) {
    audio.player.set_volume(volume);
    audio.changed();
}

#[tauri::command]
pub fn position(audio: State<'_, Audio>) -> f64 {
    audio.player.position()
}

#[tauri::command]
pub fn duration(audio: State<'_, Audio>) -> f64 {
    audio.player.duration()
}

#[tauri::command]
pub fn loop_passes(audio: State<'_, Audio>) -> i64 {
    audio.player.loop_passes()
}

/// The waveform as binary data (BP3): `count` minima, then `count` maxima, f32 little endian.
pub fn waveform_bytes(mins: &[f32], maxs: &[f32]) -> Vec<u8> {
    mins.iter().chain(maxs).flat_map(|v| v.to_le_bytes()).collect()
}

#[tauri::command]
pub fn waveform(audio: State<'_, Audio>, start: f64, end: f64, count: usize) -> Result<Response> {
    let (mins, maxs) = audio.player.waveform(start, end, count)?;
    Ok(Response::new(waveform_bytes(&mins, &maxs)))
}

#[tauri::command]
pub fn metro_start(audio: State<'_, Audio>) {
    audio.player.metro_start();
    audio.changed();
}

#[tauri::command]
pub fn metro_stop(audio: State<'_, Audio>) {
    audio.player.metro_stop();
    audio.changed();
}

#[tauri::command]
pub fn metro_is_running(audio: State<'_, Audio>) -> bool {
    audio.player.metro_is_running()
}

#[tauri::command]
pub fn metro_set_bpm(audio: State<'_, Audio>, bpm: i32) {
    audio.player.metro_set_bpm(bpm);
    audio.changed();
}

#[tauri::command]
pub fn metro_bpm(audio: State<'_, Audio>) -> i32 {
    audio.player.metro_bpm()
}

#[tauri::command]
pub fn metro_set_meter(audio: State<'_, Audio>, beats: i32) {
    audio.player.metro_set_meter(beats);
    audio.changed();
}

#[tauri::command]
pub fn metro_set_subdivision(audio: State<'_, Audio>, clicks: i32) {
    audio.player.metro_set_subdivision(clicks);
    audio.changed();
}

#[tauri::command]
pub fn metro_set_volume(audio: State<'_, Audio>, volume: f32) {
    audio.player.metro_set_volume(volume);
    audio.changed();
}

#[tauri::command]
pub fn metro_set_ramp(audio: State<'_, Audio>, ramp: Ramp) {
    audio.player.metro_set_ramp(ramp);
    audio.changed();
}

#[tauri::command]
pub fn metro_set_ramp_timed(audio: State<'_, Audio>, ramp: TimedRamp) {
    audio.player.metro_set_ramp_timed(ramp);
    audio.changed();
}

// ---- Sample sequencer (#188) ----

#[tauri::command]
pub async fn seq_sample_load(audio: State<'_, Audio>, path: PathBuf) -> Result<i32> {
    let player = Arc::clone(&audio.player);
    blocking(move || player.seq_sample_load(&path)).await
}

/// The bytes of an audio file as the binary body.
#[tauri::command]
pub async fn seq_sample_load_memory(audio: State<'_, Audio>, request: Request<'_>) -> Result<i32> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err(ERR_INVALID_ARGUMENT);
    };
    let (player, data) = (Arc::clone(&audio.player), data.clone());
    blocking(move || player.seq_sample_load_memory(&data)).await
}

/// Interleaved PCM as f32 little endian in the binary body, `channels` and `rate` in the headers `x-channels` and
/// `x-rate`.
#[tauri::command]
pub async fn seq_sample_load_pcm(audio: State<'_, Audio>, request: Request<'_>) -> Result<i32> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err(ERR_INVALID_ARGUMENT);
    };
    let (samples, rest) = data.as_chunks::<4>();
    if !rest.is_empty() {
        return Err(ERR_INVALID_ARGUMENT);
    }
    let pcm: Vec<f32> = samples.iter().map(|b| f32::from_le_bytes(*b)).collect();
    let channels = header_f64(&request, "x-channels")? as i32;
    let rate = header_f64(&request, "x-rate")? as i32;
    let player = Arc::clone(&audio.player);
    blocking(move || player.seq_sample_load_pcm(&pcm, channels, rate)).await
}

#[tauri::command]
pub fn seq_sample_free(audio: State<'_, Audio>, sample: i32) -> Result<()> {
    audio.player.seq_sample_free(sample)
}

#[tauri::command]
pub fn seq_schedule(audio: State<'_, Audio>, from_beat: f64, events: Vec<SeqEvent>) -> Result<()> {
    audio.player.seq_schedule(from_beat, &events)
}

#[tauri::command]
pub fn seq_clear_from(audio: State<'_, Audio>, from_beat: f64) -> Result<()> {
    audio.player.seq_clear_from(from_beat)
}

#[tauri::command]
pub fn seq_start(audio: State<'_, Audio>, beat: f64) -> Result<()> {
    let r = audio.player.seq_start(beat);
    audio.ticker.wake(); // #214: not counted, the page does not count it either
    r
}

#[tauri::command]
pub fn seq_stop(audio: State<'_, Audio>) {
    audio.player.seq_stop();
    audio.ticker.wake(); // #214
}

#[tauri::command]
pub fn seq_is_running(audio: State<'_, Audio>) -> bool {
    audio.player.seq_is_running()
}

#[tauri::command]
pub fn seq_set_bpm(audio: State<'_, Audio>, bpm: f64) {
    audio.player.seq_set_bpm(bpm);
}

#[tauri::command]
pub fn seq_bpm(audio: State<'_, Audio>) -> f64 {
    audio.player.seq_bpm()
}

#[tauri::command]
pub fn seq_set_loop(audio: State<'_, Audio>, a: f64, b: f64) {
    audio.player.seq_set_loop(a, b);
}

#[tauri::command]
pub fn seq_loop_passes(audio: State<'_, Audio>) -> i64 {
    audio.player.seq_loop_passes()
}

#[tauri::command]
pub fn seq_set_ramp(audio: State<'_, Audio>, ramp: SeqRamp) {
    audio.player.seq_set_ramp(ramp);
}

#[tauri::command]
pub fn seq_track_volume(audio: State<'_, Audio>, track: i32, volume: f32) {
    audio.player.seq_track_volume(track, volume);
}

#[tauri::command]
pub fn seq_track_mute(audio: State<'_, Audio>, track: i32, muted: bool) {
    audio.player.seq_track_mute(track, muted);
}

/// #204: envelope of a track.
#[tauri::command]
pub fn seq_track_envelope(audio: State<'_, Audio>, track: i32, attack: f64, release: f64, curve: i32) -> Result<()> {
    audio.player.seq_track_envelope(track, attack, release, curve)
}

#[tauri::command]
pub fn seq_position_beats(audio: State<'_, Audio>) -> f64 {
    audio.player.seq_position_beats()
}

#[tauri::command]
pub fn seq_timing(audio: State<'_, Audio>) -> SeqTiming {
    audio.player.seq_timing()
}

/// Reads a number from a header of a binary request.
fn header_f64(request: &Request<'_>, name: &str) -> Result<f64> {
    request
        .headers()
        .get(name)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .ok_or(ERR_INVALID_ARGUMENT)
}

/// The trimmed file as binary data (BP3): start and end in the old file (f64 little endian), then its bytes.
pub fn trimmed_bytes(t: &core::Trimmed) -> Vec<u8> {
    let mut out = Vec::with_capacity(16 + t.bytes.len());
    out.extend_from_slice(&t.start.to_le_bytes());
    out.extend_from_slice(&t.end.to_le_bytes());
    out.extend_from_slice(&t.bytes);
    out
}

/// #116: the file as the binary body, `start` and `end` in the headers `x-start` and `x-end`.
#[tauri::command]
pub async fn trim(request: Request<'_>) -> Result<Response> {
    let InvokeBody::Raw(data) = request.body() else {
        return Err(ERR_INVALID_ARGUMENT);
    };
    let (data, start, end) = (
        data.clone(),
        header_f64(&request, "x-start")?,
        header_f64(&request, "x-end")?,
    );
    let trimmed = blocking(move || core::trim(&data, start, end)).await?;
    Ok(Response::new(trimmed_bytes(&trimmed)))
}

#[tauri::command]
pub fn mp3_available(audio: State<'_, Audio>) -> bool {
    core::mp3_available(&audio.lame)
}

/// #141: the LAME of the app (a resource, never a path of the page); progress 0–1 over `on_progress`.
#[tauri::command]
pub async fn mp3_export(
    audio: State<'_, Audio>,
    input: PathBuf,
    output: PathBuf,
    kbps: i32,
    on_progress: Channel<f64>,
) -> Result<()> {
    let job = Arc::new(Mp3Job::default());
    *audio.mp3.lock().unwrap_or_else(|e| e.into_inner()) = Some(Arc::clone(&job));
    let lame = audio.lame.clone();
    let run = Arc::clone(&job);
    let export = async_runtime::spawn_blocking(move || core::mp3_export(&lame, &input, &output, kbps, &run));
    let report = Arc::clone(&job);
    let done = Arc::new(AtomicBool::new(false));
    let finished = Arc::clone(&done);
    let progress = std::thread::spawn(move || {
        while !finished.load(Ordering::Relaxed) {
            let _ = on_progress.send(report.progress());
            std::thread::sleep(crate::ticker::TICK);
        }
        let _ = on_progress.send(report.progress());
    });
    let r = export.await.expect("the MP3 export panicked");
    done.store(true, Ordering::Relaxed);
    let _ = progress.join();
    r
}

#[tauri::command]
pub fn mp3_cancel(audio: State<'_, Audio>) {
    if let Some(job) = audio.mp3.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        job.cancel();
    }
}

#[tauri::command]
pub fn rec_available() -> bool {
    rec::available()
}

#[tauri::command]
pub fn rec_source_available(source: i32) -> bool {
    rec::source_available(source)
}

#[tauri::command]
pub fn rec_start_source(audio: State<'_, Audio>, path: PathBuf, source: i32) -> Result<()> {
    let r = rec::start_source(&path, source);
    audio.ticker.wake();
    r
}

#[tauri::command]
pub fn rec_start(audio: State<'_, Audio>, path: PathBuf) -> Result<()> {
    let r = rec::start(&path);
    audio.ticker.wake();
    r
}

#[tauri::command]
pub fn rec_start_armed(audio: State<'_, Audio>, path: PathBuf, armed: Armed) -> Result<()> {
    let r = rec::start_armed(
        &path,
        Armed {
            tail_seconds: None,
            ..armed
        },
    );
    audio.ticker.wake();
    r
}

#[tauri::command]
pub fn rec_start_armed_tail(audio: State<'_, Audio>, path: PathBuf, armed: Armed) -> Result<()> {
    if armed.tail_seconds.is_none() {
        return Err(ERR_INVALID_ARGUMENT);
    }
    let r = rec::start_armed(&path, armed);
    audio.ticker.wake();
    r
}

#[tauri::command]
pub fn rec_gate_state() -> i32 {
    rec::gate_state()
}

#[tauri::command]
pub fn rec_kept_seconds() -> f64 {
    rec::kept_seconds()
}

#[tauri::command]
pub fn rec_start_time() -> Option<f64> {
    rec::start_time()
}

#[tauri::command]
pub fn rec_stop(audio: State<'_, Audio>) {
    rec::stop();
    audio.ticker.wake();
}

#[tauri::command]
pub fn rec_is_recording() -> bool {
    rec::is_recording()
}

#[tauri::command]
pub fn rec_seconds() -> f64 {
    rec::seconds()
}

#[tauri::command]
pub fn rec_level() -> f32 {
    rec::level()
}

#[tauri::command]
pub fn rec_only_silence() -> bool {
    rec::only_silence()
}

#[tauri::command]
pub fn rec_os_status() -> i32 {
    rec::os_status()
}

#[tauri::command]
pub fn rec_error() -> String {
    rec::error()
}

#[tauri::command]
pub fn rec_set_input(input: i32) -> Result<()> {
    rec::set_input(input)
}

/// #216: the input devices of the system. Off the main thread: listing them can take a moment.
#[tauri::command(async)]
pub fn rec_inputs() -> Vec<rec::InputDevice> {
    rec::inputs()
}

/// #216: the channels of a device the next recording takes.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InputChoice {
    id: String,
    first_channel: i32,
    channel_count: i32,
}

#[tauri::command]
pub fn rec_choose_input(choice: Option<InputChoice>) -> Result<()> {
    rec::choose_input(
        choice
            .as_ref()
            .map(|c| (c.id.as_str(), c.first_channel, c.channel_count)),
    )
}

/// The page gets the state of the core over `on_state` from now on (src/ticker.rs). Returns the commands counted so
/// far (#214): a page loaded again counts on from there.
#[tauri::command]
pub fn subscribe(audio: State<'_, Audio>, on_state: Channel<CoreState>) -> u64 {
    audio.ticker.subscribe(Box::new(move |s| {
        let _ = on_state.send(s);
    }));
    audio.command_count()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// #171/AK2 (BP3): the waveform as minima, then maxima, f32 little endian.
    #[test]
    fn waveform_is_binary() {
        let bytes = waveform_bytes(&[-0.5, -0.25], &[0.5, 1.0]);
        assert_eq!(bytes.len(), 16);
        let floats: Vec<f32> = bytes
            .chunks(4)
            .map(|c| f32::from_le_bytes(c.try_into().unwrap()))
            .collect();
        assert_eq!(floats, [-0.5, -0.25, 0.5, 1.0]);
    }

    /// #171/AK2 (BP3): the trimmed file with its range in front.
    #[test]
    fn trimmed_is_binary() {
        let bytes = trimmed_bytes(&core::Trimmed {
            bytes: vec![1, 2, 3],
            start: 1.25,
            end: 3.5,
        });
        assert_eq!(f64::from_le_bytes(bytes[0..8].try_into().unwrap()), 1.25);
        assert_eq!(f64::from_le_bytes(bytes[8..16].try_into().unwrap()), 3.5);
        assert_eq!(&bytes[16..], &[1, 2, 3]);
    }
}
