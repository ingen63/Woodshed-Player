//! #28/AK6 (ported from app/test/wp_waveform_ffi_test.dart, #171): the plugin returns the waveform of the core. On the
//! null device (WP_AUDIO_BACKEND=null, #13), so it needs no audio device.
use std::f64::consts::PI;
use std::path::PathBuf;

use tauri_plugin_audio::core::{self, Player};

const RATE: u32 = 48000;

/// 16-bit stereo WAV with a 440 Hz sine of amplitude `amp`.
fn sine_wav(seconds: f64, amp: f64) -> PathBuf {
    let frames = (seconds * f64::from(RATE)).round() as u32;
    let mut b = Vec::new();
    let u16 = |b: &mut Vec<u8>, v: u16| b.extend_from_slice(&v.to_le_bytes());
    let u32 = |b: &mut Vec<u8>, v: u32| b.extend_from_slice(&v.to_le_bytes());
    b.extend_from_slice(b"RIFF");
    u32(&mut b, 36 + frames * 4);
    b.extend_from_slice(b"WAVEfmt ");
    u32(&mut b, 16);
    u16(&mut b, 1);
    u16(&mut b, 2);
    u32(&mut b, RATE);
    u32(&mut b, RATE * 4);
    u16(&mut b, 4);
    u16(&mut b, 16);
    b.extend_from_slice(b"data");
    u32(&mut b, frames * 4);
    for i in 0..frames {
        let s = (amp * 32767.0 * (2.0 * PI * 440.0 * f64::from(i) / f64::from(RATE)).sin()).round() as i16;
        b.extend_from_slice(&s.to_le_bytes());
        b.extend_from_slice(&s.to_le_bytes());
    }
    let path = std::env::temp_dir().join(format!("wp_waveform_{}.wav", std::process::id()));
    std::fs::write(&path, b).unwrap();
    path
}

#[test]
fn waveform_of_a_sine_and_errors() {
    // Set before the first player, no other thread reads it yet.
    std::env::set_var("WP_AUDIO_BACKEND", "null");
    let player = Player::new().unwrap();
    assert_eq!(
        player.waveform(0.0, 1.0, 10),
        Err(core::ERR_INVALID_ARGUMENT),
        "no title yet"
    );
    let wav = sine_wav(2.0, 0.5);
    player.load_async(&wav).unwrap();
    player.load_wait().unwrap();
    std::fs::remove_file(&wav).unwrap();
    let (mins, maxs) = player.waveform(0.0, player.duration(), 100).unwrap();
    assert_eq!((mins.len(), maxs.len()), (100, 100));
    assert!(mins.iter().all(|v| (v + 0.5).abs() < 0.01), "{mins:?}");
    assert!(maxs.iter().all(|v| (v - 0.5).abs() < 0.01), "{maxs:?}");
    assert_eq!(player.waveform(0.5, 1.5, 20).unwrap().0.len(), 20);
    assert!(player.waveform(1.0, 1.0, 10).is_err());
    assert!(player.waveform(1.0, 5.0, 10).is_err());
    assert!(player.waveform(0.0, 1.0, 0).is_err());
}
