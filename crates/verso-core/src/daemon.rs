use crate::ai_engine::{
    detect_faces_in_file_rust, index_single_photo_rust, LOCAL_AI_MODEL_ID,
};
use crate::index_db::{
    analyze_folder_scans_rust, cluster_indexed_faces_with_gallery,
    cluster_indexed_faces_with_gallery_and_dhashes, find_visually_similar_photos_rust,
    VersoIndexDB,
};
use crate::inventory_export::{export_archival_inventory_rust, ArchivalInventoryResultDTO};
use crate::scan_restoration::{
    preview_photo_restoration_rust, save_restored_photo_copy_rust, split_flatbed_scan_rust,
};
use crate::safe_file;
use crate::state_store::StateStore;
use crate::souvenir_pdf::{
    export_souvenir_book_pdf_rust, SouvenirBookPayloadDTO, SouvenirBookResultDTO,
};
use crate::metadata::{
    collect_folder_media_paths, fast_media_summary, inspect_media_files, search_places_nominatim,
    FaceRegion, MediaMetadataDTO, MediaMetadataPatch, MetadataCache,
};
use crate::metadata_engine::{
    ErrorCode, ExifToolCommand, FileOutcome, MetadataEdit, MetadataEngine};
use crate::thumbnails::open_upright;
use crate::naming::{
    capitalize_first_letter, classify_media, detect_folder_pattern, detect_suggested_noise_prefix,
    extract_display_keyword, format_sequence, is_hidden_or_temp, match_existing_subfolder,
    normalize_folder_name, normalize_for_matching, parse_sequence_number, plan_combine_all_series,
    plan_directory_renames, plan_rename_series, plan_whitespace_cleanup, sanitize_prefix,
    sanitize_separator, CounterScope, DetectedSeries, MediaFilterMode, RuleTargetMode,
    WhitespaceIssueKind,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};
use walkdir::WalkDir;

static ID_COUNTER: AtomicU64 = AtomicU64::new(1);

fn next_unique_id(prefix: &str) -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let seq = ID_COUNTER.fetch_add(1, Ordering::Relaxed);
    format!("{}-{}-{}", prefix, millis, seq)
}

fn now_iso_timestamp() -> String {
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64);
    iso_timestamp(millis)
}

/// Formats Unix milliseconds as ISO 8601 UTC (days-to-civil conversion of the Gregorian calendar).
/// These texts sort in time order.
fn iso_timestamp(millis: i64) -> String {
    let (seconds, millis) = (millis.div_euclid(1_000), millis.rem_euclid(1_000));
    let (days, time) = (seconds.div_euclid(86_400), seconds.rem_euclid(86_400));
    let shifted = days + 719_468;
    let era = shifted.div_euclid(146_097);
    let day_of_era = shifted.rem_euclid(146_097);
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_index = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_index + 2) / 5 + 1;
    let month = if month_index < 10 { month_index + 3 } else { month_index - 9 };
    let year = year_of_era + era * 400 + i64::from(month <= 2);
    let (hour, minute, second) = (time / 3_600, time / 60 % 60, time % 60);
    format!("{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z")
}

/// Renames without ever replacing another file, including when only the letter case changes.
fn safe_rename_case_aware(from: &Path, to: &Path) -> Result<(), String> {
    if from == to {
        return Ok(());
    }
    let from_str = from.to_string_lossy();
    let to_str = to.to_string_lossy();
    if from_str.to_lowercase() != to_str.to_lowercase() {
        if to.exists() {
            return Err(format!("Destination already exists: {}", to_str));
        }
        return fs::rename(from, to).map_err(|e| e.to_string());
    }
    // Case-insensitive volumes need an intermediate name. Go back if the second step fails.
    let hop = safe_file::temporary_sibling(from);
    fs::rename(from, &hop).map_err(|e| e.to_string())?;
    fs::rename(&hop, to).map_err(|error| match fs::rename(&hop, from) {
        Ok(()) => error.to_string(),
        Err(_) => format!("{error} (the file is now named {})", hop.display()),
    })
}

/// First free name for an export: `photo.jpg`, then `photo (2).jpg`.
fn free_export_path(directory: &Path, stem: &str, extension: &str) -> PathBuf {
    let mut candidate = directory.join(format!("{stem}.{extension}"));
    let mut number = 2;
    while candidate.exists() {
        candidate = directory.join(format!("{stem} ({number}).{extension}"));
        number += 1;
    }
    candidate
}

