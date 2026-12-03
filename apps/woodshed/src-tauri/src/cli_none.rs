//! #140, #60 (#176): Windows has no Unix domain sockets in Rust's standard library; the command line of the Tauri app
//! is there not yet (docs/UMBAUPLAN-TAURI.md). The commands answer as an app without one.
use std::sync::Arc;

use tauri::State;

#[derive(Default)]
pub struct Connections;

#[tauri::command]
pub fn cli_listen(_connections: State<'_, Arc<Connections>>) -> bool {
    false
}

#[tauri::command]
pub fn cli_write(_connections: State<'_, Arc<Connections>>, _id: u64, _text: String) {}

#[tauri::command]
pub fn cli_close(_connections: State<'_, Arc<Connections>>, _id: u64) {}
