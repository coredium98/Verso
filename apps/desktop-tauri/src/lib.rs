//! The Windows app around the shared core: a window, folder watching and the icon near the clock.

mod folder_watcher;
mod logo;
mod thumbnail_protocol;
mod tray;

use folder_watcher::FolderWatcher;
use serde::Serialize;
use serde_json::{json, Value};
use std::env;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};
use std::thread;
use std::time::Duration;
use tauri::webview::NewWindowResponse;
use tauri::{
    AppHandle, DragDropEvent, Manager, RunEvent, State, WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use thumbnail_protocol::ThumbnailProtocol;
use tray::Tray;
use verso_core::daemon::VersoDaemon;
use verso_core::naming::RuleTargetMode;
use verso_core::photo_index::PhotoIndex;
use verso_core::release;
use verso_core::rules::{Appearance, RuleBook};
use verso_core::thumbnails::ThumbnailService;

const WINDOW: &str = "main";

/// Given by Windows when it opens Verso with the session: only the icon near the clock is shown.
const IN_BACKGROUND: &str = "--background";

/// Absent when the system refuses to watch folders. Photos are then sorted on demand only.
type SharedWatcher = OnceLock<FolderWatcher>;

/// Calls a function that the interface offers to the app.
fn push(app: &AppHandle, function: &str, value: &impl Serialize) {
    let Some(window) = app.get_webview_window(WINDOW) else {
        return;
    };
    if let Ok(value) = serde_json::to_string(value) {
        let _ = window.eval(format!("window.{function}?.({value});"));
    }
}

fn theme(appearance: Appearance) -> Option<tauri::Theme> {
    match appearance {
        Appearance::System => None,
        Appearance::Light => Some(tauri::Theme::Light),
        Appearance::Dark => Some(tauri::Theme::Dark),
    }
}

/// Brings the window to the front, or opens it again.
fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.unminimize();
        let _ = window.set_focus();
        return;
    }
    let app = app.clone();
    // Windows blocks forever when a window is made while it reports an event.
    thread::spawn(move || {
        let opened = WebviewWindowBuilder::from_config(&app, &app.config().app.windows[0])
            .map(|window| window.theme(theme(app.state::<Arc<VersoDaemon>>().appearance())))
            // Without this, Windows opens nothing when the person clicks a link to a new version.
            .map(|window| {
                window.on_new_window(|url, _| {
                    release::open_in_browser(url.as_str());
                    NewWindowResponse::Deny
                })
            })
            .and_then(WebviewWindowBuilder::build);
        match opened {
            Ok(_) => follow_logo(&app, &app.state::<Arc<VersoDaemon>>()),
            Err(error) => eprintln!("The window did not open: {error}"),
        }
    });
}

/// Applies the settings that live outside the interface.
fn follow_settings(app: &AppHandle, daemon: &VersoDaemon) {
    let state = daemon.rules().host_state();
    if let Err(error) = app.state::<Tray>().update(app, &state) {
        eprintln!("The icon near the clock was not updated: {error}");
    }
    if let Some(watcher) = app.state::<SharedWatcher>().get() {
        watcher.watch(daemon.watched_folders());
    }
}

fn follow_theme(app: &AppHandle, daemon: &VersoDaemon) {
    if let Some(window) = app.get_webview_window(WINDOW) {
        let _ = window.set_theme(theme(daemon.appearance()));
    }
}

fn follow_logo(app: &AppHandle, daemon: &VersoDaemon) {
    let Some(window) = app.get_webview_window(WINDOW) else {
        return;
    };
    if let Err(error) = logo::show_on(&window, daemon.rules().host_state().preferences.accent_color) {
        eprintln!("The logo of the window did not change: {error}");
    }
}

/// Registers Verso with Windows, or removes it. The setting goes back when Windows refuses.
fn set_launch_at_login(app: &AppHandle, daemon: &VersoDaemon, is_enabled: bool) {
    let login = app.autolaunch();
    let changed = if is_enabled { login.enable() } else { login.disable() };
    if let Err(error) = changed {
        let rules = daemon.rules();
        rules.call("setLaunchAtLogin", &json!({ "enabled": !is_enabled }));
        rules.call_from_host("reportProblem", &json!({ "detail": error.to_string() }));
    }
}

