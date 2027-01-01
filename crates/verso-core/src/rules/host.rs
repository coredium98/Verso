//! What only the app around the interface needs: system folders, menus and photo edits.

use super::arrivals::DiskChange;
use super::commands::{answer, parse, Answer};
use super::model::Preferences;
use super::{iso_timestamp, lock, AnswerSource, NewQuestionnaire, Problem, RuleBook};
use crate::known_places::place_named;
use crate::metadata::GPSCoordinate;
use crate::metadata_engine::MetadataEdit;
use crate::naming::RuleTargetMode;
use crate::suggestions::TypedDate;
use crate::photo_library::PhotoLibrary;
use crate::photo_view::MOST_STARS;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;
use std::time::Duration;

/// The settings that menus and the folder watcher depend on. Reading them never touches the disk.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostState {
    pub is_globally_paused: bool,
    pub launch_at_login_enabled: bool,
    pub show_menu_bar_extra: bool,
    pub ui_language: String,
    pub preferences: Preferences,
    pub master_files_locked: bool,
    pub has_renames: bool,
    pub folders: Vec<HostFolder>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostFolder {
    pub id: String,
    pub path: String,
    pub is_enabled: bool,
    pub target_mode: RuleTargetMode,
    pub custom_prefix: String,
    pub include_nested_subfolders: bool,
    pub bookmark_data: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum LatestAction {
    Rename,
    Metadata,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AddFolder {
    path: PathBuf,
    target_mode: RuleTargetMode,
    bookmark_data: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FolderAccess {
    #[serde(rename = "ruleID")]
    rule_id: String,
    /// The new place of the folder, when the person chose it again.
    path: Option<PathBuf>,
    bookmark_data: Option<String>,
}

#[derive(Deserialize)]
struct ApplePhoto {
    path: PathBuf,
    id: String,
}

#[derive(Deserialize)]
struct Recording {
    photo: PathBuf,
    recording: PathBuf,
}

#[derive(Deserialize)]
struct AskFamily {
    #[serde(flatten)]
    questionnaire: NewQuestionnaire,
    folder: PathBuf,
}

#[derive(Deserialize)]
struct HostProblem {
    detail: String,
}

fn milliseconds(wait: Option<Duration>) -> Option<u64> {
    // Rounded up: a look that comes too early would find nothing to do.
    wait.map(|wait| wait.as_millis() as u64 + 1)
}

impl RuleBook {
    /// Answers the app itself. The interface cannot send these commands.
    pub fn call_from_host(&self, command: &str, payload: &Value) -> Option<Answer> {
        Some(match command {
            "hostState" => answer(self.host_state()),
            "addFolder" => parse(command, payload).and_then(|request: AddFolder| {
                let id = self.add_folder(&request.path, request.target_mode);
                if let Some(id) = &id {
                    self.save_folder_access(id, request.bookmark_data);
                }
                answer(id)
            }),
            "saveFolderAccess" => parse(command, payload).and_then(|request: FolderAccess| {
                if let Some(path) = &request.path {
                    self.relocate_folder(&request.rule_id, path);
                }
                self.save_folder_access(&request.rule_id, request.bookmark_data);
                answer(())
            }),
            "diskChanged" => parse(command, payload).and_then(|changes: Vec<DiskChange>| {
                answer(milliseconds(self.disk_changed(&changes)))
            }),
            "sentToApplePhotos" => parse(command, payload)
                .and_then(|paths: Vec<String>| answer(self.sent_to_apple_photos(&paths))),
            "rememberApplePhoto" => parse(command, payload).and_then(|photo: ApplePhoto| {
                self.remember_apple_photo(photo.path, photo.id);
                answer(())
            }),
            "useBackupFolder" => parse(command, payload)
                .and_then(|folder: PathBuf| answer(self.choose_backup_folder(&folder)?)),
            "restoreBackupTo" => parse(command, payload)
                .and_then(|folder: PathBuf| answer(self.restore_everything(&folder)?)),
            "useContactsFile" => parse(command, payload)
                .and_then(|file: PathBuf| answer(self.import_contacts(&file)?)),
            "writeQuestionnaire" => parse(command, payload).and_then(|request: AskFamily| {
                answer(self.write_questionnaire(&request.questionnaire, &request.folder)?)
            }),
            "readQuestionnaire" => parse(command, payload)
                .and_then(|source: AnswerSource| answer(self.read_questionnaire(&source)?)),
            "searchImportedContacts" => parse(command, payload)
                .and_then(|text: String| answer(self.search_contacts(&text))),
            "backUpIfDue" => answer(self.back_up_if_due()),
            "releaseBackupDisk" => parse(command, payload).and_then(|disk: PathBuf| {
                self.release_backup_disk(&disk);
                answer(())
            }),
            "keepVoice" => parse(command, payload)
                .and_then(|r: Recording| answer(self.keep_voice(&r.photo, &r.recording))),
            "lookAgain" => answer(milliseconds(self.look_again())),
            "latestActionKind" => answer(self.latest_action_kind()),
            "undoneActionKind" => answer(self.undone_action_kind()),
            "redoRename" => {
                self.redo_latest_rename();
                answer(self.snapshot())
            }
            "reportProblem" => parse(command, payload).and_then(|problem: HostProblem| {
                self.report(Some(Problem::Other { detail: problem.detail }));
                answer(())
            }),
            _ => return None,
        })
    }

    pub fn preferences(&self) -> Preferences {
        self.read(|state| state.preferences.clone())
    }

    pub fn host_state(&self) -> HostState {
        self.read(|state| HostState {
            is_globally_paused: state.is_globally_paused,
            launch_at_login_enabled: state.launch_at_login_enabled,
            show_menu_bar_extra: state.show_menu_bar_extra,
            ui_language: state.ui_language.clone(),
            preferences: state.preferences.clone(),
            master_files_locked: state.master_files_locked,
            has_renames: !state.recent_activity.is_empty(),
            folders: state
                .rules
                .iter()
                .map(|rule| HostFolder {
                    id: rule.id.clone(),
                    path: rule.folder_path.clone(),
                    is_enabled: rule.is_enabled,
                    target_mode: rule.target_mode,
                    custom_prefix: rule.custom_prefix.clone(),
                    include_nested_subfolders: rule.include_nested_subfolders,
                    bookmark_data: rule.bookmark_data.clone(),
                })
                .collect(),
        })
    }

    fn save_folder_access(&self, rule_id: &str, bookmark_data: Option<String>) {
        if bookmark_data.is_some() {
            self.update_rule(rule_id, |rule| rule.bookmark_data = bookmark_data);
        }
    }

    /// Reads the dates and the places that were typed. An approximate date also leaves its words in
    /// the caption, unless the person wrote another one: `1962:01:01` alone would look exact.
    pub fn read_choices(&self, edits: &[MetadataEdit]) -> Vec<MetadataEdit> {
        let language = self.language();
        let mut edits = edits.to_vec();
        self.read_favorites(&mut edits);
        for MetadataEdit { patch, .. } in &mut edits {
            if let Some(text) = patch.date_text.take() {
                let date = TypedDate::read(&text, &language);
                let is_captioned = patch.caption.as_deref().is_some_and(|text| !text.trim().is_empty());
                if let Some(note) = date.as_ref().and_then(TypedDate::note).filter(|_| !is_captioned) {
                    patch.added_captions.push(note.to_string());
                }
                // A text that is no date goes on as it is: the photo is refused with the reason.
                patch.exif_date_string = Some(date.map_or(text, |date| date.exif_date_string));
            }
            let Some(text) = patch.place_text.take() else { continue };
            match place_named(&text) {
                Some(town) => {
                    let position = town.latitude.zip(town.longitude);
                    patch.gps = position.map(|(latitude, longitude)| GPSCoordinate { latitude, longitude, altitude: None });
                    patch.city = Some(town.city);
                    patch.state = Some(town.state);
                    patch.country = Some(town.country);
                }
                None => patch.sublocation = Some(text.trim().to_string()),
            }
        }
        edits
    }

    /// The other apps only know stars, so a favorite is a photo with all of them.
    fn read_favorites(&self, edits: &mut [MetadataEdit]) {
        let chosen = edits.iter().filter(|edit| edit.patch.favorite.is_some());
        let files: Vec<_> = chosen.map(|edit| (edit.path.clone(), String::new())).collect();
        if files.is_empty() {
            return;
        }
        let photos = self.library.read(files);
        let stars: HashMap<PathBuf, u8> =
            photos.iter().map(|photo| (PathBuf::from(&photo.file_path), photo.rating.unwrap_or(0))).collect();
        self.update(|state| {
            for MetadataEdit { path, patch } in edits {
                let Some(is_favorite) = patch.favorite.take() else { continue };
                let current = stars.get(path).copied().unwrap_or(0);
                patch.rating = Some(match is_favorite {
                    true => {
                        if (1..MOST_STARS).contains(&current) {
                            state.earlier_stars.insert(path.clone(), current);
                        } else if current == 0 {
                            state.earlier_stars.remove(path);
                        }
                        MOST_STARS
                    }
                    false if current == MOST_STARS => state.earlier_stars.get(path).copied().unwrap_or(0),
                    false => current,
                });
            }
        });
    }

    /// Changes what photos contain, while no photo is renamed. Refused with a message for the
    /// person when they protected the original files.
    pub fn edit_photos<T>(&self, edit: impl FnOnce(&PhotoLibrary) -> T) -> Result<T, String> {
        let _action = lock(&self.actions);
        match self.refuse_when_locked() {
            Some(message) => Err(message),
            None => Ok(edit(&self.library)),
        }
    }

    /// What undoing the most recent action would revert.
    pub fn latest_action_kind(&self) -> Option<LatestAction> {
        let edited_at = self.library.latest_action_at();
        let edited_at = edited_at.map(|millis| iso_timestamp(millis as i64));
        let renamed_at = self.latest_rename_at();
        // The details that copies left in the photo that stayed are undone with their departure.
        let action = self.read(|state| state.recent_activity.first()?.batch_id.clone());
        if edited_at.is_none() && renamed_at.is_none() {
            None
        } else if edited_at >= renamed_at && !self.library.is_latest_action(action.as_deref()) {
            Some(LatestAction::Metadata)
        } else {
            Some(LatestAction::Rename)
        }
    }

    /// What can be done again: the action undone last, unless another one came since.
    pub fn undone_action_kind(&self) -> Option<LatestAction> {
        let date = |millis: u64| iso_timestamp(millis as i64);
        let latest = self.library.latest_action_at().map(date).max(self.latest_rename_at());
        let action = self.read(|state| state.undone.last()?.first()?.batch_id.clone());
        let is_merge = self.library.is_undone_action(action.as_deref());
        let edit = if is_merge { LatestAction::Rename } else { LatestAction::Metadata };
        let edited = self.library.undone_at().map(|at| (date(at), edit));
        let renamed = self.read(|state| Some(state.undone.last()?.first()?.timestamp.clone()));
        let renamed = renamed.map(|at| (at, LatestAction::Rename));
        // The latest one is undone first, so the earliest one was undone last.
        let (at, kind) = edited.into_iter().chain(renamed).min_by(|a, b| a.0.cmp(&b.0))?;
        (Some(at) > latest).then_some(kind)
    }
}
