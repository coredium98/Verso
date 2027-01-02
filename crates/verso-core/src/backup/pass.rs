//! One run: finds what changed, brings the copies up to date, then says what happened.

use super::manifest::{self, Copy, Manifest};
use super::{cloud, disk, is_inside, Backup, Job, Outcome, Reason, Source, Stop};
use crate::metadata::is_only_in_cloud;
use crate::naming::name_key;
use crate::rules::{is_skipped_folder, iso_now};
use crate::safe_file::{first_path, rename_without_replacing, write_atomically, TemporaryFile};
use crate::state_store::StateStore;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, Metadata};
use std::io::{self, ErrorKind};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, UNIX_EPOCH};

/// Copies that are not complete yet.
const PARTIAL: &str = ".verso-partial";

const SAVE_EVERY: Duration = Duration::from_secs(30);

/// Files that a system makes by itself, for itself.
const SYSTEM_FILES: &[&str] = &["thumbs.db", "desktop.ini", "icon\r"];

/// Two files with the same size and the same date can be one photo. Their content decides.
pub(super) type Look = (u64, i128);

#[derive(Debug, Clone)]
struct Original {
    path: PathBuf,
    look: Look,
}

/// A copy that no longer matches the original at its place. Another photo may have moved there.
struct Loose {
    key: String,
    path: PathBuf,
    sha256: String,
    /// There is no original at this place anymore.
    is_gone: bool,
    /// Another photo took it back, or it is with the earlier versions.
    is_settled: bool,
}

#[derive(Default)]
struct LooseCopies {
    all: Vec<Loose>,
    by_look: HashMap<Look, Vec<usize>>,
    by_place: HashMap<String, usize>,
}

impl LooseCopies {
    fn add(&mut self, key: &str, copy: &Copy, path: PathBuf, is_gone: bool) {
        let index = self.all.len();
        self.by_look.entry((copy.size, copy.modified_ns)).or_default().push(index);
        self.by_place.insert(name_key(key), index);
        self.all.push(Loose {
            key: key.to_string(),
            path,
            sha256: copy.sha256.clone(),
            is_gone,
            is_settled: false,
        });
    }
}

/// Originals, by the place of their copy.
type Originals = Vec<(String, Original)>;

#[derive(Default)]
struct Changes {
    /// Without a good copy at their place.
    pending: Originals,
    unchanged: Originals,
    loose: LooseCopies,
}

enum Failure {
    /// This file was not copied. The others can be.
    File(Reason, String),
    Run(Stop, String),
}

pub struct Pass<'a> {
    backup: &'a Backup,
    job: &'a Job,
    owner: String,
    includes_cloud: bool,
    root: PathBuf,
    archive: PathBuf,
    store: StateStore,
    manifest: Manifest,
    outcome: Outcome,
    saved_at: Instant,
}

/// A disk of photos can hold `A.jpg` and `a.jpg` in one folder. The disk of the backup often cannot:
/// one of them gets another name there.
fn with_distinct_names(originals: BTreeMap<String, Original>) -> BTreeMap<String, Original> {
    let mut taken: HashSet<String> = HashSet::with_capacity(originals.len());
    let (mut distinct, mut twins) = (BTreeMap::new(), Vec::new());
    for (key, original) in originals {
        if taken.insert(name_key(&key)) {
            distinct.insert(key, original);
        } else {
            twins.push((key, original));
        }
    }
    for (key, original) in twins {
        let path = Path::new(&key);
        let part = |part: Option<&std::ffi::OsStr>| part.unwrap_or_default().to_string_lossy().into_owned();
        let folder = path.parent().unwrap_or(Path::new(""));
        let free = first_path(folder, &part(path.file_stem()), &part(path.extension()), |path| {
            !taken.contains(&name_key(&key_of(path)))
        });
        let key = key_of(&free);
        taken.insert(name_key(&key));
        distinct.insert(key, original);
    }
    distinct
}

fn key_of(path: &Path) -> String {
    path.to_string_lossy().replace('\\', "/")
}

fn look(metadata: &Metadata) -> Look {
    let modified = metadata.modified().ok();
    let modified = modified.map_or(0, |date| match date.duration_since(UNIX_EPOCH) {
        Ok(after) => after.as_nanos() as i128,
        Err(before) => -(before.duration().as_nanos() as i128),
    });
    (metadata.len(), modified)
}