/// Latest actions sent to the interface. The complete history stays in the state file.
const VISIBLE_ACTIVITY: usize = 250;
const MAX_ACTIVITY: usize = 10_000;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubfolderOverrideRecord {
    pub custom_prefix: String,
    pub is_paused: bool,
    pub counter_scope_override: Option<CounterScope>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredFolderRule {
    pub id: String,
    pub folder_path: String,
    pub is_enabled: bool,
    pub target_mode: RuleTargetMode,
    pub custom_prefix: String,
    pub separator: String,
    pub zero_pad_digits: usize,
    pub counter_scope: CounterScope,
    pub media_filter: MediaFilterMode,
    pub lowercase_extension: bool,
    pub include_nested_subfolders: bool,
    pub auto_normalize_subfolders: bool,
    pub known_prefixes: Vec<String>,
    pub ignored_root_prefixes: Vec<String>,
    pub saved_inbox_routes: HashMap<String, String>,
    pub subfolder_overrides: HashMap<String, SubfolderOverrideRecord>,
    pub baseline_by_dir: HashMap<String, HashSet<String>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameRecordDTO {
    pub id: String,
    #[serde(rename = "ruleID")]
    pub rule_id: String,
    pub directory_path: String,
    pub original_filename: String,
    pub new_filename: String,
    pub applied_prefix: String,
    pub sequence_number: u32,
    pub timestamp: String,
    pub destination_path: String,
    #[serde(rename = "batchID", skip_serializing_if = "Option::is_none")]
    pub batch_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedState {
    pub is_globally_paused: bool,
    #[serde(default)]
    pub master_files_locked: bool,
    pub launch_at_login_enabled: bool,
    pub show_menu_bar_extra: bool,
    pub ui_language: String,
    pub last_error: Option<String>,
    pub rules: Vec<StoredFolderRule>,
    pub recent_activity: Vec<RenameRecordDTO>,
}

impl Default for PersistedState {
    fn default() -> Self {
        Self {
            is_globally_paused: false,
            master_files_locked: false,
            launch_at_login_enabled: false,
            show_menu_bar_extra: true,
            ui_language: "fr".to_string(),
            last_error: None,
            rules: Vec::new(),
            recent_activity: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredSubfolderDTO {
    pub relative_path: String,
    pub folder_name: String,
    pub effective_prefix: String,
    pub custom_prefix: String,
    pub detected_prefix: Option<String>,
    pub is_pattern_auto_detected: bool,
    pub is_paused: bool,
    pub counter_scope_override: Option<CounterScope>,
    pub known_prefixes: Vec<String>,
    pub detected_series: Vec<DetectedSeries>,
    pub media_file_count: usize,
    pub unnumbered_file_count: usize,
    pub next_sequence_preview: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderRuleDTO {
    pub id: String,
    pub folder_path: String,
    pub folder_name: String,
    pub is_enabled: bool,
    pub needs_permission: bool,
    pub target_mode: RuleTargetMode,
    pub custom_prefix: String,
    pub effective_direct_prefix: String,
    pub direct_detected_prefix: Option<String>,
    pub is_direct_pattern_auto_detected: bool,
    pub separator: String,
    pub zero_pad_digits: usize,
    pub counter_scope: CounterScope,
    pub media_filter: MediaFilterMode,
    pub lowercase_extension: bool,
    pub include_nested_subfolders: bool,
    pub auto_normalize_subfolders: bool,
    pub known_prefixes: Vec<String>,
    pub direct_next_sequence_preview: String,
    pub root_inbox_count: usize,
    pub discovered_subfolders: Vec<DiscoveredSubfolderDTO>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshotDTO {
    pub version: String,
    pub is_globally_paused: bool,
    pub launch_at_login_enabled: bool,
    pub show_menu_bar_extra: bool,
    pub ui_language: String,
    pub last_error: Option<String>,
    pub rules: Vec<FolderRuleDTO>,
    pub recent_activity: Vec<RenameRecordDTO>,
}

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
    pub snapshot: Option<AppSnapshotDTO>,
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

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AIIndexProgressDTO {
    pub is_indexing: bool,
    pub is_paused: bool,
    pub processed_count: usize,
    pub total_count: usize,
    pub current_filename: Option<String>,
}

type AIProgressCallback = Arc<dyn Fn(AIIndexProgressDTO) + Send + Sync>;

pub struct VersoDaemon {
    store: Option<StateStore>,
    state: Mutex<PersistedState>,
    pub metadata_cache: Arc<MetadataCache>,
    pub index_db: Arc<VersoIndexDB>,
    metadata_engine: Arc<MetadataEngine>,
    ai_progress: Arc<Mutex<AIIndexProgressDTO>>,
    ai_progress_callback: Arc<Mutex<Option<AIProgressCallback>>>,
    ai_indexer_running: Arc<AtomicBool>,
}

impl VersoDaemon {
    pub fn new(state_file: Option<PathBuf>, metadata_cache_file: Option<PathBuf>) -> Self {
        let undo_directory = state_file
            .as_ref()
            .and_then(|file| file.parent())
            .map_or_else(std::env::temp_dir, Path::to_path_buf)
            .join("metadata-undo");
        let exiftool = ExifToolCommand::locate(&ExifToolCommand::bundled_directories());
        let store = state_file.map(StateStore::new);
        let loaded = store.as_ref().and_then(StateStore::load).unwrap_or_default();
        let index_db_path = metadata_cache_file
            .as_ref()
            .and_then(|p| p.parent().map(|dir| dir.join("verso-index.sqlite")));
        Self {
            store,
            state: Mutex::new(loaded),
            metadata_cache: Arc::new(MetadataCache::new(metadata_cache_file)),
            index_db: Arc::new(VersoIndexDB::new(index_db_path)),
            metadata_engine: Arc::new(MetadataEngine::new(exiftool, undo_directory)),
            ai_progress: Arc::new(Mutex::new(AIIndexProgressDTO::default())),
            ai_progress_callback: Arc::new(Mutex::new(None)),
            ai_indexer_running: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn set_ai_progress_callback(&self, cb: AIProgressCallback) {
        if let Ok(mut guard) = self.ai_progress_callback.lock() {
            *guard = Some(cb);
        }
    }

    fn emit_ai_progress_to(
        cb_slot: &Arc<Mutex<Option<AIProgressCallback>>>,
        progress: &AIIndexProgressDTO,
    ) {
        if let Ok(guard) = cb_slot.lock() {
            if let Some(ref cb) = *guard {
                cb(progress.clone());
            }
        }
    }

    fn collect_pending_ai_photos(
        rule_roots: &[PathBuf],
        metadata_cache: &MetadataCache,
        metadata_engine: &MetadataEngine,
        index_db: &VersoIndexDB,
    ) -> Vec<MediaMetadataDTO> {
        let mut seen = HashSet::new();
        let mut all_local = Vec::new();
        for root in rule_roots {
            if !root.is_dir() {
                continue;
            }
            let files = collect_folder_media_paths(root, root, true)
                .into_iter()
                .filter(|(path, _)| seen.insert(path.clone()))
                .collect();
            all_local.extend(
                inspect_media_files(files, metadata_cache, metadata_engine)
                    .into_iter()
                    .filter(|item| {
                        item.media_kind == crate::naming::MediaKind::Photo && !item.is_cloud_evicted
                    }),
            );
        }
        if all_local.is_empty() {
            return Vec::new();
        }
        let all_paths: Vec<String> = all_local.iter().map(|i| i.file_path.clone()).collect();
        let existing_media = index_db.lookup_media(&all_paths);

        all_local
            .into_iter()
            .filter(|photo| {
                !existing_media.get(&photo.file_path).is_some_and(|row| {
                    row.file_size == photo.file_size_bytes
                        && row.mtime_ms == photo.modified_at_unix_ms
                        && row.dhash.is_some()
                        && row.sharpness_score.is_some()
                        && !row.feature_print.is_empty()
                })
            })
            .collect()
    }

    fn execute_ai_indexing_loop(
        rule_roots: Vec<PathBuf>,
        metadata_cache: Arc<MetadataCache>,
        metadata_engine: Arc<MetadataEngine>,
        index_db: Arc<VersoIndexDB>,
        ai_progress: Arc<Mutex<AIIndexProgressDTO>>,
        cb_slot: Arc<Mutex<Option<AIProgressCallback>>>,
        throttle_ms: u64,
    ) {
        let pending = Self::collect_pending_ai_photos(
            &rule_roots,
            &metadata_cache,
            &metadata_engine,
            &index_db,
        );
        if pending.is_empty() {
            if let Ok(mut g) = ai_progress.lock() {
                g.is_indexing = false;
                g.current_filename = None;
                Self::emit_ai_progress_to(&cb_slot, &g);
            }
            return;
        }

        let total = pending.len();
        if let Ok(mut g) = ai_progress.lock() {
            if g.is_paused {
                g.is_indexing = false;
                g.total_count = total;
                Self::emit_ai_progress_to(&cb_slot, &g);
                return;
            }
            g.is_indexing = true;
            g.processed_count = 0;
            g.total_count = total;
            g.current_filename = pending.first().map(|p| p.filename.clone());
            Self::emit_ai_progress_to(&cb_slot, &g);
        }

        for (idx, photo) in pending.iter().enumerate() {
            let is_paused = ai_progress
                .lock()
                .map(|g| g.is_paused)
                .unwrap_or(false);
            if is_paused {
                if let Ok(mut g) = ai_progress.lock() {
                    g.is_indexing = false;
                    g.current_filename = None;
                    Self::emit_ai_progress_to(&cb_slot, &g);
                }
                return;
            }

            if let Some((row, faces)) = index_single_photo_rust(photo) {
                index_db.upsert_photo_full(&row, &faces);
            }

            if let Ok(mut g) = ai_progress.lock() {
                g.processed_count = idx + 1;
                g.total_count = total;
                g.current_filename = pending.get(idx + 1).map(|p| p.filename.clone());
                Self::emit_ai_progress_to(&cb_slot, &g);
            }

            if throttle_ms > 0 {
                std::thread::sleep(std::time::Duration::from_millis(throttle_ms));
            }
        }

        if let Ok(mut g) = ai_progress.lock() {
            g.is_indexing = false;
            g.processed_count = total;
            g.total_count = total;
            g.current_filename = None;
            Self::emit_ai_progress_to(&cb_slot, &g);
        }
    }

    /// Synchronous single-pass local AI indexer used by deterministic tests and explicit refreshes.
    pub fn run_ai_indexing_pass_sync(&self) {
        let rule_roots: Vec<PathBuf> = self
            .state
            .lock()
            .map(|g| g.rules.iter().map(|r| PathBuf::from(&r.folder_path)).collect())
            .unwrap_or_default();
        Self::execute_ai_indexing_loop(
            rule_roots,
            Arc::clone(&self.metadata_cache),
            Arc::clone(&self.metadata_engine),
            Arc::clone(&self.index_db),
            Arc::clone(&self.ai_progress),
            Arc::clone(&self.ai_progress_callback),
            0,
        );
    }

    /// Launches a single low-priority background thread on startup (or when resuming / adding a folder)
    /// to index all missing photos into local SQLite WAL without blocking subfolder navigation.
    pub fn schedule_startup_ai_indexing(&self) {
        if self.ai_progress.lock().map(|g| g.is_paused).unwrap_or(false) {
            return;
        }
        if self
            .ai_indexer_running
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }

        let rule_roots: Vec<PathBuf> = self
            .state
            .lock()
            .map(|g| g.rules.iter().map(|r| PathBuf::from(&r.folder_path)).collect())
            .unwrap_or_default();
        let metadata_cache = Arc::clone(&self.metadata_cache);
        let metadata_engine = Arc::clone(&self.metadata_engine);
        let index_db = Arc::clone(&self.index_db);
        let ai_progress = Arc::clone(&self.ai_progress);
        let cb_slot = Arc::clone(&self.ai_progress_callback);
        let running_flag = Arc::clone(&self.ai_indexer_running);

        let spawned = std::thread::Builder::new()
            .name("verso-ai-indexer".to_string())
            .spawn(move || {
                Self::execute_ai_indexing_loop(
                    rule_roots,
                    metadata_cache,
                    metadata_engine,
                    index_db,
                    ai_progress,
                    cb_slot,
                    12,
                );
                running_flag.store(false, Ordering::SeqCst);
            });
        if spawned.is_err() {
            self.ai_indexer_running.store(false, Ordering::SeqCst);
        }
    }

    fn schedule_startup_ai_indexing_if_attached(&self) {
        let has_cb = self
            .ai_progress_callback
            .lock()
            .map(|g| g.is_some())
            .unwrap_or(false);
        if has_cb {
            self.schedule_startup_ai_indexing();
        }
    }

    pub fn default_state_path() -> Option<PathBuf> {
        dirs::config_dir().map(|base| {
            base.join("io.github.coredium98.Verso")
                .join("state-v1.json")
        })
    }

    fn persist_locked(&self, state: &PersistedState) {
        if let Some(store) = &self.store {
            let _ = store.save(state);
        }
    }

    /// Adds the renames of one action to the history and tells the undo journal about them.
    fn record_renames(&self, state: &mut PersistedState, mut records: Vec<RenameRecordDTO>) {
        if records.is_empty() {
            return;
        }
        let moves: Vec<(PathBuf, PathBuf)> = records
            .iter()
            .map(|r| {
                let from = Path::new(&r.directory_path).join(&r.original_filename);
                (from, PathBuf::from(&r.destination_path))
            })
            .collect();
        self.metadata_engine.follow_renames(&moves);
        // The latest action is always kept whole, so it can be undone completely.
        let limit = MAX_ACTIVITY.max(records.len());
        records.append(&mut state.recent_activity);
        records.truncate(limit);
        state.recent_activity = records;
        self.persist_locked(state);
    }

    /// Moves everything Verso knows about renamed folders to their new paths.
    fn follow_moved_folders(&self, state: &mut PersistedState, moves: &[(PathBuf, PathBuf)]) {
        if moves.is_empty() {
            return;
        }
        self.metadata_engine.follow_renames(moves);
        let moved = |path: &str| -> String {
            let mut current = PathBuf::from(path);
            for (from, to) in moves {
                if let Ok(inside) = current.strip_prefix(from) {
                    current = to.join(inside).components().collect();
                }
            }
            current.to_string_lossy().to_string()
        };
        for rule in &mut state.rules {
            rule.baseline_by_dir = std::mem::take(&mut rule.baseline_by_dir)
                .into_iter()
                .map(|(directory, names)| (moved(&directory), names))
                .collect();
            let root = PathBuf::from(&rule.folder_path);
            let relative = |path: &str| -> String {
                let absolute = moved(&root.join(path).to_string_lossy());
                Path::new(&absolute)
                    .strip_prefix(&root)
                    .map_or_else(|_| path.to_string(), |p| p.to_string_lossy().replace('\\', "/"))
            };
            rule.subfolder_overrides = std::mem::take(&mut rule.subfolder_overrides)
                .into_iter()
                .map(|(path, value)| (relative(&path), value))
                .collect();
            for target in rule.saved_inbox_routes.values_mut() {
                *target = relative(target);
            }
        }
        for record in &mut state.recent_activity {
            record.directory_path = moved(&record.directory_path);
            record.destination_path = moved(&record.destination_path);
        }
        self.persist_locked(state);
    }

    /// Puts files back under their previous names and returns the records that were reverted.
    fn revert_renames(&self, records: &[RenameRecordDTO]) -> HashSet<String> {
        let mut reverted = HashSet::new();
        let mut moves = Vec::new();
        for record in records {
            let directory = Path::new(&record.directory_path);
            let current = directory.join(&record.new_filename);
            let original = directory.join(&record.original_filename);
            if current.is_file() && safe_rename_case_aware(&current, &original).is_ok() {
                reverted.insert(record.id.clone());
                moves.push((current, original));
            }
        }
        self.metadata_engine.follow_renames(&moves);
        reverted
    }

    fn read_dir_filenames(dir: &Path) -> Vec<String> {
        let Ok(entries) = fs::read_dir(dir) else {
            return Vec::new();
        };
        let mut names = Vec::new();
        for entry in entries.flatten() {
            if entry.file_type().map(|t| t.is_file()).unwrap_or(false) {
                if let Some(name) = entry.file_name().to_str() {
                    if !is_hidden_or_temp(name) {
                        names.push(name.to_string());
                    }
                }
            }
        }
        names.sort();
        names
    }

    fn discover_relative_subfolders(root: &Path, include_nested: bool) -> Vec<String> {
        let max_depth = if include_nested { usize::MAX } else { 1 };
        let mut rels = Vec::new();
        for entry in WalkDir::new(root)
            .min_depth(1)
            .max_depth(max_depth)
            .follow_links(false)
            .into_iter()
            .filter_entry(|e| {
                e.file_name()
                    .to_str()
                    .map(|n| !n.starts_with('.'))
                    .unwrap_or(false)
            })
            .flatten()
        {
            if entry.file_type().is_dir() {
                if let Ok(rel) = entry.path().strip_prefix(root) {
                    let s = rel.to_string_lossy().replace('\\', "/");
                    if !s.is_empty() {
                        rels.push(s);
                    }
                }
            }
        }
        rels.sort();
        rels
    }

    fn compute_next_preview(
        filenames: &[String],
        prefix: &str,
        separator: &str,
        zero_pad_digits: usize,
        scope: CounterScope,
        known_prefixes: &[String],
    ) -> (String, usize) {
        let mut max_seq = 0u32;
        let mut unnumbered = 0usize;

        for name in filenames {
            if classify_media(name) == crate::naming::MediaKind::Other {
                continue;
            }
            let mut matched_any = false;
            if let Some(n) = parse_sequence_number(name, prefix, separator) {
                max_seq = max_seq.max(n);
                matched_any = true;
            }
            for p in known_prefixes {
                if let Some(n) = parse_sequence_number(name, p, separator) {
                    if scope == CounterScope::PerFolder {
                        max_seq = max_seq.max(n);
                    }
                    matched_any = true;
                }
            }
            if !matched_any {
                unnumbered += 1;
            }
        }

        let next = format!(
            "{}{}{}",
            prefix,
            separator,
            format_sequence(max_seq + 1, zero_pad_digits)
        );
        (next, unnumbered)
    }

    fn build_rule_dto(rule: &StoredFolderRule) -> FolderRuleDTO {
        let root = Path::new(&rule.folder_path);
        let folder_name = root
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Folder")
            .to_string();
        let exists = root.is_dir();

        let root_files = if exists {
            Self::read_dir_filenames(root)
        } else {
            Vec::new()
        };
        let root_media_files: Vec<String> = root_files
            .iter()
            .filter(|f| rule.media_filter.matches(classify_media(f)))
            .cloned()
            .collect();

        let direct_pattern =
            detect_folder_pattern(&root_media_files, &folder_name, rule.media_filter);
        let direct_detected_prefix = direct_pattern.as_ref().map(|p| p.prefix.clone());
        let is_direct_auto = rule.custom_prefix.trim().is_empty() && direct_detected_prefix.is_some();
        let effective_direct_prefix = if !rule.custom_prefix.trim().is_empty() {
            sanitize_prefix(&rule.custom_prefix)
        } else if let Some(ref dp) = direct_detected_prefix {
            dp.clone()
        } else {
            sanitize_prefix(&folder_name)
        };

        let (direct_next_sequence_preview, _) = Self::compute_next_preview(
            &root_media_files,
            &effective_direct_prefix,
            &rule.separator,
            rule.zero_pad_digits,
            rule.counter_scope,
            &rule.known_prefixes,
        );

        let root_inbox_count = if rule.target_mode == RuleTargetMode::Subfolders {
            root_media_files.len()
        } else {
            0
        };

        let mut discovered_subfolders = Vec::new();
        if exists && rule.target_mode == RuleTargetMode::Subfolders {
            for rel in Self::discover_relative_subfolders(root, rule.include_nested_subfolders) {
                let sub_path = root.join(&rel);
                let sub_name = sub_path
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or(&rel)
                    .to_string();
                let files = Self::read_dir_filenames(&sub_path);
                let media_files: Vec<String> = files
                    .iter()
                    .filter(|f| rule.media_filter.matches(classify_media(f)))
                    .cloned()
                    .collect();
                let ov = rule.subfolder_overrides.get(&rel);
                let custom_prefix = ov.map(|o| o.custom_prefix.clone()).unwrap_or_default();
                let is_paused = ov.map(|o| o.is_paused).unwrap_or(false);
                let counter_scope_override = ov.and_then(|o| o.counter_scope_override);

                let detected =
                    detect_folder_pattern(&media_files, &sub_name, rule.media_filter);
                let detected_prefix = detected.as_ref().map(|d| d.prefix.clone());
                let is_auto = custom_prefix.trim().is_empty() && detected_prefix.is_some();
                let effective_prefix = if !custom_prefix.trim().is_empty() {
                    sanitize_prefix(&custom_prefix)
                } else if let Some(ref dp) = detected_prefix {
                    dp.clone()
                } else {
                    sanitize_prefix(&sub_name)
                };
                let effective_sep = if custom_prefix.trim().is_empty() {
                    detected
                        .as_ref()
                        .map(|d| d.separator.clone())
                        .unwrap_or_else(|| rule.separator.clone())
                } else {
                    rule.separator.clone()
                };
                let effective_pad = if custom_prefix.trim().is_empty() {
                    detected
                        .as_ref()
                        .map(|d| d.zero_pad_digits.max(rule.zero_pad_digits))
                        .unwrap_or(rule.zero_pad_digits)
                } else {
                    rule.zero_pad_digits
                };

                let mut known_prefixes = rule.known_prefixes.clone();
                if let Some(ref det) = detected {
                    for p in &det.all_detected_prefixes {
                        if !known_prefixes.iter().any(|k| k.eq_ignore_ascii_case(p)) {
                            known_prefixes.push(p.clone());
                        }
                    }
                }
                if !known_prefixes
                    .iter()
                    .any(|k| k.eq_ignore_ascii_case(&effective_prefix))
                {
                    known_prefixes.push(effective_prefix.clone());
                }

                let scope = counter_scope_override.unwrap_or(rule.counter_scope);
                let (next_preview, unnumbered_count) = Self::compute_next_preview(
                    &media_files,
                    &effective_prefix,
                    &effective_sep,
                    effective_pad,
                    scope,
                    &known_prefixes,
                );

                discovered_subfolders.push(DiscoveredSubfolderDTO {
                    relative_path: rel,
                    folder_name: sub_name,
                    effective_prefix,
                    custom_prefix,
                    detected_prefix,
                    is_pattern_auto_detected: is_auto,
                    is_paused,
                    counter_scope_override,
                    known_prefixes,
                    detected_series: detected
                        .map(|d| d.detected_series)
                        .unwrap_or_default(),
                    media_file_count: media_files.len(),
                    unnumbered_file_count: unnumbered_count,
                    next_sequence_preview: next_preview,
                });
            }
        }

        FolderRuleDTO {
            id: rule.id.clone(),
            folder_path: rule.folder_path.clone(),
            folder_name,
            is_enabled: rule.is_enabled,
            needs_permission: !exists,
            target_mode: rule.target_mode,
            custom_prefix: rule.custom_prefix.clone(),
            effective_direct_prefix,
            direct_detected_prefix,
            is_direct_pattern_auto_detected: is_direct_auto,
            separator: rule.separator.clone(),
            zero_pad_digits: rule.zero_pad_digits,
            counter_scope: rule.counter_scope,
            media_filter: rule.media_filter,
            lowercase_extension: rule.lowercase_extension,
            include_nested_subfolders: rule.include_nested_subfolders,
            auto_normalize_subfolders: rule.auto_normalize_subfolders,
            known_prefixes: rule.known_prefixes.clone(),
            direct_next_sequence_preview,
            root_inbox_count,
            discovered_subfolders,
        }
    }

    pub fn build_snapshot(&self) -> AppSnapshotDTO {
        let guard = self.state.lock().expect("daemon state poisoned");
        Self::snapshot_from_locked(&guard)
    }

    fn snapshot_from_locked(state: &PersistedState) -> AppSnapshotDTO {
        AppSnapshotDTO {
            version: env!("CARGO_PKG_VERSION").to_string(),
            is_globally_paused: state.is_globally_paused,
            launch_at_login_enabled: state.launch_at_login_enabled,
            show_menu_bar_extra: state.show_menu_bar_extra,
            ui_language: state.ui_language.clone(),
            last_error: state.last_error.clone(),
            rules: state.rules.iter().map(Self::build_rule_dto).collect(),
            recent_activity: state
                .recent_activity
                .iter()
                .take(VISIBLE_ACTIVITY)
                .cloned()
                .collect(),
        }
    }

    pub fn add_folder_path(
        &self,
        folder: PathBuf,
        target_mode: RuleTargetMode,
    ) -> AppSnapshotDTO {
        let canonical = safe_file::canonical(&folder).unwrap_or(folder);
        let path_str = canonical.to_string_lossy().to_string();

        let mut baseline_by_dir: HashMap<String, HashSet<String>> = HashMap::new();
        if canonical.is_dir() {
            let root_files: HashSet<String> =
                Self::read_dir_filenames(&canonical).into_iter().collect();
            baseline_by_dir.insert(path_str.clone(), root_files);
            for rel in Self::discover_relative_subfolders(&canonical, true) {
                let sub = canonical.join(&rel);
                let sub_files: HashSet<String> =
                    Self::read_dir_filenames(&sub).into_iter().collect();
                baseline_by_dir.insert(sub.to_string_lossy().to_string(), sub_files);
            }
        }

        let mut guard = self.state.lock().expect("daemon state poisoned");
        if !guard.rules.iter().any(|r| r.folder_path == path_str) {
            guard.rules.push(StoredFolderRule {
                id: next_unique_id("rule"),
                folder_path: path_str,
                is_enabled: true,
                target_mode,
                custom_prefix: String::new(),
                separator: "-".to_string(),
                zero_pad_digits: 1,
                counter_scope: CounterScope::PerPrefix,
                media_filter: MediaFilterMode::PhotosAndVideos,
                lowercase_extension: false,
                include_nested_subfolders: true,
                auto_normalize_subfolders: true,
                known_prefixes: Vec::new(),
                ignored_root_prefixes: Vec::new(),
                saved_inbox_routes: HashMap::new(),
                subfolder_overrides: HashMap::new(),
                baseline_by_dir,
            });
            self.persist_locked(&guard);
        }
        Self::snapshot_from_locked(&guard)
    }

    fn is_master_locked_with_msg(&self) -> Option<String> {
        let guard = self.state.lock().ok()?;
        if !guard.master_files_locked {
            return None;
        }
        Some(if guard.ui_language == "en" {
            "Master files lock is enabled. Disable Read-Only Master Protection in Settings to modify original files.".to_string()
        } else {
            "Le verrouillage des fichiers maîtres est actif. Désactivez la protection lecture seule dans Réglages pour modifier les originaux.".to_string()
        })
    }

    pub fn scan_rule_now(&self, rule_id: &str) -> AppSnapshotDTO {
        let mut guard = self.state.lock().expect("daemon state poisoned");
        if guard.master_files_locked {
            guard.last_error = Some(if guard.ui_language == "en" {
                "Master files lock is enabled. Disable Read-Only Master Protection in Settings to modify original files.".to_string()
            } else {
                "Le verrouillage des fichiers maîtres est actif. Désactivez la protection lecture seule dans Réglages pour modifier les originaux.".to_string()
            });
            return Self::snapshot_from_locked(&guard);
        }
        if guard.is_globally_paused {
            return Self::snapshot_from_locked(&guard);
        }
        let Some(rule_idx) = guard.rules.iter().position(|r| r.id == rule_id) else {
            return Self::snapshot_from_locked(&guard);
        };
        if !guard.rules[rule_idx].is_enabled {
            return Self::snapshot_from_locked(&guard);
        }

        let rule_clone = guard.rules[rule_idx].clone();
        let dto = Self::build_rule_dto(&rule_clone);
        let root = PathBuf::from(&rule_clone.folder_path);
        if !root.is_dir() {
            return Self::snapshot_from_locked(&guard);
        }

        let batch_id = next_unique_id("batch");
        let mut new_records = Vec::new();

        if rule_clone.target_mode == RuleTargetMode::DirectFolder {
            let files = Self::read_dir_filenames(&root);
            let dir_key = root.to_string_lossy().to_string();
            let empty = HashSet::new();
            let baseline = rule_clone.baseline_by_dir.get(&dir_key).unwrap_or(&empty);
            let plans = plan_directory_renames(
                &files,
                &dto.effective_direct_prefix,
                &rule_clone.separator,
                rule_clone.zero_pad_digits,
                rule_clone.counter_scope,
                &rule_clone.known_prefixes,
                baseline,
                rule_clone.lowercase_extension,
            );
            for p in plans {
                let from = root.join(&p.original_filename);
                let to = root.join(&p.new_filename);
                if safe_rename_case_aware(&from, &to).is_ok() {
                    let seq = parse_sequence_number(
                        &p.new_filename,
                        &dto.effective_direct_prefix,
                        &rule_clone.separator,
                    )
                    .unwrap_or(1);
                    new_records.push(RenameRecordDTO {
                        id: next_unique_id("act"),
                        rule_id: rule_clone.id.clone(),
                        directory_path: dir_key.clone(),
                        original_filename: p.original_filename,
                        new_filename: p.new_filename,
                        applied_prefix: dto.effective_direct_prefix.clone(),
                        sequence_number: seq,
                        timestamp: now_iso_timestamp(),
                        destination_path: to.to_string_lossy().to_string(),
                        batch_id: Some(batch_id.clone()),
                    });
                }
            }
        } else {
            for sub in &dto.discovered_subfolders {
                if sub.is_paused {
                    continue;
                }
                let sub_dir = root.join(&sub.relative_path);
                let dir_key = sub_dir.to_string_lossy().to_string();
                let files = Self::read_dir_filenames(&sub_dir);
                let empty = HashSet::new();
                let baseline = rule_clone.baseline_by_dir.get(&dir_key).unwrap_or(&empty);
                let scope = sub.counter_scope_override.unwrap_or(rule_clone.counter_scope);
                let plans = plan_directory_renames(
                    &files,
                    &sub.effective_prefix,
                    &rule_clone.separator,
                    rule_clone.zero_pad_digits,
                    scope,
                    &sub.known_prefixes,
                    baseline,
                    rule_clone.lowercase_extension,
                );
                for p in plans {
                    let from = sub_dir.join(&p.original_filename);
                    let to = sub_dir.join(&p.new_filename);
                    if safe_rename_case_aware(&from, &to).is_ok() {
                        let seq = parse_sequence_number(
                            &p.new_filename,
                            &sub.effective_prefix,
                            &rule_clone.separator,
                        )
                        .unwrap_or(1);
                        new_records.push(RenameRecordDTO {
                            id: next_unique_id("act"),
                            rule_id: rule_clone.id.clone(),
                            directory_path: dir_key.clone(),
                            original_filename: p.original_filename,
                            new_filename: p.new_filename,
                            applied_prefix: sub.effective_prefix.clone(),
                            sequence_number: seq,
                            timestamp: now_iso_timestamp(),
                            destination_path: to.to_string_lossy().to_string(),
                            batch_id: Some(batch_id.clone()),
                        });
                    }
                }
            }
        }

        self.record_renames(&mut guard, new_records);
        Self::snapshot_from_locked(&guard)
    }

    fn target_directories_for_rule(
        rule: &StoredFolderRule,
        relative_subfolder: Option<&str>,
    ) -> Vec<(PathBuf, String)> {
        let root = PathBuf::from(&rule.folder_path);
        if let Some(rel) = relative_subfolder {
            if !rel.trim().is_empty() {
                return vec![(root.join(rel), rel.to_string())];
            }
        }
        let mut dirs = vec![(root.clone(), String::new())];
        if rule.target_mode == RuleTargetMode::Subfolders {
            for rel in Self::discover_relative_subfolders(&root, rule.include_nested_subfolders) {
                dirs.push((root.join(&rel), rel));
            }
        }
        dirs
    }

    /// The only entry point for metadata edits, so the master lock cannot be bypassed.
    fn apply_metadata_edits(
        &self,
        edits: &[MetadataEdit],
        undo_group: Option<String>,
    ) -> ApplyMetadataBatchResultDTO {
        if let Some(message) = self.refuse_when_locked() {
            let can_undo = self.metadata_engine.can_undo();
            return ApplyMetadataBatchResultDTO::refused(edits.len(), message, can_undo);
        }
        let group = undo_group.unwrap_or_else(|| next_unique_id("edit"));
        let outcomes = self.metadata_engine.apply(edits, &group);
        self.metadata_result(&outcomes)
    }

    fn undo_metadata(&self) -> ApplyMetadataBatchResultDTO {
        match self.refuse_when_locked() {
            Some(message) => ApplyMetadataBatchResultDTO::refused(0, message, true),
            None => self.metadata_result(&self.metadata_engine.undo_latest()),
        }
    }

    fn undo_latest_rename(&self) -> Result<AppSnapshotDTO, String> {
        let locked = self.refuse_when_locked().is_some();
        let mut guard = self.state.lock().map_err(|e| e.to_string())?;
        let latest = guard.recent_activity.first().cloned();
        if let Some(first) = latest.filter(|_| !locked) {
            let same_action = |r: &&RenameRecordDTO| {
                r.id == first.id || (r.batch_id.is_some() && r.batch_id == first.batch_id)
            };
            let batch: Vec<RenameRecordDTO> =
                guard.recent_activity.iter().filter(same_action).cloned().collect();
            let reverted = self.revert_renames(&batch);
            guard.recent_activity.retain(|r| !reverted.contains(&r.id));
            self.persist_locked(&guard);
        }
        Ok(Self::snapshot_from_locked(&guard))
    }

    /// Reverts the most recent action, whether it renamed photos or changed their metadata.
    fn undo_latest_action(&self) -> Result<UndoLatestActionResultDTO, String> {
        let edited_at = self.metadata_engine.latest_action_at();
        let edited_at = edited_at.map(|millis| iso_timestamp(millis as i64));
        let renamed_at = {
            let guard = self.state.lock().map_err(|e| e.to_string())?;
            guard.recent_activity.first().map(|r| r.timestamp.clone())
        };
        let mut result = UndoLatestActionResultDTO {
            kind: "none",
            snapshot: None,
            metadata: None,
        };
        if edited_at.is_none() && renamed_at.is_none() {
            return Ok(result);
        }
        if edited_at >= renamed_at {
            result.kind = "metadata";
            result.metadata = Some(self.undo_metadata());
        } else {
            result.kind = "rename";
            result.snapshot = Some(self.undo_latest_rename()?);
        }
        Ok(result)
    }

    fn refuse_when_locked(&self) -> Option<String> {
        let message = self.is_master_locked_with_msg()?;
        if let Ok(mut state) = self.state.lock() {
            state.last_error = Some(message.clone());
        }
        Some(message)
    }

    /// Summarizes the outcomes and reads the changed photos again.
    fn metadata_result(&self, outcomes: &[FileOutcome]) -> ApplyMetadataBatchResultDTO {
        let updated: Vec<(PathBuf, String)> = outcomes
            .iter()
            .filter(|outcome| outcome.error.is_none())
            .map(|outcome| {
                self.metadata_cache.invalidate(&outcome.path.to_string_lossy());
                (outcome.path.clone(), self.relative_folder_of(&outcome.path))
            })
            .collect();
        let updated_count = updated.len();
        let first_failure = outcomes
            .iter()
            .find_map(|outcome| Some((&outcome.path, outcome.error.as_ref()?)));
        let updated_items =
            inspect_media_files(updated, &self.metadata_cache, &self.metadata_engine);
        self.metadata_cache.flush();
        ApplyMetadataBatchResultDTO {
            updated_count,
            failed_count: outcomes.len() - updated_count,
            first_error: first_failure.map(|(path, error)| {
                let name = path.file_name().unwrap_or_default();
                format!("{}: {}", name.to_string_lossy(), error.detail)
            }),
            first_error_code: first_failure.map(|(_, error)| error.code),
            can_undo_metadata: self.metadata_engine.can_undo(),
            updated_items,
        }
    }

    /// Folder of a photo relative to the watched folder that contains it.
    fn relative_folder_of(&self, path: &Path) -> String {
        let Ok(state) = self.state.lock() else {
            return String::new();
        };
        state
            .rules
            .iter()
            .filter_map(|rule| path.parent()?.strip_prefix(&rule.folder_path).ok())
            .min_by_key(|relative| relative.components().count())
            .map(|relative| relative.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default()
    }

    fn export_jpeg(&self, source: &Path, target: &Path, max: Option<u32>) -> Result<(), String> {
        let mut picture = open_upright(source).ok_or("This photo format cannot be converted")?;
        if let Some(max) = max.filter(|max| *max >= 400) {
            if picture.width() > max || picture.height() > max {
                picture = picture.resize(max, max, image::imageops::FilterType::Lanczos3);
            }
        }
        let mut jpeg = Vec::new();
        image::codecs::jpeg::JpegEncoder::new_with_quality(&mut jpeg, 92)
            .encode_image(&picture.to_rgb8())
            .map_err(|e| e.to_string())?;
        fs::write(target, jpeg)
            .map_err(|e| e.to_string())
            .and_then(|_| {
                let copied = self.metadata_engine.copy_metadata(source, target);
                copied.map_err(|e| e.detail)
            })
            .inspect_err(|_| {
                let _ = fs::remove_file(target);
            })
    }

    /// Every photo and video below `directory`, with its metadata.
    fn inspect_folder(&self, root: &Path, directory: &Path) -> Vec<MediaMetadataDTO> {
        if !directory.is_dir() {
            return Vec::new();
        }
        inspect_media_files(
            collect_folder_media_paths(root, directory, true),
            &self.metadata_cache,
            &self.metadata_engine,
        )
    }

    pub fn dispatch(
        self: &Arc<Self>,
        command: &str,
        payload: Value,
        push_media_batch: Arc<dyn Fn(MediaMetadataBatchEventDTO) + Send + Sync>,
    ) -> Result<Value, String> {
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

        match command {
            "ping" => Ok(json!({ "ok": true, "runtime": "tauri-rust" })),

            "getSnapshot" => serde_json::to_value(self.build_snapshot()).map_err(|e| e.to_string()),

            "pickAndAddFolder" => {
                let target_mode = match payload.get("targetMode").and_then(|v| v.as_str()) {
                    Some("directFolder") => RuleTargetMode::DirectFolder,
                    _ => RuleTargetMode::Subfolders,
                };
                if let Some(folder) = rfd::FileDialog::new().pick_folder() {
                    let snap = self.add_folder_path(folder, target_mode);
                    self.schedule_startup_ai_indexing_if_attached();
                    serde_json::to_value(snap).map_err(|e| e.to_string())
                } else {
                    serde_json::to_value(self.build_snapshot()).map_err(|e| e.to_string())
                }
            }

            "updateRule" => {
                let rule_id = str_field("ruleID");
                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                if let Some(rule) = guard.rules.iter_mut().find(|r| r.id == rule_id) {
                    if let Some(v) = payload.get("isEnabled").and_then(|v| v.as_bool()) {
                        rule.is_enabled = v;
                    }
                    if let Some(v) = payload.get("targetMode") {
                        if let Ok(parsed) = serde_json::from_value::<RuleTargetMode>(v.clone()) {
                            rule.target_mode = parsed;
                        }
                    }
                    if let Some(v) = payload.get("customPrefix").and_then(|v| v.as_str()) {
                        rule.custom_prefix = sanitize_prefix(v);
                    }
                    if let Some(v) = payload.get("separator").and_then(|v| v.as_str()) {
                        rule.separator = sanitize_separator(v);
                    }
                    if let Some(v) = payload.get("zeroPadDigits").and_then(|v| v.as_u64()) {
                        rule.zero_pad_digits = (v as usize).clamp(1, 6);
                    }
                    if let Some(v) = payload.get("counterScope") {
                        if let Ok(parsed) = serde_json::from_value::<CounterScope>(v.clone()) {
                            rule.counter_scope = parsed;
                        }
                    }
                    if let Some(v) = payload.get("mediaFilter") {
                        if let Ok(parsed) = serde_json::from_value::<MediaFilterMode>(v.clone()) {
                            rule.media_filter = parsed;
                        }
                    }
                    if let Some(v) = payload.get("lowercaseExtension").and_then(|v| v.as_bool()) {
                        rule.lowercase_extension = v;
                    }
                    if let Some(v) =
                        payload.get("includeNestedSubfolders").and_then(|v| v.as_bool())
                    {
                        rule.include_nested_subfolders = v;
                    }
                    if let Some(v) =
                        payload.get("autoNormalizeSubfolders").and_then(|v| v.as_bool())
                    {
                        rule.auto_normalize_subfolders = v;
                    }
                    self.persist_locked(&guard);
                }
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "removeRule" => {
                let rule_id = str_field("ruleID");
                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                guard.rules.retain(|r| r.id != rule_id);
                self.persist_locked(&guard);
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "setSubfolderOverride" => {
                let rule_id = str_field("ruleID");
                let rel = str_field("relativePath");
                let custom_prefix = sanitize_prefix(&str_field("customPrefix"));
                let is_paused = payload
                    .get("isPaused")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let counter_scope_override = payload
                    .get("counterScopeOverride")
                    .and_then(|v| serde_json::from_value::<Option<CounterScope>>(v.clone()).ok())
                    .flatten();

                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                if let Some(rule) = guard.rules.iter_mut().find(|r| r.id == rule_id) {
                    rule.subfolder_overrides.insert(
                        rel,
                        SubfolderOverrideRecord {
                            custom_prefix,
                            is_paused,
                            counter_scope_override,
                        },
                    );
                    self.persist_locked(&guard);
                }
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "removeSubfolderOverride" => {
                let rule_id = str_field("ruleID");
                let rel = str_field("relativePath");
                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                if let Some(rule) = guard.rules.iter_mut().find(|r| r.id == rule_id) {
                    rule.subfolder_overrides.remove(&rel);
                    self.persist_locked(&guard);
                }
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "scanRuleNow" => {
                let rule_id = str_field("ruleID");
                serde_json::to_value(self.scan_rule_now(&rule_id)).map_err(|e| e.to_string())
            }

            "setGlobalPause" => {
                let paused = payload
                    .get("paused")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                guard.is_globally_paused = paused;
                self.persist_locked(&guard);
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "setShowMenuBarExtra" => {
                let visible = payload
                    .get("visible")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);
                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                guard.show_menu_bar_extra = visible;
                self.persist_locked(&guard);
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "setLaunchAtLogin" => {
                let enabled = payload
                    .get("enabled")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                guard.launch_at_login_enabled = enabled;
                self.persist_locked(&guard);
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "setLanguage" => {
                let lang = match payload.get("language").and_then(|v| v.as_str()) {
                    Some("en") => "en",
                    _ => "fr",
                };
                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                guard.ui_language = lang.to_string();
                self.persist_locked(&guard);
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "setWindowTitle" | "beginWindowDrag" | "zoomWindow" => Ok(json!({ "ok": true })),

            "inspectMedia" => {
                let file_path = str_field("filePath");
                let path = PathBuf::from(&file_path);
                let relative_folder = self.relative_folder_of(&path);
                let inspected = inspect_media_files(
                    vec![(path, relative_folder)],
                    &self.metadata_cache,
                    &self.metadata_engine,
                )
                .pop();
                self.metadata_cache.flush();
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

                let folder_path = {
                    let guard = self.state.lock().map_err(|e| e.to_string())?;
                    guard
                        .rules
                        .iter()
                        .find(|r| r.id == rule_id)
                        .map(|r| PathBuf::from(&r.folder_path))
                };
                let Some(rule_root) = folder_path else {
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
                    let out =
                        inspect_media_files(entries, &self.metadata_cache, &self.metadata_engine);
                    self.metadata_cache.flush();
                    return serde_json::to_value(out).map_err(|e| e.to_string());
                }

                let mut phase1 = Vec::with_capacity(entries.len());
                let mut uncached: Vec<(PathBuf, String)> = Vec::new();

                for (fp, rf) in entries {
                    let Some(fast) = fast_media_summary(&fp, rf.clone()) else {
                        continue;
                    };
                    if let Some(cached) = self.metadata_cache.lookup(
                        &fast.file_path,
                        fast.file_size_bytes,
                        fast.modified_at_unix_ms,
                        &rf,
                    ) {
                        phase1.push(cached);
                    } else {
                        phase1.push(fast);
                        uncached.push((fp, rf));
                    }
                }

                if uncached.is_empty() {
                    push_media_batch(MediaMetadataBatchEventDTO {
                        rule_id,
                        items: Vec::new(),
                        is_complete: true,
                    });
                } else {
                    let cache = Arc::clone(&self.metadata_cache);
                    let engine = Arc::clone(&self.metadata_engine);
                    std::thread::spawn(move || {
                        const CHUNK_SIZE: usize = 200;
                        let total = uncached.len();
                        let mut index = 0usize;
                        while index < total {
                            let end = (index + CHUNK_SIZE).min(total);
                            let chunk_items =
                                inspect_media_files(uncached[index..end].to_vec(), &cache, &engine);
                            let is_complete = end >= total;
                            push_media_batch(MediaMetadataBatchEventDTO {
                                rule_id: rule_id.clone(),
                                items: chunk_items,
                                is_complete,
                            });
                            index = end;
                        }
                        cache.flush();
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
                let result = self.undo_latest_action()?;
                serde_json::to_value(result).map_err(|e| e.to_string())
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

            "clearActivity" => {
                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                guard.recent_activity.clear();
                self.persist_locked(&guard);
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "dismissError" => {
                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                guard.last_error = None;
                self.persist_locked(&guard);
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "reauthorizeFolder" => {
                let rule_id = str_field("ruleID");
                if let Some(folder) = rfd::FileDialog::new().pick_folder() {
                    let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                    if let Some(rule) = guard.rules.iter_mut().find(|r| r.id == rule_id) {
                        rule.folder_path = folder.to_string_lossy().to_string();
                        self.persist_locked(&guard);
                    }
                    return serde_json::to_value(Self::snapshot_from_locked(&guard))
                        .map_err(|e| e.to_string());
                }
                serde_json::to_value(self.build_snapshot()).map_err(|e| e.to_string())
            }

            "openPrivacySettings" => Ok(json!({ "ok": true })),

            "previewWhitespaceCleanup" | "executeWhitespaceCleanup" => {
                let is_exec = command == "executeWhitespaceCleanup";
                if is_exec {
                    if let Some(lock_msg) = self.is_master_locked_with_msg() {
                        let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                        guard.last_error = Some(lock_msg);
                        return serde_json::to_value(Self::snapshot_from_locked(&guard))
                            .map_err(|e| e.to_string());
                    }
                }
                let rule_id = str_field("ruleID");
                let rel = opt_str_field("relativeSubfolderPath");
                let allowed_kinds: HashSet<WhitespaceIssueKind> = payload
                    .get("kinds")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|x| x.as_str().and_then(WhitespaceIssueKind::from_name))
                            .collect()
                    })
                    .unwrap_or_else(WhitespaceIssueKind::all);

                let rule_opt = {
                    let guard = self.state.lock().map_err(|e| e.to_string())?;
                    guard.rules.iter().find(|r| r.id == rule_id).cloned()
                };
                let Some(rule) = rule_opt else {
                    if is_exec {
                        return serde_json::to_value(self.build_snapshot())
                            .map_err(|e| e.to_string());
                    }
                    return Ok(json!({
                        "totalFiles": 0,
                        "affectedDirectories": 0,
                        "categories": [],
                        "samples": []
                    }));
                };

                let dirs = Self::target_directories_for_rule(&rule, rel.as_deref());
                let mut all_plans = Vec::new();
                let mut affected_dirs = 0usize;
                for (dir_path, _) in dirs {
                    if !dir_path.is_dir() {
                        continue;
                    }
                    let files = Self::read_dir_filenames(&dir_path);
                    let plans = plan_whitespace_cleanup(
                        &dir_path.to_string_lossy(),
                        &files,
                        &allowed_kinds,
                    );
                    if !plans.is_empty() {
                        affected_dirs += 1;
                        all_plans.extend(plans);
                    }
                }

                if !is_exec {
                    let mut cat_counts: HashMap<WhitespaceIssueKind, (usize, (String, String))> =
                        HashMap::new();
                    for p in &all_plans {
                        for k in &p.kinds {
                            cat_counts
                                .entry(*k)
                                .and_modify(|e| e.0 += 1)
                                .or_insert((
                                    1,
                                    (p.original_filename.clone(), p.cleaned_filename.clone()),
                                ));
                        }
                    }
                    let categories: Vec<Value> = [
                        WhitespaceIssueKind::Leading,
                        WhitespaceIssueKind::Trailing,
                        WhitespaceIssueKind::DoubleSpaces,
                    ]
                    .iter()
                    .filter_map(|k| {
                        cat_counts.get(k).map(|(count, (orig, clean))| {
                            json!({
                                "kind": k,
                                "fileCount": count,
                                "sample": {
                                    "originalFilename": orig,
                                    "cleanedFilename": clean
                                }
                            })
                        })
                    })
                    .collect();

                    let samples: Vec<Value> = all_plans
                        .iter()
                        .take(12)
                        .map(|p| {
                            json!({
                                "originalFilename": p.original_filename,
                                "cleanedFilename": p.cleaned_filename
                            })
                        })
                        .collect();

                    return Ok(json!({
                        "totalFiles": all_plans.len(),
                        "affectedDirectories": affected_dirs,
                        "categories": categories,
                        "samples": samples
                    }));
                }

                let batch_id = next_unique_id("batch");
                let mut records = Vec::new();
                for p in all_plans {
                    let dir = PathBuf::from(&p.directory_path);
                    let from = dir.join(&p.original_filename);
                    let to = dir.join(&p.cleaned_filename);
                    if safe_rename_case_aware(&from, &to).is_ok() {
                        records.push(RenameRecordDTO {
                            id: next_unique_id("act"),
                            rule_id: rule.id.clone(),
                            directory_path: p.directory_path,
                            original_filename: p.original_filename,
                            new_filename: p.cleaned_filename,
                            applied_prefix: "trim".to_string(),
                            sequence_number: 0,
                            timestamp: now_iso_timestamp(),
                            destination_path: to.to_string_lossy().to_string(),
                            batch_id: Some(batch_id.clone()),
                        });
                    }
                }

                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                self.record_renames(&mut guard, records);
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "previewSeriesAction" | "executeSeriesAction" => {
                let is_exec = command == "executeSeriesAction";
                if is_exec {
                    if let Some(lock_msg) = self.is_master_locked_with_msg() {
                        let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                        guard.last_error = Some(lock_msg);
                        return serde_json::to_value(Self::snapshot_from_locked(&guard))
                            .map_err(|e| e.to_string());
                    }
                }
                let rule_id = str_field("ruleID");
                let rel = str_field("relativeSubfolderPath");
                let mode = str_field("mode");
                let source_prefix = str_field("sourcePrefix");
                let source_sep = opt_str_field("sourceSeparator");
                let target_prefix = str_field("targetPrefix");

                let rule_opt = {
                    let guard = self.state.lock().map_err(|e| e.to_string())?;
                    guard.rules.iter().find(|r| r.id == rule_id).cloned()
                };
                let Some(rule) = rule_opt else {
                    return if is_exec {
                        serde_json::to_value(self.build_snapshot()).map_err(|e| e.to_string())
                    } else {
                        Ok(json!({ "totalFiles": 0, "samples": [] }))
                    };
                };

                let root = PathBuf::from(&rule.folder_path);
                let target_dir = if rel.is_empty() {
                    root
                } else {
                    root.join(&rel)
                };
                let folder_name = target_dir
                    .file_name()
                    .and_then(|n| n.to_str())
                    .unwrap_or("Folder")
                    .to_string();
                let files = Self::read_dir_filenames(&target_dir);
                let dir_str = target_dir.to_string_lossy().to_string();

                let plans = if mode == "combine" {
                    plan_combine_all_series(
                        &dir_str,
                        &files,
                        &folder_name,
                        rule.media_filter,
                        &target_prefix,
                        &rule.separator,
                        rule.zero_pad_digits,
                        rule.lowercase_extension,
                    )
                } else {
                    plan_rename_series(
                        &dir_str,
                        &files,
                        &source_prefix,
                        source_sep.as_deref().unwrap_or(&rule.separator),
                        &target_prefix,
                        &rule.separator,
                        rule.zero_pad_digits,
                        rule.lowercase_extension,
                    )
                };

                if !is_exec {
                    let samples: Vec<Value> = plans
                        .iter()
                        .take(12)
                        .map(|p| {
                            json!({
                                "originalFilename": p.original_filename,
                                "newFilename": p.new_filename
                            })
                        })
                        .collect();
                    return Ok(json!({
                        "totalFiles": plans.len(),
                        "samples": samples
                    }));
                }

                let batch_id = next_unique_id("batch");
                let mut records = Vec::new();
                for p in plans {
                    let from = target_dir.join(&p.original_filename);
                    let to = target_dir.join(&p.new_filename);
                    if safe_rename_case_aware(&from, &to).is_ok() {
                        records.push(RenameRecordDTO {
                            id: next_unique_id("act"),
                            rule_id: rule.id.clone(),
                            directory_path: p.directory_path,
                            original_filename: p.original_filename,
                            new_filename: p.new_filename,
                            applied_prefix: p.applied_prefix,
                            sequence_number: p.sequence_number,
                            timestamp: now_iso_timestamp(),
                            destination_path: to.to_string_lossy().to_string(),
                            batch_id: Some(batch_id.clone()),
                        });
                    }
                }
                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                self.record_renames(&mut guard, records);
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "previewCapitalizeFolders" | "executeCapitalizeFolders" => {
                let is_exec = command == "executeCapitalizeFolders";
                if is_exec {
                    if let Some(lock_msg) = self.is_master_locked_with_msg() {
                        let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                        guard.last_error = Some(lock_msg);
                        return serde_json::to_value(Self::snapshot_from_locked(&guard))
                            .map_err(|e| e.to_string());
                    }
                }
                let rule_id = str_field("ruleID");
                let sync_files = payload
                    .get("syncFilenames")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true);

                let rule_opt = {
                    let guard = self.state.lock().map_err(|e| e.to_string())?;
                    guard.rules.iter().find(|r| r.id == rule_id).cloned()
                };
                let Some(rule) = rule_opt else {
                    return if is_exec {
                        serde_json::to_value(self.build_snapshot()).map_err(|e| e.to_string())
                    } else {
                        Ok(json!({
                            "totalFolders": 0,
                            "totalFiles": 0,
                            "folderSamples": [],
                            "fileSamples": []
                        }))
                    };
                };

                let root = PathBuf::from(&rule.folder_path);
                let mut rels =
                    Self::discover_relative_subfolders(&root, rule.include_nested_subfolders);
                rels.sort_by(|a, b| {
                    b.split('/')
                        .count()
                        .cmp(&a.split('/').count())
                        .then_with(|| a.cmp(b))
                });

                let mut folder_plans: Vec<(PathBuf, String, String)> = Vec::new();
                let mut file_plans: Vec<(PathBuf, String, String)> = Vec::new();

                for rel in &rels {
                    let sub_dir = root.join(rel);
                    let Some(name) = sub_dir.file_name().and_then(|n| n.to_str()).map(String::from)
                    else {
                        continue;
                    };
                    let cap_name = capitalize_first_letter(&name);
                    if sync_files {
                        let name_char_count = name.chars().count();
                        let name_lower = name.to_lowercase();
                        for file in Self::read_dir_filenames(&sub_dir) {
                            let file_char_count = file.chars().count();
                            if file_char_count >= name_char_count {
                                let file_prefix: String =
                                    file.chars().take(name_char_count).collect();
                                if file_prefix.to_lowercase() == name_lower {
                                    let tail: String =
                                        file.chars().skip(name_char_count).collect();
                                    let boundary_ok = tail.is_empty()
                                        || tail.starts_with('-')
                                        || tail.starts_with('_')
                                        || tail.starts_with('.')
                                        || tail.starts_with(' ');
                                    if boundary_ok {
                                        let updated = format!("{}{}", cap_name, tail);
                                        if updated != file {
                                            file_plans.push((sub_dir.clone(), file, updated));
                                        }
                                    }
                                }
                            }
                        }
                    }
                    if cap_name != name {
                        if let Some(parent) = sub_dir.parent() {
                            folder_plans.push((parent.to_path_buf(), name, cap_name));
                        }
                    }
                }

                if !is_exec {
                    let folder_samples: Vec<Value> = folder_plans
                        .iter()
                        .take(8)
                        .map(|(_, orig, cap)| json!({ "original": orig, "capitalized": cap }))
                        .collect();
                    let file_samples: Vec<Value> = file_plans
                        .iter()
                        .take(8)
                        .map(|(_, orig, cap)| json!({ "original": orig, "capitalized": cap }))
                        .collect();
                    return Ok(json!({
                        "totalFolders": folder_plans.len(),
                        "totalFiles": file_plans.len(),
                        "folderSamples": folder_samples,
                        "fileSamples": file_samples
                    }));
                }

                let batch_id = next_unique_id("batch");
                let mut records = Vec::new();
                for (dir, orig, cap) in file_plans {
                    let from = dir.join(&orig);
                    let to = dir.join(&cap);
                    if safe_rename_case_aware(&from, &to).is_ok() {
                        records.push(RenameRecordDTO {
                            id: next_unique_id("act"),
                            rule_id: rule.id.clone(),
                            directory_path: dir.to_string_lossy().to_string(),
                            original_filename: orig,
                            new_filename: cap,
                            applied_prefix: "capitalize".to_string(),
                            sequence_number: 0,
                            timestamp: now_iso_timestamp(),
                            destination_path: to.to_string_lossy().to_string(),
                            batch_id: Some(batch_id.clone()),
                        });
                    }
                }
                let mut moved_folders = Vec::new();
                for (parent, orig, cap) in folder_plans {
                    let (from, to) = (parent.join(&orig), parent.join(&cap));
                    if safe_rename_case_aware(&from, &to).is_ok() {
                        moved_folders.push((from, to));
                    }
                }

                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                self.record_renames(&mut guard, records);
                self.follow_moved_folders(&mut guard, &moved_folders);
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "previewNumberExisting" | "executeNumberExisting" => {
                let is_exec = command == "executeNumberExisting";
                if is_exec {
                    if let Some(lock_msg) = self.is_master_locked_with_msg() {
                        let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                        guard.last_error = Some(lock_msg);
                        return serde_json::to_value(Self::snapshot_from_locked(&guard))
                            .map_err(|e| e.to_string());
                    }
                }
                let rule_id = str_field("ruleID");
                let rel = opt_str_field("relativeSubfolderPath");

                let rule_opt = {
                    let guard = self.state.lock().map_err(|e| e.to_string())?;
                    guard.rules.iter().find(|r| r.id == rule_id).cloned()
                };
                let Some(rule) = rule_opt else {
                    return if is_exec {
                        serde_json::to_value(self.build_snapshot()).map_err(|e| e.to_string())
                    } else {
                        Ok(json!({ "totalFiles": 0, "affectedDirectories": 0, "samples": [] }))
                    };
                };

                let dto = Self::build_rule_dto(&rule);
                let root = PathBuf::from(&rule.folder_path);
                let empty_baseline = HashSet::new();

                let mut planned: Vec<(PathBuf, String, String, String)> = Vec::new();
                let mut affected_dirs = 0usize;

                if rule.target_mode == RuleTargetMode::DirectFolder {
                    let files = Self::read_dir_filenames(&root);
                    let dir_plans = plan_directory_renames(
                        &files,
                        &dto.effective_direct_prefix,
                        &rule.separator,
                        rule.zero_pad_digits,
                        rule.counter_scope,
                        &rule.known_prefixes,
                        &empty_baseline,
                        rule.lowercase_extension,
                    );
                    if !dir_plans.is_empty() {
                        affected_dirs += 1;
                        for p in dir_plans {
                            planned.push((
                                root.clone(),
                                dto.effective_direct_prefix.clone(),
                                p.original_filename,
                                p.new_filename,
                            ));
                        }
                    }
                } else {
                    for sub in &dto.discovered_subfolders {
                        if let Some(ref only_rel) = rel {
                            if &sub.relative_path != only_rel {
                                continue;
                            }
                        }
                        let sub_dir = root.join(&sub.relative_path);
                        let files = Self::read_dir_filenames(&sub_dir);
                        let scope = sub.counter_scope_override.unwrap_or(rule.counter_scope);
                        let dir_plans = plan_directory_renames(
                            &files,
                            &sub.effective_prefix,
                            &rule.separator,
                            rule.zero_pad_digits,
                            scope,
                            &sub.known_prefixes,
                            &empty_baseline,
                            rule.lowercase_extension,
                        );
                        if !dir_plans.is_empty() {
                            affected_dirs += 1;
                            for p in dir_plans {
                                planned.push((
                                    sub_dir.clone(),
                                    sub.effective_prefix.clone(),
                                    p.original_filename,
                                    p.new_filename,
                                ));
                            }
                        }
                    }
                }

                if !is_exec {
                    let samples: Vec<Value> = planned
                        .iter()
                        .take(12)
                        .map(|(_, _, orig, new_f)| {
                            json!({ "originalFilename": orig, "newFilename": new_f })
                        })
                        .collect();
                    return Ok(json!({
                        "totalFiles": planned.len(),
                        "affectedDirectories": affected_dirs,
                        "samples": samples
                    }));
                }

                let batch_id = next_unique_id("batch");
                let mut records = Vec::new();
                for (dir, prefix, orig, new_f) in planned {
                    let from = dir.join(&orig);
                    let to = dir.join(&new_f);
                    if safe_rename_case_aware(&from, &to).is_ok() {
                        let seq =
                            parse_sequence_number(&new_f, &prefix, &rule.separator).unwrap_or(1);
                        records.push(RenameRecordDTO {
                            id: next_unique_id("act"),
                            rule_id: rule.id.clone(),
                            directory_path: dir.to_string_lossy().to_string(),
                            original_filename: orig,
                            new_filename: new_f,
                            applied_prefix: prefix,
                            sequence_number: seq,
                            timestamp: now_iso_timestamp(),
                            destination_path: to.to_string_lossy().to_string(),
                            batch_id: Some(batch_id.clone()),
                        });
                    }
                }

                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                self.record_renames(&mut guard, records);
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "previewRootInbox" | "addIgnoredRootPrefix" | "removeIgnoredRootPrefix" => {
                let rule_id = str_field("ruleID");
                if command == "addIgnoredRootPrefix" {
                    let p = str_field("prefix");
                    if !p.trim().is_empty() {
                        let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                        if let Some(r) = guard.rules.iter_mut().find(|r| r.id == rule_id) {
                            if !r
                                .ignored_root_prefixes
                                .iter()
                                .any(|x| x.eq_ignore_ascii_case(p.trim()))
                            {
                                r.ignored_root_prefixes.push(p.trim().to_string());
                                self.persist_locked(&guard);
                            }
                        }
                    }
                } else if command == "removeIgnoredRootPrefix" {
                    let p = str_field("prefix");
                    let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                    if let Some(r) = guard.rules.iter_mut().find(|r| r.id == rule_id) {
                        r.ignored_root_prefixes
                            .retain(|x| !x.eq_ignore_ascii_case(p.trim()));
                        self.persist_locked(&guard);
                    }
                }

                let rule_opt = {
                    let guard = self.state.lock().map_err(|e| e.to_string())?;
                    guard.rules.iter().find(|r| r.id == rule_id).cloned()
                };
                let Some(rule) = rule_opt else {
                    return Ok(json!({
                        "totalFiles": 0,
                        "groups": [],
                        "availableSubfolders": [],
                        "suggestedNoisePrefix": null,
                        "ignoredRootPrefixes": []
                    }));
                };

                let root = PathBuf::from(&rule.folder_path);
                let root_files: Vec<String> = Self::read_dir_filenames(&root)
                    .into_iter()
                    .filter(|f| rule.media_filter.matches(classify_media(f)))
                    .collect();
                let subfolders =
                    Self::discover_relative_subfolders(&root, rule.include_nested_subfolders);
                let suggested_noise = detect_suggested_noise_prefix(
                    &root_files,
                    &rule.ignored_root_prefixes,
                    rule.media_filter,
                );

                let mut grouped: Vec<(String, String, Vec<String>)> = Vec::new();
                for file in &root_files {
                    let display = extract_display_keyword(file, &rule.ignored_root_prefixes);
                    let norm = normalize_for_matching(&display);
                    if norm.is_empty() {
                        continue;
                    }
                    if let Some(entry) = grouped.iter_mut().find(|g| g.0 == norm) {
                        entry.2.push(file.clone());
                    } else {
                        grouped.push((norm, display, vec![file.clone()]));
                    }
                }

                let groups: Vec<Value> = grouped
                    .into_iter()
                    .map(|(norm, display, filenames)| {
                        let first_raw = filenames.first().cloned().unwrap_or_default();
                        let matched = rule
                            .saved_inbox_routes
                            .get(&norm)
                            .cloned()
                            .filter(|t| subfolders.iter().any(|s| s.eq_ignore_ascii_case(t)))
                            .or_else(|| match_existing_subfolder(&norm, &first_raw, &subfolders));
                        json!({
                            "normalizedKeyword": norm,
                            "displayKeyword": display,
                            "filenames": filenames,
                            "suggestedExistingSubfolder": matched,
                            "suggestedNewFolderName": normalize_folder_name(&display)
                        })
                    })
                    .collect();

                Ok(json!({
                    "totalFiles": root_files.len(),
                    "groups": groups,
                    "availableSubfolders": subfolders,
                    "suggestedNoisePrefix": suggested_noise,
                    "ignoredRootPrefixes": rule.ignored_root_prefixes
                }))
            }

            "createSubfolder" => {
                let rule_id = str_field("ruleID");
                let raw_name = str_field("folderName");
                let rule_opt = {
                    let guard = self.state.lock().map_err(|e| e.to_string())?;
                    guard.rules.iter().find(|r| r.id == rule_id).cloned()
                };
                if let Some(rule) = rule_opt {
                    let clean_name = if rule.auto_normalize_subfolders {
                        normalize_folder_name(&raw_name)
                    } else {
                        raw_name.trim().to_string()
                    };
                    let created = if safe_file::stays_inside(&clean_name) {
                        let target = Path::new(&rule.folder_path).join(&clean_name);
                        fs::create_dir_all(target).map_err(|e| e.to_string())
                    } else {
                        Err(format!("Invalid folder name: {clean_name}"))
                    };
                    if let (Err(error), Ok(mut state)) = (created, self.state.lock()) {
                        state.last_error = Some(error);
                    }
                }
                serde_json::to_value(self.build_snapshot()).map_err(|e| e.to_string())
            }

            "applyRootInboxRouting" => {
                if let Some(lock_msg) = self.is_master_locked_with_msg() {
                    let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                    guard.last_error = Some(lock_msg);
                    return serde_json::to_value(Self::snapshot_from_locked(&guard))
                        .map_err(|e| e.to_string());
                }
                let rule_id = str_field("ruleID");
                let decisions = payload
                    .get("decisions")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();

                let rule_opt = {
                    let guard = self.state.lock().map_err(|e| e.to_string())?;
                    guard.rules.iter().find(|r| r.id == rule_id).cloned()
                };
                if let Some(rule) = rule_opt {
                    let root = PathBuf::from(&rule.folder_path);
                    let mut remembered: Vec<(String, String)> = Vec::new();
                    for d in decisions {
                        let mode = d.get("mode").and_then(|v| v.as_str()).unwrap_or("skip");
                        if mode == "skip" {
                            continue;
                        }
                        let raw_target = d
                            .get("targetSubfolder")
                            .and_then(|v| v.as_str())
                            .unwrap_or("")
                            .trim();
                        if raw_target.is_empty() {
                            continue;
                        }
                        let target_rel =
                            if mode == "createAndMove" && rule.auto_normalize_subfolders {
                                normalize_folder_name(raw_target)
                            } else {
                                raw_target.to_string()
                            };
                        if !safe_file::stays_inside(&target_rel) {
                            continue;
                        }
                        let dest_dir = root.join(&target_rel);
                        let _ = fs::create_dir_all(&dest_dir);

                        if let Some(files) = d.get("filenames").and_then(|v| v.as_array()) {
                            for f in files.iter().filter_map(|x| x.as_str()) {
                                let from = root.join(f);
                                let to = dest_dir.join(f);
                                if safe_file::stays_inside(f)
                                    && from.is_file()
                                    && !to.exists()
                                    && fs::rename(&from, &to).is_ok()
                                {
                                    self.metadata_engine.follow_renames(&[(from, to)]);
                                }
                            }
                        }

                        if d.get("rememberRoute")
                            .and_then(|v| v.as_bool())
                            .unwrap_or(false)
                        {
                            if let Some(norm) = d.get("normalizedKeyword").and_then(|v| v.as_str())
                            {
                                if !norm.is_empty() {
                                    remembered.push((norm.to_string(), target_rel));
                                }
                            }
                        }
                    }

                    if !remembered.is_empty() {
                        let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                        if let Some(r) = guard.rules.iter_mut().find(|r| r.id == rule_id) {
                            for (k, v) in remembered {
                                r.saved_inbox_routes.insert(k, v);
                            }
                            self.persist_locked(&guard);
                        }
                    }
                    return serde_json::to_value(self.scan_rule_now(&rule_id))
                        .map_err(|e| e.to_string());
                }
                serde_json::to_value(self.build_snapshot()).map_err(|e| e.to_string())
            }

            "undoRename" => {
                let target_id = opt_str_field("recordID");
                let locked = self.refuse_when_locked().is_some();
                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                let pos = match target_id {
                    Some(ref id) => guard.recent_activity.iter().position(|r| &r.id == id),
                    None => (!guard.recent_activity.is_empty()).then_some(0),
                };
                let record = pos.map(|index| guard.recent_activity[index].clone());
                if let Some(record) = record.filter(|_| !locked) {
                    let reverted = self.revert_renames(&[record]);
                    guard.recent_activity.retain(|r| !reverted.contains(&r.id));
                    self.persist_locked(&guard);
                }
                serde_json::to_value(Self::snapshot_from_locked(&guard)).map_err(|e| e.to_string())
            }

            "undoLatestBatch" => {
                serde_json::to_value(self.undo_latest_rename()?).map_err(|e| e.to_string())
            }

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

            "suggestFaces" => {
                let file_path = str_field("filePath");
                let rule_id = str_field("ruleID");
                let folder_path = {
                    let guard = self.state.lock().map_err(|e| e.to_string())?;
                    guard
                        .rules
                        .iter()
                        .find(|r| r.id == rule_id)
                        .map(|r| PathBuf::from(&r.folder_path))
                };
                let Some(rule_root) = folder_path else {
                    return Ok(json!([]));
                };
                let gallery_items = self.inspect_folder(&rule_root, &rule_root);
                let target_items: Vec<MediaMetadataDTO> = gallery_items
                    .iter()
                    .filter(|i| i.file_path == file_path)
                    .cloned()
                    .collect();
                if target_items.is_empty() {
                    return Ok(json!([]));
                }
                let all_paths: Vec<String> =
                    gallery_items.iter().map(|i| i.file_path.clone()).collect();
                let faces_map = self.index_db.lookup_faces(&all_paths);
                let media_map = self.index_db.lookup_media(&all_paths);
                let media_dhashes: HashMap<String, u64> = media_map
                    .into_iter()
                    .filter_map(|(path, row)| row.dhash.map(|h| (path, h)))
                    .collect();
                let dismissed = self.index_db.load_dismissed_keys();
                let analysis = cluster_indexed_faces_with_gallery_and_dhashes(
                    &target_items,
                    &gallery_items,
                    &faces_map,
                    &media_dhashes,
                    &dismissed,
                    LOCAL_AI_MODEL_ID,
                    true,
                );
                serde_json::to_value(analysis.known_suggestions).map_err(|e| e.to_string())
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
                let rel = opt_str_field("relativeSubfolderPath");
                let folder_path = {
                    let guard = self.state.lock().map_err(|e| e.to_string())?;
                    guard
                        .rules
                        .iter()
                        .find(|r| r.id == rule_id)
                        .map(|r| PathBuf::from(&r.folder_path))
                };
                let Some(rule_root) = folder_path else {
                    return serde_json::to_value(cluster_indexed_faces_with_gallery(
                        &[],
                        &[],
                        &HashMap::new(),
                        &HashSet::new(),
                        LOCAL_AI_MODEL_ID,
                        true,
                    ))
                    .map_err(|e| e.to_string());
                };
                let gallery_items = self.inspect_folder(&rule_root, &rule_root);
                let target_items: Vec<MediaMetadataDTO> = match rel.as_deref() {
                    Some(r) if !r.is_empty() => {
                        let norm_prefix = r.replace('\\', "/").trim_matches('/').to_string();
                        gallery_items
                            .iter()
                            .filter(|i| {
                                let rf = i.relative_folder.replace('\\', "/");
                                rf == norm_prefix
                                    || rf.starts_with(&format!("{}/", norm_prefix))
                            })
                            .cloned()
                            .collect()
                    }
                    _ => gallery_items.clone(),
                };
                let all_paths: Vec<String> =
                    gallery_items.iter().map(|i| i.file_path.clone()).collect();
                let faces_map = self.index_db.lookup_faces(&all_paths);
                let media_map = self.index_db.lookup_media(&all_paths);
                let media_dhashes: HashMap<String, u64> = media_map
                    .into_iter()
                    .filter_map(|(path, row)| row.dhash.map(|h| (path, h)))
                    .collect();
                let dismissed = self.index_db.load_dismissed_keys();
                let analysis = cluster_indexed_faces_with_gallery_and_dhashes(
                    &target_items,
                    &gallery_items,
                    &faces_map,
                    &media_dhashes,
                    &dismissed,
                    LOCAL_AI_MODEL_ID,
                    true,
                );
                serde_json::to_value(analysis).map_err(|e| e.to_string())
            }

            "dismissAISuggestions" => {
                let keys: Vec<String> = payload
                    .get("keys")
                    .and_then(|v| serde_json::from_value(v.clone()).ok())
                    .unwrap_or_default();
                let kind = opt_str_field("kind").unwrap_or_else(|| "face".to_string());
                let count = self.index_db.add_dismissed_keys(&keys, &kind);
                Ok(json!({ "dismissedCount": count }))
            }

            "getAIIndexStats" => {
                let stats = self.index_db.stats(LOCAL_AI_MODEL_ID);
                serde_json::to_value(stats).map_err(|e| e.to_string())
            }

            "clearAIIndex" => {
                self.index_db.clear_all();
                let stats = self.index_db.stats(LOCAL_AI_MODEL_ID);
                self.schedule_startup_ai_indexing_if_attached();
                serde_json::to_value(stats).map_err(|e| e.to_string())
            }

            "getAIIndexProgress" => {
                let guard = self.ai_progress.lock().map_err(|e| e.to_string())?;
                serde_json::to_value(&*guard).map_err(|e| e.to_string())
            }

            "setAIIndexPaused" => {
                let paused = payload
                    .get("paused")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let snapshot = {
                    let mut guard = self.ai_progress.lock().map_err(|e| e.to_string())?;
                    guard.is_paused = paused;
                    if paused {
                        guard.is_indexing = false;
                        guard.current_filename = None;
                    }
                    Self::emit_ai_progress_to(&self.ai_progress_callback, &guard);
                    guard.clone()
                };
                if !paused {
                    self.schedule_startup_ai_indexing_if_attached();
                }
                serde_json::to_value(snapshot).map_err(|e| e.to_string())
            }

            "splitFlatbedScan" => {
                let file_path = str_field("filePath");
                let res = split_flatbed_scan_rust(&file_path)?;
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
                    save_restored_photo_copy_rust(&file_path, strength, Some(&self.metadata_cache))?;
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
                let res =
                    export_souvenir_book_pdf_rust(&dto, &dest, Some(&self.metadata_cache))?;
                serde_json::to_value(res).map_err(|e| e.to_string())
            }

            "getMasterFilesLocked" => {
                let guard = self.state.lock().map_err(|e| e.to_string())?;
                Ok(json!({ "masterFilesLocked": guard.master_files_locked }))
            }

            "setMasterFilesLocked" => {
                let locked = payload
                    .get("locked")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let mut guard = self.state.lock().map_err(|e| e.to_string())?;
                guard.master_files_locked = locked;
                self.persist_locked(&guard);
                Ok(json!({ "masterFilesLocked": guard.master_files_locked }))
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

                let rule_roots: Vec<PathBuf> = {
                    let guard = self.state.lock().map_err(|e| e.to_string())?;
                    if let Some(ref rid) = rule_id {
                        guard
                            .rules
                            .iter()
                            .filter(|r| &r.id == rid)
                            .map(|r| PathBuf::from(&r.folder_path))
                            .collect()
                    } else {
                        guard
                            .rules
                            .iter()
                            .map(|r| PathBuf::from(&r.folder_path))
                            .collect()
                    }
                };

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
                let rule_id = str_field("ruleID");
                let rel = opt_str_field("relativeSubfolderPath");
                let force_index = payload
                    .get("forceIndex")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let folder_path = {
                    let guard = self.state.lock().map_err(|e| e.to_string())?;
                    guard
                        .rules
                        .iter()
                        .find(|r| r.id == rule_id)
                        .map(|r| PathBuf::from(&r.folder_path))
                };
                let Some(rule_root) = folder_path else {
                    return serde_json::to_value(analyze_folder_scans_rust(
                        &[],
                        &self.index_db,
                        false,
                    ))
                    .map_err(|e| e.to_string());
                };
                let target_dir = match rel.as_deref() {
                    Some(r) if !r.is_empty() => rule_root.join(r),
                    _ => rule_root.clone(),
                };
                let items = self.inspect_folder(&rule_root, &target_dir);
                let result = analyze_folder_scans_rust(&items, &self.index_db, force_index);
                serde_json::to_value(result).map_err(|e| e.to_string())
            }

            "findVisuallySimilarPhotos" => {
                let rule_id = str_field("ruleID");
                let anchor_file_path = str_field("anchorFilePath");
                let rel = opt_str_field("relativeSubfolderPath");
                let max_results = payload
                    .get("maxResults")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(24) as usize;
                let min_similarity_pct = payload
                    .get("minSimilarityPct")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(74) as i32;

                let folder_path = {
                    let guard = self.state.lock().map_err(|e| e.to_string())?;
                    guard
                        .rules
                        .iter()
                        .find(|r| r.id == rule_id)
                        .map(|r| PathBuf::from(&r.folder_path))
                };
                let Some(rule_root) = folder_path else {
                    return serde_json::to_value(find_visually_similar_photos_rust(
                        &anchor_file_path,
                        &[],
                        &self.index_db,
                        max_results,
                        min_similarity_pct,
                    ))
                    .map_err(|e| e.to_string());
                };
                let target_dir = match rel.as_deref() {
                    Some(r) if !r.is_empty() => rule_root.join(r),
                    _ => rule_root.clone(),
                };
                let items = self.inspect_folder(&rule_root, &target_dir);
                let result = find_visually_similar_photos_rust(
                    &anchor_file_path,
                    &items,
                    &self.index_db,
                    max_results,
                    min_similarity_pct,
                );
                serde_json::to_value(result).map_err(|e| e.to_string())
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
                let result = match self.refuse_when_locked() {
                    Some(message) => ApplyMetadataBatchResultDTO::refused(
                        file_paths.len(),
                        message,
                        self.metadata_engine.can_undo(),
                    ),
                    None => {
                        let group =
                            opt_str_field("undoGroupID").unwrap_or_else(|| next_unique_id("rotate"));
                        let outcomes = self.metadata_engine.rotate(&file_paths, degrees, &group);
                        let rotated: Vec<String> = outcomes
                            .iter()
                            .filter(|outcome| outcome.error.is_none())
                            .map(|outcome| outcome.path.to_string_lossy().to_string())
                            .collect();
                        self.index_db.clear_suggested_rotation(&rotated);
                        self.metadata_result(&outcomes)
                    }
                };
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

                    let result = if format == "original" {
                        let out_path = free_export_path(&dest_dir, stem, src_ext);
                        fs::copy(src, &out_path)
                            .map(|_| ())
                            .map_err(|e| e.to_string())
                    } else {
                        let out_path = free_export_path(&dest_dir, stem, "jpg");
                        self.export_jpeg(src, &out_path, max_dim)
                    };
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
            Some(tmp.join("metacache.json")),
        ));

        let snap = daemon.add_folder_path(root.clone(), RuleTargetMode::Subfolders);
        assert_eq!(snap.rules.len(), 1);
        let rule_id = snap.rules[0].id.clone();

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
            Some(tmp.join("meta.json")),
        ));
        let snap = daemon.add_folder_path(root, RuleTargetMode::Subfolders);
        let rule_id = snap.rules[0].id.clone();

        let progress_events = Arc::new(Mutex::new(Vec::new()));
        let pe_clone = Arc::clone(&progress_events);
        daemon.set_ai_progress_callback(Arc::new(move |evt| {
            pe_clone.lock().unwrap().push(evt);
        }));

        daemon.run_ai_indexing_pass_sync();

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
        let p1_key = crate::safe_file::canonical(&p1)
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
            let temporary = safe_file::canonical(&std::env::temp_dir()).unwrap();
            let base = temporary.join(format!("verso-{label}-{}", std::process::id()));
            let _ = fs::remove_dir_all(&base);
            let root = base.join("Photos");
            fs::create_dir_all(&root).unwrap();
            let daemon = Self::start(&base);
            let snapshot = daemon.add_folder_path(root.clone(), RuleTargetMode::Subfolders);
            Self {
                rule_id: snapshot.rules[0].id.clone(),
                base,
                root,
                daemon,
            }
        }

        fn start(base: &Path) -> Arc<VersoDaemon> {
            Arc::new(VersoDaemon::new(
                Some(base.join("config/state.json")),
                Some(base.join("cache/metadata.json")),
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
            json!({ "filePaths": [photo], "patch": { "city": "Québec" } }),
        );
        archive.call("rotateMediaLossless", json!({ "filePaths": [photo], "degreesClockwise": 90 }));
        let original = fs::read(&photo).unwrap();
        for format in ["original", "jpeg"] {
            let result = archive.call(
                "exportPhotosNormalized",
                json!({ "filePaths": [photo], "format": format,
                        "destinationDirectory": archive.root.to_string_lossy() }),
            );
            assert_eq!(result["exportedCount"], 1, "{result}");
        }
        assert_eq!(fs::read(&photo).unwrap(), original);
        assert_eq!(fs::read(archive.root.join("a (2).jpg")).unwrap(), original);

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
        let baseline_before: usize = {
            let state = archive.daemon.state.lock().unwrap();
            state.rules[0].baseline_by_dir.values().map(HashSet::len).sum()
        };
        archive.call("executeCapitalizeFolders", json!({ "ruleID": archive.rule_id }));

        let state = archive.daemon.state.lock().unwrap();
        let rule = &state.rules[0];
        assert_eq!(rule.subfolder_overrides["Noël"].custom_prefix, "Fête");
        assert_eq!(
            rule.baseline_by_dir.values().map(HashSet::len).sum::<usize>(),
            baseline_before
        );
        assert!(rule.baseline_by_dir.keys().all(|dir| !dir.contains("noël")));
        drop(state);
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
        archive.call("updateRule", json!({ "id": archive.rule_id, "autoNormalizeSubfolders": false }));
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

    #[test]
    fn timestamps_are_iso_8601() {
        assert_eq!(iso_timestamp(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(iso_timestamp(951_827_696_007), "2000-02-29T12:34:56.007Z");
        assert_eq!(iso_timestamp(-1), "1969-12-31T23:59:59.999Z");
    }
}
