//! Sorts and numbers the photos that arrive in watched folders.

use super::batch::RenameBatch;
use super::files::{read_folder, settled};
use super::model::{moved, rule_for_folder, FolderRule, RecordKind, RenameRecord};
use super::timestamp::now_ms;
use super::{iso_timestamp, lock, RuleBook};
use crate::naming::{is_same_shot, is_unfinished, normalize_folder_name, plan_inbox, same_text, split_extension, RuleTargetMode};
use crate::safe_file::{free_path, rename_without_replacing};
use crate::sidecar::rename_photo;
use std::cmp::Reverse;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

const PARTNER_DELAY_MS: i64 = 10 * 60 * 1000;

/// The root of these rules only receives photos, which then go to a subfolder.
fn is_inbox(rule: &FolderRule, relative: &str) -> bool {
    rule.target_mode == RuleTargetMode::Subfolders && relative.is_empty()
}

impl RuleBook {
    /// Sorts and numbers everything that is waiting in a watched folder, even during a pause.
    pub fn scan_rule(&self, id: &str) {
        let _action = lock(&self.actions);
        if self.refuse_when_locked().is_some() {
            return;
        }
        let Some(rule) = self.rule(id) else {
            return;
        };
        let subfolders = self.folders_of(&rule, None);
        let folders = subfolders.iter().map(|relative| rule.folder(relative));
        let folders: Vec<PathBuf> = folders.chain([rule.root().to_path_buf()]).collect();
        self.follow_names_given_elsewhere(&folders);
        // A folder with a new name already has its settings there.
        self.sort_and_number(folders);
    }

    /// The caller holds the `actions` lock.
    /// Answers which of these folders still have unfinished files.
    pub(super) fn sort_and_number(&self, folders: Vec<PathBuf>) -> Vec<PathBuf> {
        self.sort_and_number_with(RenameBatch::new(), folders)
    }

    /// Also numbers the files that `batch` just brought there. One undo reverts both.
    pub(super) fn sort_and_number_with(&self, mut batch: RenameBatch, folders: Vec<PathBuf>) -> Vec<PathBuf> {
        let folders = self.normalize_folder_names(folders);
        let rules = self.read(|state| state.rules.clone());
        let mut to_number: Vec<(&FolderRule, String)> = Vec::new();
        let mut routes: Vec<(&FolderRule, String, String)> = Vec::new();
        let mut waiting: Vec<PathBuf> = Vec::new();
        let mut unfinished: Vec<PathBuf> = Vec::new();

        for folder in folders {
            let Some((rule, relative)) = rule_for_folder(&rules, &folder) else {
                continue;
            };
            let Ok(names) = read_folder(&folder) else {
                continue;
            };
            // A place that the person chose for good does not depend on the numbers.
            if is_inbox(rule, &relative) {
                // A photo that was there first, or that an undo brought back, only moves when asked.
                for (name, target) in self.plan_inbox(rule, &names).routes {
                    waiting.push(folder.join(&name));
                    routes.push((rule, name, target));
                }
            } else if rule.numbers(&relative) {
                let numbering = rule.numbering(&relative, &names).numbering;
                let protected = rule.protected_files(&relative).into_iter().flatten();
                let files = numbering.unnumbered(&names, protected);
                waiting.extend(files.into_iter().map(|name| folder.join(name)));
                to_number.push((rule, relative));
            } else {
                continue;
            }
            if names.iter().any(|name| is_unfinished(name)) {
                unfinished.push(folder);
            }
        }

        let mut ready = settled(waiting.clone());
        let late = waiting.iter().filter(|file| !ready.contains(*file) && file.exists());
        unfinished.extend(late.filter_map(|file| file.parent()).map(Path::to_path_buf));
        unfinished.sort_unstable();
        unfinished.dedup();
        for (rule, name, target) in routes {
            let from = rule.root().join(&name);
            let folder = rule.folder(&target);
            if !ready.contains(&from) || !folder.is_dir() {
                continue;
            }
            let (stem, extension) = split_extension(&name);
            let to = free_path(&folder, stem, extension);
            if rename_photo(&from, &to).is_ok() {
                batch.remember(rule, &from, &to, RecordKind::Move);
                ready.insert(to);
                if rule.numbers(&target) {
                    to_number.push((rule, target));
                }
            }
        }
        self.number_ready_files(batch, &to_number, &ready);
        unfinished
    }

