//! The only code that writes metadata into photos, on every platform.
//!
//! A write never touches the original file: ExifTool edits a copy, the copy is read back and
//! compared with the request, and only then does it replace the original.

mod error;
mod facts;
mod journal;
mod session;
mod tags;

pub use error::{EditError, ErrorCode};
pub use session::ExifToolCommand;

use crate::crop::Framing;
use crate::metadata::{MediaMetadataDTO, MediaMetadataPatch};
use crate::safe_file::{self, TemporaryFile};
use crate::sidecar;
use journal::{GroupWriter, JournalEntry, History};
use serde::Serialize;
use serde_json::Value;
use session::{ExifToolOutput, ExifToolSession};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use tags::{is_blank, ContainerSupport, TagMap, TagValue};

const MAX_PARALLEL_SESSIONS: usize = 4;
const FILES_PER_SESSION: usize = 8;
const FILES_PER_READ: usize = 50;

/// A sidecar that says nothing yet.
const EMPTY_SIDECAR: &str = concat!(
    "<?xpacket begin=\"\u{feff}\" id=\"W5M0MpCehiHzreSzNTczkc9d\"?>\n",
    "<x:xmpmeta xmlns:x=\"adobe:ns:meta/\">",
    "<rdf:RDF xmlns:rdf=\"http://www.w3.org/1999/02/22-rdf-syntax-ns#\"/>",
    "</x:xmpmeta>\n<?xpacket end=\"w\"?>",
);

/// One photo and the change it should receive.
#[derive(Debug, Clone)]
pub struct MetadataEdit {
    pub path: PathBuf,
    pub patch: MediaMetadataPatch,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileOutcome {
    pub path: PathBuf,
    pub error: Option<EditError>,
}

/// Files that were really changed.
pub fn changed_paths(outcomes: &[FileOutcome]) -> Vec<&Path> {
    let changed = outcomes.iter().filter(|outcome| outcome.error.is_none());
    changed.map(|outcome| outcome.path.as_path()).collect()
}

pub struct MetadataEngine {
    command: Option<ExifToolCommand>,
    journal: Mutex<History>,
    /// Renames reported while the history was busy. They are applied before its next use.
    pending_renames: Mutex<Vec<(PathBuf, PathBuf)>>,
    idle_sessions: Mutex<Vec<ExifToolSession>>,
}

impl MetadataEngine {
    pub fn new(command: Option<ExifToolCommand>, undo_directory: PathBuf) -> Self {
        Self {
            command,
            journal: Mutex::new(History::new(undo_directory)),
            pending_renames: Mutex::new(Vec::new()),
            idle_sessions: Mutex::new(Vec::new()),
        }
    }

    pub fn is_available(&self) -> bool {
        self.command.is_some()
    }

    pub fn can_undo(&self) -> bool {
        !lock(&self.journal).done.is_empty()
    }

    /// When the latest action that can be undone started, in Unix milliseconds.
    pub fn latest_action_at(&self) -> Option<u64> {
        lock(&self.journal).done.latest_started_at()
    }

    /// When the action that can be done again started, in Unix milliseconds.
    pub fn undone_at(&self) -> Option<u64> {
        lock(&self.journal).next_undone().map(|group| group.started_at())
    }

    /// The name that the latest action got from the one who asked for it.
    pub fn latest_action_name(&self) -> Option<String> {
        lock(&self.journal).done.latest_group().map(|group| group.name().to_string())
    }

    /// The name of the action that can be done again.
    pub fn undone_name(&self) -> Option<String> {
        lock(&self.journal).next_undone().map(|group| group.name().to_string())
    }

    /// Forgets some of the undone actions. Their start is in Unix milliseconds.
    pub fn forget_undone(&self, is_old: impl Fn(u64) -> bool) {
        lock(&self.journal).undone.forget(is_old);
    }

    /// Applies every edit. Edits that share `group_id` with the latest action are undone with it.
    pub fn apply(&self, edits: &[MetadataEdit], group_id: &str) -> Vec<FileOutcome> {
        self.write_group(edits, group_id, |edit| {
            (&edit.path, Change::Patch(&edit.patch))
        })
    }

