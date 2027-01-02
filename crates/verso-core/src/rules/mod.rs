//! Watched folders: their settings, what was renamed, and every action on their names.
//!
//! Both apps keep the same state file and send the same commands here.

mod actions;
mod albums;
mod answers;
mod arrivals;
mod auto_rename;
mod backup;
mod batch;
mod commands;
mod contacts;
mod describe;
mod drafts;
mod family_answers;
mod files;
mod find_photo;
mod folder_cache;
mod folder_todo;
mod folder_tree;
mod history;
mod host;
mod inbox;
mod known_files;
mod merge;
mod model;
mod photo_apps;
mod photos;
mod previews;
mod problem;
mod questionnaire;
mod renamed_elsewhere;
mod restore;
mod restore_settings;
mod snapshot;
pub(crate) mod timestamp;
mod undo;

#[cfg(test)]
mod tests;

pub use albums::Album;
pub use arrivals::DiskChange;
pub use files::is_skipped_folder;
pub(crate) use commands::answer;
pub use commands::Answer;
pub use history::{ActionLabel, Replayed, Steps};
pub use host::HostState;
pub use model::{
    AccentColor, AppState, Appearance, FolderRule, Preferences, RecordKind, RenameRecord, SubfolderOverride,
};
pub use problem::Problem;
pub use questionnaire::{AnswerSource, NewQuestionnaire, WrittenQuestionnaire};
pub use snapshot::AppSnapshot;
pub use timestamp::{iso_timestamp, now as iso_now, now_ms, unique_id};

use crate::backup::Backup;
use crate::contacts::Contacts;
use crate::describer::Describer;
use crate::naming::{same_name, MediaFilterMode, RuleTargetMode};
use crate::photo_library::PhotoLibrary;
use crate::questionnaire::Questionnaires;
use crate::safe_file::{canonical, stays_inside};
use crate::state_store::StateStore;
use arrivals::Waiting;
use batch::RenameBatch;
use drafts::Drafts;
use folder_cache::FolderCache;
use known_files::KnownFiles;
use snapshot::{DiscoveredSubfolder, SubfolderContext};
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicU64;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

/// The rules of the watched folders and the history of what they renamed.
pub struct RuleBook {
    store: Option<StateStore>,
    library: Arc<PhotoLibrary>,
    /// Held for the whole length of an action, so two of them never rename the same files.
    actions: Mutex<()>,
    /// Held while Undo or Redo chooses an action and reverts it.
    replays: Mutex<()>,
    /// How the photos of the merges being planned look. Forgotten once they are merged.
    small_pictures: Mutex<merge::SmallPictures>,
    /// Held only to read or change the state, never while reading or renaming files.
    shared: Mutex<Shared>,
    waiting: Mutex<Waiting>,
    backup: Arc<Backup>,
    contacts: Contacts,
    questionnaires: Questionnaires,
    drafts: Drafts,
    describer: Arc<Describer>,
    looks: find_photo::KnownLooks,
    known_files: KnownFiles,
    subfolders: FolderCache<(), Vec<String>>,
    previews: FolderCache<SubfolderContext, DiscoveredSubfolder>,
    contents: FolderCache<MediaFilterMode, u64>,
    /// Grows when another program changes photos that Verso already read.
    edits_elsewhere: AtomicU64,
}

struct Shared {
    state: AppState,
    problem: Option<Problem>,
}

