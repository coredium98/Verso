//! A verified second copy of the watched folders, in a folder that the person chose, usually on
//! another disk.
//!
//! The copy follows what happens to the photos. Nothing is ever deleted there: a copy that has no
//! place anymore goes to a folder for earlier versions. The work runs on its own thread, and the
//! apps ask how far it is.

mod cloud;
mod disk;
mod manifest;
mod pass;
mod restore;

#[cfg(test)]
mod tests;

use crate::naming::name_key;
use crate::rules::{iso_now, iso_timestamp, unique_id, Problem};
use crate::safe_file::canonical;
use crate::state_store::StateStore;
use pass::Pass;
pub use restore::{date_of, Lost, Restored, RestoredSettings, Saved};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{self, ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;

/// The folder that Verso makes in the one that the person chose.
pub const FOLDER_NAME: &str = "Verso Backup";

const READ_SIZE: usize = 1024 * 1024;

const HOUR_MS: i64 = 60 * 60 * 1000;
const DAY_MS: i64 = 24 * HOUR_MS;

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
    /// Verso started it by itself.
    pub is_automatic: bool,
}

/// What the person decided about the runs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Options {
    /// Back up when the disk is connected, then once a day.
    pub is_automatic: bool,
    /// Download the photos that are only in the cloud, copy them, then free their space again.
    pub includes_cloud: bool,
}

impl Default for Options {
    fn default() -> Self {
        Self { is_automatic: true, includes_cloud: false }
    }
}

/// What the person should hear about the automatic runs, even with the settings closed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum News {
    /// The last run could not finish, or found damaged photos.
    NeedsAttention,
    /// The disk has not been connected for a long time.
    TooOld,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub is_checking: bool,
    pub is_restoring: bool,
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
    /// It only leads to a file or a folder that is somewhere else.
    Shortcut,
    FolderMissing,
    FolderUnreadable,
    ChangedMeanwhile,
    NotCopied,
    /// The copy no longer has the content that it had.
    Damaged,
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
    pub is_automatic: bool,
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
    options: Options,
    /// When the person last heard about the automatic runs.
    told_at: Option<String>,
}

#[derive(Debug, Clone)]
pub struct BackupStatus {
    pub folder: Option<PathBuf>,
    pub is_connected: bool,
    /// The copy is on the same disk as a watched folder: both would be lost together.
    pub is_same_disk: bool,
    pub options: Options,
    /// Present while a run is going on.
    pub progress: Option<Progress>,
    pub last: Option<Outcome>,
    pub completed_at: Option<String>,
    /// The disk has copies, of this computer or of another one.
    pub has_copies: bool,
    /// What the latest restoration did, until the app quits.
    pub restored: Option<Restored>,
}

