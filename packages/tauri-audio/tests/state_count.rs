//! #214: the count of the commands that change the state, over the commands themselves in a mock app. On the null
//! device (WP_AUDIO_BACKEND=null, #13), so it needs no audio device.
use std::path::PathBuf;
use std::sync::mpsc::{channel, Receiver};
use std::time::Duration;

use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::Manager;
use tauri_plugin_audio::core::SeqEvent;
use tauri_plugin_audio::{commands, Audio};

/// The `commands` of the next state the page gets; `None` if none comes.
fn next_count(states: &Receiver<serde_json::Value>) -> Option<u64> {
    let state = states.recv_timeout(Duration::from_secs(2)).ok()?;
    state["commands"].as_u64()
}

#[test]
fn sequencer_commands_are_not_counted() {
    // Set before the first player, no other thread reads it yet.
    std::env::set_var("WP_AUDIO_BACKEND", "null");
    let app = tauri::test::mock_app();
    app.manage(Audio::new(PathBuf::new()).unwrap());
    let audio = || app.state::<Audio>();
    let (tx, states) = channel();
    let page = Channel::new(move |body| {
        if let InvokeResponseBody::Json(json) = body {
            let _ = tx.send(serde_json::from_str(&json).unwrap());
        }
        Ok(())
    });
    audio().changed();
    audio().changed();
    // #214/AK2: a new page learns the count of the commands before it.
    assert_eq!(commands::subscribe(audio(), page), 2);
    assert_eq!(next_count(&states), Some(2));

    let sine = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../audio-core/tests/audio/sine440.flac");
    let sample = tauri::async_runtime::block_on(commands::seq_sample_load(audio(), sine)).unwrap();
    let event = SeqEvent {
        beat: 1.0,
        length: 0.0,
        volume: 0.0,
        pan: 0.0,
        sample,
        track: 0,
    };
    commands::seq_schedule(audio(), 1.0, vec![event]).unwrap();
    // #214/AK1: a state follows each command, the count stays.
    commands::seq_start(audio(), 1.0).unwrap();
    assert_eq!(next_count(&states), Some(2));
    commands::seq_stop(audio());
    assert_eq!(next_count(&states), Some(2));
    // A command the page counts still counts.
    commands::set_volume(audio(), 0.5);
    assert_eq!(next_count(&states), Some(3));
}