/// A mutex stays usable after a panic elsewhere: the state is only replaced by complete values.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl RuleBook {
    pub fn new(state_file: Option<PathBuf>, library: Arc<PhotoLibrary>, language: &str) -> Self {
        Self::with_programs(state_file, library, language, &[])
    }

    /// `programs` are more folders where the programs that come with Verso can be.
    pub fn with_programs(
        state_file: Option<PathBuf>,
        library: Arc<PhotoLibrary>,
        language: &str,
        programs: &[PathBuf],
    ) -> Self {
        let beside = |name: &str| state_file.as_ref().map(|file| file.with_file_name(name));
        let backup = Arc::new(Backup::new(beside("photo-backup.json")));
        let contacts = Contacts::new(beside("contacts.json"));
        let questionnaires = Questionnaires::new(beside("questionnaires.json"));
        let drafts = Drafts::new(beside("photo-drafts.json"));
        let describer = Arc::new(Describer::new(beside("describer").map(describe::local_folder), programs));
        let known_files = KnownFiles::new(beside("known-files.sqlite"));
        let store = state_file.map(StateStore::new);
        let loaded: Option<AppState> = store.as_ref().and_then(StateStore::load);
        let mut state = loaded.unwrap_or_else(|| AppState::new(language));
        state.upgrade();
        Self {
            store,
            library,
            actions: Mutex::new(()),
            replays: Mutex::new(()),
            small_pictures: Mutex::default(),
            shared: Mutex::new(Shared { state, problem: None }),
            waiting: Mutex::default(),
            backup,
            contacts,
            questionnaires,
            drafts,
            describer,
            looks: find_photo::KnownLooks::default(),
            known_files,
            subfolders: FolderCache::default(),
            previews: FolderCache::default(),
            contents: FolderCache::default(),
            edits_elsewhere: AtomicU64::new(0),
        }
    }

    pub fn default_state_file() -> Option<PathBuf> {
        let folder = dirs::config_dir()?.join("io.github.coredium98.Verso");
        Some(folder.join("state-v1.json"))
    }

    pub fn read<T>(&self, read: impl FnOnce(&AppState) -> T) -> T {
        read(&lock(&self.shared).state)
    }

    pub fn rule(&self, id: &str) -> Option<FolderRule> {
        self.read(|state| state.rules.iter().find(|rule| rule.id == id).cloned())
    }

    /// Changes the state and saves it.
    fn update<T>(&self, change: impl FnOnce(&mut AppState) -> T) -> T {
        let mut shared = lock(&self.shared);
        let result = change(&mut shared.state);
        if let Some(Err(detail)) = self.store.as_ref().map(|store| store.save(&shared.state)) {
            shared.problem = Some(Problem::NotSaved { detail });
        }
        result
    }

    /// A protection that would be gone at the next start is refused, so that nobody counts on it.
    fn protect_originals(&self, is_protected: bool) -> Result<(), String> {
        let mut shared = lock(&self.shared);
        let before = std::mem::replace(&mut shared.state.master_files_locked, is_protected);
        if let Some(Err(detail)) = self.store.as_ref().map(|store| store.save(&shared.state)) {
            shared.state.master_files_locked = before;
            let problem = Problem::NotSaved { detail };
            let message = problem.message(&shared.state.ui_language);
            shared.problem = Some(problem);
            return Err(message);
        }
        if matches!(shared.problem, Some(Problem::NotSaved { .. })) {
            shared.problem = None;
        }
        Ok(())
    }

    fn update_rule(&self, id: &str, change: impl FnOnce(&mut FolderRule)) {
        self.update(|state| {
            if let Some(rule) = state.rules.iter_mut().find(|rule| rule.id == id) {
                change(rule);
            }
        });
    }

    /// Says what went wrong in the last action, or clears the message after one that went well.
    pub fn report(&self, problem: Option<Problem>) {
        lock(&self.shared).problem = problem;
    }

    fn report_any(&self, problem: Option<Problem>) {
        if problem.is_some() {
            self.report(problem);
        }
    }

    /// The reason, when the person protected the original files.
    pub fn refuse_when_locked(&self) -> Option<String> {
        let mut shared = lock(&self.shared);
        shared.state.master_files_locked.then(|| {
            shared.problem = Some(Problem::MasterFilesLocked);
            Problem::MasterFilesLocked.message(&shared.state.ui_language)
        })
    }

    /// Starts watching a folder. The files it already holds are protected from numbering.
    /// Returns the id of its rule.
    pub fn add_folder(&self, folder: &Path, target_mode: RuleTargetMode) -> Option<String> {
        let folder = canonical(folder).ok().filter(|path| path.is_dir())?;
        let path = folder.to_string_lossy().to_string();
        if files::is_restricted_folder(&folder) {
            self.report(Some(Problem::RestrictedFolder { path }));
            return None;
        }
        let known = |state: &AppState| {
            let rule = state.rules.iter().find(|rule| same_name(&rule.folder_path, &path));
            rule.map(|rule| rule.id.clone())
        };
        if let Some(id) = self.read(known) {
            return Some(id);
        }
        let mut rule = FolderRule::new(path.clone(), target_mode);
        let folders = files::tree(&folder);
        for inside in &folders {
            let names = files::read_folder(inside).unwrap_or_default();
            let Some(relative) = rule.relative_path(inside) else { continue };
            rule.include_nested_subfolders |= relative.contains('/');
            rule.protect(&relative, names);
        }
        let id = rule.id.clone();
        let id = self.update(|state| {
            if let Some(existing) = known(state) {
                return existing;
            }
            state.rules.push(rule);
            id
        });
        let _action = lock(&self.actions);
        self.follow_names_given_elsewhere(&folders);
        Some(id)
    }

    /// Follows a watched folder that the person moved or renamed.
    pub fn relocate_folder(&self, id: &str, folder: &Path) {
        let _action = lock(&self.actions);
        let (Some(rule), Ok(folder)) = (self.rule(id), canonical(folder)) else {
            return;
        };
        let path = folder.to_string_lossy().to_string();
        if files::is_restricted_folder(&folder) {
            self.report(Some(Problem::RestrictedFolder { path }));
            return;
        }
        self.follow_moved_folders(&[(rule.root().to_path_buf(), folder)]);
        self.update_rule(id, |rule| rule.folder_path = path);
    }

    /// Saves one action: what `change` updates, and the renames in the history.
    fn commit(&self, batch: RenameBatch, change: impl FnOnce(&mut AppState, &[RenameRecord])) {
        self.report_any(batch.problem);
        let records = batch.records;
        if records.is_empty() {
            return;
        }
        let moves: Vec<_> = records.iter().map(|r| (r.original_path(), r.current_path())).collect();
        self.follow_renames(&moves);
        self.update(|state| {
            change(state, &records);
            // Another file with this name can come where this one was.
            let gone = records.iter().filter(|record| record.original_directory.is_some());
            gone.for_each(|record| _ = state.stop_protecting(&record.original_path()));
            state.remember(records);
        });
    }

    /// Moves everything Verso knows about renamed folders to their new paths.
    fn follow_moved_folders(&self, moves: &[(PathBuf, PathBuf)]) {
        if moves.is_empty() {
            return;
        }
        self.follow_renames(moves);
        self.update(|state| state.follow_moved_folders(moves));
    }

    /// Subfolders of a watched folder, as paths with `/`, in the order of the Finder.
    fn subfolders_of(&self, root: &Path, include_nested: bool) -> Vec<String> {
        files::subfolders(root, include_nested, &self.subfolders)
    }

    /// The folders an action works on: one subfolder, or all of them.
    fn folders_of(&self, rule: &FolderRule, only: Option<&str>) -> Vec<String> {
        match only.filter(|relative| !relative.is_empty()) {
            Some(relative) if stays_inside(relative) => vec![relative.to_string()],
            Some(_) => Vec::new(),
            None if rule.target_mode == RuleTargetMode::DirectFolder => vec![String::new()],
            None => self.subfolders_of(rule.root(), rule.include_nested_subfolders),
        }
    }
}
