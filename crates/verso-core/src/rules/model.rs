//! What is kept in the state file.

use super::timestamp::{now, unique_id};
use crate::naming::{
    detect_series, name_key, same_name, same_text, sanitize_prefix, CounterScope, DetectedSeries,
    MediaFilterMode, Numbering, RuleTargetMode,
};
use super::albums::Album;
use super::contacts::ContactYear;
use super::history::ListChange;
use super::photo_apps::PhotoAppChoices;
use crate::photo_index::{LifeYears, Lives, PrintedDatesChoice, PrintedDatesChoices};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use unicode_normalization::UnicodeNormalization;

const MAX_RECORDS: usize = 10_000;

/// Names written by Verso or read from the disk. The same accent can be stored in two ways.
type Names = BTreeSet<String>;

/// Settings and history of one subfolder.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct SubfolderOverride {
    pub relative_path: String,
    /// Empty when the subfolder uses its own name.
    pub custom_prefix: String,
    pub is_paused: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub counter_scope_override: Option<CounterScope>,
    /// Prefixes used before, so their files are not numbered again.
    pub known_prefixes: Names,
    /// Files that were there before, protected from automatic numbering.
    pub baseline_filenames: Names,
}

impl SubfolderOverride {
    pub fn without_protected_files(&self) -> Self {
        Self {
            relative_path: self.relative_path.clone(),
            custom_prefix: self.custom_prefix.clone(),
            is_paused: self.is_paused,
            counter_scope_override: self.counter_scope_override,
            known_prefixes: self.known_prefixes.clone(),
            baseline_filenames: Names::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FolderRule {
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
    /// Permission to open the folder again, given by macOS.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bookmark_data: Option<String>,
    pub known_prefixes: Names,
    pub baseline_filenames: Names,
    pub subfolder_overrides: BTreeMap<String, SubfolderOverride>,
    pub saved_inbox_routes: BTreeMap<String, String>,
    pub ignored_root_prefixes: Vec<String>,
    /// What the person said about the printed dates, by folder inside this one. Empty text for the
    /// watched folder itself.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub printed_dates: BTreeMap<String, PrintedDatesChoice>,
    pub created_at: String,
    /// Protected files by folder, as the Windows app kept them until version 1.11.5.
    #[serde(skip_serializing)]
    baseline_by_dir: BTreeMap<String, Names>,
}

impl Default for FolderRule {
    fn default() -> Self {
        Self {
            id: String::new(),
            folder_path: String::new(),
            is_enabled: true,
            target_mode: RuleTargetMode::Subfolders,
            custom_prefix: String::new(),
            separator: "-".to_string(),
            zero_pad_digits: 1,
            counter_scope: CounterScope::PerPrefix,
            media_filter: MediaFilterMode::PhotosAndVideos,
            lowercase_extension: false,
            include_nested_subfolders: true,
            auto_normalize_subfolders: true,
            bookmark_data: None,
            known_prefixes: Names::new(),
            baseline_filenames: Names::new(),
            subfolder_overrides: BTreeMap::new(),
            saved_inbox_routes: BTreeMap::new(),
            ignored_root_prefixes: Vec::new(),
            printed_dates: BTreeMap::new(),
            created_at: String::new(),
            baseline_by_dir: BTreeMap::new(),
        }
    }
}

/// How one folder is numbered, and what was found in it.
pub struct FolderNumbering {
    pub numbering: Numbering,
    pub series: Vec<DetectedSeries>,
    /// The prefix was read from the files, because the person did not choose one.
    pub is_detected: bool,
}

fn folder_name(path: &Path) -> String {
    let name = path.file_name().map(|name| name.to_string_lossy().to_string());
    name.unwrap_or_default()
}

/// Replaces a name, or removes it with `None`, whichever way its accents are stored.
/// Answers whether it was there.
fn rename_in(names: &mut Names, old: &str, new: Option<&str>) -> bool {
    let found = names.remove(old)
        || !old.is_ascii()
            && (names.remove(&old.nfc().collect::<String>())
                || names.remove(&old.nfd().collect::<String>()));
    if found {
        names.extend(new.map(str::to_string));
    }
    found
}

impl FolderRule {
    pub fn new(folder_path: String, target_mode: RuleTargetMode) -> Self {
        let mut rule = Self {
            id: unique_id("rule"),
            target_mode,
            include_nested_subfolders: false,
            // Verso only changes names when the person asks for it.
            is_enabled: false,
            auto_normalize_subfolders: false,
            created_at: now(),
            folder_path,
            ..Self::default()
        };
        rule.known_prefixes.insert(rule.folder_name());
        rule
    }

    pub fn root(&self) -> &Path {
        Path::new(&self.folder_path)
    }

    pub fn folder_name(&self) -> String {
        folder_name(self.root())
    }

    pub fn folder(&self, relative: &str) -> PathBuf {
        relative
            .split('/')
            .filter(|part| !part.is_empty())
            .fold(self.root().to_path_buf(), |path, part| path.join(part))
    }

    /// Path of a folder inside the watched one, with `/`. Empty for the watched folder itself.
    pub fn relative_path(&self, folder: &Path) -> Option<String> {
        let mut parts = folder.components();
        for expected in self.root().components() {
            let part = parts.next()?;
            let (part, expected) = (part.as_os_str(), expected.as_os_str());
            if !same_name(&part.to_string_lossy(), &expected.to_string_lossy()) {
                return None;
            }
        }
        let inside: Vec<_> = parts.map(|part| part.as_os_str().to_string_lossy()).collect();
        Some(inside.join("/"))
    }

    pub fn override_for(&self, relative: &str) -> Option<&SubfolderOverride> {
        self.subfolder_overrides.get(relative).or_else(|| {
            if relative.is_ascii() {
                return None;
            }
            let mut stored = self.subfolder_overrides.iter();
            stored.find(|(path, _)| same_text(path, relative)).map(|(_, value)| value)
        })
    }

    pub fn override_mut(&mut self, relative: &str) -> &mut SubfolderOverride {
        let stored = self.subfolder_overrides.keys().find(|path| same_text(path, relative));
        let key = stored.cloned().unwrap_or_else(|| relative.to_string());
        let value = self.subfolder_overrides.entry(key.clone()).or_default();
        value.relative_path = key;
        value
    }

    /// The chosen prefix of a folder, and all those it used.
    pub fn prefixes_mut(&mut self, relative: &str) -> (&mut String, &mut Names) {
        if relative.is_empty() {
            (&mut self.custom_prefix, &mut self.known_prefixes)
        } else {
            let settings = self.override_mut(relative);
            (&mut settings.custom_prefix, &mut settings.known_prefixes)
        }
    }

    /// True when the new files of this folder get a number without asking.
    pub fn numbers(&self, relative: &str) -> bool {
        self.is_enabled && self.can_number(relative)
    }

    /// True when the files of this folder can have a number at all.
    pub fn can_number(&self, relative: &str) -> bool {
        match self.target_mode {
            RuleTargetMode::DirectFolder => relative.is_empty(),
            RuleTargetMode::Subfolders => {
                !relative.is_empty()
                    && (self.include_nested_subfolders || !relative.contains('/'))
                    && !self.override_for(relative).is_some_and(|o| o.is_paused)
            }
        }
    }

    /// Uses the chosen prefix, else the one already used in the folder, else its name.
    pub fn numbering(&self, relative: &str, filenames: &[String]) -> FolderNumbering {
        let folder_name = folder_name(&self.folder(relative));
        let settings = self.override_for(relative);
        let (chosen, known) = if relative.is_empty() {
            (self.custom_prefix.as_str(), Some(&self.known_prefixes))
        } else {
            let chosen = settings.map_or("", |o| o.custom_prefix.as_str());
            (chosen, settings.map(|o| &o.known_prefixes))
        };
        let chosen = sanitize_prefix(chosen);
        let series = detect_series(filenames, &folder_name, self.media_filter);
        let main = series.first();
        let is_detected = chosen.is_empty() && main.is_some();
        let prefix = match main {
            _ if !chosen.is_empty() => chosen,
            Some(series) => series.prefix.clone(),
            None => sanitize_prefix(&folder_name),
        };
        let mut known_prefixes: Vec<String> = Vec::new();
        let used = known.into_iter().flatten().chain([&folder_name, &prefix]);
        for name in used.chain(series.iter().map(|series| &series.prefix)) {
            if !known_prefixes.iter().any(|known| same_name(known, name)) {
                known_prefixes.push(name.clone());
            }
        }
        known_prefixes.sort_by_cached_key(|name| name_key(name));
        let numbering = Numbering {
            separator: main.map_or(&self.separator, |s| &s.separator).clone(),
            zero_pad_digits: main.map_or(1, |s| s.zero_pad_digits).max(self.zero_pad_digits),
            counter_scope: settings
                .and_then(|o| o.counter_scope_override)
                .unwrap_or(self.counter_scope),
            media_filter: self.media_filter,
            lowercase_extension: self.lowercase_extension,
            known_prefixes,
            prefix,
        };
        FolderNumbering { numbering, series, is_detected }
    }

    pub fn protected_files(&self, relative: &str) -> Option<&Names> {
        if relative.is_empty() {
            Some(&self.baseline_filenames)
        } else {
            self.override_for(relative).map(|o| &o.baseline_filenames)
        }
    }

    pub fn protect(&mut self, relative: &str, filenames: impl IntoIterator<Item = String>) {
        let mut filenames = filenames.into_iter().peekable();
        if filenames.peek().is_none() {
            return;
        }
        if relative.is_empty() {
            self.baseline_filenames.extend(filenames);
        } else {
            self.override_mut(relative).baseline_filenames.extend(filenames);
        }
    }

    pub fn is_protected(&self, relative: &str, filename: &str) -> bool {
        let mut names = self.protected_files(relative).into_iter().flatten();
        names.any(|name| same_text(name, filename))
    }

    /// Follows a protected file to its new name, or stops protecting it with `None`.
    /// Answers whether it was protected.
    pub fn rename_protected(&mut self, relative: &str, old: &str, new: Option<&str>) -> bool {
        if relative.is_empty() {
            rename_in(&mut self.baseline_filenames, old, new)
        } else {
            self.override_for(relative).is_some()
                && rename_in(&mut self.override_mut(relative).baseline_filenames, old, new)
        }
    }

    fn follow_moved_folders(&mut self, moves: &[(PathBuf, PathBuf)]) {
        let root = self.root().to_path_buf();
        let relative = |path: &str| -> String {
            let folder = path.split('/').fold(root.clone(), |path, part| path.join(part));
            let folder = moved(&folder, moves);
            folder.strip_prefix(&root).map_or_else(
                |_| path.to_string(),
                |inside| inside.to_string_lossy().replace(std::path::MAIN_SEPARATOR, "/"),
            )
        };
        self.subfolder_overrides = std::mem::take(&mut self.subfolder_overrides)
            .into_iter()
            .map(|(path, mut settings)| {
                let new_path = relative(&path);
                let (old, new) = (leaf(&path), leaf(&new_path));
                if old != new {
                    if same_name(&settings.custom_prefix, old) {
                        settings.custom_prefix = new.to_string();
                    }
                    rename_in(&mut settings.known_prefixes, old, None);
                    settings.known_prefixes.insert(new.to_string());
                    if !same_name(old, new) {
                        // Files that still have the old name keep their number.
                        settings.known_prefixes.insert(old.to_string());
                    }
                }
                settings.relative_path.clone_from(&new_path);
                (new_path, settings)
            })
            .collect();
        for target in self.saved_inbox_routes.values_mut().filter(|target| !target.is_empty()) {
            *target = relative(target);
        }
        let choices = std::mem::take(&mut self.printed_dates).into_iter();
        self.printed_dates = choices.map(|(path, choice)| (relative(&path), choice)).collect();
    }

    fn upgrade(&mut self) {
        for (folder, names) in std::mem::take(&mut self.baseline_by_dir) {
            if let Some(relative) = self.relative_path(Path::new(&folder)) {
                self.protect(&relative, names);
            }
        }
        for (path, settings) in &mut self.subfolder_overrides {
            settings.relative_path.clone_from(path);
        }
        self.zero_pad_digits = self.zero_pad_digits.clamp(1, 6);
        if self.id.is_empty() {
            self.id = unique_id("rule");
        }
    }
}

fn leaf(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

/// The rule of a folder, and its path inside the watched folder.
pub fn rule_for_folder<'a>(
    rules: &'a [FolderRule],
    folder: &Path,
) -> Option<(&'a FolderRule, String)> {
    let found = rules.iter().filter_map(|rule| Some((rule, rule.relative_path(folder)?)));
    found.max_by_key(|(rule, _)| rule.root().components().count())
}

/// Where a path is after folders were renamed, in the order of `moves`.
pub fn moved(path: &Path, moves: &[(PathBuf, PathBuf)]) -> PathBuf {
    moves.iter().fold(path.to_path_buf(), |current, (from, to)| {
        match current.strip_prefix(from) {
            Ok(inside) if inside.as_os_str().is_empty() => to.clone(),
            Ok(inside) => to.join(inside),
            Err(_) => current,
        }
    })
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RecordKind {
    #[default]
    Rename,
    Move,
    Trash,
    /// A folder with another name. The files inside it have no record for that.
    Folder,
}

impl RecordKind {
    fn is_rename(&self) -> bool {
        *self == Self::Rename
    }
}

/// One file that Verso renamed, moved, or put in the trash.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameRecord {
    pub id: String,
    #[serde(rename = "ruleID")]
    pub rule_id: String,
    #[serde(default, skip_serializing_if = "RecordKind::is_rename")]
    pub kind: RecordKind,
    /// The folder where the file is now.
    pub directory_path: String,
    /// The folder where it was, when it is another one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub original_directory: Option<String>,
    pub original_filename: String,
    pub new_filename: String,
    pub applied_prefix: String,
    pub sequence_number: u64,
    pub timestamp: String,
    /// Shared by the files renamed in one action.
    #[serde(rename = "batchID", default, skip_serializing_if = "Option::is_none")]
    pub batch_id: Option<String>,
    /// The person cleared the list. The record is only kept for the undo and the backups.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_hidden: bool,
    /// This copy left for another photo, which received what it said.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replaced_by: Option<Replacement>,
}

/// The photo that stayed, and the albums where it took the place of its copy.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Replacement {
    pub photo: String,
    pub albums: Vec<String>,
}

impl RenameRecord {
    pub fn original_folder(&self) -> &Path {
        Path::new(self.original_directory.as_ref().unwrap_or(&self.directory_path))
    }

    pub fn original_path(&self) -> PathBuf {
        self.original_folder().join(&self.original_filename)
    }

    pub fn current_path(&self) -> PathBuf {
        Path::new(&self.directory_path).join(&self.new_filename)
    }

    pub fn follow_moved_folders(&mut self, moves: &[(PathBuf, PathBuf)]) {
        for folder in [Some(&mut self.directory_path), self.original_directory.as_mut()].into_iter().flatten() {
            *folder = moved(Path::new(folder), moves).to_string_lossy().to_string();
        }
    }

    fn is_same_action(&self, other: &Self) -> bool {
        self.id == other.id || (self.batch_id.is_some() && self.batch_id == other.batch_id)
    }
}

/// The files of one action have the same date, so they stay together and in order.
pub fn sort_latest_first(records: &mut [RenameRecord]) {
    records.sort_by(|a, b| b.timestamp.cmp(&a.timestamp));
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Appearance {
    /// Follows the system.
    #[default]
    System,
    Light,
    Dark,
}

/// The colour of buttons, selections and links: those that macOS offers.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AccentColor {
    /// The one of macOS. Windows keeps the rose of Verso.
    #[default]
    System,
    Blue,
    Purple,
    Pink,
    Red,
    Orange,
    Yellow,
    Green,
    Graphite,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TextScale {
    #[default]
    Normal,
    Large,
}

/// How a person likes the app to look and behave.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Preferences {
    pub appearance: Appearance,
    pub accent_color: AccentColor,
    pub text_scale: TextScale,
    pub high_contrast: bool,
    pub checks_for_updates: bool,
}

impl Default for Preferences {
    fn default() -> Self {
        Self {
            appearance: Appearance::System,
            accent_color: AccentColor::System,
            text_scale: TextScale::Normal,
            high_contrast: false,
            checks_for_updates: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppState {
    pub schema_version: u32,
    pub is_globally_paused: bool,
    pub master_files_locked: bool,
    pub launch_at_login_enabled: bool,
    pub show_menu_bar_extra: bool,
    pub ui_language: String,
    pub preferences: Preferences,
    /// The version whose news the person has seen. `None` the first time.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub seen_version: Option<String>,
    #[serde(skip_serializing_if = "PhotoAppChoices::is_unset")]
    pub photo_apps: PhotoAppChoices,
    pub rules: Vec<FolderRule>,
    /// Birth years given by the person, by lowercase name. They help to date photos.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub birth_years: LifeYears,
    /// Death years, given the same way.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub death_years: LifeYears,
    /// The birth years that the contacts gave, by lowercase name, also when the person erased them.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub contact_years: BTreeMap<String, ContactYear>,
    /// The name in the contacts of someone who has another one on the photos, by lowercase name.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub contact_names: BTreeMap<String, String>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub albums: Vec<Album>,
    /// The identifier in Apple Photos of each photo that was sent there, by path.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub apple_photos: BTreeMap<PathBuf, String>,
    /// The stars that favorites had before they got a heart, by path.
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub earlier_stars: BTreeMap<PathBuf, u8>,
    /// The latest first.
    pub recent_activity: Vec<RenameRecord>,
    /// The actions that were undone, the last one at the end. Each one has its files in order.
    /// Forgotten when the app closes, as in the other apps.
    #[serde(skip)]
    pub undone: Vec<Vec<RenameRecord>>,
    /// Actions on the albums and on the list of watched folders, the latest at the end.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub list_changes: Vec<ListChange>,
    #[serde(skip)]
    pub undone_lists: Vec<ListChange>,
}

impl Default for AppState {
    fn default() -> Self {
        Self::new("fr")
    }
}

impl AppState {
    pub fn new(language: &str) -> Self {
        Self {
            schema_version: 1,
            is_globally_paused: false,
            master_files_locked: false,
            launch_at_login_enabled: false,
            show_menu_bar_extra: true,
            ui_language: if language == "en" { "en" } else { "fr" }.to_string(),
            preferences: Preferences::default(),
            seen_version: None,
            photo_apps: PhotoAppChoices::default(),
            rules: Vec::new(),
            birth_years: LifeYears::new(),
            death_years: LifeYears::new(),
            contact_years: BTreeMap::new(),
            contact_names: BTreeMap::new(),
            albums: Vec::new(),
            apple_photos: BTreeMap::new(),
            earlier_stars: BTreeMap::new(),
            recent_activity: Vec::new(),
            undone: Vec::new(),
            list_changes: Vec::new(),
            undone_lists: Vec::new(),
        }
    }

    /// Brings a state saved by an earlier version to the current form.
    pub fn upgrade(&mut self) {
        self.rules.iter_mut().for_each(FolderRule::upgrade);
    }

    /// The rule of a folder. The deepest one wins when watched folders contain each other.
    pub fn rule_for_folder(&self, folder: &Path) -> Option<(&FolderRule, String)> {
        rule_for_folder(&self.rules, folder)
    }

    pub fn rule_mut(&mut self, id: &str) -> Option<&mut FolderRule> {
        self.rules.iter_mut().find(|rule| rule.id == id)
    }

    pub fn lives(&self) -> Lives {
        let contacts = self.years_of_contacts().map(|(key, known)| (key.clone(), known.contact.clone())).collect();
        Lives { births: self.birth_years.clone(), deaths: self.death_years.clone(), contacts }
    }

    /// The birth years that are still those of the contacts.
    pub(super) fn years_of_contacts(&self) -> impl Iterator<Item = (&String, &ContactYear)> {
        self.contact_years.iter().filter(|(key, known)| self.birth_years.get(*key) == Some(&known.year))
    }

    /// What the person said about the printed dates of every folder, by path.
    pub fn printed_dates(&self) -> PrintedDatesChoices {
        let of_rule = |rule: &FolderRule| {
            let choices = rule.printed_dates.iter();
            choices.map(|(path, choice)| (rule.folder(path), choice.clone())).collect::<Vec<_>>()
        };
        self.rules.iter().flat_map(of_rule).collect()
    }

    pub fn latest_action(&self) -> Vec<RenameRecord> {
        let Some(latest) = self.recent_activity.first() else {
            return Vec::new();
        };
        let records = self.recent_activity.iter();
        records.filter(|record| record.is_same_action(latest)).cloned().collect()
    }

    /// Empties the list on the screen. Every action can still be undone.
    pub fn hide_activity(&mut self) {
        self.recent_activity.iter_mut().for_each(|record| record.is_hidden = true);
    }

    /// Adds one action. It is always kept whole, so it can be undone completely.
    pub fn remember(&mut self, records: Vec<RenameRecord>) {
        let kept = MAX_RECORDS.max(records.len());
        self.recent_activity.splice(0..0, records.into_iter().rev());
        self.recent_activity.truncate(kept);
    }

    /// Adds actions of another time, each one at its date.
    pub fn remember_earlier(&mut self, records: Vec<RenameRecord>) -> usize {
        let before = self.recent_activity.len();
        if !records.is_empty() {
            self.recent_activity.extend(records);
            sort_latest_first(&mut self.recent_activity);
            self.recent_activity.truncate(MAX_RECORDS.max(before));
        }
        self.recent_activity.len() - before
    }

    /// Protects a file that has its previous name again.
    pub fn protect_restored(&mut self, record: &RenameRecord) {
        if record.kind == RecordKind::Folder {
            return;
        }
        let folder = record.original_folder();
        let id = match self.rules.iter().find(|rule| rule.id == record.rule_id) {
            Some(rule) => Some(rule.id.clone()),
            None => self.rule_for_folder(folder).map(|(rule, _)| rule.id.clone()),
        };
        let Some(rule) = id.and_then(|id| self.rule_mut(&id)) else {
            return;
        };
        if let Some(relative) = rule.relative_path(folder) {
            if record.original_directory.is_none() {
                rule.rename_protected(&relative, &record.new_filename, None);
            }
            rule.protect(&relative, [record.original_filename.clone()]);
        }
    }

    /// Keeps a file that left its name again from being numbered under the new one.
    pub fn protect_redone(&mut self, record: &RenameRecord) {
        if record.kind == RecordKind::Folder {
            return;
        }
        let Some(rule) = self.rule_mut(&record.rule_id) else { return };
        if let Some(relative) = rule.relative_path(record.original_folder()) {
            rule.rename_protected(&relative, &record.original_filename, None);
        }
        if record.kind != RecordKind::Trash {
            self.protect_chosen_name(record);
        }
    }

    /// Forgets the undone actions that came before another one, which was undone too.
    pub fn forget_undone_before(&mut self, timestamp: &str) {
        let starts_before = |action: &Vec<RenameRecord>| action.iter().any(|r| r.timestamp.as_str() < timestamp);
        self.undone.retain(|action| !starts_before(action));
    }

    /// Protects the name that a person gave to a file.
    pub fn protect_chosen_name(&mut self, record: &RenameRecord) {
        if let Some(rule) = self.rule_mut(&record.rule_id) {
            if let Some(relative) = rule.relative_path(Path::new(&record.directory_path)) {
                rule.protect(&relative, [record.new_filename.clone()]);
            }
        }
    }

    pub fn follow_moved_folders(&mut self, moves: &[(PathBuf, PathBuf)]) {
        let changes = self.list_changes.iter_mut().chain(&mut self.undone_lists);
        for rule in self.rules.iter_mut().chain(changes.flat_map(ListChange::folders_mut)) {
            rule.follow_moved_folders(moves);
        }
        for record in self.recent_activity.iter_mut().chain(self.undone.iter_mut().flatten()) {
            record.follow_moved_folders(moves);
        }
    }
}
