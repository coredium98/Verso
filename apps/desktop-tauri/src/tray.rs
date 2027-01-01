//! The icon of Verso near the clock. It keeps sorting photos after the window is closed, like
//! the menu bar icon of the Mac app.

use crate::{logo, run_command, show_window};
use serde_json::json;
use std::sync::Mutex;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::AppHandle;
use verso_core::rules::{AccentColor, HostState};

const ID: &str = "verso";

/// What the icon shows. It is only rebuilt when this changes.
#[derive(Clone, PartialEq)]
struct Shown {
    language: String,
    is_paused: bool,
    color: AccentColor,
}

#[derive(Default)]
pub struct Tray(Mutex<Option<Shown>>);

struct Texts {
    open: &'static str,
    pause: &'static str,
    resume: &'static str,
    quit: &'static str,
}

const FRENCH: Texts = Texts {
    open: "Ouvrir Verso",
    pause: "Mettre en pause",
    resume: "Reprendre",
    quit: "Quitter Verso",
};

const ENGLISH: Texts = Texts {
    open: "Open Verso",
    pause: "Pause",
    resume: "Resume",
    quit: "Quit Verso",
};

impl Tray {
    /// True while closing the window must leave Verso running.
    pub fn is_shown(&self) -> bool {
        self.0.lock().is_ok_and(|shown| shown.is_some())
    }

    pub fn update(&self, app: &AppHandle, state: &HostState) -> tauri::Result<()> {
        let wanted = state.show_menu_bar_extra.then(|| Shown {
            language: state.ui_language.clone(),
            is_paused: state.is_globally_paused,
            color: state.preferences.accent_color,
        });
        let Ok(mut shown) = self.0.lock() else {
            return Ok(());
        };
        if *shown == wanted {
            return Ok(());
        }
        match &wanted {
            None => drop(app.remove_tray_by_id(ID)),
            Some(wanted) => {
                let menu = menu(app, wanted)?;
                match app.tray_by_id(ID) {
                    Some(icon) => {
                        icon.set_menu(Some(menu))?;
                        icon.set_icon(logo::for_tray(app, wanted.color))?;
                    }
                    None => add_icon(app, &menu, wanted.color)?,
                }
            }
        }
        *shown = wanted;
        Ok(())
    }
}

fn menu(app: &AppHandle, shown: &Shown) -> tauri::Result<Menu<tauri::Wry>> {
    let texts = if shown.language == "en" { &ENGLISH } else { &FRENCH };
    let pause = if shown.is_paused { ("resume", texts.resume) } else { ("pause", texts.pause) };
    let item = |(id, text): (&str, &str)| MenuItem::with_id(app, id, text, true, None::<&str>);
    Menu::with_items(
        app,
        &[
            &item(("open", texts.open))?,
            &item(pause)?,
            &PredefinedMenuItem::separator(app)?,
            &item(("quit", texts.quit))?,
        ],
    )
}

fn add_icon(app: &AppHandle, menu: &Menu<tauri::Wry>, color: AccentColor) -> tauri::Result<()> {
    let mut icon = TrayIconBuilder::with_id(ID)
        .tooltip("Verso")
        .menu(menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_window(app),
            choice @ ("pause" | "resume") => {
                run_command(app, "setGlobalPause", json!({ "paused": choice == "pause" }));
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|icon, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_window(icon.app_handle());
            }
        });
    if let Some(picture) = logo::for_tray(app, color) {
        icon = icon.icon(picture);
    }
    icon.build(app).map(drop)
}
