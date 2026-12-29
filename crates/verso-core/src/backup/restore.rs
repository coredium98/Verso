//! Brings photos back from the backup. Nothing is replaced or deleted, here or there.

use super::manifest::{self, Copy, Manifest};
use super::pass::make_parent_inside;
use super::{
    disk, is_inside, lock, root_in, Backup, Missing, Progress, Reason, Source, Stop, MAX_LISTED,
};
use crate::metadata::is_only_in_cloud;
use crate::naming::name_key;
use crate::rules::{is_skipped_folder, Problem};
use crate::safe_file::{
    canonical, first_path, rename_without_replacing, stays_inside, TemporaryFile,
};
use crate::state_store::StateStore;
use std::collections::{HashMap, HashSet};
use std::fs::{self, Metadata};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

/// The photos that left since the latest backup. The others have the date of a backup.
const SINCE_LATEST: &str = "latest";

/// Some backup disks round the dates of their files.
const DATE_PRECISION: Duration = Duration::from_secs(2);

/// A photo of the backup that is not in the watched folders anymore.
#[derive(Debug, Clone)]
pub struct Lost {
    /// `SINCE_LATEST`, or the folder of the earlier versions that has the copy.
    pub moment: String,
    /// Its place in the backup.
    pub key: String,
    pub target: PathBuf,
    copy: PathBuf,
    /// The watched folder. It is never made again: its disk could simply be away.
    inside: PathBuf,
    size: u64,
    sha256: Option<String>,
}

/// What the latest restoration did.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Restored {
    /// Where everything was copied. `None` when photos went back to their place.
    pub folder: Option<PathBuf>,
    pub count: usize,
    /// Already there, with the same content.
    pub present_count: usize,
    pub missing_count: usize,
    pub missing: Vec<Missing>,
    pub stop: Option<Stop>,
    pub stop_detail: String,
}

/// Files of the watched folders, by size, to recognize a photo that only moved.
type Present = HashMap<u64, Vec<(Option<SystemTime>, PathBuf)>>;

fn present_files(folders: &[PathBuf]) -> Present {
    let mut present = Present::new();
    for folder in folders {
        let walk = walkdir::WalkDir::new(folder).into_iter().filter_entry(|entry| {
            let name = entry.file_name().to_string_lossy();
            let is_folder = entry.depth() > 0 && entry.file_type().is_dir();
            !is_folder || !is_skipped_folder(&name, fs::metadata(entry.path()).ok())
        });
        for entry in walk.flatten().filter(|entry| entry.file_type().is_file()) {
            if let Ok(metadata) = entry.metadata() {
                let file = (metadata.modified().ok(), entry.into_path());
                present.entry(metadata.len()).or_default().push(file);
            }
        }
    }
    present
}

fn is_free(path: &Path) -> bool {
    path.symlink_metadata().is_err_and(|error| error.kind() == ErrorKind::NotFound)
}

/// The dates of the earlier versions, the latest first.
fn earlier_dates(archive: &Path) -> Vec<String> {
    let entries = fs::read_dir(archive).into_iter().flatten().flatten();
    let names = entries.filter_map(|entry| entry.file_name().into_string().ok());
    let mut dates: Vec<String> = names.filter(|name| date_of(name).is_some()).collect();
    dates.sort_unstable_by(|a, b| b.cmp(a));
    dates
}

/// `2026-12-28 14-03-22` becomes `2026-12-28T14:03:22`, in the time of the computer.
pub fn date_of(moment: &str) -> Option<String> {
    let (day, time) = moment.split_once(' ')?;
    let has_form = |text: &str, form: &str| {
        text.len() == form.len()
            && text.bytes().zip(form.bytes()).all(|(byte, expected)| match expected {
                b'0' => byte.is_ascii_digit(),
                _ => byte == expected,
            })
    };
    let is_date = has_form(day, "0000-00-00") && has_form(time, "00-00-00");
    is_date.then(|| format!("{day}T{}", time.replace('-', ":")))
}

impl Backup {
    /// The folder of the backup and its list, when the disk is there and nothing uses it.
    fn read_copies(&self) -> Result<(PathBuf, Manifest), Problem> {
        let folder = lock(&self.settings).folder.clone().ok_or(Problem::NoBackupFolder)?;
        if lock(&self.progress).is_some() {
            return Err(Problem::BackupBusy);
        }
        let root = root_in(&folder);
        let manifest = StateStore::new(root.join(manifest::FILE_NAME)).load();
        let missing = || Problem::BackupDiskMissing { path: folder.display().to_string() };
        manifest.map(|manifest| (root, manifest)).ok_or_else(missing)
    }

    /// Where the earlier versions are, when there are some.
    pub fn earlier_folder(&self) -> Option<PathBuf> {
        let (root, manifest) = self.read_copies().ok()?;
        let folder = root.join(&manifest.archive_name);
        (!manifest.archive_name.is_empty() && folder.is_dir()).then_some(folder)
    }

