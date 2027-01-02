//! The other apps that open photos: which one edits them, which ones stay out of the menus, and
//! which one is new on this computer. Each system finds its own apps. The choices are made here.

use super::RuleBook;
use crate::open_with::PhotoApp;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

/// What the person decided. It belongs to this computer: another one has other apps.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PhotoAppChoices {
    pub editor: EditorChoice,
    /// The apps that stay out of the menus.
    pub hidden: BTreeSet<String>,
    /// The apps that the person found alone: the system does not give them for photos.
    pub added: BTreeSet<String>,
    /// The names of the apps that were already here. `None` the first time.
    pub known: Option<BTreeSet<String>>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EditorChoice {
    /// The only app made for photos, if there is just one.
    #[default]
    Automatic,
    None,
    App(String),
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct InstalledApps {
    pub apps: Vec<PhotoApp>,
    #[serde(default)]
    pub looks_for_new: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct EditorRequest {
    /// Absent: no app.
    #[serde(rename = "appID")]
    pub app_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ShownApp {
    #[serde(rename = "appID")]
    pub app_id: String,
    pub is_shown: bool,
}

#[derive(Deserialize)]
pub(super) struct AddedApp {
    #[serde(rename = "appID")]
    pub app_id: String,
}

/// The apps of this computer, with what the person decided about them.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArrangedApps {
    pub apps: Vec<ArrangedApp>,
    /// The app that edits photos in one click.
    #[serde(rename = "editorID")]
    pub editor_id: Option<String>,
    /// An app for photos that was not here the last time. It is only told once.
    #[serde(rename = "newAppID")]
    pub new_app_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArrangedApp {
    #[serde(flatten)]
    pub app: PhotoApp,
    pub is_shown: bool,
}

impl PhotoAppChoices {
    pub fn is_unset(&self) -> bool {
        *self == Self::default()
    }

    fn editor<'a>(&self, apps: &'a [PhotoApp]) -> Option<&'a PhotoApp> {
        let shown = || apps.iter().filter(|app| !self.hidden.contains(&app.id));
        let chosen = match &self.editor {
            EditorChoice::None => return None,
            EditorChoice::App(id) => shown().find(|app| app.id == *id),
            EditorChoice::Automatic => None,
        };
        // An app that is gone leaves its place, rather than a button that does nothing.
        chosen.or_else(|| {
            let mut made_for_photos = shown().filter(|app| app.is_for_photos);
            made_for_photos.next().filter(|_| made_for_photos.next().is_none())
        })
    }

    /// Remembers the apps of today, and gives the first one that was not here.
    fn find_new<'a>(&mut self, apps: &'a [PhotoApp]) -> Option<&'a PhotoApp> {
        let names = apps.iter().map(|app| app.name.clone());
        let Some(known) = &mut self.known else {
            self.known = Some(names.collect());
            return None;
        };
        let new = apps.iter().find(|app| app.is_for_photos && !known.contains(&app.name));
        known.extend(names);
        new
    }
}

impl RuleBook {
    pub(super) fn arrange_photo_apps(&self, InstalledApps { apps, looks_for_new }: InstalledApps) -> ArrangedApps {
        let before = self.photo_app_choices();
        let mut choices = before.clone();
        let mut new_app_id = None;
        if looks_for_new {
            new_app_id = choices.find_new(&apps).map(|app| app.id.clone());
            // The next app is offered, and does not take the place of this one.
            if choices.editor == EditorChoice::Automatic {
                let only = choices.editor(&apps).map(|app| EditorChoice::App(app.id.clone()));
                choices.editor = only.unwrap_or_default();
            }
            if choices != before {
                self.update(|state| state.photo_apps = choices.clone());
            }
        }
        ArrangedApps {
            editor_id: choices.editor(&apps).map(|app| app.id.clone()),
            new_app_id,
            apps: apps
                .into_iter()
                .map(|app| ArrangedApp { is_shown: !choices.hidden.contains(&app.id), app })
                .collect(),
        }
    }

    pub(super) fn choose_photo_editor(&self, EditorRequest { app_id }: EditorRequest) {
        self.update(|state| {
            let choices = &mut state.photo_apps;
            if let Some(id) = &app_id {
                choices.hidden.remove(id);
            }
            choices.editor = app_id.map_or(EditorChoice::None, EditorChoice::App);
        });
    }

    pub(super) fn show_photo_app(&self, ShownApp { app_id, is_shown }: ShownApp) {
        self.update(|state| {
            let hidden = &mut state.photo_apps.hidden;
            if is_shown {
                hidden.remove(&app_id);
            } else {
                hidden.insert(app_id);
            }
        });
    }

    /// Keeps an app that the person found, so that nobody has to look for it twice.
    pub(super) fn add_photo_app(&self, app_id: String) {
        self.update(|state| {
            state.photo_apps.hidden.remove(&app_id);
            state.photo_apps.added.insert(app_id);
        });
    }

    pub fn photo_app_choices(&self) -> PhotoAppChoices {
        self.read(|state| state.photo_apps.clone())
    }
}