    /// Rotates photos through their orientation tag, without re-encoding them.
    pub fn rotate(
        &self,
        paths: &[PathBuf],
        degrees_clockwise: i64,
        group_id: &str,
    ) -> Vec<FileOutcome> {
        self.write_group(paths, group_id, |path| {
            (path, Change::Rotate(degrees_clockwise))
        })
    }

    /// True when the next action to undo, or to redo, only turned photos.
    pub fn is_rotation(&self, is_undo: bool) -> bool {
        let journal = lock(&self.journal);
        let group = if is_undo { journal.done.latest_group() } else { journal.next_undone() };
        let entry = group.and_then(|group| group.entries.into_iter().next());
        entry.is_some_and(|entry| tags::is_rotation(&entry.after))
    }

    /// Reverts the latest action. A photo that is gone, or that another program changed since, leaves
    /// the history: it must not keep the actions before it from being undone. `is_away` says which
    /// photos are only missing with their disk.
    pub fn undo_latest(&self, is_away: impl Fn(&Path) -> bool) -> Vec<FileOutcome> {
        let journal = lock(&self.journal);
        self.apply_pending_renames(&journal);
        let Some(group) = journal.done.latest_group() else {
            return Vec::new();
        };
        self.restore_group(&merge_entries(&group.entries), is_away, |restored, remaining| {
            journal.remember_undone(&group, restored)?;
            journal.done.finish(&group, remaining)
        })
    }

    /// Does again what was undone last. Photos that changed since stay as they are.
    pub fn redo_latest(&self, is_away: impl Fn(&Path) -> bool) -> Vec<FileOutcome> {
        let journal = lock(&self.journal);
        self.apply_pending_renames(&journal);
        let Some(group) = journal.next_undone() else {
            return Vec::new();
        };
        let turned = |entry: &JournalEntry| JournalEntry {
            before: entry.after.clone(),
            after: entry.before.clone(),
            ..entry.clone()
        };
        let all = |entries: &[JournalEntry]| entries.iter().map(turned).collect::<Vec<_>>();
        self.restore_group(&all(&merge_entries(&group.entries)), is_away, |restored, remaining| {
            journal.done.add(&group, &all(restored))?;
            journal.undone.finish(&group, &all(remaining))
        })
    }

    /// Puts back what photos had before, then saves which ones have it, and which ones can still get
    /// it later.
    fn restore_group(
        &self,
        entries: &[JournalEntry],
        is_away: impl Fn(&Path) -> bool,
        save: impl FnOnce(&[JournalEntry], &[JournalEntry]) -> Result<(), EditError>,
    ) -> Vec<FileOutcome> {
        let results = self.run_parallel(entries, FILES_PER_SESSION, |session, entry| {
            self.restore(session, entry)
        });
        let can_wait = |entry: &JournalEntry, error: &EditError| match error.code {
            ErrorCode::FileMissing => is_away(&entry.path),
            ErrorCode::ChangedElsewhere => false,
            _ => true,
        };
        let (mut restored, mut remaining) = (Vec::new(), Vec::new());
        for (entry, result) in entries.iter().zip(&results) {
            match result {
                Ok(()) => restored.push(entry.clone()),
                Err(error) if can_wait(entry, error) => remaining.push(entry.clone()),
                Err(_) => {}
            }
        }
        let saved = save(&restored, &remaining);
        entries
            .iter()
            .zip(results)
            .map(|(entry, result)| FileOutcome {
                path: entry.path.clone(),
                error: result.err().or_else(|| saved.clone().err()),
            })
            .collect()
    }

    /// Completes `items` with everything their files say: date, place, caption, people and faces.
    /// Items whose file cannot be read are left as they are.
    pub fn describe(&self, items: &mut [MediaMetadataDTO]) {
        let chunks: Vec<Mutex<&mut [MediaMetadataDTO]>> =
            items.chunks_mut(FILES_PER_READ).map(Mutex::new).collect();
        self.run_parallel(&chunks, 1, |session, chunk| {
            let mut chunk = lock(chunk);
            let paths: Vec<PathBuf> = chunk.iter().map(|i| PathBuf::from(&i.file_path)).collect();
            let found = read_with_sidecars(session, &paths)?;
            for (item, tags) in chunk.iter_mut().zip(found) {
                if let Some(tags) = tags {
                    tags::describe(&tags, item);
                    item.metadata_loaded = true;
                }
            }
            Ok(())
        });
    }