pub(super) fn look_of(path: &Path) -> Option<Look> {
    fs::metadata(path).ok().map(|metadata| look(&metadata))
}

/// True when listing `folder` also finds what is in `inner`: no folder between them is skipped.
fn is_listed_with(inner: &Path, folder: &Path) -> bool {
    let is_skipped = |path: &Path| {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        is_skipped_folder(&name, fs::metadata(path).ok())
    };
    is_inside(inner, folder)
        && !inner.ancestors().take_while(|path| *path != folder).any(is_skipped)
}

impl<'a> Pass<'a> {
    pub fn new(
        backup: &'a Backup,
        root: PathBuf,
        job: &'a Job,
        owner: String,
        includes_cloud: bool,
    ) -> Self {
        Self {
            backup,
            job,
            owner,
            includes_cloud,
            archive: PathBuf::new(),
            store: StateStore::new(root.join(manifest::FILE_NAME)),
            root,
            manifest: Manifest::default(),
            outcome: Outcome {
                checked_everything: job.checks_everything,
                is_automatic: job.is_automatic,
                ..Outcome::default()
            },
            saved_at: Instant::now(),
        }
    }

    pub fn run(mut self) -> Outcome {
        if let Err((stop, detail)) = self.bring_up_to_date() {
            self.outcome.stop = Some(stop);
            self.outcome.stop_detail = detail;
        }
        // The person can stop a run, but its copies are good: the next one must know them.
        if self.root.is_dir() {
            if let (Err(detail), None) = (self.store.save(&self.manifest), self.outcome.stop) {
                self.outcome.stop = Some(Stop::Failed);
                self.outcome.stop_detail = detail;
            }
        }
        self.outcome
    }

    fn bring_up_to_date(&mut self) -> Result<(), (Stop, String)> {
        // Not with its parents: the disk could be gone since the person started.
        if !self.root.is_dir() {
            fs::create_dir(&self.root).map_err(|error| (Stop::Failed, error.to_string()))?;
        }
        self.prepare().map_err(|error| self.explain(&error))?;
        let Changes { mut pending, unchanged, mut loose } = self.compare()?;
        // If the disk leaves now, the next run must find the same places again.
        self.store.save(&self.manifest).map_err(|detail| self.explain(&io::Error::other(detail)))?;
        self.outcome.safe_count = unchanged.len();
        if self.job.checks_everything {
            self.check(unchanged, &mut pending, &mut loose)?;
        }

        self.backup.report(|progress| {
            progress.is_checking = false;
            progress.done_count = 0;
            progress.done_bytes = 0;
            progress.total_count = pending.len();
            progress.total_bytes = pending.iter().map(|(_, original)| original.look.0).sum();
        });
        for (key, original) in &pending {
            self.stop_if_asked()?;
            self.show(original);
            match self.bring_from_anywhere(key, original, &mut loose) {
                Ok(()) => self.outcome.safe_count += 1,
                Err(Failure::File(reason, detail)) => {
                    self.outcome.miss(&original.path, reason, detail);
                }
                Err(Failure::Run(stop, detail)) => return Err((stop, detail)),
            }
            self.advance(original);
            self.save_sometimes();
        }
        self.archive_what_is_gone(&mut loose).map_err(|error| self.explain(&error))?;
        let settings = self.manifest.settings_file(&self.owner, &self.root);
        let settings = write_atomically(&settings, &self.job.settings);
        settings.map_err(|error| self.explain(&error))
    }

    fn prepare(&mut self) -> io::Result<()> {
        self.manifest = self.store.load().unwrap_or_default();
        if self.manifest.archive_name.is_empty() {
            let is_english = self.job.language == "en";
            let name = if is_english { "Earlier versions" } else { "Anciennes versions" };
            self.manifest.archive_name = name.to_string();
        }
        let date = local_time().unwrap_or_else(|| iso_now()[..19].replace('T', " "));
        let date = date.replace(':', "-");
        self.archive = self.root.join(&self.manifest.archive_name).join(date);
        // Only holds what an interrupted run was writing.
        let partial = self.root.join(PARTIAL);
        if partial.is_dir() {
            fs::remove_dir_all(&partial)?;
        }
        fs::create_dir(&partial)
    }

