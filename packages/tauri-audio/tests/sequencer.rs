//! #188: the sample sequencer through the plugin's safe wrapper: samples from PCM and from file bytes, a plan, the
//! error codes of the core. On the null device (WP_AUDIO_BACKEND=null, #13), so it needs no audio device.
use std::time::{Duration, Instant};

use tauri_plugin_audio::core::{Player, SeqEvent, SeqRamp};
use tauri_plugin_audio::ffi;

fn event(beat: f64, sample: i32) -> SeqEvent {
    SeqEvent {
        beat,
        length: 0.0,
        volume: 1.0,
        pan: 0.0,
        sample,
        track: 0,
    }
}

/// A player on the null device with a generated click loaded (#188/AK10).
fn player_with_click() -> (Player, i32, Vec<f32>) {
    // Set before the first player, no other thread reads it yet.
    std::env::set_var("WP_AUDIO_BACKEND", "null");
    let player = Player::new().unwrap();
    // A generated click (#188/AK10): 100 frames of a decaying 2 kHz sine, mono at 48 kHz.
    let click: Vec<f32> = (0..100)
        .map(|i| (f64::from(i) / -20.0).exp() as f32 * (f64::from(i) * 0.26).sin() as f32)
        .collect();
    let id = player.seq_sample_load_pcm(&click, 1, 48000).unwrap();
    assert!(id > 0);
    (player, id, click)
}

#[test]
fn sequencer_errors() {
    let (player, id, click) = player_with_click();
    assert_eq!(
        player.seq_sample_load_pcm(&click, 0, 48000),
        Err(ffi::WP_ERR_INVALID_ARGUMENT)
    );
    assert_eq!(
        player.seq_sample_load_pcm(&click[..3], 2, 48000),
        Err(ffi::WP_ERR_INVALID_ARGUMENT)
    );
    assert_eq!(
        player.seq_sample_load_memory(b"not audio"),
        Err(ffi::WP_ERR_UNSUPPORTED_FORMAT)
    );
    assert_eq!(player.seq_start(1.0), Err(ffi::WP_ERR_EMPTY_PLAN));
    assert_eq!(
        player.seq_schedule(1.0, &[event(2.0, id + 1)]),
        Err(ffi::WP_ERR_UNKNOWN_SAMPLE)
    );
    assert_eq!(player.seq_schedule(1.0, &[event(0.5, id)]), Err(ffi::WP_ERR_IN_PAST));
    // #204/AK7: the envelope per track, with the codes of the core
    let int = |c: u32| i32::try_from(c).unwrap();
    assert_eq!(
        player.seq_track_envelope(0, 0.01, 0.03, int(ffi::WP_SEQ_CURVE_PARABOLA)),
        Ok(())
    );
    assert_eq!(
        player.seq_track_envelope(int(ffi::WP_SEQ_TRACKS), 0.01, 0.03, int(ffi::WP_SEQ_CURVE_LINEAR)),
        Err(ffi::WP_ERR_INVALID_ARGUMENT)
    );
    assert_eq!(
        player.seq_track_envelope(0, f64::NAN, 0.03, int(ffi::WP_SEQ_CURVE_SCURVE)),
        Err(ffi::WP_ERR_INVALID_ARGUMENT)
    );
    assert_eq!(
        player.seq_track_envelope(0, 0.0, 0.03, 3),
        Err(ffi::WP_ERR_INVALID_ARGUMENT)
    );
    let wav = std::env::temp_dir().join(format!("wp_seq_missing_{}.wav", std::process::id()));
    assert_eq!(player.seq_sample_load(&wav), Err(ffi::WP_ERR_FILE_NOT_FOUND));
}

#[test]
fn sequencer_plays_a_plan_in_a_loop() {
    let (player, id, _) = player_with_click();
    player.seq_track_volume(0, 0.0); // silent
    player.seq_track_mute(1, true);
    player.seq_schedule(1.0, &[event(1.0, id), event(1.5, id)]).unwrap();
    player.seq_set_loop(1.0, 2.0);
    player.seq_set_ramp(SeqRamp {
        enabled: false,
        start: 100.0,
        target: 120.0,
        step: 5.0,
        every_passes: 1,
    });
    player.seq_set_bpm(300.0);
    player.seq_start(1.0).unwrap();
    // The null device renders in real time: 0.2 s per pass at 300 BPM.
    let deadline = Instant::now() + Duration::from_secs(3);
    while player.seq_loop_passes() < 2 && Instant::now() < deadline {
        std::thread::sleep(Duration::from_millis(10));
    }
    assert!(player.seq_loop_passes() >= 2);
    assert!(player.seq_is_running());
    assert_eq!(player.seq_bpm(), 300.0);
    let pos = player.seq_position_beats();
    assert!((1.0..2.0).contains(&pos), "{pos}");
    player.seq_stop();
    assert_eq!(player.seq_sample_free(id), Err(ffi::WP_ERR_SAMPLE_IN_USE));
    player.seq_clear_from(1.0).unwrap();
    player.seq_sample_free(id).unwrap();
    assert_eq!(player.seq_sample_free(id), Err(ffi::WP_ERR_UNKNOWN_SAMPLE));
}