/// Runs a command of the interface, then what it changes in the app itself.
fn dispatch(
    app: &AppHandle,
    daemon: &Arc<VersoDaemon>,
    command: &str,
    payload: Value,
) -> Result<Value, String> {
    let is_enabled = payload.get("enabled").and_then(Value::as_bool);
    let batches = app.clone();
    let answer = daemon.dispatch(
        command,
        payload,
        Arc::new(move |batch| push(&batches, "__VERSO_PUSH_MEDIA_BATCH__", &batch)),
    );
    match (command, is_enabled) {
        ("setLaunchAtLogin", Some(is_enabled)) if answer.is_ok() => {
            set_launch_at_login(app, daemon, is_enabled);
            return serde_json::to_value(daemon.rules().snapshot()).map_err(|e| e.to_string());
        }
        ("setPreferences", _) => {
            follow_theme(app, daemon);
            follow_logo(app, daemon);
        }
        // The answer is about the backup, and the albums changed too.
        ("restoreSettings", _) if answer.is_ok() => {
            follow_theme(app, daemon);
            follow_logo(app, daemon);
            push(app, "__VERSO_PUSH_SNAPSHOT__", &daemon.rules().snapshot());
        }
        _ => {}
    }
    follow_settings(app, daemon);
    answer
}

/// Watches the folders among these files, like the button that chooses one. Answers whether there
/// was any.
fn add_folders(rules: &RuleBook, files: &[PathBuf]) -> bool {
    let folders: Vec<_> = files.iter().filter(|file| file.is_dir()).collect();
    for folder in &folders {
        rules.add_folder(folder, RuleTargetMode::Subfolders);
    }
    !folders.is_empty()
}

/// The person dropped files on the window.
fn receive_drop(app: &AppHandle, files: Vec<PathBuf>) {
    let app = app.clone();
    thread::spawn(move || {
        let daemon = Arc::clone(&app.state::<Arc<VersoDaemon>>());
        if add_folders(daemon.rules(), &files) {
            follow_settings(&app, &daemon);
            push(&app, "__VERSO_PUSH_SNAPSHOT__", &daemon.rules().snapshot());
            daemon.start_photo_indexing();
        }
    });
}

/// Runs a command chosen outside the interface, then shows its result there.
fn run_command(app: &AppHandle, command: &'static str, payload: Value) {
    let app = app.clone();
    thread::spawn(move || {
        let daemon = Arc::clone(&app.state::<Arc<VersoDaemon>>());
        match dispatch(&app, &daemon, command, payload) {
            Ok(_) => push(&app, "__VERSO_PUSH_SNAPSHOT__", &daemon.rules().snapshot()),
            Err(error) => eprintln!("{command}: {error}"),
        }
    });
}

#[tauri::command]
async fn verso_ipc(
    app: AppHandle,
    daemon: State<'_, Arc<VersoDaemon>>,
    command: String,
    payload: Option<Value>,
) -> Result<Value, String> {
    let payload = payload.unwrap_or_else(|| json!({}));

    if command == "setWindowTitle" {
        let title = payload.get("title").and_then(Value::as_str);
        if let (Some(title), Some(window)) = (title, app.get_webview_window(WINDOW)) {
            let _ = window.set_title(title);
        }
        return Ok(json!({ "ok": true }));
    }

    let daemon = Arc::clone(&daemon);
    tauri::async_runtime::spawn_blocking(move || dispatch(&app, &daemon, &command, payload))
        .await
        .map_err(|error| format!("IPC worker join error: {error}"))?
}

