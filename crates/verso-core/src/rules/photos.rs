//! What a person does with chosen photos: rename one, move them, or put them in the trash.

use super::batch::{keep_protected, RenameBatch};
use super::files::read_folder;
use super::model::{rule_for_folder, FolderRule, RecordKind};
use super::problem::Problem;
use super::{lock, RuleBook};
use crate::naming::{new_folder_name, same_name, split_extension, text::with_extension};
use crate::safe_file::free_path;
use crate::sidecar::{self, rename_photo};
use crate::system_trash;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

fn name_of(path: &Path) -> String {
    path.file_name().unwrap_or_default().to_string_lossy().to_string()
}

impl RuleBook {
    /// Runs an action on the photos that are in a watched folder, unless originals are protected.
    fn act_on_photos(
        &self,
        paths: &[PathBuf],
        mut action: impl FnMut(&mut RenameBatch, &FolderRule, &Path) -> Result<(), Problem>,
    ) -> Option<RenameBatch> {
        if self.refuse_when_locked().is_some() {
            return None;
        }
        self.report(None);
        let rules = self.read(|state| state.rules.clone());
        let mut batch = RenameBatch::new();
        for path in paths {
            let rule = path.parent().and_then(|folder| rule_for_folder(&rules, folder));
            let Some((rule, _)) = rule.filter(|_| path.is_file()) else {
                batch.problem.get_or_insert(Problem::PhotoMissing { name: name_of(path) });
                continue;
            };
            if let Err(problem) = action(&mut batch, rule, path) {
                batch.problem.get_or_insert(problem);
            }
        }
        Some(batch)
    }

    /// Gives a photo the name a person typed. Its extension stays the same.
    pub fn rename_photo(&self, path: &Path, typed: &str) {
        let _action = lock(&self.actions);
        let batch = self.act_on_photos(&[path.to_path_buf()], |batch, rule, path| {
            let name = name_of(path);
            let (_, extension) = split_extension(&name);
            let (typed_stem, typed_extension) = split_extension(typed.trim());
            let repeats_extension =
                !extension.is_empty() && typed_extension.eq_ignore_ascii_case(extension);
            let stem = new_folder_name(if repeats_extension { typed_stem } else { typed }, false);
            if stem.is_empty() {
                return Err(Problem::NameNotUsable { name: typed.to_string() });
            }
            let new_name = with_extension(&stem, extension);
            let target = path.with_file_name(&new_name);
            if new_name == name {
                return Ok(());
            }
            if !same_name(&new_name, &name) && target.symlink_metadata().is_ok() {
                return Err(Problem::NameTaken { name: new_name });
            }
            rename_photo(path, &target)
                .map_err(|error| Problem::NotRenamed { name, detail: error.to_string() })?;
            batch.remember(rule, path, &target, RecordKind::Rename);
            Ok(())
        });
        let Some(batch) = batch else { return };
        self.commit(batch, |state, records| {
            keep_protected(state, records);
            for record in records {
                // The next scan must not number a name that the person chose.
                state.protect_chosen_name(record);
            }
        });
    }

    /// Moves photos to a folder of the same watched folder. They get its next numbers, as if they
    /// had just arrived there.
    pub fn move_photos(&self, rule_id: &str, paths: &[PathBuf], relative: &str) {
        let _action = lock(&self.actions);
        let target = self.rule(rule_id).map(|rule| (rule.folder(relative), rule));
        let Some((folder, target)) = target.filter(|(folder, _)| folder.is_dir()) else {
            self.report(Some(Problem::FolderMissing { name: relative.to_string() }));
            return;
        };
        let mut arrived = HashSet::new();
        let batch = self.act_on_photos(paths, |batch, _, path| {
            if path.parent() == Some(folder.as_path()) {
                return Ok(());
            }
            let name = name_of(path);
            let (stem, extension) = split_extension(&name);
            let to = free_path(&folder, stem, extension);
            rename_photo(path, &to)
                .map_err(|error| Problem::NotMoved { name, detail: error.to_string() })?;
            arrived.insert(name_of(&to));
            batch.remember(&target, path, &to, RecordKind::Move);
            Ok(())
        });
        let Some(mut batch) = batch else { return };
        if target.numbers(relative) && !self.read(|state| state.is_globally_paused) {
            let names = read_folder(&folder).unwrap_or_default();
            let others = names.iter().filter(|name| !arrived.contains(*name));
            for plan in target.numbering(relative, &names).numbering.plan(&names, others) {
                batch.number_moved(&folder, plan);
            }
        }
        self.commit(batch, |_, _| {});
    }

    /// Puts photos in the trash of the system, from where they can come back.
    pub fn trash_photos(&self, paths: &[PathBuf]) {
        let _action = lock(&self.actions);
        let batch = self.act_on_photos(paths, |batch, rule, path| {
            let put = |file: &Path| {
                system_trash::put(file)
                    .map_err(|detail| Problem::NotTrashed { name: name_of(file), detail })
            };
            let sidecar = sidecar::existing(path);
            let trashed = put(path)?;
            let sidecar = sidecar.map(|file| put(&file).map(|trashed| (file, trashed))).transpose();
            // The photo comes last: the latest record is the one that the person sees first.
            // Without its place in the trash, only the system can bring a file back.
            if let Ok(Some((file, Some(trashed)))) = &sidecar {
                batch.remember(rule, file, trashed, RecordKind::Trash);
            }
            if let Some(trashed) = trashed {
                batch.remember(rule, path, &trashed, RecordKind::Trash);
            }
            sidecar.map(drop)
        });
        if let Some(batch) = batch {
            self.commit(batch, |_, _| {});
        }
    }
}
