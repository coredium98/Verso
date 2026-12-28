//! The renames of one action.

use super::model::{AppState, FolderRule, RecordKind, RenameRecord};
use super::problem::Problem;
use super::timestamp::{now, unique_id};
use crate::naming::PlannedRename;
use crate::safe_file::rename_without_replacing;
use std::path::Path;

/// Files renamed together, which are also undone together.
pub struct RenameBatch {
    id: String,
    timestamp: String,
    pub records: Vec<RenameRecord>,
    /// The first rename that failed. The others are still done.
    pub problem: Option<Problem>,
}

impl RenameBatch {
    pub fn new() -> Self {
        Self {
            id: unique_id("batch"),
            timestamp: now(),
            records: Vec::new(),
            problem: None,
        }
    }

    pub fn rename(&mut self, rule: &FolderRule, relative: &str, plan: PlannedRename) {
        let folder = rule.folder(relative);
        let original = folder.join(&plan.original_filename);
        if original.symlink_metadata().is_err() {
            return;
        }
        if let Err(error) = rename_without_replacing(&original, &folder.join(&plan.new_filename)) {
            self.problem.get_or_insert(Problem::NotRenamed {
                name: plan.original_filename,
                detail: error.to_string(),
            });
            return;
        }
        let record = self.remember(rule, &original, &folder.join(&plan.new_filename), RecordKind::Rename);
        record.applied_prefix = plan.prefix;
        record.sequence_number = plan.sequence_number;
    }

    /// Keeps in the history a file that already has its new place.
    pub fn remember(
        &mut self,
        rule: &FolderRule,
        from: &Path,
        to: &Path,
        kind: RecordKind,
    ) -> &mut RenameRecord {
        let folder = |path: &Path| path.parent().unwrap_or(path).to_string_lossy().to_string();
        let name = |path: &Path| path.file_name().unwrap_or_default().to_string_lossy().to_string();
        let (previous, current) = (folder(from), folder(to));
        self.records.push(RenameRecord {
            id: unique_id("act"),
            rule_id: rule.id.clone(),
            kind,
            original_directory: (previous != current).then_some(previous),
            directory_path: current,
            original_filename: name(from),
            new_filename: name(to),
            applied_prefix: String::new(),
            sequence_number: 0,
            timestamp: self.timestamp.clone(),
            batch_id: Some(self.id.clone()),
        });
        let latest = self.records.len() - 1;
        &mut self.records[latest]
    }

    /// Numbers a file that this action just moved. One undo then reverts both.
    pub fn number_moved(&mut self, folder: &Path, plan: PlannedRename) {
        let moved = |record: &&mut RenameRecord| record.new_filename == plan.original_filename;
        let Some(record) = self.records.iter_mut().find(moved) else {
            return;
        };
        let (from, to) = (folder.join(&plan.original_filename), folder.join(&plan.new_filename));
        match rename_without_replacing(&from, &to) {
            Ok(()) => {
                record.new_filename = plan.new_filename;
                record.applied_prefix = plan.prefix;
                record.sequence_number = plan.sequence_number;
            }
            Err(error) => {
                let detail = error.to_string();
                self.problem.get_or_insert(Problem::NotRenamed { name: plan.original_filename, detail });
            }
        }
    }
}

/// Files protected from numbering stay protected under their new name.
pub fn keep_protected(state: &mut AppState, records: &[RenameRecord]) {
    for record in records {
        let Some(rule) = state.rule_mut(&record.rule_id) else {
            continue;
        };
        if let Some(relative) = rule.relative_path(Path::new(&record.directory_path)) {
            let new = Some(record.new_filename.as_str());
            rule.rename_protected(&relative, &record.original_filename, new);
        }
    }
}
