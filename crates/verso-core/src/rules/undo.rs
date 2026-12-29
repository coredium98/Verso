//! Puts files back under their previous names.

use super::model::{RecordKind, RenameRecord};
use super::problem::Problem;
use super::{lock, RuleBook};
use crate::naming::same_name;
use crate::safe_file::rename_without_replacing;
use crate::sidecar::rename_photo;
use crate::system_trash;
use std::collections::HashSet;

fn restore(record: &RenameRecord) -> Result<(), Problem> {
    let (current, original) = (record.current_path(), record.original_path());
    let name = record.new_filename.clone();
    if !current.is_file() {
        return Err(if record.kind == RecordKind::Trash {
            Problem::NotInTrash { name: record.original_filename.clone() }
        } else {
            Problem::UndoFileMissing { name }
        });
    }
    let is_other_place = record.original_directory.is_some()
        || !same_name(&record.new_filename, &record.original_filename);
    if is_other_place && original.symlink_metadata().is_ok() {
        return Err(Problem::UndoNameTaken { name: record.original_filename.clone() });
    }
    // In the trash, a file that followed its photo has a record of its own.
    let rename =
        if record.kind == RecordKind::Trash { rename_without_replacing } else { rename_photo };
    rename(&current, &original)
        .map_err(|error| Problem::NotUndone { name, detail: error.to_string() })?;
    if record.kind == RecordKind::Trash {
        system_trash::forget(&current);
    }
    Ok(())
}

impl RuleBook {
    /// When the latest rename was done, to compare it with changes of another kind.
    pub(super) fn latest_rename_at(&self) -> Option<String> {
        self.read(|state| state.recent_activity.first().map(|record| record.timestamp.clone()))
    }

    pub fn undo_latest_action(&self) {
        let _action = lock(&self.actions);
        self.undo(self.read(|state| state.latest_action()));
    }

    /// Undoes one rename, or the latest one without an id.
    pub fn undo_rename(&self, record_id: Option<&str>) {
        let _action = lock(&self.actions);
        let record = self.read(|state| {
            let mut records = state.recent_activity.iter();
            records.find(|record| record_id.is_none_or(|id| record.id == id)).cloned()
        });
        self.undo(record.into_iter().collect());
    }

    /// The latest record comes first, so a file renamed twice goes back step by step.
    fn undo(&self, records: Vec<RenameRecord>) {
        if self.refuse_when_locked().is_some() || records.is_empty() {
            return;
        }
        let mut problem = None;
        let mut restored = Vec::new();
        for record in records {
            match restore(&record) {
                Ok(()) => restored.push(record),
                Err(found) => {
                    problem.get_or_insert(found);
                }
            }
        }
        self.report(problem);
        if restored.is_empty() {
            return;
        }
        let moves: Vec<_> = restored.iter().map(|r| (r.current_path(), r.original_path())).collect();
        self.follow_renames(&moves);
        self.update(|state| {
            let done: HashSet<&str> = restored.iter().map(|record| record.id.as_str()).collect();
            state.recent_activity.retain(|record| !done.contains(record.id.as_str()));
            for record in &restored {
                // The next scan must not number the file again.
                state.protect_restored(record);
            }
        });
    }
}
