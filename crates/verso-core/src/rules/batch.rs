//! The renames of one action.

use super::model::{AppState, FolderRule, RenameRecord};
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
        self.records.push(RenameRecord {
            id: unique_id("act"),
            rule_id: rule.id.clone(),
            directory_path: folder.to_string_lossy().to_string(),
            original_filename: plan.original_filename,
            new_filename: plan.new_filename,
            applied_prefix: plan.prefix,
            sequence_number: plan.sequence_number,
            timestamp: self.timestamp.clone(),
            batch_id: Some(self.id.clone()),
        });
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
