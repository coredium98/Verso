
use verso_core::daemon::{MediaMetadataBatchEventDTO, VersoDaemon};
use verso_core::photo_indexer::IndexingProgress;
use verso_core::rules::Appearance;
use verso_core::thumbnails::ThumbnailService;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::Arc;
use tauri::{AppHandle, Manager, State};

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
        } else if bytes[i] == b'%'
            && i + 2 < bytes.len()
            && bytes[i + 1].is_ascii_hexdigit()
            && bytes[i + 2].is_ascii_hexdigit()
        {
            let hex = &input[i + 1..i + 3];
            if let Ok(val) = u8::from_str_radix(hex, 16) {
                out.push(val);
                i += 3;
                continue;
            }
            out.push(bytes[i]);
            i += 1;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8_lossy(&out).to_string()
}

fn parse_query_params(query: Option<&str>) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Some(q) = query else {
        return map;
    };
    for pair in q.split('&') {
        if pair.is_empty() {
            continue;
        }
        let mut parts = pair.splitn(2, '=');
        let key = percent_decode(parts.next().unwrap_or(""));
        let val = percent_decode(parts.next().unwrap_or(""));
        if !key.is_empty() {
            map.insert(key, val);
        }
    }
    map
}

fn emit_media_batch_to_webview(app: &AppHandle, event: &MediaMetadataBatchEventDTO) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if let Ok(serialized) = serde_json::to_string(event) {
        let js = format!(
            "if (window.__VERSO_PUSH_MEDIA_BATCH__) {{ window.__VERSO_PUSH_MEDIA_BATCH__({}); }}",
            serialized
        );
        let _ = window.eval(&js);
    }
}

fn emit_ai_progress_to_webview(app: &AppHandle, event: &IndexingProgress) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    if let Ok(serialized) = serde_json::to_string(event) {
        let js = format!(
            "if (window.__VERSO_AI_PROGRESS__) {{ window.__VERSO_AI_PROGRESS__({}); }}",
            serialized
        );
        let _ = window.eval(&js);
    }
}

/// Gives the title bar and the page the appearance that the person chose.
fn show_appearance(app: &AppHandle, appearance: Appearance) {
    let theme = match appearance {
        Appearance::System => None,
        Appearance::Light => Some(tauri::Theme::Light),
        Appearance::Dark => Some(tauri::Theme::Dark),
    };
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_theme(theme);
    }
}

#[tauri::command]
async fn verso_ipc(
    app: AppHandle,
    daemon: State<'_, Arc<VersoDaemon>>,
    command: String,
    payload: Option<Value>,
) -> Result<Value, String> {
    let payload_val = payload.unwrap_or_else(|| json!({}));

    // Windows draws its own title bar: only the title of the interface is used.
    if command == "updateWindow" {
        if let Some(title) = payload_val.get("title").and_then(|v| v.as_str()) {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.set_title(title);
            }
        }
        return Ok(json!({ "ok": true }));
    }

    let daemon_arc = Arc::clone(daemon.inner());
    let app_handle = app.clone();
    let callback: Arc<dyn Fn(MediaMetadataBatchEventDTO) + Send + Sync> =
        Arc::new(move |batch_event| {
            emit_media_batch_to_webview(&app_handle, &batch_event);
        });
    tauri::async_runtime::spawn_blocking(move || {
        let answer = daemon_arc.dispatch(&command, payload_val, callback);
        if command == "setPreferences" {
            show_appearance(&app, daemon_arc.appearance());
        }
        answer
    })
    .await
    .map_err(|e| format!("IPC worker join error: {}", e))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let daemon = Arc::new(VersoDaemon::new(
        verso_core::rules::RuleBook::default_state_file(),
        verso_core::photo_index::PhotoIndex::default_file(),
    ));
    let thumbs = Arc::new(ThumbnailService::new(ThumbnailService::default_disk_dir()));
    let thumbs_for_protocol = Arc::clone(&thumbs);

    let daemon_for_setup = Arc::clone(&daemon);

    tauri::Builder::default()
        .manage(daemon)
        .manage(thumbs)
        .setup(move |app| {
            let app_handle = app.handle().clone();
            daemon_for_setup.photo_indexer.set_listener(Arc::new(move |progress| {
                emit_ai_progress_to_webview(&app_handle, &progress);
            }));
            daemon_for_setup.start_photo_indexing();
            show_appearance(app.handle(), daemon_for_setup.appearance());
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("verso", move |_ctx, request, responder| {
            let service = Arc::clone(&thumbs_for_protocol);
            std::thread::spawn(move || {
                let uri = request.uri();
                let is_thumb = uri.host() == Some("thumb")
                    || uri.path().trim_start_matches('/') == "thumb";

                if !is_thumb {
                    let resp = tauri::http::Response::builder()
                        .status(404)
                        .header("Access-Control-Allow-Origin", "*")
                        .body(Vec::new())
                        .unwrap();
                    responder.respond(resp);
                    return;
                }

                let params = parse_query_params(uri.query());
                let Some(file_path) = params.get("path") else {
                    let resp = tauri::http::Response::builder()
                        .status(400)
                        .header("Access-Control-Allow-Origin", "*")
                        .body(Vec::new())
                        .unwrap();
                    responder.respond(resp);
                    return;
                };

                let size = params
                    .get("size")
                    .and_then(|s| s.parse::<u32>().ok())
                    .unwrap_or(320);
                let mtime = params
                    .get("mtime")
                    .and_then(|s| s.parse::<i64>().ok())
                    .unwrap_or(0);
                let crop = params.get("crop").map(|s| s.as_str());

                match service.thumbnail_jpeg(file_path, mtime, size, crop) {
                    Some(jpeg_bytes) => {
                        let cache_control = if mtime > 0 {
                            "public, max-age=31536000, immutable"
                        } else {
                            "no-cache"
                        };
                        let resp = tauri::http::Response::builder()
                            .status(200)
                            .header("Content-Type", "image/jpeg")
                            .header("Cache-Control", cache_control)
                            .header("Access-Control-Allow-Origin", "*")
                            .body(jpeg_bytes)
                            .unwrap();
                        responder.respond(resp);
                    }
                    None => {
                        let resp = tauri::http::Response::builder()
                            .status(404)
                            .header("Access-Control-Allow-Origin", "*")
                            .body(Vec::new())
                            .unwrap();
                        responder.respond(resp);
                    }
                }
            });
        })
        .invoke_handler(tauri::generate_handler![verso_ipc])
        .run(tauri::generate_context!())
        .expect("error while running Verso Tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_percent_encoded_thumb_query_parameters() {
        let params = parse_query_params(Some(
            "path=C%3A%5CUsers%5CJeanne%5CPhotos%201985%5CC%2B%2B%20Vacance%20001.tif&size=360&mtime=1700000000&crop=0.1%2C0.2%2C0.5%2C0.5",
        ));
        assert_eq!(
            params.get("path").map(String::as_str),
            Some(r"C:\Users\Jeanne\Photos 1985\C++ Vacance 001.tif")
        );
        assert_eq!(params.get("size").map(String::as_str), Some("360"));
        assert_eq!(params.get("mtime").map(String::as_str), Some("1700000000"));
        assert_eq!(params.get("crop").map(String::as_str), Some("0.1,0.2,0.5,0.5"));
    }
}
