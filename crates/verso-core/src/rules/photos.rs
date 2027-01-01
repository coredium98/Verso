//! What a person does with chosen photos: rename one, move them, or put them in the trash.

use super::batch::{keep_protected, put_in_trash, RenameBatch};
use super::files::read_folder;
use super::model::{rule_for_folder, FolderRule, RecordKind};
use super::problem::Problem;
use super::{lock, RuleBook};
use crate::naming::{new_folder_name, same_name, split_extension, text::with_extension};
use crate::sidecar::{free_path, rename_photo};
use crate::voice;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

pub(super) fn name_of(path: &Path) -> String {
    path.file_name().unwrap_or_default().to_string_lossy().to_string()
}

impl RuleBook {
    /// Starts an action on photos, unless originals are protected.
    fn start_on_photos(
        &self,
        paths: &[PathBuf],
        action: impl FnMut(&mut RenameBatch, &FolderRule, &Path) -> Result<(), Problem>,
    ) -> Option<RenameBatch> {
        if self.refuse_when_locked().is_some() {
            return None;
        }
        self.report(None);
        Some(self.act_on_photos(RenameBatch::new(), paths, action))
    }

    /// Runs an action on the photos that are in a watched folder.
    pub(super) fn act_on_photos(
        &self,
        mut batch: RenameBatch,
        paths: &[PathBuf],
        mut action: impl FnMut(&mut RenameBatch, &FolderRule, &Path) -> Result<(), Problem>,
    ) -> RenameBatch {
        let rules = self.read(|state| state.rules.clone());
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
        batch
    }

    /// Gives a photo the name a person typed. Its extension stays the same.
    pub fn rename_photo(&self, path: &Path, typed: &str) {
        let _action = lock(&self.actions);
        let batch = self.start_on_photos(&[path.to_path_buf()], |batch, rule, path| {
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
            // The photo must not take the voice of another one.
            let voice = voice::existing(&target).filter(|_| !same_name(&new_name, &name));
            if let Some(voice) = voice {
                return Err(Problem::NameTaken { name: name_of(&voice) });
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
        let batch = self.start_on_photos(paths, |batch, _, path| {
            if path.parent() == Some(folder.as_path()) {
                return Ok(());
            }
            let name = name_of(path);
            let to = free_path(&folder, &name);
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
        let batch = self.start_on_photos(paths, |batch, rule, path| {
            batch.trash(rule, path)
        });
        if let Some(batch) = batch {
            self.commit(batch, |_, _| {});
        }
    }

    /// Keeps what a person just said beside the photo. An older recording goes to the trash.
    pub fn keep_voice(&self, photo: &Path, recording: &Path) -> bool {
        let _action = lock(&self.actions);
        let batch = self.start_on_photos(&[photo.to_path_buf()], |_, _, photo| {
            if let Some(older) = voice::existing(photo) {
                put_in_trash(&older)?;
            }
            voice::keep(photo, recording)
                .map_err(|error| Problem::Other { detail: error.to_string() })
        });
        let refusal = batch.map_or(Some(Problem::MasterFilesLocked), |batch| batch.problem);
        let Some(refusal) = refusal else { return true };
        self.report_voice_not_kept(photo, recording, self.read(|state| refusal.message(&state.ui_language)));
        false
    }

    /// Nobody can say the same thing twice: the person must know where the recording is.
    pub fn report_voice_not_kept(&self, photo: &Path, recording: &Path, detail: String) {
        let (name, recording) = (name_of(photo), recording.display().to_string());
        self.report(Some(Problem::VoiceNotKept { name, recording, detail }));
    }

    /// Puts the voice of a photo in the trash. The photo stays.
    pub fn remove_voice(&self, photo: &Path) {
        let _action = lock(&self.actions);
        let batch = self.start_on_photos(&[photo.to_path_buf()], |batch, rule, photo| {
            if let Some(voice) = voice::existing(photo) {
                let trashed = put_in_trash(&voice)?;
                batch.remember_trashed(rule, &voice, trashed);
            }
            Ok(())
        });
        if let Some(batch) = batch {
            self.commit(batch, |_, _| {});
        }
    }
}
