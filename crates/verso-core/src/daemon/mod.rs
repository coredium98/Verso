//! Everything the interface can ask, for the app of any system.

mod analysis;
mod exports;
mod media;
mod request;
mod story;
mod system;

#[cfg(test)]
mod tests;

use crate::local_faces::face_model;
use crate::metadata::MediaMetadataDTO;
use crate::metadata_engine::{ErrorCode, ExifToolCommand, FileOutcome, MetadataEdit};
use crate::photo_index::PhotoIndex;
use crate::photo_indexer::PhotoIndexer;
use crate::photo_library::PhotoLibrary;
use crate::storyteller::Storyteller;
use crate::rules::{unique_id, Answer, AppSnapshot, Appearance, LatestAction, RuleBook};
use request::Request;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Receives the details of photos that were not known yet.
pub type MediaBatchListener = Arc<dyn Fn(MediaMetadataBatchEventDTO) + Send + Sync>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaMetadataBatchEventDTO {
    #[serde(rename = "ruleID")]
    pub rule_id: String,
    pub items: Vec<MediaMetadataDTO>,
    pub is_complete: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyMetadataBatchResultDTO {
    pub updated_count: usize,
    pub failed_count: usize,
    pub first_error: Option<String>,
    /// Translated by the interface. `first_error` keeps the technical detail.
    pub first_error_code: Option<ErrorCode>,
    pub can_undo_metadata: bool,
    pub updated_items: Vec<MediaMetadataDTO>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ReplayedActionDTO {
    /// `none`, `rename` or `metadata`.
    pub kind: &'static str,
    pub snapshot: Option<AppSnapshot>,
    pub metadata: Option<ApplyMetadataBatchResultDTO>,
}

impl ApplyMetadataBatchResultDTO {
    fn refused(file_count: usize, reason: String, can_undo_metadata: bool) -> Self {
        Self {
            updated_count: 0,
            failed_count: file_count,
            first_error: Some(reason),
            first_error_code: None,
            can_undo_metadata,
            updated_items: Vec::new(),
        }
    }
}

pub struct VersoDaemon {
    rules: RuleBook,
    library: Arc<PhotoLibrary>,
    pub photo_indexer: Arc<PhotoIndexer>,
    storyteller: Storyteller,
}

impl VersoDaemon {
    pub fn new(state_file: Option<PathBuf>, index_file: PathBuf) -> Self {
        let undo_directory = state_file
            .as_ref()
            .and_then(|file| file.parent())
            .map_or_else(std::env::temp_dir, Path::to_path_buf)
            .join("metadata-undo");
        let exiftool = ExifToolCommand::locate(&ExifToolCommand::bundled_directories());
        // Earlier versions kept the metadata of the photos in this file.
        let _ = fs::remove_file(index_file.with_file_name("metadata-cache-v2.json"));
        let library = Arc::new(PhotoLibrary::new(exiftool, undo_directory, index_file));
        Self {
            rules: RuleBook::new(state_file, Arc::clone(&library), "fr"),
            photo_indexer: Arc::new(PhotoIndexer::new(Arc::clone(&library.index))),
            library,
            storyteller: Storyteller::default(),
        }
    }

    /// Light, dark, or like the system.
    pub fn appearance(&self) -> Appearance {
        self.rules.preferences().appearance
    }

    /// The folders, their rules and the settings.
    pub fn rules(&self) -> &RuleBook {
        &self.rules
    }

    /// The folders whose new photos are sorted at once. None while everything is paused.
    pub fn watched_folders(&self) -> Vec<PathBuf> {
        if self.rules.read(|state| state.is_globally_paused) {
            Vec::new()
        } else {
            self.folders_to_index()
        }
    }

    fn index(&self) -> &PhotoIndex {
        &self.library.index
    }

    fn folders_to_index(&self) -> Vec<PathBuf> {
        self.rules.read(|state| {
            let rules = state.rules.iter().filter(|rule| rule.is_enabled);
            rules.map(|rule| rule.root().to_path_buf()).collect()
        })
    }

    /// Analyzes new and changed photos in the background.
    pub fn start_photo_indexing(self: &Arc<Self>) {
        let daemon = Arc::downgrade(self);
        self.photo_indexer.start(move || {
            let daemon = daemon.upgrade();
            daemon.map_or_else(Vec::new, |daemon| daemon.folders_to_index())
        });
    }

    fn start_photo_indexing_if_shown(self: &Arc<Self>) {
        if self.photo_indexer.has_listener() {
            self.start_photo_indexing();
        }
    }

    /// Photos and videos of an album, of a watched folder or of one of its subfolders.
    fn inspect_rule(
        &self,
        rule_id: &str,
        subfolder: Option<&str>,
    ) -> Vec<MediaMetadataDTO> {
        self.library.read(self.rules.list_media(rule_id, subfolder, true))
    }

    fn edit_photos(
        &self,
        file_count: usize,
        edit: impl FnOnce(&PhotoLibrary) -> Vec<FileOutcome>,
    ) -> ApplyMetadataBatchResultDTO {
        self.edited(file_count, self.rules.edit_photos(edit))
    }

    /// What a change of the photos did, or why it was refused.
    fn edited(
        &self,
        file_count: usize,
        outcomes: Result<Vec<FileOutcome>, String>,
    ) -> ApplyMetadataBatchResultDTO {
        match outcomes {
            Ok(outcomes) => self.metadata_result(&outcomes),
            Err(message) => {
                let can_undo = self.library.can_undo();
                ApplyMetadataBatchResultDTO::refused(file_count, message, can_undo)
            }
        }
    }

    fn apply_metadata_edits(
        &self,
        edits: &[MetadataEdit],
        undo_group: Option<String>,
    ) -> ApplyMetadataBatchResultDTO {
        let group = undo_group.unwrap_or_else(|| unique_id("edit"));
        let edits = self.rules.read_choices(edits);
        self.edit_photos(edits.len(), |library| library.apply(&edits, &group))
    }

    fn undo_metadata(&self) -> ApplyMetadataBatchResultDTO {
        self.edited(0, self.rules.undo_metadata())
    }

    /// Reverts the most recent action, whether it renamed photos or changed their metadata.
    fn undo_latest_action(&self) -> ReplayedActionDTO {
        let (kind, snapshot, metadata) = match self.rules.latest_action_kind() {
            None => ("none", None, None),
            Some(LatestAction::Metadata) => ("metadata", None, Some(self.undo_metadata())),
            Some(LatestAction::Rename) => {
                self.rules.undo_latest_action();
                ("rename", Some(self.rules.snapshot()), None)
            }
        };
        ReplayedActionDTO { kind, snapshot, metadata }
    }

    /// Does again the action that was undone last.
    fn redo_latest_action(&self) -> ReplayedActionDTO {
        let (kind, snapshot, metadata) = match self.rules.undone_action_kind() {
            None => ("none", None, None),
            Some(LatestAction::Metadata) => {
                ("metadata", None, Some(self.edited(0, self.rules.redo_metadata())))
            }
            Some(LatestAction::Rename) => {
                self.rules.redo_latest_rename();
                ("rename", Some(self.rules.snapshot()), None)
            }
        };
        ReplayedActionDTO { kind, snapshot, metadata }
    }

    /// Summarizes the outcomes and reads the changed photos again.
    fn metadata_result(&self, outcomes: &[FileOutcome]) -> ApplyMetadataBatchResultDTO {
        let updated: Vec<(PathBuf, String)> = outcomes
            .iter()
            .filter(|outcome| outcome.error.is_none())
            .map(|outcome| (outcome.path.clone(), self.relative_folder_of(&outcome.path)))
            .collect();
        let updated_count = updated.len();
        let first_failure = outcomes
            .iter()
            .find_map(|outcome| Some((&outcome.path, outcome.error.as_ref()?)));
        let updated_items = self.library.read(updated);
        ApplyMetadataBatchResultDTO {
            updated_count,
            failed_count: outcomes.len() - updated_count,
            first_error: first_failure.map(|(path, error)| {
                let name = path.file_name().unwrap_or_default();
                format!("{}: {}", name.to_string_lossy(), error.detail)
            }),
            first_error_code: first_failure.map(|(_, error)| error.code),
            can_undo_metadata: self.library.can_undo(),
            updated_items,
        }
    }

    /// Folder of a photo relative to the watched folder that contains it.
    fn relative_folder_of(&self, path: &Path) -> String {
        let found = self.rules.read(|state| {
            let (_, relative) = state.rule_for_folder(path.parent()?)?;
            Some(relative)
        });
        found.unwrap_or_default()
    }

    /// Runs a command of the interface. Each group of commands has its own file.
    pub fn dispatch(
        self: &Arc<Self>,
        command: &str,
        mut payload: Value,
        push_media_batch: MediaBatchListener,
    ) -> Answer {
        if command == "findFolderTodo" {
            // The faces of two models cannot be compared: the list needs to know which one runs here.
            payload["faceModel"] = face_model().id.into();
        }
        let request = Request(&payload);
        self.rules
            .call(command, &payload)
            .or_else(|| self.media_command(command, request, push_media_batch))
            .or_else(|| self.analysis_command(command, request))
            .or_else(|| self.export_command(command, request))
            .or_else(|| self.story_command(command, request))
            .or_else(|| self.system_command(command, request))
            .unwrap_or_else(|| Err(format!("Unknown command: {command}")))
    }
}