    /// Keeps undo working after Verso renames or moves files. Never waits for a running batch.
    pub fn follow_renames(&self, renames: &[(PathBuf, PathBuf)]) {
        lock(&self.pending_renames).extend_from_slice(renames);
        if let Ok(journal) = self.journal.try_lock() {
            self.apply_pending_renames(&journal);
        }
    }

    fn apply_pending_renames(&self, journal: &History) {
        let renames = std::mem::take(&mut *lock(&self.pending_renames));
        journal.follow_renames(&renames);
    }

    /// Gives a file the date of its photo, so that folders sorted by date follow the photos.
    /// A photo without a complete date keeps the date of the file.
    pub fn align_file_date(&self, path: &Path) -> Result<(), EditError> {
        self.run_parallel(&[path], 1, |session, path| {
            let mut args: Vec<String> =
                ["-m", "-charset", "filename=utf8"].map(String::from).into();
            let dates: &[&str] =
                if cfg!(windows) { &["FileModifyDate", "FileCreateDate"] } else { &["FileModifyDate"] };
            // The last tag that exists wins.
            for source in ["IPTC:DateCreated", "XMP:DateCreated", "DateTimeOriginal"] {
                args.extend(dates.iter().map(|date| format!("-{date}<{source}")));
            }
            if let Some(sidecar) = sidecar::existing(path) {
                args.extend(["-TagsFromFile".into(), path_argument(&sidecar)?]);
                for source in ["XMP-exif:DateTimeOriginal", "XMP-photoshop:DateCreated"] {
                    args.extend(dates.iter().map(|date| format!("-{date}<{source}")));
                }
            }
            args.push(path_argument(path)?);
            session.execute(&args).map(drop)
        })
        .remove(0)
    }

    /// Copies the metadata of `source` to an upright picture exported from it.
    pub fn copy_metadata(&self, source: &Path, exported: &Path) -> Result<(), EditError> {
        let job = (source, exported);
        self.run_parallel(&[job], 1, |session, (source, exported)| {
            let args = [
                "-overwrite_original".into(),
                "-m".into(),
                "-n".into(),
                "-charset".into(),
                "filename=utf8".into(),
                "-TagsFromFile".into(),
                path_argument(source)?,
                "-all:all".into(),
                "-IFD0:Orientation=1".into(),
                "-XMP-tiff:Orientation=".into(),
                "-IFD1:all=".into(),
                // The exported picture can be turned or smaller. Its real size is in its header.
                "-ExifIFD:ExifImageWidth=".into(),
                "-ExifIFD:ExifImageHeight=".into(),
                "-XMP-exif:ExifImageWidth=".into(),
                "-XMP-exif:ExifImageHeight=".into(),
                "-XMP-tiff:ImageWidth=".into(),
                "-XMP-tiff:ImageHeight=".into(),
                path_argument(exported)?,
            ];
            let output = session.execute(&args)?;
            if !output.stdout.contains("1 image files updated") {
                return Err(failure(
                    ErrorCode::WriteFailed,
                    "The metadata could not be copied",
                    &output,
                ));
            }
            write_sidecar_into(session, source, exported)
        })
        .remove(0)
    }

    /// Follows a crop in the details of the cropped copy.
    pub fn follow_framing(&self, copy: &Path, framing: &Framing) -> Result<(), EditError> {
        self.run_parallel(&[copy], 1, |session, copy| {
            let support = support_for(copy);
            let before = read_tags(session, copy, &tags::tags_for_framing(support))?;
            let mut plan = tags::plan_framing(framing, &before, support)?;
            plan.retain(|tag, value| before.get(tag).unwrap_or(&TagValue::Absent) != value);
            if plan.is_empty() {
                return Ok(());
            }
            replace_verified(session, copy, &plan, || Ok(()))
        })
        .remove(0)
    }

    /// Puts what the sidecar of `source` says inside a picture exported from it.
    pub fn copy_sidecar_into(&self, source: &Path, exported: &Path) -> Result<(), EditError> {
        let job = (source, exported);
        self.run_parallel(&[job], 1, |session, (source, exported)| {
            write_sidecar_into(session, source, exported)
        })
        .remove(0)
    }

