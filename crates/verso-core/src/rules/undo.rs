//! Puts files back under their previous names, and under the new ones again.

use super::merge::{first_failure, join_albums, leave_albums};
use super::model::{RecordKind, RenameRecord};
use super::problem::Problem;
use super::timestamp::iso_timestamp;
use super::{lock, RuleBook};
use crate::metadata_engine::FileOutcome;
use crate::naming::same_name;
use crate::safe_file::{self, rename_without_replacing};
use crate::sidecar::{free_path, rename_photo};
use crate::system_trash;
use std::collections::HashSet;
use std::fs;
use std::path::Path;

/// The previous folder can be gone, and another file can have the previous name since. What was done
/// is undone anyway: the folder comes back, and the file gets a free name beside the other one.
fn restore(mut record: RenameRecord, comes_back: impl Fn(&Path) -> bool) -> Result<RenameRecord, Problem> {
    let current = record.current_path();
    let name = record.new_filename.clone();
    let is_folder = record.kind == RecordKind::Folder && current.is_dir();
    if !is_folder && !current.is_file() {
        return Err(if record.kind == RecordKind::Trash {
            Problem::NotInTrash { name: record.original_filename.clone() }
        } else {
            Problem::UndoFileMissing { name }
        });
    }
    let is_other_place = record.original_directory.is_some()
        || !same_name(&record.new_filename, &record.original_filename);
    let folder = record.original_folder().to_path_buf();
    if !folder.is_dir() && comes_back(&folder) {
        // The move below says what is wrong.
        let _ = fs::create_dir_all(&folder);
    }
    if is_other_place && record.original_path().symlink_metadata().is_ok() {
        let previous = &record.original_filename;
        let free = if is_folder { safe_file::free_path(&folder, previous, "") } else { free_path(&folder, previous) };
        record.original_filename = free.file_name().unwrap_or_default().to_string_lossy().to_string();
    }
    let original = record.original_path();
    // In the trash, a file that followed its photo has a record of its own.
    let rename =
        if is_folder || record.kind == RecordKind::Trash { rename_without_replacing } else { rename_photo };
    rename(&current, &original)
        .map_err(|error| Problem::NotUndone { name, detail: error.to_string() })?;
    if record.kind == RecordKind::Trash {
        system_trash::forget(&current);
    }
    Ok(record)
}

/// Does a rename again. A file that goes back to the trash can have another place there.
fn redo(mut record: RenameRecord) -> Result<Option<RenameRecord>, Problem> {
    let (original, current) = (record.original_path(), record.current_path());
    let name = record.original_filename.clone();
    if record.kind == RecordKind::Folder && original.is_dir() {
        return rename_without_replacing(&original, &current)
            .map(|()| Some(record))
            .map_err(|error| Problem::NotRedone { name, detail: error.to_string() });
    }
    if !original.is_file() {
        return Err(Problem::RedoFileMissing { name });
    }
    if record.kind == RecordKind::Trash {
        let trashed = system_trash::put(&original)
            .map_err(|detail| Problem::NotTrashed { name, detail })?;
        return Ok(trashed.and_then(|path| {
            record.directory_path = path.parent()?.to_string_lossy().to_string();
            record.new_filename = path.file_name()?.to_string_lossy().to_string();
            Some(record)
        }));
    }
    let is_other_place = record.original_directory.is_some()
        || !same_name(&record.new_filename, &record.original_filename);
    if is_other_place && current.symlink_metadata().is_ok() {
        return Err(Problem::RedoNameTaken { name: record.new_filename });
    }
    rename_photo(&original, &current)
        .map_err(|error| Problem::NotRedone { name, detail: error.to_string() })?;
    Ok(Some(record))
}

impl RuleBook {
    pub(super) fn undo_latest_action(&self) {
        let _action = lock(&self.actions);
        let action = self.read(|state| state.latest_action());
        let Some(timestamp) = action.first().map(|record| record.timestamp.clone()) else { return };
        let (count, name) = (action.len(), action[0].batch_id.clone());
        let mut restored = self.undo(action);
        if restored.is_empty() {
            return;
        }
        let is_whole = restored.len() == count;
        restored.reverse();
        self.library.forget_undone(|started_at| iso_timestamp(started_at as i64) < timestamp);
        // While a copy is still away, the photo that stayed is the only one with its details.
        if is_whole && self.library.is_latest_action(name.as_deref()) {
            let failure = first_failure(&self.library.undo_latest(|photo| self.is_away(photo)));
            self.report_any(failure.map(|(name, detail)| Problem::NotUndone { name, detail }));
        }
        self.update(|state| {
            state.forget_undone_before(&timestamp);
            state.undone.push(restored);
        });
        self.forget_undone_lists_before(&timestamp);
    }

