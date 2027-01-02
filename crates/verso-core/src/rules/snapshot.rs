//! Everything the interface shows about the watched folders.

use super::albums::AlbumSnapshot;
use super::files::read_folder;
use super::folder_tree::{folder_tree, FolderNode};
use super::history::Steps;
use super::model::{FolderRule, Preferences, RenameRecord, SubfolderOverride};
use super::{lock, RuleBook};
use crate::naming::{
    InboxGroup,
    natural_key, CounterScope, DetectedSeries, MediaFilterMode, RuleTargetMode,
};
use crate::photo_index::LifeYears;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::path::Path;
use std::sync::atomic::Ordering;
use std::thread;

/// Latest renames sent to the interface. The complete history stays in the state file.
const VISIBLE_ACTIVITY: usize = 250;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredSubfolder {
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
    /// See `files_key`.
    pub files_key: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderRuleSnapshot {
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
    pub known_prefixes: BTreeSet<String>,
    pub direct_next_sequence_preview: String,
    /// The files directly inside.
    pub direct_file_count: usize,
    /// With the ones of the subfolders below.
    pub photo_count: usize,
    pub direct_unnumbered_count: usize,
    pub root_inbox_count: usize,
    /// Photos that the person leaves at the top of the folder.
    pub root_staying_count: usize,
    /// Where the new photos go by themselves, by the word of their names. Empty for the ones that stay.
    pub remembered_folders: BTreeMap<String, String>,
    /// See `files_key`, for the files directly inside and in the folders that are not listed below.
    pub files_key: String,
    pub discovered_subfolders: Vec<DiscoveredSubfolder>,
    /// The same subfolders, each one inside its own folder.
    pub folder_tree: Vec<FolderNode>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    #[serde(flatten)]
    record: RenameRecord,
    destination_path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub version: &'static str,
    pub is_globally_paused: bool,
    pub launch_at_login_enabled: bool,
    pub show_menu_bar_extra: bool,
    pub ui_language: String,
    pub preferences: Preferences,
    pub last_error: Option<String>,
    pub rules: Vec<FolderRuleSnapshot>,
    pub albums: Vec<AlbumSnapshot>,
    pub birth_years: LifeYears,
    pub death_years: LifeYears,
    /// What Undo and Redo would do now.
    pub steps: Steps,
    /// The files that the next undo gives back, even when the list was cleared.
    pub undoable_count: usize,
    pub recent_activity: Vec<Activity>,
}

/// The settings a subfolder depends on, so changing another subfolder keeps what is known of it.
#[derive(PartialEq)]
pub struct SubfolderContext {
    is_numbered: bool,
    separator: String,
    zero_pad_digits: usize,
    counter_scope: CounterScope,
    media_filter: MediaFilterMode,
    settings: SubfolderOverride,
}

impl SubfolderContext {
    fn new(rule: &FolderRule, relative: &str) -> Self {
        let settings = rule.override_for(relative);
        Self {
            is_numbered: rule.numbers(relative),
            separator: rule.separator.clone(),
            zero_pad_digits: rule.zero_pad_digits,
            counter_scope: rule.counter_scope,
            media_filter: rule.media_filter,
            settings: settings.map(SubfolderOverride::without_protected_files).unwrap_or_default(),
        }
    }
}

/// Changes when a photo comes, leaves or gets another name, so the interface lists the folder again.
/// The one of a rule also changes when another program edits photos. It only has a meaning until the app closes.
fn files_key(media_filter: MediaFilterMode, names: &[String]) -> u64 {
    let mut hasher = DefaultHasher::new();
    for name in names.iter().filter(|name| media_filter.accepts(name)) {
        name.hash(&mut hasher);
    }
    hasher.finish()
}

fn describe_subfolder(rule: &FolderRule, relative: &str, folder: &Path) -> DiscoveredSubfolder {
    let names = read_folder(folder).unwrap_or_default();
    let settings = rule.override_for(relative);
    let found = rule.numbering(relative, &names);
    let numbering = &found.numbering;
    let is_media = |name: &&String| rule.media_filter.accepts(name);
    DiscoveredSubfolder {
        folder_name: folder.file_name().unwrap_or_default().to_string_lossy().to_string(),
        effective_prefix: numbering.prefix.clone(),
        custom_prefix: settings.map_or_else(String::new, |o| o.custom_prefix.clone()),
        detected_prefix: found.series.first().map(|series| series.prefix.clone()),
        is_pattern_auto_detected: found.is_detected,
        is_paused: settings.is_some_and(|o| o.is_paused),
        counter_scope_override: settings.and_then(|o| o.counter_scope_override),
        known_prefixes: numbering.known_prefixes.clone(),
        media_file_count: names.iter().filter(is_media).count(),
        unnumbered_file_count: if rule.numbers(relative) {
            numbering.unnumbered(&names, []).len()
        } else {
            0
        },
        next_sequence_preview: numbering.next_name(&names),
        files_key: format!("{:x}", files_key(rule.media_filter, &names)),
        relative_path: relative.to_string(),
        detected_series: found.series,
    }
}

impl RuleBook {
    pub fn snapshot(&self) -> AppSnapshot {
        // Found first: it reads the state too.
        let steps = self.steps();
        let (mut snapshot, rules, albums) = {
            let shared = lock(&self.shared);
            let state = &shared.state;
            let activity = state.recent_activity.iter().filter(|record| !record.is_hidden);
            let snapshot = AppSnapshot {
                version: env!("CARGO_PKG_VERSION"),
                is_globally_paused: state.is_globally_paused,
                launch_at_login_enabled: state.launch_at_login_enabled,
                show_menu_bar_extra: state.show_menu_bar_extra,
                ui_language: state.ui_language.clone(),
                preferences: state.preferences.clone(),
                last_error: shared.problem.as_ref().map(|p| p.message(&state.ui_language)),
                rules: Vec::new(),
                albums: Vec::new(),
                birth_years: state.birth_years.clone(),
                death_years: state.death_years.clone(),
                steps,
                undoable_count: state.latest_action().len(),
                recent_activity: activity
                    .take(VISIBLE_ACTIVITY)
                    .map(|record| Activity {
                        destination_path: record.current_path().to_string_lossy().to_string(),
                        record: record.clone(),
                    })
                    .collect(),
            };
            (snapshot, state.rules.clone(), state.albums.clone())
        };
        snapshot.albums = albums.iter().map(|album| album.describe(&rules)).collect();
        // Watched folders are often on different disks.
        snapshot.rules = thread::scope(|scope| {
            let folders: Vec<_> = rules
                .into_iter()
                .map(|rule| scope.spawn(move || self.describe_rule(rule)))
                .collect();
            folders.into_iter().filter_map(|folder| folder.join().ok()).collect()
        });
        snapshot
    }

    fn describe_rule(&self, rule: FolderRule) -> FolderRuleSnapshot {
        let names = read_folder(rule.root());
        let needs_permission = names.is_err();
        let names = names.unwrap_or_default();
        let sorts_subfolders = rule.target_mode == RuleTargetMode::Subfolders && !needs_permission;
        let root = rule.numbering("", &names);
        let subfolders = if sorts_subfolders { self.describe_subfolders(&rule) } else { Vec::new() };
        // Without a subfolder, no photo is out of place.
        let waiting = if subfolders.is_empty() { Vec::new() } else { self.plan_inbox(&rule, &names).groups };
        let (staying, waiting): (Vec<_>, Vec<_>) = waiting.iter().partition(|group| group.stays_here);
        let count = |groups: &[&InboxGroup]| groups.iter().map(|group| group.filenames.len()).sum();
        let direct_file_count = names.iter().filter(|name| rule.media_filter.accepts(name)).count();
        FolderRuleSnapshot {
            photo_count: direct_file_count + subfolders.iter().map(|folder| folder.media_file_count).sum::<usize>(),
            folder_tree: folder_tree(&subfolders),
            discovered_subfolders: subfolders,
            folder_name: rule.folder_name(),
            needs_permission,
            files_key: self.folder_key(&rule, &names, sorts_subfolders),
            effective_direct_prefix: root.numbering.prefix.clone(),
            direct_detected_prefix: root.series.first().map(|series| series.prefix.clone()),
            is_direct_pattern_auto_detected: root.is_detected,
            direct_next_sequence_preview: root.numbering.next_name(&names),
            direct_file_count,
            direct_unnumbered_count: if rule.numbers("") { root.numbering.unnumbered(&names, []).len() } else { 0 },
            root_inbox_count: count(&waiting),
            root_staying_count: count(&staying),
            id: rule.id,
            folder_path: rule.folder_path,
            is_enabled: rule.is_enabled,
            target_mode: rule.target_mode,
            custom_prefix: rule.custom_prefix,
            separator: rule.separator,
            zero_pad_digits: rule.zero_pad_digits,
            counter_scope: rule.counter_scope,
            media_filter: rule.media_filter,
            lowercase_extension: rule.lowercase_extension,
            include_nested_subfolders: rule.include_nested_subfolders,
            auto_normalize_subfolders: rule.auto_normalize_subfolders,
            known_prefixes: rule.known_prefixes,
            remembered_folders: rule.saved_inbox_routes,
        }
    }

    fn folder_key(&self, rule: &FolderRule, names: &[String], lists_subfolders: bool) -> String {
        let mut hasher = DefaultHasher::new();
        files_key(rule.media_filter, names).hash(&mut hasher);
        self.edits_elsewhere.load(Ordering::Relaxed).hash(&mut hasher);
        if !(lists_subfolders && rule.include_nested_subfolders) {
            for relative in self.subfolders_of(rule.root(), true) {
                let folder = rule.folder(&relative);
                let read = || {
                    files_key(rule.media_filter, &read_folder(&folder).unwrap_or_default())
                };
                self.contents.get(&folder, rule.media_filter, read).hash(&mut hasher);
                relative.hash(&mut hasher);
            }
        }
        format!("{:x}", hasher.finish())
    }

    fn describe_subfolders(&self, rule: &FolderRule) -> Vec<DiscoveredSubfolder> {
        let mut paths = self.subfolders_of(rule.root(), rule.include_nested_subfolders);
        // Folders with their own settings are shown even past the limit.
        let found: BTreeSet<&String> = paths.iter().collect();
        let others = rule.subfolder_overrides.keys().filter(|path| {
            !found.contains(path) && rule.folder(path).is_dir()
        });
        let others: Vec<String> = others.cloned().collect();
        if !others.is_empty() {
            paths.extend(others);
            paths.sort_by_cached_key(|path| natural_key(path));
            paths.dedup_by(|a, b| crate::naming::same_text(a, b));
        }
        let describe = |relative: &String| {
            let folder = rule.folder(relative);
            let context = SubfolderContext::new(rule, relative);
            self.previews.get(&folder, context, || describe_subfolder(rule, relative, &folder))
        };
        paths.iter().map(describe).collect()
    }
}
