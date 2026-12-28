use crate::ai_engine::{detect_faces_in_file_rust, LOCAL_AI_MODEL_ID};
use crate::photo_index::{analyze_people, analyze_scans, find_similar_photos, PhotoIndex};
use crate::photo_indexer::PhotoIndexer;
use crate::photo_library::PhotoLibrary;
use crate::inventory_export::{export_archival_inventory_rust, ArchivalInventoryResultDTO};
use crate::scan_restoration::{
    preview_photo_restoration_rust, save_restored_photo_copy_rust, split_flatbed_scan_rust,
};
use crate::safe_file::free_path;
use crate::souvenir_pdf::{
    export_souvenir_book_pdf_rust, SouvenirBookPayloadDTO, SouvenirBookResultDTO,
};
use crate::metadata::{
    collect_folder_media_paths, fast_media_summary, search_places_nominatim, FaceRegion,
    MediaMetadataDTO, MediaMetadataPatch,
};
use crate::metadata_engine::{ErrorCode, ExifToolCommand, FileOutcome, MetadataEdit};
use crate::thumbnails::open_upright;
use crate::naming::RuleTargetMode;
use crate::rules::{unique_id, AppSnapshot, Appearance, LatestAction, RuleBook};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;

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
pub struct UndoLatestActionResultDTO {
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

    /// Photos and videos of a watched folder, or of one of its subfolders.
    fn inspect_rule(
        &self,
        rule_id: &str,
        subfolder: Option<&str>,
    ) -> Vec<MediaMetadataDTO> {
        let Some(rule) = self.rules.rule(rule_id) else {
            return Vec::new();
        };
        let root = rule.root();
        let directory = match subfolder {
            Some(subfolder) if !subfolder.is_empty() => root.join(subfolder),
            _ => root.to_path_buf(),
        };
        self.inspect_folder(root, &directory)
    }