    // What changed

    fn compare(&mut self) -> Result<Changes, (Stop, String)> {
        let Changes { mut pending, mut unchanged, mut loose } = Changes::default();
        // Scans often have the same size, and several files can be written in the same instant.
        let mut seen: HashMap<Look, usize> = HashMap::new();
        for copy in self.manifest.files.values().filter(|copy| copy.size > 0) {
            *seen.entry((copy.size, copy.modified_ns)).or_default() += 1;
        }
        let sources = &self.job.sources;
        let is_with_another = |source: &Source| {
            let mut others = sources.iter().filter(|other| other.folder != source.folder);
            others.any(|other| is_listed_with(&source.folder, &other.folder))
        };
        for source in sources.iter().filter(|source| !is_with_another(source)) {
            if !source.folder.is_dir() {
                self.outcome.miss(&source.folder, Reason::FolderMissing, "");
                continue;
            }
            let name = self.manifest.name_for(source, &self.owner, &self.root);
            let mut listed = BTreeMap::new();
            let is_complete = self.list(&source.folder, &name, &mut listed)?;
            let mut originals = with_distinct_names(listed);
            let start = format!("{name}/");
            let copies = self.manifest.files.range(start.clone()..);
            let copies = copies.take_while(|(key, _)| key.starts_with(&start));
            let mut lost = Vec::new();
            for (key, copy) in copies {
                let path = self.root.join(key);
                if !look_of(&path).is_some_and(|(size, _)| size == copy.size) {
                    // Someone removed or changed it: it proves nothing anymore.
                    lost.push(key.clone());
                    continue;
                }
                let is_known = match originals.get(key) {
                    Some(original) if original.look == (copy.size, copy.modified_ns) => {
                        let is_unique = seen.get(&original.look).is_none_or(|count| *count < 2);
                        is_unique || self.still_contains(original, &copy.sha256)?
                    }
                    _ => false,
                };
                match originals.get(key) {
                    Some(original) if is_known => {
                        unchanged.push((key.clone(), original.clone()));
                        originals.remove(key);
                    }
                    Some(_) => loose.add(key, copy, path, false),
                    // Without the whole list, a photo that is not in it can still exist.
                    None if is_complete => loose.add(key, copy, path, true),
                    None => {}
                }
            }
            for key in lost {
                self.manifest.files.remove(&key);
            }
            pending.extend(originals);
        }
        Ok(Changes { pending, unchanged, loose })
    }

    /// Reads a photo that another one could have replaced without any visible difference.
    fn still_contains(&self, original: &Original, sha256: &str) -> Result<bool, (Stop, String)> {
        if is_only_in_cloud(&original.path) {
            return Ok(true);
        }
        match self.backup.read(&original.path) {
            Ok(content) => Ok(content == sha256),
            Err(error) if error.kind() == ErrorKind::Interrupted => Err(cancelled()),
            // The copy fails too, and says why.
            Err(_) => Ok(false),
        }
    }

    /// Lists the files of a folder and of its subfolders. False when a part could not be read.
    fn list(
        &mut self,
        folder: &Path,
        key: &str,
        found: &mut BTreeMap<String, Original>,
    ) -> Result<bool, (Stop, String)> {
        self.stop_if_asked()?;
        let entries = fs::read_dir(folder).and_then(Iterator::collect::<io::Result<Vec<_>>>);
        let entries = match entries {
            Ok(entries) => entries,
            Err(error) => {
                self.outcome.miss(folder, Reason::FolderUnreadable, error);
                return Ok(false);
            }
        };
        let mut is_complete = true;
        for entry in entries {
            let path = entry.path();
            let (name, metadata) = match (entry.file_name().into_string(), entry.metadata()) {
                (Ok(name), Ok(metadata)) => (name, metadata),
                (name, metadata) => {
                    let detail = metadata.err().map(|error| error.to_string());
                    let detail = detail.unwrap_or_else(|| format!("{:?}", name.err()));
                    self.outcome.miss(&path, Reason::NotCopied, detail);
                    is_complete = false;
                    continue;
                }
            };
            let key = format!("{key}/{name}");
            if metadata.is_dir() {
                if !is_skipped_folder(&name, Some(metadata)) {
                    is_complete &= self.list(&path, &key, found)?;
                }
            } else if metadata.is_file()
                && !name.starts_with('.')
                && !SYSTEM_FILES.contains(&name.to_lowercase().as_str())
            {
                found.insert(key, Original { path, look: look(&metadata) });
            } else if metadata.is_symlink() && !name.starts_with('.') {
                // Following it could leave the folder, or never end.
                self.outcome.miss(&path, Reason::Shortcut, "");
            }
        }
        Ok(is_complete)
    }

