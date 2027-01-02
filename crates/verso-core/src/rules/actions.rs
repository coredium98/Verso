//! Renames asked by the person. Each one is planned the same way for its preview.

use super::batch::{keep_protected, RenameBatch};
use super::files::read_folder;
use super::model::{FolderRule, RecordKind};
use super::problem::Problem;
use super::{lock, RuleBook};
use crate::naming::{
    capitalize_first_letter, is_camera_name, new_folder_name, plan_combine_series, plan_matching_capitals,
    plan_rename_series, plan_space_cleanup, same_text, PlannedRename, SeriesTarget, SpaceCleanup,
    SpaceIssues,
};
use crate::safe_file::rename_without_replacing;
use serde::Deserialize;
use std::fs;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SeriesMode {
    Rename,
    Combine,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeriesRequest {
    #[serde(rename = "ruleID")]
    pub rule_id: String,
    pub relative_subfolder_path: String,
    pub mode: SeriesMode,
    pub source_prefix: Option<String>,
    pub source_separator: Option<String>,
    pub target_prefix: String,
}

/// What an action does in one folder.
pub struct FolderPlan<T> {
    pub relative: String,
    pub items: Vec<T>,
}

/// One folder whose name gets a capital, and its files that start with that name.
pub struct CapitalPlan {
    pub relative: String,
    pub name: String,
    pub new_name: String,
    pub files: Vec<(String, String)>,
}

impl CapitalPlan {
    pub fn renames_folder(&self) -> bool {
        !same_text(&self.name, &self.new_name)
    }
}

/// A rename without a number. `reason` takes the place of the prefix in the history.
fn without_number(old: String, new: String, reason: &str) -> PlannedRename {
    PlannedRename {
        original_filename: old,
        new_filename: new,
        prefix: reason.to_string(),
        sequence_number: 0,
    }
}

impl RuleBook {
    fn plan_folders<T>(
        &self,
        rule: &FolderRule,
        folders: Vec<String>,
        plan: impl Fn(&str, &[String]) -> Vec<T>,
    ) -> Vec<FolderPlan<T>> {
        let plans = folders.into_iter().map(|relative| {
            let names = read_folder(&rule.folder(&relative)).unwrap_or_default();
            FolderPlan { items: plan(&relative, &names), relative }
        });
        plans.filter(|plan| !plan.items.is_empty()).collect()
    }

    pub(super) fn plan_spaces(
        &self,
        rule: &FolderRule,
        only: Option<&str>,
        issues: &SpaceIssues,
    ) -> Vec<FolderPlan<SpaceCleanup>> {
        let folders = if only.is_some_and(|relative| !relative.is_empty()) {
            self.folders_of(rule, only)
        } else {
            let subfolders = self.subfolders_of(rule.root(), rule.include_nested_subfolders);
            [String::new()].into_iter().chain(subfolders).collect()
        };
        self.plan_folders(rule, folders, |_, names| plan_space_cleanup(names, issues))
    }

    pub fn clean_spaces(&self, rule_id: &str, only: Option<&str>, issues: &SpaceIssues) {
        self.act(rule_id, |rule| {
            let mut batch = RenameBatch::new();
            for plan in self.plan_spaces(rule, only, issues) {
                for item in plan.items {
                    let (old, new) = (item.original_filename, item.cleaned_filename);
                    batch.rename(rule, &plan.relative, without_number(old, new, "trim"));
                }
            }
            self.commit(batch, keep_protected);
        });
    }

    pub(super) fn plan_numbers(
        &self,
        rule: &FolderRule,
        only: Option<&str>,
        only_camera_names: bool,
    ) -> Vec<FolderPlan<PlannedRename>> {
        let mut folders = self.folders_of(rule, only);
        folders.retain(|relative| rule.can_number(relative));
        self.plan_folders(rule, folders, |relative, names| {
            let chosen = names.iter().filter(|name| only_camera_names && !is_camera_name(name));
            rule.numbering(relative, names).numbering.plan(names, chosen)
        })
    }

    /// Also numbers the files that were there before the folder was watched.
    pub fn number_existing(&self, rule_id: &str, only: Option<&str>, only_camera_names: bool) {
        self.act(rule_id, |rule| {
            let mut batch = RenameBatch::new();
            for plan in self.plan_numbers(rule, only, only_camera_names) {
                for rename in plan.items {
                    batch.rename(rule, &plan.relative, rename);
                }
            }
            self.commit(batch, keep_protected);
        });
    }

    pub(super) fn plan_series(&self, rule: &FolderRule, request: &SeriesRequest) -> Vec<PlannedRename> {
        let target = SeriesTarget::new(
            &request.target_prefix,
            &rule.separator,
            rule.zero_pad_digits,
            rule.lowercase_extension,
        );
        let (Some(target), Some(relative)) = (target, series_folder(request)) else {
            return Vec::new();
        };
        let folder = rule.folder(relative);
        let names = read_folder(&folder).unwrap_or_default();
        match request.mode {
            SeriesMode::Rename => {
                let prefix = request.source_prefix.as_deref().unwrap_or_default();
                let separator = request.source_separator.as_deref().unwrap_or(&rule.separator);
                plan_rename_series(&names, prefix, separator, &target)
            }
            SeriesMode::Combine => {
                let name = folder.file_name().unwrap_or_default().to_string_lossy();
                plan_combine_series(&names, &name, rule.media_filter, &target)
            }
        }
    }

    pub fn change_series(&self, request: &SeriesRequest) {
        self.act(&request.rule_id, |rule| {
            let relative = request.relative_subfolder_path.as_str();
            let mut batch = RenameBatch::new();
            for rename in self.plan_series(rule, request) {
                batch.rename(rule, relative, rename);
            }
            self.commit(batch, |state, records| {
                keep_protected(state, records);
                if let Some(rule) = state.rule_mut(&request.rule_id) {
                    rule.use_prefix(relative, &records[0].applied_prefix);
                }
            });
        });
    }

    /// The deepest folders first, so the paths of the others stay valid.
    pub(super) fn plan_capitals(&self, rule: &FolderRule) -> Vec<CapitalPlan> {
        let mut folders = self.subfolders_of(rule.root(), rule.include_nested_subfolders);
        folders.sort_by_key(|relative| std::cmp::Reverse(relative.matches('/').count()));
        let plans = folders.into_iter().map(|relative| {
            let name = relative.rsplit('/').next().unwrap_or(&relative).to_string();
            let new_name = capitalize_first_letter(&name);
            let names = read_folder(&rule.folder(&relative)).unwrap_or_default();
            let files = plan_matching_capitals(&names, &name, &new_name);
            CapitalPlan { relative, name, new_name, files }
        });
        plans.filter(|plan| plan.renames_folder() || !plan.files.is_empty()).collect()
    }

    pub fn capitalize_folders(&self, rule_id: &str, sync_filenames: bool) {
        self.act(rule_id, |rule| {
            let mut batch = RenameBatch::new();
            let mut moves = Vec::new();
            let mut problem = None;
            for plan in self.plan_capitals(rule) {
                if sync_filenames || !plan.renames_folder() {
                    for (old, new) in &plan.files {
                        let rename = without_number(old.clone(), new.clone(), &plan.new_name);
                        batch.rename(rule, &plan.relative, rename);
                    }
                }
                if !plan.renames_folder() {
                    continue;
                }
                let from = rule.folder(&plan.relative);
                let to = from.with_file_name(&plan.new_name);
                match rename_without_replacing(&from, &to) {
                    Ok(()) => moves.push((from, to)),
                    Err(error) => {
                        let detail = error.to_string();
                        problem.get_or_insert(Problem::NotRenamed { name: plan.name, detail });
                    }
                }
            }
            for (from, to) in &moves {
                batch.remember(rule, from, to, RecordKind::Folder);
            }
            self.commit(batch, keep_protected);
            self.follow_moved_folders(&moves);
            self.report_any(problem);
        });
    }

    pub fn create_subfolder(&self, rule_id: &str, typed_name: &str) {
        let _action = lock(&self.actions);
        let Some(rule) = self.rule(rule_id) else {
            return;
        };
        let name = new_folder_name(typed_name, rule.auto_normalize_subfolders);
        if name.is_empty() {
            return;
        }
        let folder = rule.root().join(&name);
        self.report(if folder.exists() {
            Some(Problem::FolderExists { name })
        } else {
            let created = fs::create_dir(&folder).err();
            created.map(|error| Problem::FolderNotCreated { name, detail: error.to_string() })
        });
    }

    /// Runs an action that renames originals, unless the person protected them.
    pub(super) fn act(&self, rule_id: &str, action: impl FnOnce(&FolderRule)) {
        let _action = lock(&self.actions);
        if self.refuse_when_locked().is_some() {
            return;
        }
        if let Some(rule) = self.rule(rule_id) {
            action(&rule);
        }
    }
}

fn series_folder(request: &SeriesRequest) -> Option<&str> {
    let relative = request.relative_subfolder_path.as_str();
    (relative.is_empty() || crate::safe_file::stays_inside(relative)).then_some(relative)
}