    fn write_group<T: Sync>(
        &self,
        items: &[T],
        group_id: &str,
        describe: impl Fn(&T) -> (&PathBuf, Change<'_>) + Sync,
    ) -> Vec<FileOutcome> {
        if items.is_empty() {
            return Vec::new();
        }
        let journal = lock(&self.journal);
        self.apply_pending_renames(&journal);
        let writer = match journal.done.open_group(group_id) {
            Ok(writer) => Mutex::new(writer),
            Err(error) => {
                return items
                    .iter()
                    .map(|item| FileOutcome {
                        path: describe(item).0.clone(),
                        error: Some(error.clone()),
                    })
                    .collect()
            }
        };
        // Two edits of the same photo must not race, so repeated paths run after the others.
        let mut seen = HashSet::new();
        let (first, repeated): (Vec<_>, Vec<_>) = items
            .iter()
            .map(&describe)
            .partition(|(path, _)| seen.insert((*path).clone()));
        let write = |session: &mut ExifToolSession, (path, change): &(&PathBuf, Change<'_>)| {
            self.write(session, path, change, &writer)
        };
        let mut outcomes = Vec::with_capacity(items.len());
        let first_results = self.run_parallel(&first, FILES_PER_SESSION, write);
        let repeated_results: Vec<_> = repeated
            .iter()
            .flat_map(|item| self.run_parallel(std::slice::from_ref(item), 1, write))
            .collect();
        for ((path, _), result) in first
            .into_iter()
            .zip(first_results)
            .chain(repeated.into_iter().zip(repeated_results))
        {
            outcomes.push(FileOutcome {
                path: path.clone(),
                error: result.err(),
            });
        }
        if let Ok(writer) = writer.into_inner() {
            writer.discard_if_empty();
        }
        outcomes
    }

    fn write(
        &self,
        session: &mut ExifToolSession,
        path: &Path,
        change: &Change<'_>,
        writer: &Mutex<GroupWriter>,
    ) -> Result<(), EditError> {
        // Turning a photo changes the photo itself: other programs would show it as it was.
        let sidecar = match change {
            Change::Patch(_) => sidecar::path_of(path),
            Change::Rotate(_) => None,
        };
        let support =
            if sidecar.is_some() { ContainerSupport::SIDECAR } else { support_for(path) };
        let touched = match change {
            Change::Patch(patch) => tags::tags_for_patch(patch, support),
            Change::Rotate(_) => tags::rotation_tags(support),
        };
        if touched.is_empty() {
            return Ok(());
        }
        let embedded = match &sidecar {
            Some(_) => read_tags(session, path, &facts::related(&touched))?,
            None => read_tags(session, path, &touched)?,
        };
        let (before, known) = match &sidecar {
            Some(sidecar) => {
                let before = read_sidecar(session, sidecar, &touched)?;
                let known = facts::overlay(&embedded, &before);
                (before, known)
            }
            None => (embedded.clone(), embedded.clone()),
        };
        let mut after = match change {
            Change::Patch(patch) => tags::plan_patch(patch, &known, support)?,
            Change::Rotate(degrees) => tags::plan_rotation(*degrees, &known, support)?,
        };
        if sidecar.is_some() {
            facts::answer_blanks(&mut after, &embedded);
        }
        let changed: TagMap = after
            .into_iter()
            .filter(|(tag, value)| {
                let current = before.get(tag).unwrap_or(&TagValue::Absent);
                let answers_nothing = is_blank(value) && *value != TagValue::Absent;
                let is_new_answer =
                    sidecar.is_some() && answers_nothing && *current == TagValue::Absent;
                current != value && (is_new_answer || !(is_blank(current) && is_blank(value)))
            })
            .collect();
        if changed.is_empty() {
            return Ok(());
        }
        let entry = JournalEntry {
            path: path.to_path_buf(),
            in_sidecar: sidecar.is_some(),
            before: changed
                .keys()
                .map(|tag| {
                    let value = before.get(tag).cloned().unwrap_or(TagValue::Absent);
                    (tag.clone(), value)
                })
                .collect(),
            after: changed.clone(),
        };
        let target = sidecar.as_deref().unwrap_or(path);
        replace_verified(session, target, &changed, || lock(writer).record(&entry))
    }

    fn restore(
        &self,
        session: &mut ExifToolSession,
        entry: &JournalEntry,
    ) -> Result<(), EditError> {
        let touched: Vec<&str> = entry.before.keys().map(String::as_str).collect();
        let sidecar = sidecar::path_of(&entry.path).filter(|_| entry.in_sidecar);
        let current = match &sidecar {
            Some(sidecar) => read_sidecar(session, sidecar, &touched)?,
            None => read_tags(session, &entry.path, &touched)?,
        };
        let holds = |state: &TagMap| {
            state.iter().all(|(tag, value)| {
                tags::values_match(tag, value, current.get(tag).unwrap_or(&TagValue::Absent))
            })
        };
        // The entry is written before the photo, so an interrupted batch may not have changed it.
        if holds(&entry.before) {
            return Ok(());
        }
        if !holds(&entry.after) {
            return Err(EditError::new(
                ErrorCode::ChangedElsewhere,
                "The photo was changed by another program since",
            ));
        }
        let target = sidecar.as_deref().unwrap_or(&entry.path);
        replace_verified(session, target, &entry.before, || Ok(()))?;
        match sidecar {
            Some(sidecar) => remove_when_empty(session, &sidecar),
            None => Ok(()),
        }
    }

    /// Runs `work` on every item with a few ExifTool processes, keeping the input order.
    fn run_parallel<T: Sync>(
        &self,
        items: &[T],
        items_per_session: usize,
        work: impl Fn(&mut ExifToolSession, &T) -> Result<(), EditError> + Sync,
    ) -> Vec<Result<(), EditError>> {
        let Some(command) = &self.command else {
            return items
                .iter()
                .map(|_| {
                    let detail = "ExifTool is missing from this installation";
                    Err(EditError::new(ErrorCode::ToolMissing, detail))
                })
                .collect();
        };
        let workers = items
            .len()
            .div_ceil(items_per_session)
            .clamp(1, MAX_PARALLEL_SESSIONS);
        let next = AtomicUsize::new(0);
        let results: Vec<Mutex<Result<(), EditError>>> =
            items.iter().map(|_| Mutex::new(Ok(()))).collect();
        std::thread::scope(|scope| {
            for _ in 0..workers {
                scope.spawn(|| {
                    let mut session = lock(&self.idle_sessions).pop();
                    loop {
                        let index = next.fetch_add(1, Ordering::Relaxed);
                        let Some(item) = items.get(index) else { break };
                        let result = match session.take() {
                            Some(session) => Ok(session),
                            None => ExifToolSession::start(command),
                        }
                        .and_then(|mut active| {
                            let result = work(&mut active, item);
                            // A failed request can leave the pipes out of step: start afresh.
                            if result.is_ok() {
                                session = Some(active);
                            }
                            result
                        });
                        *lock(&results[index]) = result;
                    }
                    // One warm process is enough for the next single edit.
                    if let Some(session) = session {
                        let mut idle = lock(&self.idle_sessions);
                        if idle.is_empty() {
                            idle.push(session);
                        }
                    }
                });
            }
        });
        results
            .into_iter()
            .map(|result| result.into_inner().unwrap_or_else(|e| e.into_inner()))
            .collect()
    }
}

enum Change<'a> {
    Patch(&'a MediaMetadataPatch),
    Rotate(i64),
}

fn lock<T>(mutex: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn support_for(path: &Path) -> ContainerSupport {
    ContainerSupport::for_extension(path.extension().and_then(|e| e.to_str()).unwrap_or(""))
}

/// Joins several edits of one photo: the oldest value before, the newest value after.
fn merge_entries(entries: &[JournalEntry]) -> Vec<JournalEntry> {
    let mut merged: Vec<JournalEntry> = Vec::new();
    for entry in entries {
        let is_same_file =
            |kept: &&mut JournalEntry| kept.path == entry.path && kept.in_sidecar == entry.in_sidecar;
        match merged.iter_mut().find(is_same_file) {
            Some(kept) => {
                for (tag, value) in &entry.before {
                    kept.before
                        .entry(tag.clone())
                        .or_insert_with(|| value.clone());
                }
                kept.after.extend(entry.after.clone());
            }
            None => merged.push(entry.clone()),
        }
    }
    merged
}

fn path_argument(path: &Path) -> Result<String, EditError> {
    if !path.is_absolute() {
        return Err(EditError::new(
            ErrorCode::InvalidValue,
            "The path is not absolute",
        ));
    }
    path.to_str()
        .map(safe_file::without_verbatim_prefix)
        .ok_or_else(|| EditError::new(ErrorCode::InvalidValue, "The path is not valid Unicode"))
}

fn read_tags(
    session: &mut ExifToolSession,
    path: &Path,
    requested: &[&str],
) -> Result<TagMap, EditError> {
    if !path.is_file() {
        return Err(EditError::new(ErrorCode::FileMissing, "File not found"));
    }
    read_many(session, &[path.to_path_buf()], requested)?
        .remove(0)
        .ok_or_else(|| EditError::new(ErrorCode::FileUnreadable, "ExifTool cannot read this file"))
}

/// Reads the same tags from several files, returning `None` for the files ExifTool rejects.
fn read_many(
    session: &mut ExifToolSession,
    paths: &[PathBuf],
    requested: &[&str],
) -> Result<Vec<Option<TagMap>>, EditError> {
    let mut args: Vec<String> = [
        "-j",
        "-a",
        "-G1",
        "-n",
        "-struct",
        "-api",
        "StructFormat=JSONQ",
        // Cameras write the date of a film in universal time. Photos say the time of the place.
        "-api",
        "QuickTimeUTC=1",
        "-charset",
        "filename=utf8",
    ]
    .map(String::from)
    .to_vec();
    args.extend(
        requested
            .iter()
            .map(|tag| format!("-{}", tags::reading_name(tag))),
    );
    let names: Vec<Option<String>> = paths.iter().map(|path| path_argument(path).ok()).collect();
    args.extend(names.iter().flatten().cloned());
    let output = session.execute(&args)?;
    let parsed: Vec<Value> = if output.stdout.trim().is_empty() {
        Vec::new()
    } else {
        serde_json::from_str(output.stdout.trim()).map_err(|_| {
            failure(
                ErrorCode::FileUnreadable,
                "ExifTool cannot read this file",
                &output,
            )
        })?
    };
    // ExifTool always reports forward slashes, including on Windows.
    let by_name: HashMap<String, &Value> = parsed
        .iter()
        .filter_map(|object| Some((object.get("SourceFile")?.as_str()?.to_string(), object)))
        .collect();
    Ok(names
        .into_iter()
        .map(|name| {
            let name = name?;
            let reported = if cfg!(windows) {
                name.replace('\\', "/")
            } else {
                name
            };
            by_name
                .get(&reported)
                .map(|object| tags::parse_tags(object, requested))
        })
        .collect())
}

/// Everything these photos say, with their sidecars.
fn read_with_sidecars(
    session: &mut ExifToolSession,
    photos: &[PathBuf],
) -> Result<Vec<Option<TagMap>>, EditError> {
    let mut found = read_many(session, photos, tags::DETAIL_TAGS)?;
    let (positions, sidecars): (Vec<usize>, Vec<PathBuf>) = photos
        .iter()
        .enumerate()
        .filter_map(|(position, photo)| Some((position, sidecar::existing(photo)?)))
        .unzip();
    if !sidecars.is_empty() {
        let said = read_many(session, &sidecars, tags::DETAIL_TAGS)?;
        for (position, said) in positions.into_iter().zip(said) {
            if let (Some(embedded), Some(said)) = (&mut found[position], said) {
                *embedded = facts::overlay(embedded, &said);
            }
        }
    }
    Ok(found)
}

/// A sidecar that does not exist yet says nothing.
fn read_sidecar(
    session: &mut ExifToolSession,
    sidecar: &Path,
    requested: &[&str],
) -> Result<TagMap, EditError> {
    if sidecar.symlink_metadata().is_ok() {
        return read_tags(session, sidecar, requested);
    }
    Ok(requested.iter().map(|tag| (tag.to_string(), TagValue::Absent)).collect())
}

fn write_sidecar_into(
    session: &mut ExifToolSession,
    source: &Path,
    exported: &Path,
) -> Result<(), EditError> {
    if sidecar::existing(source).is_none() {
        return Ok(());
    }
    let known = read_with_sidecars(session, &[source.to_path_buf()])?.remove(0);
    let known = known
        .ok_or_else(|| EditError::new(ErrorCode::FileUnreadable, "ExifTool cannot read this file"))?;
    let patch = tags::as_patch(&known);
    let support = support_for(exported);
    let touched = tags::tags_for_patch(&patch, support);
    let before = read_tags(session, exported, &touched)?;
    let plan = tags::plan_patch(&patch, &before, support)?;
    replace_verified(session, exported, &plan, || Ok(()))
}

/// Undoing the first change of a RAW photo leaves no file behind.
fn remove_when_empty(session: &mut ExifToolSession, sidecar: &Path) -> Result<(), EditError> {
    let args = ["-j", "-G1", "-charset", "filename=utf8", "-XMP:all"].map(String::from);
    let args: Vec<String> = args.into_iter().chain([path_argument(sidecar)?]).collect();
    let output = session.execute(&args)?;
    let found: Vec<serde_json::Map<String, Value>> =
        serde_json::from_str(output.stdout.trim()).unwrap_or_default();
    let is_empty = found.first().is_some_and(|tags| {
        tags.keys().all(|tag| matches!(tag.as_str(), "SourceFile" | "XMP-x:XMPToolkit"))
    });
    if is_empty { fs::remove_file(sidecar).map_err(write_failed) } else { Ok(()) }
}

/// Edits a copy, checks it, records the undo entry, then replaces the original. A sidecar that
/// does not exist yet is created.
fn replace_verified(
    session: &mut ExifToolSession,
    path: &Path,
    values: &TagMap,
    record_undo: impl FnOnce() -> Result<(), EditError>,
) -> Result<(), EditError> {
    // Replacing a link by a file would detach it from the photo it points to.
    let resolved;
    let path = if path.is_symlink() {
        resolved = safe_file::canonical(path).map_err(missing)?;
        &resolved
    } else {
        path
    };
    let is_new = path.extension().is_some_and(|extension| extension == "xmp")
        && path.symlink_metadata().is_err();
    let original = if is_new { None } else { Some(fs::metadata(path).map_err(missing)?) };
    if original.as_ref().is_some_and(safe_file::is_locked) {
        return Err(EditError::new(
            ErrorCode::FileLocked,
            "The file is locked or read-only",
        ));
    }
    let copy = TemporaryFile::beside(path);
    if is_new {
        fs::write(copy.path(), EMPTY_SIDECAR).map_err(write_failed)?;
    } else {
        // `fs::copy` keeps permissions and, on macOS, extended attributes such as Finder tags.
        fs::copy(path, copy.path()).map_err(write_failed)?;
    }

    let mut args: Vec<String> = [
        "-n",
        "-m",
        "-struct",
        "-overwrite_original_in_place",
        "-charset",
        "filename=utf8",
    ]
    .map(String::from)
    .to_vec();
    args.extend(tags::assignment_arguments(values));
    args.push(path_argument(copy.path())?);
    let output = session.execute(&args)?;

    let touched: Vec<&str> = values.keys().map(String::as_str).collect();
    let written = read_tags(session, copy.path(), &touched)?;
    if let Some((tag, _)) = values.iter().find(|(tag, expected)| {
        !tags::values_match(
            tag,
            expected,
            written.get(*tag).unwrap_or(&TagValue::Absent),
        )
    }) {
        let summary = format!("{tag} was not written correctly");
        return Err(failure(ErrorCode::VerificationFailed, &summary, &output));
    }

    let changed = || EditError::new(ErrorCode::ChangedElsewhere, "The file changed during the edit");
    if let Some(original) = &original {
        let current = fs::metadata(path).map_err(missing)?;
        if current.len() != original.len() || current.modified().ok() != original.modified().ok() {
            return Err(changed());
        }
        safe_file::keep_creation_date(original, copy.path());
    } else if path.symlink_metadata().is_ok() {
        return Err(changed());
    }
    record_undo()?;
    copy.replace(path).map_err(write_failed)
}

fn missing(error: std::io::Error) -> EditError {
    EditError::new(ErrorCode::FileMissing, error.to_string())
}

fn write_failed(error: std::io::Error) -> EditError {
    EditError::new(ErrorCode::WriteFailed, error.to_string())
}

fn failure(code: ErrorCode, summary: &str, output: &ExifToolOutput) -> EditError {
    let mut lines = output.stderr.lines().filter(|line| !line.trim().is_empty());
    let first = lines.clone().next();
    let detail = match lines.find(|line| line.starts_with("Error")).or(first) {
        Some(cause) => format!("{summary} ({})", cause.trim()),
        None => summary.to_string(),
    };
    EditError::new(code, detail)
}

#[cfg(test)]
mod tests;