    /// `batch` holds the files that just came there.
    fn number_ready_files(
        &self,
        mut batch: RenameBatch,
        folders: &[(&FolderRule, String)],
        ready: &HashSet<PathBuf>,
    ) {
        let arrived: HashSet<PathBuf> = batch.records.iter().map(RenameRecord::current_path).collect();
        let mut done = HashSet::new();
        for (rule, relative) in folders {
            let folder = rule.folder(relative);
            if !done.insert(folder.clone()) {
                continue;
            }
            let names = read_folder(&folder).unwrap_or_default();
            let numbering = rule.numbering(relative, &names).numbering;
            let protected = rule.protected_files(relative).into_iter().flatten();
            let not_ready = names.iter().filter(|name| !ready.contains(&folder.join(name)));
            let not_ready: Vec<&String> = not_ready.collect();
            let partner = |name: &str| self.number_of_partner(&folder, &numbering.prefix, name);
            for rename in numbering.plan_beside(&names, not_ready.into_iter().chain(protected), partner) {
                if arrived.contains(&folder.join(&rename.original_filename)) {
                    batch.number_moved(&folder, rename);
                } else {
                    batch.rename(rule, relative, rename);
                }
            }
        }
        self.commit(batch, |_, _| {});
    }

    /// The RAW photo can come a few seconds after its JPEG. Much later, the camera started to count
    /// again, and it is another shot.
    fn number_of_partner(&self, folder: &Path, prefix: &str, name: &str) -> Option<u64> {
        let earliest = iso_timestamp(now_ms() - PARTNER_DELAY_MS);
        self.read(|state| {
            let mut recent = state.recent_activity.iter().take_while(|record| record.timestamp >= earliest);
            let partner = recent.find(|record| {
                record.applied_prefix == prefix
                    && Path::new(&record.directory_path) == folder
                    && is_same_shot(&record.original_filename, name)
                    && record.current_path().is_file()
            });
            partner.map(|record| record.sequence_number).filter(|number| *number > 0)
        })
    }

    /// Gives new subfolders a clean name. Returns the folders at their new places.
    fn normalize_folder_names(&self, mut folders: Vec<PathBuf>) -> Vec<PathBuf> {
        // The deepest first, so the paths of the others stay valid.
        folders.sort_by_cached_key(|folder| (Reverse(folder.components().count()), folder.clone()));
        let rules = self.read(|state| state.rules.clone());
        let mut moves = Vec::new();
        for folder in &folders {
            let Some((rule, relative)) = rule_for_folder(&rules, folder) else {
                continue;
            };
            let applies = rule.is_enabled
                && rule.auto_normalize_subfolders
                && rule.target_mode == RuleTargetMode::Subfolders
                && !relative.is_empty();
            let Some(name) = folder.file_name().and_then(|name| name.to_str()) else {
                continue;
            };
            let clean = normalize_folder_name(name);
            if !applies || same_text(&clean, name) {
                continue;
            }
            let target = folder.with_file_name(clean);
            if rename_without_replacing(folder, &target).is_ok() {
                moves.push((folder.clone(), target));
            }
        }
        self.follow_moved_folders(&moves);
        folders.iter().map(|folder| moved(folder, &moves)).collect()
    }

    /// The files directly in a watched folder that wait for a subfolder.
    pub(super) fn plan_inbox(&self, rule: &FolderRule, names: &[String]) -> crate::naming::InboxPlan {
        plan_inbox(
            names,
            &self.subfolders_of(rule.root(), rule.include_nested_subfolders),
            &rule.saved_inbox_routes,
            &rule.ignored_root_prefixes,
            rule.media_filter,
            !rule.is_enabled,
            |name| rule.is_protected("", name),
        )
    }
}
