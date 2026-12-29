//! A verified second copy of the watched folders, in a folder that the person chose, usually on
//! another disk.
//!
//! The copy follows what happens to the photos. Nothing is ever deleted there: a copy that has no
//! place anymore goes to a folder for earlier versions. The work runs on its own thread, and the
//! apps ask how far it is.

mod disk;
mod manifest;
mod pass;

#[cfg(test)]
mod tests;

use crate::naming::name_key;
use crate::rules::{iso_now, unique_id, Problem};
use crate::safe_file::canonical;
use crate::state_store::StateStore;
use pass::Pass;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;

/// The folder that Verso makes in the one that the person chose.
pub const FOLDER_NAME: &str = "Verso Backup";

/// More of them would not help the person, and would make the settings file large.
const MAX_LISTED: usize = 50;

/// A watched folder.
#[derive(Debug, Clone)]
pub struct Source {
    pub id: String,
    pub folder: PathBuf,
}

/// What one run needs.
pub struct Job {
    pub sources: Vec<Source>,
    /// The albums, the rules and the settings of Verso, kept beside the photos.
    pub settings: Vec<u8>,
    pub language: String,
    /// Reads every photo and every copy again, instead of only what changed.
    pub checks_everything: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub is_checking: bool,
    pub is_stopping: bool,
    pub done_count: usize,
    pub total_count: usize,
    pub done_bytes: u64,
    pub total_bytes: u64,
    pub current_filename: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Reason {
    OnlyInCloud,
    FolderMissing,
    FolderUnreadable,
    ChangedMeanwhile,
    NotCopied,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Missing {
    pub path: PathBuf,
    pub reason: Reason,
    pub detail: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Stop {
    Cancelled,
    DiskFull,
    Disconnected,
    Failed,
}

/// What one run did.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Outcome {
    pub finished_at: String,
    pub checked_everything: bool,
    /// Files that have a good copy now.
    pub safe_count: usize,
    pub copied_count: usize,
    /// Copies that followed a renamed or moved photo.
    pub moved_count: usize,
    /// Copies that went to the folder for earlier versions.
    pub archived_count: usize,
    /// Damaged copies that were made again.
    pub repaired_count: usize,
    pub missing_count: usize,
    pub missing: Vec<Missing>,
    /// Photos whose content changed while their date did not: a disk that fails does that.
    pub suspect_count: usize,
    pub suspects: Vec<PathBuf>,
    /// Why the run did not reach its end.
    pub stop: Option<Stop>,
    pub stop_detail: String,
}

impl Outcome {
    fn miss(&mut self, path: &Path, reason: Reason, detail: impl ToString) {
        self.missing_count += 1;
        if self.missing.len() < MAX_LISTED {
            let detail = detail.to_string();
            self.missing.push(Missing { path: path.to_path_buf(), reason, detail });
        }
    }

    fn suspect(&mut self, path: &Path) {
        self.suspect_count += 1;
        if self.suspects.len() < MAX_LISTED {
            self.suspects.push(path.to_path_buf());
        }
    }
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Settings {
    /// Says which copies belong to this computer, when several of them share one disk.
    owner: String,
    folder: Option<PathBuf>,
    last: Option<Outcome>,
    /// The end of the latest run that was not stopped.
    completed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupStatus {
    pub folder: Option<PathBuf>,
    pub is_connected: bool,
    /// The copy is on the same disk as a watched folder: both would be lost together.
    pub is_same_disk: bool,
    /// Present while a run is going on.
    pub progress: Option<Progress>,
    pub last: Option<Outcome>,
    pub completed_at: Option<String>,
}

pub struct Backup {
    store: Option<StateStore>,
    settings: Mutex<Settings>,
    progress: Mutex<Option<Progress>>,
    is_stopping: AtomicBool,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Where the copies are, for the folder that the person chose.
fn root_in(folder: &Path) -> PathBuf {
    if folder.file_name().is_some_and(|name| name == FOLDER_NAME) {
        folder.to_path_buf()
    } else {
        folder.join(FOLDER_NAME)
    }
}

/// True for a folder and for everything in it, whichever way the disk writes their names.
fn is_inside(path: &Path, folder: &Path) -> bool {
    let key = |path: &Path| PathBuf::from(name_key(&path.to_string_lossy()));
    key(path).starts_with(key(folder))
}

/// Copying a folder into itself would never end, and Verso would rename the copies.
fn refuse_overlap(root: &Path, sources: &[Source]) -> Result<(), Problem> {
    let overlaps = |source: &&Source| {
        is_inside(root, &source.folder) || is_inside(&source.folder, root)
    };
    match sources.iter().find(overlaps) {
        Some(source) => Err(Problem::BackupInWatchedFolder {
            name: source.folder.file_name().unwrap_or_default().to_string_lossy().into_owned(),
        }),
        None => Ok(()),
    }
}

/// Says that the run is over, even when it stopped on an unexpected error.
struct Running(Arc<Backup>);

impl Drop for Running {
    fn drop(&mut self) {
        *lock(&self.0.progress) = None;
    }
}

impl Backup {
    pub fn new(settings_file: Option<PathBuf>) -> Self {
        let store = settings_file.map(StateStore::new);
        let mut settings: Settings =
            store.as_ref().and_then(StateStore::load).unwrap_or_default();
        if settings.owner.is_empty() {
            settings.owner = unique_id("computer");
        }
        Self {
            store,
            settings: Mutex::new(settings),
            progress: Mutex::default(),
            is_stopping: AtomicBool::new(false),
        }
    }

    pub fn status(&self, sources: &[Source]) -> BackupStatus {
        let settings = lock(&self.settings).clone();
        let folder = settings.folder;
        let is_connected = folder.as_deref().is_some_and(Path::is_dir);
        let is_same_disk = is_connected
            && folder.as_deref().is_some_and(|folder| {
                sources.iter().any(|source| disk::is_same(folder, &source.folder))
            });
        let progress = lock(&self.progress).clone().map(|progress| Progress {
            is_stopping: self.is_stopping.load(Ordering::SeqCst),
            ..progress
        });
        BackupStatus {
            folder,
            is_connected,
            is_same_disk,
            progress,
            last: settings.last,
            completed_at: settings.completed_at,
        }
    }

    /// Keeps the copies in this folder from now on. Those of an earlier folder stay there.
    pub fn choose(&self, folder: &Path, sources: &[Source]) -> Result<(), Problem> {
        let missing = || Problem::BackupDiskMissing { path: folder.display().to_string() };
        // The folders are compared by their paths.
        let folder = canonical(folder).ok().filter(|folder| folder.is_dir()).ok_or_else(missing)?;
        refuse_overlap(&root_in(&folder), sources)?;
        self.save(|settings| {
            if settings.folder.as_ref() != Some(&folder) {
                settings.folder = Some(folder);
                settings.last = None;
                settings.completed_at = None;
            }
        })
    }

    /// Starts a run on its own thread. One that is already going on simply continues.
    pub fn start(self: &Arc<Self>, job: Job) -> Result<(), Problem> {
        let folder = lock(&self.settings).folder.clone().ok_or(Problem::NoBackupFolder)?;
        if !folder.is_dir() {
            return Err(Problem::BackupDiskMissing { path: folder.display().to_string() });
        }
        let root = root_in(&folder);
        refuse_overlap(&root, &job.sources)?;
        {
            let mut progress = lock(&self.progress);
            if progress.is_some() {
                return Ok(());
            }
            self.is_stopping.store(false, Ordering::SeqCst);
            *progress = Some(Progress {
                is_checking: job.checks_everything,
                ..Progress::default()
            });
        }
        let running = Running(Arc::clone(self));
        let work = move || {
            let running = running;
            running.0.run(root, &job);
        };
        let thread = thread::Builder::new().name("verso-backup".into());
        let started = thread.spawn(work);
        started.map(drop).map_err(|error| Problem::Other { detail: error.to_string() })
    }

    /// Asks the run to stop after the file it is copying. The next one continues from there.
    pub fn stop(&self) {
        self.is_stopping.store(true, Ordering::SeqCst);
    }

    fn run(&self, root: PathBuf, job: &Job) {
        let owner = lock(&self.settings).owner.clone();
        let mut outcome = Pass::new(self, root, job, owner).run();
        outcome.finished_at = iso_now();
        let saved = self.save(|settings| {
            if outcome.stop.is_none() {
                settings.completed_at = Some(outcome.finished_at.clone());
            }
            settings.last = Some(outcome);
        });
        if let Err(problem) = saved {
            eprintln!("The result of the backup was not saved: {}", problem.message("en"));
        }
    }

    fn save(&self, change: impl FnOnce(&mut Settings)) -> Result<(), Problem> {
        let mut settings = lock(&self.settings);
        change(&mut settings);
        let saved = self.store.as_ref().map_or(Ok(()), |store| store.save(&*settings));
        saved.map_err(|detail| Problem::NotSaved { detail })
    }

    fn is_asked_to_stop(&self) -> bool {
        self.is_stopping.load(Ordering::SeqCst)
    }

    fn report(&self, change: impl FnOnce(&mut Progress)) {
        if let Some(progress) = lock(&self.progress).as_mut() {
            change(progress);
        }
    }
}