pub struct Backup {
    store: Option<StateStore>,
    settings: Mutex<Settings>,
    progress: Mutex<Option<Progress>>,
    restored: Mutex<Option<Restored>>,
    is_stopping: AtomicBool,
    /// The disk was there at the last look. A disk that just came gets its backup at once.
    was_connected: AtomicBool,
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
            restored: Mutex::default(),
            is_stopping: AtomicBool::new(false),
            was_connected: AtomicBool::new(false),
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
        let list = folder.as_deref().map(|folder| root_in(folder).join(manifest::FILE_NAME));
        BackupStatus {
            has_copies: list.is_some_and(|list| list.is_file()),
            restored: lock(&self.restored).clone(),
            folder,
            is_connected,
            is_same_disk,
            options: settings.options,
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
                *lock(&self.restored) = None;
                settings.folder = Some(folder);
                settings.last = None;
                settings.completed_at = None;
            }
        })
    }

    pub fn set_options(&self, options: Options) -> Result<(), Problem> {
        self.save(|settings| settings.options = options)
    }

    /// True when Verso should start a run by itself. The apps ask when a disk comes or leaves, and
    /// from time to time.
    pub fn is_due(&self, now_ms: i64) -> bool {
        let settings = lock(&self.settings).clone();
        let folder = settings.folder.filter(|folder| folder.is_dir());
        let is_connected = folder.is_some();
        let just_came = !self.was_connected.swap(is_connected, Ordering::SeqCst) && is_connected;
        // The person starts the first run.
        let (Some(folder), Some(last)) = (folder, settings.last) else {
            return false;
        };
        if !settings.options.is_automatic || lock(&self.progress).is_some() {
            return false;
        }
        let is_older = |age: i64| last.finished_at <= iso_timestamp(now_ms - age);
        let is_time = is_older(DAY_MS) || just_came && (last.stop.is_some() || is_older(HOUR_MS));
        // Another disk can be at the same place, above all under a drive letter of Windows.
        is_time && manifest::belongs_to(&root_in(&folder), &settings.owner)
    }

    /// What to tell the person now. It is told once.
    pub fn take_news(&self, now_ms: i64) -> Option<News> {
        let settings = lock(&self.settings).clone();
        let last = settings.last.filter(|_| settings.options.is_automatic)?;
        let is_told_since = |date: &str| settings.told_at.as_deref().is_some_and(|told| told >= date);
        let has_failed = matches!(last.stop, Some(Stop::DiskFull | Stop::Failed));
        let needs_attention = last.is_automatic && (has_failed || last.suspect_count > 0);
        let is_old = settings.completed_at? <= iso_timestamp(now_ms - 30 * DAY_MS);
        let news = if needs_attention && !is_told_since(&last.finished_at) {
            News::NeedsAttention
        } else if is_old && !is_told_since(&iso_timestamp(now_ms - 7 * DAY_MS)) {
            News::TooOld
        } else {
            return None;
        };
        // If this is not saved, the person hears it again.
        let _ = self.save(|settings| settings.told_at = Some(iso_timestamp(now_ms)));
        Some(news)
    }

    /// Starts a run on its own thread. One that is already going on simply continues.
    pub fn start(self: &Arc<Self>, job: Job) -> Result<(), Problem> {
        let folder = lock(&self.settings).folder.clone().ok_or(Problem::NoBackupFolder)?;
        if !folder.is_dir() {
            return Err(Problem::BackupDiskMissing { path: folder.display().to_string() });
        }
        let root = root_in(&folder);
        refuse_overlap(&root, &job.sources)?;
        let progress = Progress { is_checking: job.checks_everything, ..Progress::default() };
        self.begin(progress, move |backup| backup.run(root, &job)).map(drop)
    }

    /// Starts one work on its own thread. False when another one is going on.
    fn begin(
        self: &Arc<Self>,
        first: Progress,
        work: impl FnOnce(&Self) + Send + 'static,
    ) -> Result<bool, Problem> {
        {
            let mut progress = lock(&self.progress);
            if progress.is_some() {
                return Ok(false);
            }
            self.is_stopping.store(false, Ordering::SeqCst);
            *progress = Some(first);
        }
        let running = Running(Arc::clone(self));
        let work = move || {
            let running = running;
            work(&running.0);
        };
        let thread = thread::Builder::new().name("verso-backup".into());
        let started = thread.spawn(work);
        started.map(|_| true).map_err(|error| Problem::Other { detail: error.to_string() })
    }

    /// Asks the run to stop after the file it is copying. The next one continues from there.
    pub fn stop(&self) {
        self.is_stopping.store(true, Ordering::SeqCst);
    }

    fn run(&self, root: PathBuf, job: &Job) {
        let (owner, options) = {
            let settings = lock(&self.settings);
            (settings.owner.clone(), settings.options)
        };
        if options.includes_cloud {
            cloud::allow_downloads();
        }
        let mut outcome = Pass::new(self, root, job, owner, options.includes_cloud).run();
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

    /// What a file contains, as a SHA-256. Stops as soon as the person asks.
    fn read(&self, path: &Path) -> io::Result<String> {
        let mut file = File::open(path)?;
        let mut hasher = Sha256::new();
        let mut buffer = vec![0; READ_SIZE];
        loop {
            if self.is_asked_to_stop() {
                return Err(ErrorKind::Interrupted.into());
            }
            match file.read(&mut buffer) {
                Ok(0) => break,
                Ok(count) => hasher.update(&buffer[..count]),
                Err(error) if error.kind() == ErrorKind::Interrupted => {}
                Err(error) => return Err(error),
            }
        }
        Ok(hasher.finalize().iter().map(|byte| format!("{byte:02x}")).collect())
    }

    fn show(&self, path: &Path) {
        let name = path.file_name().map(|name| name.to_string_lossy().into_owned());
        self.report(|progress| progress.current_filename = name);
    }

    fn report(&self, change: impl FnOnce(&mut Progress)) {
        if let Some(progress) = lock(&self.progress).as_mut() {
            change(progress);
        }
    }
}