    fn edit_photos(
        &self,
        file_count: usize,
        edit: impl FnOnce(&PhotoLibrary) -> Vec<FileOutcome>,
    ) -> ApplyMetadataBatchResultDTO {
        match self.rules.edit_photos(edit) {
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
        self.edit_photos(edits.len(), |library| library.apply(edits, &group))
    }

    fn undo_metadata(&self) -> ApplyMetadataBatchResultDTO {
        self.edit_photos(0, PhotoLibrary::undo_latest)
    }

    /// Reverts the most recent action, whether it renamed photos or changed their metadata.
    fn undo_latest_action(&self) -> UndoLatestActionResultDTO {
        let (kind, snapshot, metadata) = match self.rules.latest_action_kind() {
            None => ("none", None, None),
            Some(LatestAction::Metadata) => ("metadata", None, Some(self.undo_metadata())),
            Some(LatestAction::Rename) => {
                self.rules.undo_latest_action();
                ("rename", Some(self.rules.snapshot()), None)
            }
        };
        UndoLatestActionResultDTO { kind, snapshot, metadata }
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

    fn export_jpeg(&self, source: &Path, target: &Path, max: Option<u32>) -> Result<(), String> {
        let mut picture = open_upright(source).ok_or("This photo format cannot be converted")?;
        if let Some(max) = max.filter(|max| *max >= 400) {
            if picture.width() > max || picture.height() > max {
                picture = picture.resize(max, max, image::imageops::FilterType::Lanczos3);
            }
        }
        self.library.save_jpeg_copy(source, &picture, target)
    }

    /// Every photo and video below `directory`, with its metadata.
    fn inspect_folder(&self, root: &Path, directory: &Path) -> Vec<MediaMetadataDTO> {
        if !directory.is_dir() {
            return Vec::new();
        }
        self.library.read(collect_folder_media_paths(root, directory, true))
    }

    pub fn dispatch(
        self: &Arc<Self>,
        command: &str,
        payload: Value,
        push_media_batch: Arc<dyn Fn(MediaMetadataBatchEventDTO) + Send + Sync>,
    ) -> Result<Value, String> {
        if let Some(answer) = self.rules.call(command, &payload) {
            return answer;
        }
        let str_field = |key: &str| -> String {
            payload
                .get(key)
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string()
        };
        let opt_str_field = |key: &str| -> Option<String> {
            payload
                .get(key)
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .filter(|s| !s.is_empty())
        };

        let bool_field =
            |key: &str| payload.get(key).and_then(|v| v.as_bool()).unwrap_or(false);

        match command {
            "ping" => Ok(json!({ "ok": true, "runtime": "tauri-rust" })),

            "pickAndAddFolder" => {
                let target_mode = match payload.get("targetMode").and_then(|v| v.as_str()) {
                    Some("directFolder") => RuleTargetMode::DirectFolder,
                    _ => RuleTargetMode::Subfolders,
                };
                let folders = rfd::FileDialog::new().pick_folders().unwrap_or_default();
                for folder in &folders {
                    self.rules.add_folder(folder, target_mode);
                }
                if !folders.is_empty() {
                    self.start_photo_indexing_if_shown();
                }
                serde_json::to_value(self.rules.snapshot()).map_err(|e| e.to_string())
            }

            "updateWindow" => Ok(json!({ "ok": true })),

            "inspectMedia" => {
                let file_path = str_field("filePath");
                let path = PathBuf::from(&file_path);
                let relative_folder = self.relative_folder_of(&path);
                let inspected = self.library.read(vec![(path, relative_folder)]).pop();
                serde_json::to_value(inspected).map_err(|e| e.to_string())
            }

            "listFolderMedia" => {
                let rule_id = str_field("ruleID");
                let rel = opt_str_field("relativeSubfolderPath");
                let recursive = payload
                    .get("recursive")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(rel.is_none());
                let fast_only = payload
                    .get("fastOnly")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);

                let Some(rule_root) = self.rules.rule(&rule_id).map(|rule| rule.root().to_path_buf())
                else {
                    return Ok(json!([]));
                };
                let target_dir = match rel.as_deref() {
                    Some(r) => rule_root.join(r),
                    None => rule_root.clone(),
                };
                if !target_dir.is_dir() {
                    return Ok(json!([]));
                }

                let entries = collect_folder_media_paths(&rule_root, &target_dir, recursive);
                if !fast_only {
                    let items = self.library.read(entries);
                    return serde_json::to_value(items).map_err(|e| e.to_string());
                }

                let mut phase1: Vec<MediaMetadataDTO> = entries
                    .into_iter()
                    .filter_map(|(path, folder)| fast_media_summary(&path, folder))
                    .collect();
                // Without the index, every photo is read again.
                let _ = self.index().recall_metadata(&mut phase1);
                let uncached: Vec<(PathBuf, String)> = phase1
                    .iter()
                    .filter(|item| !item.metadata_loaded)
                    .map(|item| (PathBuf::from(&item.file_path), item.relative_folder.clone()))
                    .collect();

                if uncached.is_empty() {
                    push_media_batch(MediaMetadataBatchEventDTO {
                        rule_id,
                        items: Vec::new(),
                        is_complete: true,
                    });
                } else {
                    let library = Arc::clone(&self.library);
                    std::thread::spawn(move || {
                        const CHUNK_SIZE: usize = 200;
                        let total = uncached.len();
                        let mut index = 0usize;
                        while index < total {
                            let end = (index + CHUNK_SIZE).min(total);
                            let chunk_items = library.read(uncached[index..end].to_vec());
                            let is_complete = end >= total;
                            push_media_batch(MediaMetadataBatchEventDTO {
                                rule_id: rule_id.clone(),
                                items: chunk_items,
                                is_complete,
                            });
                            index = end;
                        }
                    });
                }

                serde_json::to_value(phase1).map_err(|e| e.to_string())
            }

            "applyMetadataBatch" => {
                let file_paths: Vec<PathBuf> = payload
                    .get("filePaths")
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default();
                let patch: MediaMetadataPatch =
                    serde_json::from_value(payload.get("patch").cloned().unwrap_or_default())
                        .map_err(|e| format!("Invalid metadata patch: {e}"))?;
                let edits: Vec<MetadataEdit> = file_paths
                    .into_iter()
                    .map(|path| MetadataEdit {
                        path,
                        patch: patch.clone(),
                    })
                    .collect();
                let result = self.apply_metadata_edits(&edits, opt_str_field("undoGroupID"));
                serde_json::to_value(result).map_err(|e| e.to_string())
            }

            "undoMetadataBatch" => {
                serde_json::to_value(self.undo_metadata()).map_err(|e| e.to_string())
            }

            "undoLatestAction" => {
                serde_json::to_value(self.undo_latest_action()).map_err(|e| e.to_string())
            }

            "quickLookMedia" => {
                let file_path = str_field("filePath");
                if !file_path.is_empty() {
                    #[cfg(target_os = "windows")]
                    {
                        let _ = Command::new("explorer.exe").arg(&file_path).spawn();
                    }
                    #[cfg(target_os = "macos")]
                    {
                        let _ = Command::new("qlmanage").args(["-p", &file_path]).spawn();
                    }
                }
                Ok(json!({ "ok": true }))
            }

            "revealInFinder" => {
                let target = str_field("path");
                if !target.is_empty() {
                    #[cfg(target_os = "windows")]
                    {
                        let p = Path::new(&target);
                        if p.is_file() {
                            let _ = Command::new("explorer.exe")
                                .arg(format!("/select,{}", target.replace('/', "\\")))
                                .spawn();
                        } else {
                            let _ = Command::new("explorer.exe")
                                .arg(target.replace('/', "\\"))
                                .spawn();
                        }
                    }
                    #[cfg(target_os = "macos")]
                    {
                        let _ = Command::new("open").args(["-R", &target]).spawn();
                    }
                }
                Ok(json!({ "ok": true }))
            }

            "copyToClipboard" => {
                let text = str_field("text");
                if let Ok(mut cb) = arboard::Clipboard::new() {
                    let _ = cb.set_text(text);
                }
                Ok(json!({ "ok": true }))
            }

            "reauthorizeFolder" => {
                if let Some(folder) = rfd::FileDialog::new().pick_folder() {
                    self.rules.relocate_folder(&str_field("ruleID"), &folder);
                }
                serde_json::to_value(self.rules.snapshot()).map_err(|e| e.to_string())
            }

            "openPrivacySettings" => Ok(json!({ "ok": true })),

            "searchPlaces" => {
                let query = str_field("query");
                let language = opt_str_field("language").unwrap_or_else(|| "fr".to_string());
                let suggestions = search_places_nominatim(&query, &language);
                serde_json::to_value(suggestions).map_err(|e| e.to_string())
            }

            "detectFaces" => {
                let file_path = str_field("filePath");
                let faces = detect_faces_in_file_rust(&file_path);
                serde_json::to_value(faces).map_err(|e| e.to_string())
            }

            "searchContacts" => Ok(json!([])),

            "createContact" => {
                let given = str_field("givenName");
                let family = opt_str_field("familyName").unwrap_or_default();
                let nickname = opt_str_field("nickname").unwrap_or_default();
                let full = format!("{} {}", given.trim(), family.trim())
                    .trim()
                    .to_string();
                let display_name = if full.is_empty() {
                    nickname.trim().to_string()
                } else {
                    full
                };
                Ok(json!({
                    "created": false,
                    "alreadyExists": false,
                    "displayName": display_name,
                    "contactIdentifier": Value::Null,
                    "error": "Apple Contacts creation is only available on macOS."
                }))
            }

            "approveFaceSuggestions" => {
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct ApprovalItem {
                    file_path: String,
                    face_region: FaceRegion,
                }

                let approvals: Vec<ApprovalItem> = payload
                    .get("approvals")
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default();
                let mut by_file: BTreeMap<String, Vec<FaceRegion>> = BTreeMap::new();
                for item in approvals {
                    by_file.entry(item.file_path).or_default().push(item.face_region);
                }
                let edits: Vec<MetadataEdit> = by_file
                    .into_iter()
                    .map(|(path, faces)| MetadataEdit {
                        path: PathBuf::from(path),
                        patch: MediaMetadataPatch {
                            added_face_regions: Some(faces),
                            ..Default::default()
                        },
                    })
                    .collect();
                let result = self.apply_metadata_edits(&edits, opt_str_field("undoGroupID"));
                serde_json::to_value(result).map_err(|e| e.to_string())
            }

            "analyzeFolderPeople" => {
                let rule_id = str_field("ruleID");
                let subfolder = opt_str_field("relativeSubfolderPath");
                let photos = self.inspect_rule(&rule_id, subfolder.as_deref());
                if bool_field("forceIndex") {
                    self.photo_indexer.analyze_now(&photos)?;
                }
                // People named anywhere in the watched folder are recognized in its subfolders.
                let gallery = match subfolder {
                    Some(_) => self.inspect_rule(&rule_id, None),
                    None => Vec::new(),
                };
                let people = analyze_people(self.index(), &photos, &gallery, LOCAL_AI_MODEL_ID)?;
                serde_json::to_value(people).map_err(|e| e.to_string())
            }

            "dismissAISuggestions" => {
                let keys: Vec<String> = payload
                    .get("keys")
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default();
                let count = self.index().dismiss(&keys)?;
                Ok(json!({ "dismissedCount": count }))
            }

            "getAIIndexStats" => {
                let stats = self.index().stats(LOCAL_AI_MODEL_ID)?;
                serde_json::to_value(stats).map_err(|e| e.to_string())
            }

            "clearAIIndex" => {
                self.photo_indexer.clear()?;
                let stats = self.index().stats(LOCAL_AI_MODEL_ID)?;
                self.start_photo_indexing_if_shown();
                serde_json::to_value(stats).map_err(|e| e.to_string())
            }

            "getAIIndexProgress" => {
                serde_json::to_value(self.photo_indexer.progress()).map_err(|e| e.to_string())
            }

            "setAIIndexPaused" => {
                let paused = bool_field("paused");
                let progress = self.photo_indexer.set_paused(paused);
                if !paused {
                    self.start_photo_indexing_if_shown();
                }
                serde_json::to_value(progress).map_err(|e| e.to_string())
            }

            "splitFlatbedScan" => {
                let file_path = str_field("filePath");
                let res = split_flatbed_scan_rust(&file_path, &self.library)?;
                serde_json::to_value(res).map_err(|e| e.to_string())
            }

            "previewPhotoRestoration" => {
                let file_path = str_field("filePath");
                let strength = payload
                    .get("strength")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.75);
                let res = preview_photo_restoration_rust(&file_path, strength)?;
                serde_json::to_value(res).map_err(|e| e.to_string())
            }

            "saveRestoredPhotoCopy" => {
                let file_path = str_field("filePath");
                let strength = payload
                    .get("strength")
                    .and_then(|v| v.as_f64())
                    .unwrap_or(0.75);
                let res =
                    save_restored_photo_copy_rust(&file_path, strength, &self.library)?;
                serde_json::to_value(res).map_err(|e| e.to_string())
            }

            "exportSouvenirBookPdf" => {
                let dto: SouvenirBookPayloadDTO =
                    serde_json::from_value(payload).map_err(|e| e.to_string())?;
                let dest = if let Some(ref explicit) = dto.output_path {
                    if !explicit.is_empty() {
                        PathBuf::from(explicit)
                    } else {
                        let Some(picked) = rfd::FileDialog::new()
                            .add_filter("PDF", &["pdf"])
                            .set_file_name("Album-Verso.pdf")
                            .save_file()
                        else {
                            return serde_json::to_value(SouvenirBookResultDTO {
                                output_path: None,
                                page_count: 0,
                                photo_count: 0,
                                cancelled: true,
                            })
                            .map_err(|e| e.to_string());
                        };
                        picked
                    }
                } else {
                    let safe_name = dto.title.trim().replace(['/', '\\'], "-");
                    let default_name = if safe_name.is_empty() {
                        "Album-Verso.pdf".to_string()
                    } else {
                        format!("{}.pdf", safe_name)
                    };
                    let Some(picked) = rfd::FileDialog::new()
                        .add_filter("PDF", &["pdf"])
                        .set_file_name(&default_name)
                        .save_file()
                    else {
                        return serde_json::to_value(SouvenirBookResultDTO {
                            output_path: None,
                            page_count: 0,
                            photo_count: 0,
                            cancelled: true,
                        })
                        .map_err(|e| e.to_string());
                    };
                    picked
                };
                let res = export_souvenir_book_pdf_rust(&dto, &dest, &self.library)?;
                serde_json::to_value(res).map_err(|e| e.to_string())
            }

            "exportArchivalInventory" => {
                let rule_id = opt_str_field("ruleID");
                let rel = opt_str_field("relativeSubfolderPath");
                let explicit_dir = opt_str_field("outputDirectory");

                let dest_dir = if let Some(d) = explicit_dir {
                    PathBuf::from(d)
                } else if let Some(picked) = rfd::FileDialog::new().pick_folder() {
                    picked
                } else {
                    return serde_json::to_value(ArchivalInventoryResultDTO {
                        csv_path: None,
                        json_path: None,
                        photo_count: 0,
                        cancelled: true,
                    })
                    .map_err(|e| e.to_string());
                };

                let is_wanted = |id: &str| rule_id.as_deref().is_none_or(|wanted| wanted == id);
                let rule_roots: Vec<PathBuf> = self.rules.read(|state| {
                    let rules = state.rules.iter().filter(|rule| is_wanted(&rule.id));
                    rules.map(|rule| rule.root().to_path_buf()).collect()
                });

                let mut items = Vec::new();
                let mut seen = HashSet::new();
                for root in rule_roots {
                    let target_dir = match rel.as_deref() {
                        Some(r) if !r.is_empty() => root.join(r),
                        _ => root.clone(),
                    };
                    for item in self.inspect_folder(&root, &target_dir) {
                        if seen.insert(item.file_path.clone()) {
                            items.push(item);
                        }
                    }
                }

                let res = export_archival_inventory_rust(&items, &dest_dir)?;
                serde_json::to_value(res).map_err(|e| e.to_string())
            }

            "analyzeFolderScans" => {
                let photos = self.inspect_rule(
                    &str_field("ruleID"),
                    opt_str_field("relativeSubfolderPath").as_deref(),
                );
                if bool_field("forceIndex") {
                    self.photo_indexer.analyze_now(&photos)?;
                }
                let scans = analyze_scans(self.index(), &photos)?;
                serde_json::to_value(scans).map_err(|e| e.to_string())
            }

            "findVisuallySimilarPhotos" => {
                let anchor = str_field("anchorFilePath");
                let photos = self.inspect_rule(
                    &str_field("ruleID"),
                    opt_str_field("relativeSubfolderPath").as_deref(),
                );
                let number = |key: &str| payload.get(key).and_then(|v| v.as_u64());
                let max_results = number("maxResults").unwrap_or(24) as usize;
                let min_similarity = number("minSimilarityPct").unwrap_or(74) as i32;
                let anchor_photo = fast_media_summary(Path::new(&anchor), String::new());
                self.photo_indexer.analyze_now(anchor_photo.as_slice())?;
                let similar = find_similar_photos(
                    self.index(),
                    &anchor,
                    &photos,
                    max_results,
                    min_similarity,
                )?;
                serde_json::to_value(similar).map_err(|e| e.to_string())
            }

            "rotateMediaLossless" => {
                let file_paths: Vec<PathBuf> = payload
                    .get("filePaths")
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default();
                let degrees = payload
                    .get("degreesClockwise")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(90);
                let group = opt_str_field("undoGroupID").unwrap_or_else(|| unique_id("rotate"));
                let result = self.edit_photos(file_paths.len(), |library| {
                    library.rotate(&file_paths, degrees, &group)
                });
                serde_json::to_value(result).map_err(|e| e.to_string())
            }

            "startVoiceDictation" => Ok(json!({
                "started": false,
                "error": "Native offline voice dictation requires macOS Speech framework or Windows Speech Recognition."
            })),

            "stopVoiceDictation" => Ok(json!({
                "transcript": ""
            })),

            "exportPhotosNormalized" => {
                let file_paths: Vec<String> = payload
                    .get("filePaths")
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default();
                if file_paths.is_empty() {
                    return Ok(json!({
                        "exportedCount": 0,
                        "failedCount": 0,
                        "destinationDirectory": Value::Null,
                        "firstError": Value::Null
                    }));
                }

                let explicit_dir = opt_str_field("destinationDirectory");
                let dest_dir = if let Some(d) = explicit_dir {
                    PathBuf::from(d)
                } else if let Some(picked) = rfd::FileDialog::new().pick_folder() {
                    picked
                } else {
                    return Ok(json!({
                        "exportedCount": 0,
                        "failedCount": 0,
                        "destinationDirectory": Value::Null,
                        "firstError": Value::Null
                    }));
                };

                let _ = fs::create_dir_all(&dest_dir);
                let format = opt_str_field("format")
                    .unwrap_or_else(|| "jpeg".to_string())
                    .to_lowercase();
                let max_dim = payload
                    .get("maxDimensionPx")
                    .and_then(|v| v.as_u64())
                    .map(|v| v as u32);

                let align_dates = bool_field("alignFilesystemDates");
                let mut exported = 0usize;
                let mut failed = 0usize;
                let mut first_err: Option<String> = None;

                for fp in file_paths {
                    let src = Path::new(&fp);
                    if !src.is_file() {
                        failed += 1;
                        if first_err.is_none() {
                            first_err = Some(format!("File not found: {}", fp));
                        }
                        continue;
                    }
                    let stem = src
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .unwrap_or("photo");
                    let src_ext = src
                        .extension()
                        .and_then(|s| s.to_str())
                        .unwrap_or("jpg");

                    let extension = if format == "original" { src_ext } else { "jpg" };
                    let out_path = free_path(&dest_dir, stem, extension);
                    let mut result = if format == "original" {
                        fs::copy(src, &out_path).map(drop).map_err(|e| e.to_string())
                    } else {
                        self.export_jpeg(src, &out_path, max_dim)
                    };
                    if align_dates {
                        result = result.and_then(|()| self.library.align_file_date(&out_path));
                    }
                    match result {
                        Ok(()) => exported += 1,
                        Err(e) => {
                            failed += 1;
                            first_err.get_or_insert(e);
                        }
                    }
                }

                Ok(json!({
                    "exportedCount": exported,
                    "failedCount": failed,
                    "destinationDirectory": dest_dir.to_string_lossy().to_string(),
                    "firstError": first_err
                }))
            }

            other => Err(format!("Unknown command: {}", other)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::safe_file::canonical;
    use std::sync::Mutex;
    use std::time::UNIX_EPOCH;

    fn write_real_png(path: &Path, width: u32, height: u32) {
        let img: image::ImageBuffer<image::Rgba<u8>, Vec<u8>> =
            image::ImageBuffer::from_fn(width, height, |x, y| {
                image::Rgba([(x % 255) as u8, (y % 255) as u8, 160, 255])
            });
        img.save(path).unwrap();
    }

    #[test]
    fn dispatches_rule_lifecycle_renames_undo_and_two_phase_media_listing() {
        let tmp = std::env::temp_dir().join(format!("verso-daemon-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let root = tmp.join("Archive");
        let sub = root.join("vacances 1985");
        fs::create_dir_all(&sub).unwrap();
        write_real_png(&sub.join("existing.png"), 40, 30);

        let daemon = Arc::new(VersoDaemon::new(
            Some(tmp.join("state.json")),
            tmp.join("index.sqlite"),
        ));

        let rule_id = daemon.rules.add_folder(&root, RuleTargetMode::Subfolders).unwrap();

        let noop: Arc<dyn Fn(MediaMetadataBatchEventDTO) + Send + Sync> = Arc::new(|_| {});

        // Capitalize subfolder ("vacances 1985" -> "Vacances 1985")
        let cap_preview = daemon
            .dispatch(
                "previewCapitalizeFolders",
                json!({ "ruleID": rule_id }),
                Arc::clone(&noop),
            )
            .unwrap();
        assert_eq!(cap_preview["totalFolders"], 1);

        let after_cap = daemon
            .dispatch(
                "executeCapitalizeFolders",
                json!({ "ruleID": rule_id, "syncFilenames": true }),
                Arc::clone(&noop),
            )
            .unwrap();
        assert_eq!(
            after_cap["rules"][0]["discoveredSubfolders"][0]["folderName"],
            "Vacances 1985"
        );

        // Drop a real PNG photo after baseline and scanRuleNow -> stamps Vacances 1985-1.png
        let cap_sub = root.join("Vacances 1985");
        write_real_png(&cap_sub.join("  new   drop .png"), 80, 60);

        let _ = daemon
            .dispatch(
                "executeWhitespaceCleanup",
                json!({ "ruleID": rule_id }),
                Arc::clone(&noop),
            )
            .unwrap();
        assert!(cap_sub.join("new drop.png").is_file());

        let scanned = daemon
            .dispatch(
                "scanRuleNow",
                json!({ "ruleID": rule_id }),
                Arc::clone(&noop),
            )
            .unwrap();
        assert!(cap_sub.join("Vacances 1985-1.png").is_file());
        assert!(!scanned["recentActivity"].as_array().unwrap().is_empty());

        // Phase-1 fastOnly media listing
        let batches = Arc::new(Mutex::new(Vec::new()));
        let batches_clone = Arc::clone(&batches);
        let phase1 = daemon
            .dispatch(
                "listFolderMedia",
                json!({
                    "ruleID": rule_id,
                    "fastOnly": true
                }),
                Arc::new(move |evt| {
                    batches_clone.lock().unwrap().push(evt);
                }),
            )
            .unwrap();
        assert_eq!(phase1.as_array().unwrap().len(), 2);

        // Undo latest batch restores "new drop.png"
        let _ = daemon
            .dispatch("undoLatestBatch", json!({}), Arc::clone(&noop))
            .unwrap();
        assert!(cap_sub.join("new drop.png").is_file());

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn startup_ai_indexer_populates_sqlite_and_feeds_people_and_scan_insights() {
        let tmp = std::env::temp_dir().join(format!(
            "verso-daemon-ai-test-{}",
            std::time::SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let root = tmp.join("Album");
        let sub = root.join("1985");
        fs::create_dir_all(&sub).unwrap();

        let make_portrait = |path: &Path| {
            let mut img = image::RgbImage::from_pixel(240, 240, image::Rgb([70, 145, 225]));
            for y in 55..165u32 {
                for x in 76..164u32 {
                    let dx = (x as f64 - 120.0) / 38.0;
                    let dy = (y as f64 - 110.0) / 48.0;
                    if dx * dx + dy * dy <= 1.0 {
                        img.put_pixel(x, y, image::Rgb([220, 168, 138]));
                    }
                }
            }
            for y in 92..102u32 {
                for x in 98..110u32 {
                    img.put_pixel(x, y, image::Rgb([28, 22, 18]));
                }
                for x in 130..142u32 {
                    img.put_pixel(x, y, image::Rgb([28, 22, 18]));
                }
            }
            for y in 130..138u32 {
                for x in 106..134u32 {
                    img.put_pixel(x, y, image::Rgb([110, 48, 42]));
                }
            }
            img.save(path).unwrap();
        };

        let p1 = sub.join("family_01.png");
        let p2 = sub.join("family_02.png");
        make_portrait(&p1);
        make_portrait(&p2);

        let daemon = Arc::new(VersoDaemon::new(
            Some(tmp.join("state.json")),
            tmp.join("index.sqlite"),
        ));
        let rule_id = daemon.rules.add_folder(&root, RuleTargetMode::Subfolders).unwrap();

        let progress_events = Arc::new(Mutex::new(Vec::new()));
        let pe_clone = Arc::clone(&progress_events);
        daemon.photo_indexer.set_listener(Arc::new(move |evt| {
            pe_clone.lock().unwrap().push(evt);
        }));

        daemon.photo_indexer.run(&daemon.folders_to_index(), std::time::Duration::ZERO);

        let noop: Arc<dyn Fn(MediaMetadataBatchEventDTO) + Send + Sync> = Arc::new(|_| {});
        let prog = daemon
            .dispatch("getAIIndexProgress", json!({}), Arc::clone(&noop))
            .unwrap();
        assert_eq!(prog["processedCount"], 2);
        assert_eq!(prog["totalCount"], 2);
        assert_eq!(prog["isIndexing"], false);
        assert!(!progress_events.lock().unwrap().is_empty());

        let detected = daemon
            .dispatch(
                "detectFaces",
                json!({ "filePath": p1.to_string_lossy().to_string() }),
                Arc::clone(&noop),
            )
            .unwrap();
        assert_eq!(detected.as_array().unwrap().len(), 1);

        let people = daemon
            .dispatch(
                "analyzeFolderPeople",
                json!({ "ruleID": rule_id, "relativeSubfolderPath": "1985" }),
                Arc::clone(&noop),
            )
            .unwrap();
        assert_eq!(people["isBiometricModelLoaded"], true);
        assert_eq!(people["engineName"], LOCAL_AI_MODEL_ID);
        assert_eq!(people["unknownClusters"].as_array().unwrap().len(), 1);

        let scans = daemon
            .dispatch(
                "analyzeFolderScans",
                json!({ "ruleID": rule_id, "relativeSubfolderPath": "1985" }),
                Arc::clone(&noop),
            )
            .unwrap();
        let p1_key = canonical(&p1)
            .unwrap_or_else(|_| p1.clone())
            .to_string_lossy()
            .to_string();
        assert!(scans["insights"][&p1_key]["sceneTags"]
            .as_array()
            .unwrap()
            .iter()
            .any(|t| t == "sky"));
        assert!(scans["insights"][&p1_key]["sharpnessScore"]
            .as_f64()
            .unwrap_or(0.0)
            > 10.0);
        assert_eq!(scans["duplicateGroups"].as_array().unwrap().len(), 1);

        let similar = daemon
            .dispatch(
                "findVisuallySimilarPhotos",
                json!({
                    "ruleID": rule_id,
                    "anchorFilePath": p1_key,
                    "relativeSubfolderPath": "1985",
                    "minSimilarityPct": 70
                }),
                Arc::clone(&noop),
            )
            .unwrap();
        assert_eq!(similar["matches"].as_array().unwrap().len(), 1);
        assert!(similar["matches"][0]["similarityPct"].as_i64().unwrap_or(0) >= 95);

        let paused = daemon
            .dispatch(
                "setAIIndexPaused",
                json!({ "paused": true }),
                Arc::clone(&noop),
            )
            .unwrap();
        assert_eq!(paused["isPaused"], true);

        let cleared = daemon
            .dispatch("clearAIIndex", json!({}), Arc::clone(&noop))
            .unwrap();
        assert_eq!(cleared["indexedPhotoCount"], 0);

        // Master files read-only lock blocks mutations while permitting archival CSV/JSON inventory export
        let locked = daemon
            .dispatch("setMasterFilesLocked", json!({ "locked": true }), Arc::clone(&noop))
            .unwrap();
        assert_eq!(locked["masterFilesLocked"], true);

        let blocked_meta = daemon
            .dispatch(
                "applyMetadataBatch",
                json!({ "filePaths": [p1_key], "patch": { "city": "Montréal" } }),
                Arc::clone(&noop),
            )
            .unwrap();
        assert_eq!(blocked_meta["updatedCount"], 0);
        assert_eq!(blocked_meta["failedCount"], 1);
        assert!(blocked_meta["firstError"].as_str().is_some());

        let inv_dir = tmp.join("InventoryOut");
        let inv = daemon
            .dispatch(
                "exportArchivalInventory",
                json!({ "ruleID": rule_id, "outputDirectory": inv_dir.to_string_lossy().to_string() }),
                Arc::clone(&noop),
            )
            .unwrap();
        assert_eq!(inv["cancelled"], false);
        assert_eq!(inv["photoCount"], 2);
        assert!(inv_dir.join("Verso-Inventory.csv").is_file());
        assert!(inv_dir.join("Verso-Inventory.json").is_file());

        let _ = fs::remove_dir_all(&tmp);
    }

    struct Archive {
        base: PathBuf,
        root: PathBuf,
        daemon: Arc<VersoDaemon>,
        rule_id: String,
    }

    impl Archive {
        fn new(label: &str) -> Self {
            let temporary = canonical(&std::env::temp_dir()).unwrap();
            let base = temporary.join(format!("verso-{label}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&base);
            let root = base.join("Photos");
            fs::create_dir_all(&root).unwrap();
            let daemon = Self::start(&base);
            let rule_id = daemon.rules.add_folder(&root, RuleTargetMode::Subfolders);
            Self {
                rule_id: rule_id.unwrap(),
                base,
                root,
                daemon,
            }
        }

        fn start(base: &Path) -> Arc<VersoDaemon> {
            Arc::new(VersoDaemon::new(
                Some(base.join("config/state.json")),
                base.join("cache/index.sqlite"),
            ))
        }

        fn photo(&self, name: &str) -> String {
            let path = self.root.join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/camera.jpg");
            fs::copy(fixture, &path).unwrap();
            path.to_string_lossy().to_string()
        }

        fn call(&self, command: &str, payload: Value) -> Value {
            let result = self.daemon.dispatch(command, payload, Arc::new(|_| {}));
            result.unwrap_or_else(|error| panic!("{command}: {error}"))
        }
    }

    impl Drop for Archive {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.base);
        }
    }

    #[test]
    fn approving_a_face_keeps_people_and_keywords_and_one_undo_reverts_the_group() {
        let archive = Archive::new("faces");
        let photo = archive.photo("1964/a.jpg");
        archive.call(
            "applyMetadataBatch",
            json!({ "filePaths": [photo], "patch": { "people": ["Jeanne"], "city": "Québec" } }),
        );
        let face = json!({ "id": "1", "name": "Paul", "x": 0.5, "y": 0.5, "width": 0.1,
                           "height": 0.1, "source": "vision" });
        let approved = archive.call(
            "approveFaceSuggestions",
            json!({ "approvals": [{ "filePath": photo, "faceRegion": face }], "undoGroupID": "review" }),
        );
        assert_eq!(approved["updatedItems"][0]["people"], json!(["Jeanne", "Paul"]));
        assert_eq!(approved["updatedItems"][0]["city"], "Québec");
        assert_eq!(approved["updatedItems"][0]["relativeFolder"], "1964");
        archive.call(
            "applyMetadataBatch",
            json!({ "filePaths": [photo], "patch": { "caption": "Noël" }, "undoGroupID": "review" }),
        );

        let undone = archive.call("undoMetadataBatch", json!({}));
        let item = &undone["updatedItems"][0];
        assert_eq!(item["people"], json!(["Jeanne"]));
        assert_eq!(item["faceRegions"], json!([]));
        assert_eq!(item["caption"], Value::Null);
        assert_eq!(undone["canUndoMetadata"], true);
    }

    #[test]
    fn the_master_lock_blocks_every_metadata_command() {
        let archive = Archive::new("lock");
        let photo = archive.photo("a.jpg");
        archive.call(
            "applyMetadataBatch",
            json!({ "filePaths": [photo], "patch": { "caption": "avant" } }),
        );
        let before = fs::read(&photo).unwrap();
        archive.call("setMasterFilesLocked", json!({ "locked": true }));
        let face = json!({ "id": "1", "name": "Paul", "x": 0.5, "y": 0.5, "width": 0.1,
                           "height": 0.1, "source": "vision" });
        for (command, payload) in [
            ("applyMetadataBatch", json!({ "filePaths": [photo], "patch": { "city": "x" } })),
            ("rotateMediaLossless", json!({ "filePaths": [photo], "degreesClockwise": 90 })),
            (
                "approveFaceSuggestions",
                json!({ "approvals": [{ "filePath": photo, "faceRegion": face }] }),
            ),
            ("undoMetadataBatch", json!({})),
        ] {
            let result = archive.call(command, payload);
            assert_eq!(result["updatedCount"], 0, "{command}");
            assert!(result["firstError"].is_string(), "{command}");
            assert_eq!(fs::read(&photo).unwrap(), before, "{command}");
        }
    }

    #[test]
    fn exporting_next_to_the_originals_never_replaces_them() {
        let archive = Archive::new("export");
        let photo = archive.photo("a.jpg");
        archive.call(
            "applyMetadataBatch",
            json!({ "filePaths": [photo],
                    "patch": { "city": "Québec", "exifDateString": "1995:07:14 12:00:00" } }),
        );
        archive.call("rotateMediaLossless", json!({ "filePaths": [photo], "degreesClockwise": 90 }));
        let original = fs::read(&photo).unwrap();
        for format in ["original", "jpeg"] {
            let result = archive.call(
                "exportPhotosNormalized",
                json!({ "filePaths": [photo], "format": format, "alignFilesystemDates": true,
                        "destinationDirectory": archive.root.to_string_lossy() }),
            );
            assert_eq!(result["exportedCount"], 1, "{result}");
        }
        assert_eq!(fs::read(&photo).unwrap(), original);
        assert_eq!(fs::read(archive.root.join("a (2).jpg")).unwrap(), original);

        // Both copies carry the date of the photo: a day of July 1995, in every time zone.
        for name in ["a (2).jpg", "a (3).jpg"] {
            let modified = fs::metadata(archive.root.join(name)).unwrap().modified().unwrap();
            let day = modified.duration_since(UNIX_EPOCH).unwrap().as_secs() / 86_400;
            assert!((9_324..=9_326).contains(&day), "{name}: {day}");
        }

        // The converted copy is upright and keeps the metadata.
        let converted = archive.root.join("a (3).jpg");
        assert_eq!(image::image_dimensions(&converted).unwrap(), (48, 64));
        assert_eq!(open_upright(&converted).unwrap().width(), 48);
        let item = archive.call(
            "inspectMedia",
            json!({ "filePath": converted.to_string_lossy() }),
        );
        assert_eq!(item["city"], "Québec");
    }

    #[test]
    fn capitalizing_folders_keeps_their_settings_baseline_and_undo() {
        let archive = Archive::new("capitalize");
        let photo = archive.photo("noël/vieux scan.jpg");
        archive.call(
            "setSubfolderOverride",
            json!({ "ruleID": archive.rule_id, "relativePath": "noël",
                    "customPrefix": "Fête", "isPaused": true }),
        );
        archive.call(
            "applyMetadataBatch",
            json!({ "filePaths": [photo], "patch": { "caption": "x" } }),
        );
        archive.call("executeCapitalizeFolders", json!({ "ruleID": archive.rule_id }));

        let rule = archive.daemon.rules.rule(&archive.rule_id).unwrap();
        assert_eq!(rule.subfolder_overrides["Noël"].custom_prefix, "Fête");
        assert!(rule.subfolder_overrides["Noël"].is_paused);
        let undone = archive.call("undoMetadataBatch", json!({}));
        assert_eq!(undone["updatedCount"], 1);
        assert_eq!(undone["updatedItems"][0]["relativeFolder"], "Noël");
    }

    #[test]
    fn long_actions_stay_whole_in_the_history_and_survive_a_restart() {
        let archive = Archive::new("history");
        for index in 0..300 {
            write_real_png(&archive.root.join(format!("  scan {index}.png")), 2, 2);
        }
        archive.call("executeWhitespaceCleanup", json!({ "ruleID": archive.rule_id }));
        assert!(archive.root.join("scan 299.png").exists());

        let restarted = Archive::start(&archive.base);
        restarted
            .dispatch("undoLatestBatch", json!({}), Arc::new(|_| {}))
            .unwrap();
        let restored = fs::read_dir(&archive.root)
            .unwrap()
            .flatten()
            .filter(|entry| entry.file_name().to_string_lossy().starts_with("  scan"))
            .count();
        assert_eq!(restored, 300);
    }

    #[test]
    fn new_subfolders_cannot_leave_the_watched_folder() {
        let archive = Archive::new("escape");
        archive.call("updateRule", json!({ "ruleID": archive.rule_id, "autoNormalizeSubfolders": false }));
        archive.call(
            "createSubfolder",
            json!({ "ruleID": archive.rule_id, "folderName": "../dehors" }),
        );
        assert!(!archive.base.join("dehors").exists());
    }

    #[test]
    fn undo_follows_the_order_of_renames_and_edits_and_respects_the_lock() {
        let archive = Archive::new("undo-order");
        let photo = archive.photo("  scan.jpg");
        let edit = |path: &str, caption: &str| {
            let payload = json!({ "filePaths": [path], "patch": { "caption": caption } });
            assert_eq!(archive.call("applyMetadataBatch", payload)["updatedCount"], 1);
            std::thread::sleep(std::time::Duration::from_millis(5));
        };
        edit(&photo, "first");
        archive.call("executeWhitespaceCleanup", json!({ "ruleID": archive.rule_id }));
        std::thread::sleep(std::time::Duration::from_millis(5));
        let renamed = archive.root.join("scan.jpg");
        edit(&renamed.to_string_lossy(), "second");

        archive.call("setMasterFilesLocked", json!({ "locked": true }));
        assert_eq!(archive.call("undoLatestAction", json!({}))["metadata"]["updatedCount"], 0);
        archive.call("setMasterFilesLocked", json!({ "locked": false }));

        let kinds: Vec<Value> = (0..4)
            .map(|_| archive.call("undoLatestAction", json!({}))["kind"].clone())
            .collect();
        assert_eq!(kinds, ["metadata", "rename", "metadata", "none"]);
        assert!(Path::new(&photo).exists());
    }
}