    /// Reads every original and every copy again. What differs is copied once more.
    fn check(
        &mut self,
        unchanged: Originals,
        pending: &mut Originals,
        loose: &mut LooseCopies,
    ) -> Result<(), (Stop, String)> {
        self.backup.report(|progress| {
            progress.total_count = unchanged.len();
            progress.total_bytes = unchanged.iter().map(|(_, original)| original.look.0).sum();
        });
        for (key, original) in unchanged {
            self.stop_if_asked()?;
            self.show(&original);
            let path = self.root.join(&key);
            let Some(known) = self.manifest.files.get(&key).cloned() else { continue };
            let copy = match self.backup.read(&path) {
                Ok(copy) => Some(copy),
                Err(error) if error.kind() == ErrorKind::Interrupted => return Err(cancelled()),
                Err(_) if !self.root.is_dir() => return Err((Stop::Disconnected, String::new())),
                // A disk that fails cannot read some of its files.
                Err(_) => None,
            };
            let is_copy_good = copy.is_some_and(|copy| copy == known.sha256);
            let source = if is_only_in_cloud(&original.path) {
                Ok(known.sha256.clone())
            } else {
                self.backup.read(&original.path)
            };
            match source {
                Err(error) if error.kind() == ErrorKind::Interrupted => return Err(cancelled()),
                Err(error) => {
                    self.outcome.miss(&original.path, Reason::NotCopied, error);
                    self.outcome.safe_count -= usize::from(!is_copy_good);
                }
                Ok(source) if source == known.sha256 && is_copy_good => {}
                Ok(source) => {
                    self.outcome.safe_count -= 1;
                    if source == known.sha256 {
                        self.outcome.repaired_count += 1;
                    } else if look_of(&original.path) == Some(original.look) {
                        self.outcome.suspect(&original.path);
                    }
                    if is_copy_good {
                        loose.add(&key, &known, path, false);
                    }
                    self.manifest.files.remove(&key);
                    pending.push((key, original.clone()));
                }
            }
            self.advance(&original);
        }
        Ok(())
    }

    // Copies

    /// Brings a photo that is only in the cloud too, when the person wants it.
    fn bring_from_anywhere(
        &mut self,
        key: &str,
        original: &Original,
        loose: &mut LooseCopies,
    ) -> Result<(), Failure> {
        if !is_only_in_cloud(&original.path) {
            return self.bring(key, original, loose);
        }
        if !self.includes_cloud {
            return Err(Failure::File(Reason::OnlyInCloud, String::new()));
        }
        // Reading it downloads it. Copying first could copy the empty file.
        let brought = match self.backup.read(&original.path) {
            Ok(_) => self.bring(key, original, loose),
            Err(error) => Err(self.failure(original, error)),
        };
        if let Err(error) = cloud::free_space(&original.path) {
            // The next ones could fill this computer.
            eprintln!("{} still takes space: {error}", original.path.display());
            self.includes_cloud = false;
        }
        brought
    }