    /// The photos of the backup that are not in the watched folders anymore, each one once, in its
    /// latest version. `was_renamed` knows where Verso put a photo that changed its name.
    pub fn find_lost(
        &self,
        sources: &[Source],
        was_renamed: impl Fn(&Path) -> bool,
    ) -> Result<Vec<Lost>, Problem> {
        let (root, manifest) = self.read_copies()?;
        let owner = lock(&self.settings).owner.clone();
        let mut folders: HashMap<&str, PathBuf> = HashMap::new();
        for kept in manifest.folders.iter().filter(|kept| kept.owner == owner) {
            let is_same = |source: &&Source| source.id == kept.id || source.folder == kept.source;
            let source = sources.iter().find(is_same).filter(|source| source.folder.is_dir());
            if let Some(source) = source {
                folders.insert(&kept.name, source.folder.clone());
            }
        }

        let mut seen = HashSet::new();
        let mut lost = Vec::new();
        let mut look = |moment: &str, key: &str, copy: PathBuf, known: Option<&Copy>| {
            // macOS keeps details in hidden files, such as `._a.jpg`, on disks of other systems.
            if key.split('/').any(|part| part.starts_with('.')) {
                return;
            }
            // The list is on a disk that others can change.
            let Some((name, relative)) = key.split_once('/').filter(|_| stays_inside(key)) else {
                return;
            };
            let Some(inside) = folders.get(name) else { return };
            let target = inside.join(relative);
            if !seen.insert(name_key(key)) || !is_free(&target) || was_renamed(&target) {
                return;
            }
            let Ok(metadata) = fs::metadata(&copy) else { return };
            lost.push((
                Lost {
                    moment: moment.to_string(),
                    key: key.to_string(),
                    target,
                    copy,
                    inside: inside.clone(),
                    size: metadata.len(),
                    sha256: known.map(|known| known.sha256.clone()),
                },
                metadata,
            ));
        };
        for (key, copy) in &manifest.files {
            look(SINCE_LATEST, key, root.join(key), Some(copy));
        }
        let archive = root.join(&manifest.archive_name);
        let dates = if manifest.archive_name.is_empty() { Vec::new() } else { earlier_dates(&archive) };
        for date in dates {
            let folder = archive.join(&date);
            let files = walkdir::WalkDir::new(&folder).sort_by_file_name().into_iter().flatten();
            for file in files.filter(|entry| entry.file_type().is_file()) {
                let Some(key) = file.path().strip_prefix(&folder).ok().and_then(Path::to_str) else {
                    continue;
                };
                look(&date, &key.replace('\\', "/"), file.path().to_path_buf(), None);
            }
        }
        if lost.is_empty() {
            return Ok(Vec::new());
        }
        let folders: Vec<PathBuf> = folders.into_values().collect();
        let present = present_files(&folders);
        let is_lost = |(lost, metadata): &(Lost, Metadata)| !self.is_elsewhere(lost, metadata, &present);
        Ok(lost.into_iter().filter(is_lost).map(|(lost, _)| lost).collect())
    }

    /// True for a photo that is in the watched folders at another place.
    fn is_elsewhere(&self, lost: &Lost, metadata: &Metadata, present: &Present) -> bool {
        let Some(modified) = metadata.modified().ok().filter(|_| lost.size > 0) else {
            return false;
        };
        let is_close = |date: SystemTime| {
            let apart = date.duration_since(modified).unwrap_or_else(|before| before.duration());
            apart <= DATE_PRECISION
        };
        let mut same = present.get(&lost.size).into_iter().flatten();
        let mut content = lost.sha256.clone();
        same.any(|(date, path)| {
            if !date.is_some_and(is_close) {
                return false;
            }
            if content.is_none() {
                content = self.read(&lost.copy).ok();
            }
            // Reading a photo that is only in the cloud would download it.
            is_only_in_cloud(path) || content.is_some() && self.read(path).ok() == content
        })
    }

    /// Puts photos back at their place, on the thread of the backup.
    pub fn put_back(self: &Arc<Self>, lost: Vec<Lost>) -> Result<(), Problem> {
        let (root, _) = self.read_copies()?;
        self.restore(Restored::default(), move |backup, restored| {
            backup.expect(lost.len(), lost.iter().map(|lost| lost.size).sum());
            for lost in &lost {
                backup.show(&lost.copy);
                let done = backup.bring_back(&lost.copy, &lost.target, &lost.inside, lost.sha256.as_deref());
                backup.note(restored, done.map(|()| true), &lost.copy, lost.size, [&root, &lost.inside])?;
            }
            Ok(())
        })
    }

