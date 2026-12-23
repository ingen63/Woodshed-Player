//! #209/AK4: creates the player of the core from the audio library and talks to it.
use tauri_plugin_audio::core::Player;

fn main() {
    // the plugin as an app adds it: `.plugin(tauri_plugin_audio::init())`
    let _plugin = tauri_plugin_audio::init::<tauri::Wry>();
    let player = Player::new().expect("player of the core");
    player.metro_set_bpm(144);
    assert_eq!(player.metro_bpm(), 144);
    println!("core of the audio library answers");
}