    /// Gives an original its copy: the one it already had elsewhere, or a new one.
    fn bring(
        &mut self,
        key: &str,
        original: &Original,
        loose: &mut LooseCopies,
    ) -> Result<(), Failure> {
        let target = self.root.join(key);
        let candidates = loose.by_look.get(&original.look).cloned().unwrap_or_default();
        let has_file = look_of(&target).is_some_and(|(size, _)| size == original.look.0);
        let needs_content = has_file || candidates.iter().any(|index| !loose.all[*index].is_settled);
        if needs_content {
            let sha256 = self.backup.read(&original.path).map_err(|error| self.failure(original, error))?;
            let is_same = |index: &usize| {
                let copy = &loose.all[*index];
                !copy.is_settled && copy.sha256 == sha256
            };
            let own = loose.by_place.get(&name_key(key)).copied();
            // On most disks, `A.jpg` also opens `a.jpg`. That copy still has to change its name.
            let has_own_name = own.is_none_or(|index| loose.all[index].key == key);
            if has_file && has_own_name && self.backup.read(&target).is_ok_and(|copy| copy == sha256) {
                // An interrupted run made it, or only the date of the original changed.
                if let Some(index) = own {
                    loose.all[index].is_settled = true;
                }
                self.remember(key, original, sha256);
                return Ok(());
            }
            if let Some(index) = candidates.iter().copied().find(is_same) {
                self.move_copy(index, &target, loose).map_err(|e| self.failure(original, e))?;
                self.outcome.moved_count += 1;
                self.remember(key, original, sha256);
                return Ok(());
            }
        }

        let copied = TemporaryFile::beside(&self.root.join(PARTIAL).join("copy"));
        let sha256 = self
            .copy_and_compare(original, copied.path())
            .map_err(|error| self.failure(original, error))?;
        let placed = self
            .clear(&target, loose)
            .and_then(|()| self.make_parent(&target))
            .and_then(|()| rename_without_replacing(copied.path(), &target));
        placed.map_err(|error| self.failure(original, error))?;
        self.outcome.copied_count += 1;
        self.remember(key, original, sha256);
        Ok(())
    }

    /// Copies a file, then reads both again. Returns what they contain.
    fn copy_and_compare(&self, original: &Original, copy: &Path) -> io::Result<String> {
        disk::copy(&original.path, copy)?;
        let sha256 = self.backup.read(copy)?;
        if self.backup.read(&original.path)? != sha256 {
            return Err(io::Error::new(ErrorKind::InvalidData, "the copy is not the same"));
        }
        Ok(sha256)
    }

    fn move_copy(&mut self, index: usize, target: &Path, loose: &mut LooseCopies) -> io::Result<()> {
        // The place can be taken by the copy of another photo, or by this one under another case.
        self.clear(target, loose)?;
        self.make_parent(target)?;
        let copy = &mut loose.all[index];
        rename_without_replacing(&copy.path, target)?;
        copy.is_settled = true;
        if copy.path == self.root.join(&copy.key) {
            self.manifest.files.remove(&copy.key);
        } else {
            // It was only on its way through the earlier versions.
            self.outcome.archived_count -= 1;
        }
        let left = copy.path.clone();
        self.remove_empty_folders(&left);
        Ok(())
    }

    /// Frees a place. The file that was there goes to the earlier versions.
    fn clear(&mut self, target: &Path, loose: &mut LooseCopies) -> io::Result<()> {
        if target.symlink_metadata().is_err() {
            return Ok(());
        }
        let relative = target.strip_prefix(&self.root).unwrap_or(target).to_path_buf();
        let place = self.archive.join(&relative);
        let part = |part: Option<&std::ffi::OsStr>| {
            part.map(|part| part.to_string_lossy().into_owned()).unwrap_or_default()
        };
        let folder = place.parent().unwrap_or(&self.archive);
        let free = first_path(folder, &part(place.file_stem()), &part(place.extension()), |path| {
            path.symlink_metadata().is_err()
        });
        self.make_parent(&free)?;
        rename_without_replacing(target, &free)?;
        self.outcome.archived_count += 1;
        let key = key_of(&relative);
        if let Some(index) = loose.by_place.get(&name_key(&key)) {
            let copy = &mut loose.all[*index];
            if !copy.is_settled {
                self.manifest.files.remove(&copy.key);
                copy.path = free;
            }
        }
        Ok(())
    }

    fn archive_what_is_gone(&mut self, loose: &mut LooseCopies) -> io::Result<()> {
        for index in 0..loose.all.len() {
            let copy = &loose.all[index];
            let path = self.root.join(&copy.key);
            if copy.is_settled || !copy.is_gone || copy.path != path {
                continue;
            }
            self.clear(&path, loose)?;
            self.remove_empty_folders(&path);
        }
        // The next run empties it anyway.
        let _ = fs::remove_dir_all(self.root.join(PARTIAL));
        Ok(())
    }