    /// Copies everything that the backup has to a new folder, for example on a new computer.
    pub fn copy_everything_to(
        self: &Arc<Self>,
        folder: &Path,
        name: &str,
        sources: &[Source],
    ) -> Result<(), Problem> {
        let (root, manifest) = self.read_copies()?;
        let missing = |error: io::Error| Problem::NotWritten {
            name: folder.display().to_string(),
            detail: error.to_string(),
        };
        let folder = canonical(folder).map_err(missing)?;
        let is_watched = sources.iter().any(|source| is_inside(&folder, &source.folder));
        if is_watched || is_inside(&folder, &root) {
            return Err(Problem::RestorePlaceNotUsable);
        }
        let place = folder.join(name);
        if !place.is_dir() {
            fs::create_dir(&place).map_err(missing)?;
        }
        let restored = Restored { folder: Some(place.clone()), ..Restored::default() };
        self.restore(restored, move |backup, restored| {
            let files: Vec<_> = manifest.files.iter().filter(|(key, _)| stays_inside(key)).collect();
            backup.expect(files.len(), files.iter().map(|(_, copy)| copy.size).sum());
            for (key, known) in files {
                let copy = root.join(key);
                backup.show(&copy);
                let done = backup.copy_out(&copy, &place.join(key), &place, known);
                backup.note(restored, done, &copy, known.size, [&root, &place])?;
            }
            Ok(())
        })
    }

    /// False when the photo is already there. Another one with this name keeps its place.
    fn copy_out(&self, copy: &Path, target: &Path, inside: &Path, known: &Copy) -> io::Result<bool> {
        let part = |part: Option<&std::ffi::OsStr>| {
            part.map(|part| part.to_string_lossy().into_owned()).unwrap_or_default()
        };
        let is_same = |path: &Path| {
            fs::metadata(path).is_ok_and(|file| file.is_file() && file.len() == known.size)
                && self.read(path).is_ok_and(|content| content == known.sha256)
        };
        let folder = target.parent().unwrap_or(inside);
        let (stem, extension) = (part(target.file_stem()), part(target.extension()));
        let is_suitable = |path: &Path| {
            self.is_asked_to_stop() || path.symlink_metadata().is_err() || is_same(path)
        };
        let target = first_path(folder, &stem, &extension, is_suitable);
        if self.is_asked_to_stop() {
            return Err(ErrorKind::Interrupted.into());
        }
        if target.symlink_metadata().is_ok() {
            return Ok(false);
        }
        self.bring_back(copy, &target, inside, Some(&known.sha256)).map(|()| true)
    }

    /// Copies a file under a hidden name, reads it again, then gives it its place.
    fn bring_back(&self, copy: &Path, target: &Path, inside: &Path, known: Option<&str>) -> io::Result<()> {
        if self.is_asked_to_stop() {
            return Err(ErrorKind::Interrupted.into());
        }
        make_parent_inside(inside, target)?;
        let written = TemporaryFile::beside(target);
        disk::copy(copy, written.path())?;
        let expected = known.map_or_else(|| self.read(copy), |known| Ok(known.to_string()))?;
        if self.read(written.path())? != expected {
            return Err(ErrorKind::InvalidData.into());
        }
        rename_without_replacing(written.path(), target)
    }

    /// Runs a restoration and keeps what it did.
    fn restore(
        self: &Arc<Self>,
        mut restored: Restored,
        work: impl FnOnce(&Self, &mut Restored) -> Result<(), (Stop, String)> + Send + 'static,
    ) -> Result<(), Problem> {
        let progress = Progress { is_restoring: true, ..Progress::default() };
        let has_begun = self.begin(progress, move |backup| {
            if let Err((stop, detail)) = work(backup, &mut restored) {
                restored.stop = Some(stop);
                restored.stop_detail = detail;
            }
            *lock(&backup.restored) = Some(restored);
        })?;
        if has_begun { Ok(()) } else { Err(Problem::BackupBusy) }
    }

    fn expect(&self, count: usize, bytes: u64) {
        self.report(|progress| {
            progress.total_count = count;
            progress.total_bytes = bytes;
        });
    }

    /// Counts one photo. Stops when the next ones cannot work either.
    fn note(
        &self,
        restored: &mut Restored,
        done: io::Result<bool>,
        copy: &Path,
        size: u64,
        needed: [&Path; 2],
    ) -> Result<(), (Stop, String)> {
        match done {
            Ok(true) => restored.count += 1,
            Ok(false) => restored.present_count += 1,
            Err(error) => {
                let detail = error.to_string();
                match error.kind() {
                    ErrorKind::Interrupted => return Err((Stop::Cancelled, String::new())),
                    ErrorKind::StorageFull | ErrorKind::QuotaExceeded => {
                        return Err((Stop::DiskFull, detail));
                    }
                    _ if needed.iter().any(|folder| !folder.is_dir()) => {
                        return Err((Stop::Disconnected, detail));
                    }
                    kind => {
                        let is_damaged = kind == ErrorKind::InvalidData;
                        let reason = if is_damaged { Reason::Damaged } else { Reason::NotCopied };
                        let detail = if is_damaged { String::new() } else { detail };
                        restored.missing_count += 1;
                        if restored.missing.len() < MAX_LISTED {
                            restored.missing.push(Missing { path: copy.to_path_buf(), reason, detail });
                        }
                    }
                }
            }
        }
        self.report(|progress| {
            progress.done_count += 1;
            progress.done_bytes += size;
        });
        Ok(())
    }
}
