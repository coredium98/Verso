pub mod core;

use serde_json::{json, Value};

#[tauri::command]
fn verso_ipc(command: String, payload: Option<Value>) -> Result<Value, String> {
    let _payload = payload.unwrap_or_else(|| json!({}));
    match command.as_str() {
        "ping" => Ok(json!({ "ok": true, "runtime": "tauri-rust" })),
        _ => Err(format!(
            "Command '{}' is not yet wired in the Tauri 2 Rust host",
            command
        )),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![verso_ipc])
        .run(tauri::generate_context!())
        .expect("error while running Verso Tauri application");
}