fn start(app: &AppHandle, daemon: &Arc<VersoDaemon>) {
    let listener = app.clone();
    daemon.photo_indexer.set_listener(Arc::new(move |progress| {
        push(&listener, "__VERSO_AI_PROGRESS__", &progress);
    }));

    let listener = app.clone();
    daemon.set_story_listener(Arc::new(move |progress| {
        push(&listener, "__VERSO_STORY_PROGRESS__", &progress);
    }));

    let (sorted_app, sorted_daemon) = (app.clone(), Arc::clone(daemon));
    let watcher = FolderWatcher::start(Arc::clone(daemon), move || {
        push(&sorted_app, "__VERSO_PUSH_SNAPSHOT__", &sorted_daemon.rules().snapshot());
        sorted_daemon.start_photo_indexing();
    });
    match watcher {
        Ok(watcher) => drop(app.state::<SharedWatcher>().set(watcher)),
        Err(error) => eprintln!("Folders cannot be watched: {error}"),
    }

    let (backup_app, backup_daemon) = (app.clone(), Arc::clone(daemon));
    // Windows has no simple message for a disk that comes. Looking for a folder costs nothing.
    let backup = thread::Builder::new().name("verso-automatic-backup".into()).spawn(move || loop {
        if let Some(watcher) = backup_app.state::<SharedWatcher>().get() {
            watcher.watch(backup_daemon.watched_folders());
        }
        if backup_daemon.rules().back_up_if_due() {
            push(&backup_app, "__VERSO_PUSH_SNAPSHOT__", &backup_daemon.rules().snapshot());
        }
        thread::sleep(Duration::from_secs(20));
    });
    if let Err(error) = backup {
        eprintln!("The automatic backup did not start: {error}");
    }

    follow_settings(app, daemon);
    daemon.start_photo_indexing();
    let is_in_background = env::args().any(|argument| argument == IN_BACKGROUND);
    if !is_in_background || !app.state::<Tray>().is_shown() {
        show_window(app);
    }
}

pub fn run() {
    // So that the person finds where to add a model of faces. Verso works without this folder.
    if let Some(folder) = verso_core::local_faces::own_models_folder() {
        let _ = std::fs::create_dir_all(folder);
    }
    let daemon =
        Arc::new(VersoDaemon::new(RuleBook::default_state_file(), PhotoIndex::default_file()));
    let thumbnails =
        ThumbnailProtocol::new(ThumbnailService::new(ThumbnailService::default_disk_dir()));
    let started = Arc::clone(&daemon);

    tauri::Builder::default()
        // First, so that a second Verso stops before it sorts the same folders.
        .plugin(tauri_plugin_single_instance::init(|app, _arguments, _folder| show_window(app)))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec![IN_BACKGROUND])))
        .manage(daemon)
        .manage(Tray::default())
        .manage(SharedWatcher::new())
        .setup(move |app| {
            start(app.handle(), &started);
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("verso", move |_context, request, responder| {
            thumbnails.answer(request, move |response| responder.respond(response));
        })
        .invoke_handler(tauri::generate_handler![verso_ipc])
        .build(tauri::generate_context!())
        .expect("error while building the Verso application")
        .run(|app, event| {
            if let RunEvent::WindowEvent {
                event: WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }),
                ..
            } = &event
            {
                receive_drop(app, paths.clone());
            }
            // Nobody can stop the microphone once the window is gone.
            if let RunEvent::WindowEvent { event: WindowEvent::Destroyed, .. } = &event {
                let daemon = Arc::clone(&app.state::<Arc<VersoDaemon>>());
                thread::spawn(move || drop(daemon.finish_story()));
            }
            // Closing the window keeps the icon near the clock. Quitting gives an exit code.
            if let RunEvent::ExitRequested { code, api, .. } = event {
                if code.is_none() && app.state::<Tray>().is_shown() {
                    api.prevent_exit();
                } else {
                    app.state::<Arc<VersoDaemon>>().rules().finish_changes();
                }
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use verso_core::safe_file::{canonical, temporary_sibling};

    #[test]
    fn only_the_folders_that_are_dropped_are_watched() {
        let home = temporary_sibling(&canonical(&env::temp_dir()).unwrap().join("drop"));
        let (folder, photo) = (home.join("Photos"), home.join("a.jpg"));
        fs::create_dir_all(&folder).unwrap();
        fs::write(&photo, "photo").unwrap();
        let daemon = VersoDaemon::new(Some(home.join("state.json")), home.join("index.sqlite"));

        assert!(!add_folders(daemon.rules(), std::slice::from_ref(&photo)));
        assert!(daemon.watched_folders().is_empty());
        assert!(add_folders(daemon.rules(), &[photo, folder.clone()]));
        assert_eq!(daemon.watched_folders(), [folder]);
        let _ = fs::remove_dir_all(&home);
    }
}