    fn remember(&mut self, key: &str, original: &Original, sha256: String) {
        let (size, modified_ns) = original.look;
        self.manifest.files.insert(key.to_string(), Copy { size, modified_ns, sha256 });
    }

    fn make_parent(&self, path: &Path) -> io::Result<()> {
        make_parent_inside(&self.root, path)
    }

    /// Only an empty folder can be removed this way.
    fn remove_empty_folders(&self, path: &Path) {
        let folders = path.ancestors().skip(1).take_while(|folder| *folder != self.root);
        for folder in folders {
            if fs::remove_dir(folder).is_err() {
                break;
            }
        }
    }

    // Reading, progress and problems

    fn failure(&self, original: &Original, error: io::Error) -> Failure {
        if error.kind() == ErrorKind::Interrupted {
            let (stop, detail) = cancelled();
            return Failure::Run(stop, detail);
        }
        let (stop, detail) = self.explain(&error);
        if stop != Stop::Failed {
            return Failure::Run(stop, detail);
        }
        let is_same = look_of(&original.path) == Some(original.look);
        let reason = if is_same { Reason::NotCopied } else { Reason::ChangedMeanwhile };
        Failure::File(reason, detail)
    }

    fn explain(&self, error: &io::Error) -> (Stop, String) {
        let stop = match error.kind() {
            ErrorKind::StorageFull | ErrorKind::QuotaExceeded => Stop::DiskFull,
            // The place where the system shows a disk can stay a moment after the disk left.
            _ if !self.root.is_dir() => Stop::Disconnected,
            _ => Stop::Failed,
        };
        (stop, error.to_string())
    }

    fn stop_if_asked(&self) -> Result<(), (Stop, String)> {
        if self.backup.is_asked_to_stop() { Err(cancelled()) } else { Ok(()) }
    }

    fn show(&self, original: &Original) {
        self.backup.show(&original.path);
    }

    fn advance(&self, original: &Original) {
        self.backup.report(|progress| {
            progress.done_count += 1;
            progress.done_bytes += original.look.0;
        });
    }

    /// A power cut must not make the next run start over.
    fn save_sometimes(&mut self) {
        if self.saved_at.elapsed() > SAVE_EVERY {
            if let Err(error) = self.store.save(&self.manifest) {
                eprintln!("The list of the copies was not saved: {error}");
            }
            self.saved_at = Instant::now();
        }
    }
}

/// The date and the time of this computer. SQLite knows its time zone on every system.
fn local_time() -> Option<String> {
    let database = rusqlite::Connection::open_in_memory().ok()?;
    database.query_row("SELECT datetime('now', 'localtime')", [], |row| row.get(0)).ok()
}

fn cancelled() -> (Stop, String) {
    (Stop::Cancelled, String::new())
}

/// The disk can leave at any time. Its folder must not be made again somewhere else.
pub(super) fn make_parent_inside(root: &Path, path: &Path) -> io::Result<()> {
    let folders = path.ancestors().skip(1).take_while(|folder| *folder != root);
    let missing: Vec<_> = folders.take_while(|folder| !folder.is_dir()).collect();
    for folder in missing.into_iter().rev() {
        fs::create_dir(folder)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_that_only_differ_by_their_case_stay_apart() {
        let original = |path: &str| (path.to_string(), Original { path: path.into(), look: (1, 1) });
        let files = ["P/A.jpg", "P/a (2).JPG", "P/a.jpg", "P/b.jpg", "p/B.jpg"].map(original);
        let found = with_distinct_names(files.into());
        let found: Vec<(&str, &str)> =
            found.iter().map(|(key, original)| (key.as_str(), original.path.to_str().unwrap())).collect();
        let expected = [
            ("P/A.jpg", "P/A.jpg"),
            ("P/a (2).JPG", "P/a (2).JPG"),
            ("P/a (3).jpg", "P/a.jpg"),
            ("P/b.jpg", "P/b.jpg"),
            ("p/B (2).jpg", "p/B.jpg"),
        ];
        assert_eq!(found, expected);
    }
}