    /// Reverts the latest change inside photos. Refused when the originals are protected.
    pub fn undo_metadata(&self) -> Result<Vec<FileOutcome>, String> {
        self.edit_photos(|library| {
            if let Some(started_at) = library.latest_action_at() {
                let timestamp = iso_timestamp(started_at as i64);
                self.update(|state| state.forget_undone_before(&timestamp));
                self.forget_undone_lists_before(&timestamp);
            }
            library.undo_latest(|photo| self.is_away(photo))
        })
    }

    /// Does again the latest change inside photos that was undone.
    pub fn redo_metadata(&self) -> Result<Vec<FileOutcome>, String> {
        self.edit_photos(|library| library.redo_latest(|photo| self.is_away(photo)))
    }

    /// Gives files again the names that were undone last. Only what was done again is then undone.
    pub(super) fn redo_latest_rename(&self) {
        let _action = lock(&self.actions);
        if self.refuse_when_locked().is_some() {
            return;
        }
        let Some(mut action) = self.read(|state| state.undone.last().cloned()) else { return };
        if self.library.is_undone_action(action.first().and_then(|record| record.batch_id.as_deref())) {
            // Without its details in the photo that stays, no copy leaves again.
            if let Some((name, detail)) = first_failure(&self.library.redo_latest(|photo| self.is_away(photo))) {
                self.report(Some(Problem::NotRedone { name, detail }));
                return;
            }
        }
        self.update(|state| join_albums(state, &mut action));
        let (mut problem, mut redone, mut left) = (None, Vec::new(), Vec::new());
        for record in action {
            match redo(record.clone()) {
                Ok(done) => redone.extend(done),
                Err(found) => {
                    problem.get_or_insert(found);
                    left.push(record);
                }
            }
        }
        self.report(problem);
        let moves: Vec<_> = redone.iter().map(|r| (r.original_path(), r.current_path())).collect();
        let is_folder = |record: &&RenameRecord| record.kind == RecordKind::Folder;
        let folders: Vec<_> =
            redone.iter().filter(is_folder).map(|r| (r.original_path(), r.current_path())).collect();
        self.follow_renames(&moves);
        self.update(|state| {
            state.undone.pop();
            if !left.is_empty() && redone.is_empty() {
                state.undone.push(left);
            }
            redone.iter().for_each(|record| state.protect_redone(record));
            state.remember(redone);
        });
        self.follow_moved_folders(&folders);
    }

    fn forget_undone(&self) {
        self.library.forget_undone(|_| true);
        self.update(|state| {
            state.undone.clear();
            state.undone_lists.clear();
        });
    }

    /// Undoes one rename, or the latest one without an id.
    pub fn undo_rename(&self, record_id: Option<&str>) {
        let _action = lock(&self.actions);
        // The actions after it stay, so nothing that was undone before can follow them.
        self.forget_undone();
        let record = self.read(|state| {
            let mut records = state.recent_activity.iter();
            records.find(|record| record_id.is_none_or(|id| record.id == id)).cloned()
        });
        self.undo(record.into_iter().collect());
    }

    /// The latest record comes first, so a file renamed twice goes back step by step.
    /// Answers the ones that have their previous name.
    fn undo(&self, records: Vec<RenameRecord>) -> Vec<RenameRecord> {
        if self.refuse_when_locked().is_some() || records.is_empty() {
            return Vec::new();
        }
        let mut problem = None;
        let mut restored = Vec::new();
        let mut gone = HashSet::new();
        let mut folders = Vec::new();
        for mut record in records {
            record.follow_moved_folders(&folders);
            let (id, place) = (record.id.clone(), record.original_path());
            match restore(record, |folder| self.belongs_here(folder)) {
                Ok(record) => {
                    if record.kind == RecordKind::Folder {
                        folders.push((record.current_path(), record.original_path()));
                    }
                    restored.push(record);
                }
                Err(found) => {
                    let is_gone = matches!(found, Problem::UndoFileMissing { .. } | Problem::NotInTrash { .. });
                    if is_gone && !self.is_away(&place) {
                        gone.insert(id);
                    }
                    problem.get_or_insert(found);
                }
            }
        }
        self.report(problem);
        // Said once: a file that is gone must not keep the actions before it from being undone.
        if !gone.is_empty() {
            self.update(|state| state.recent_activity.retain(|record| !gone.contains(&record.id)));
        }
        if restored.is_empty() {
            return restored;
        }
        let moves: Vec<_> = restored.iter().map(|r| (r.current_path(), r.original_path())).collect();
        self.follow_renames(&moves);
        self.follow_moved_folders(&folders);
        self.update(|state| {
            let done: HashSet<&str> = restored.iter().map(|record| record.id.as_str()).collect();
            state.recent_activity.retain(|record| !done.contains(record.id.as_str()));
            leave_albums(state, &restored);
            for record in &restored {
                // The next scan must not number the file again.
                state.protect_restored(record);
            }
        });
        restored
    }
}
