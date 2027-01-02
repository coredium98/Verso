//! Names that a person gives to photos and folders outside Verso. Everything that Verso knows about
//! them follows, and the automatic numbers leave these names alone.

use super::files::{child_folders, read_folder, tree};
use super::model::{moved, rule_for_folder, AppState};
use super::{lock, RuleBook};
use crate::copies::{copy_paths, CopyKind};
use crate::crop::{save_cropped_copy, CropRequest, CroppedCopy};
use crate::naming::visible;
use crate::safe_file::{canonical, remove_unfinished_copies, same_place};
use std::path::{Path, PathBuf};

impl RuleBook {
    /// Looks at every watched folder: names can change while Verso is closed. Also removes what it left
    /// if it was stopped in the middle of a change.
    pub fn catch_up(&self) {
        let roots = self.read(|state| {
            state.rules.iter().map(|rule| rule.root().to_path_buf()).collect::<Vec<_>>()
        });
        for root in roots {
            let _action = lock(&self.actions);
            let folders = tree(&root);
            folders.iter().for_each(|folder| remove_unfinished_copies(folder));
            self.follow_names_given_elsewhere(&folders);
        }
    }

    /// The caller holds the `actions` lock.
    pub(super) fn follow_names_given_elsewhere(&self, folders: &[PathBuf]) {
        let rules = self.read(|state| state.rules.clone());
        let is_watched = |folder: &&PathBuf| rule_for_folder(&rules, folder).is_some();
        let folders: Vec<&PathBuf> = folders.iter().filter(is_watched).collect();

        let inside = folders.iter().flat_map(|folder| {
            child_folders(folder).into_iter().map(|name| folder.join(name))
        });
        let mut places: Vec<PathBuf> = folders.iter().copied().cloned().chain(inside).collect();
        places.sort_unstable();
        places.dedup();
        let mut found = self.known_files.look_at(&places);
        // A folder leads the ones inside it, which then did not move by themselves.
        found.sort_by_key(|(from, _)| from.components().count());
        let mut moves: Vec<(PathBuf, PathBuf)> = Vec::new();
        for (from, to) in found {
            let from = moved(&from, &moves);
            if from != to {
                moves.push((from, to));
            }
        }
        self.follow_moved_folders(&moves);

        let files = folders.iter().flat_map(|folder| {
            let names = read_folder(folder).unwrap_or_default();
            // A download gets its name when it ends. Nobody chose the one that it had before.
            visible(&names).map(|name| folder.join(name)).collect::<Vec<_>>()
        });
        let moves = self.known_files.look_at(&files.collect::<Vec<_>>());
        if moves.is_empty() {
            return;
        }
        self.follow_renames(&moves);
        self.update(|state| moves.iter().for_each(|(from, to)| state.keep_name_given_elsewhere(from, to)));
    }

    /// Keeps the names of copies that Verso just made in a watched folder.
    fn keep_names(&self, files: &[PathBuf]) {
        let place = |file: &PathBuf| Some(canonical(file.parent()?).ok()?.join(file.file_name()?));
        let is_watched = |file: &PathBuf| {
            self.read(|state| file.parent().is_some_and(|folder| state.rule_for_folder(folder).is_some()))
        };
        let files: Vec<PathBuf> = files.iter().filter_map(place).filter(is_watched).collect();
        if !files.is_empty() {
            self.update(|state| files.iter().for_each(|file| state.protect_file(file)));
        }
    }

    pub fn save_cropped_copy(&self, request: &CropRequest) -> Result<CroppedCopy, String> {
        let language = self.language();
        let save = || save_cropped_copy(&self.library, request, &language);
        self.making_copies(save, |made| made.iter().map(|copy| copy.output_path.clone()).collect())
    }

    /// Names for the copies that the app itself is about to make. They are kept at once, so that the
    /// automatic numbers leave them alone.
    pub fn copy_paths(&self, photo: &Path, kind: CopyKind, count: usize) -> Vec<PathBuf> {
        let paths = copy_paths(photo, kind, count, &self.language());
        self.keep_names(&paths);
        paths
    }

    /// Makes copies in the watched folders, whose names are not the business of the next scan.
    pub fn making_copies<T>(&self, make: impl FnOnce() -> T, files: impl FnOnce(&T) -> Vec<PathBuf>) -> T {
        let _action = lock(&self.actions);
        let made = make();
        self.keep_names(&files(&made));
        made
    }
}

impl AppState {
    fn keep_name_given_elsewhere(&mut self, from: &Path, to: &Path) {
        let name = |path: &Path| path.file_name().unwrap_or_default().to_string_lossy().to_string();
        let folder = |path: &Path| path.parent().unwrap_or(path).to_string_lossy().to_string();
        for record in self.recent_activity.iter_mut().filter(|record| record.current_path() == from) {
            if record.directory_path != folder(to) {
                record.original_directory.get_or_insert_with(|| folder(from));
                record.directory_path = folder(to);
            }
            record.new_filename = name(to);
        }
        let was_protected = self.stop_protecting(from);
        // A photo with a number that goes to another folder arrives there like a new one.
        if was_protected || from.parent() == to.parent() && !same_place(from, to) {
            self.protect_file(to);
        }
    }

    pub(super) fn stop_protecting(&mut self, file: &Path) -> bool {
        let name = file.file_name().unwrap_or_default().to_string_lossy().to_string();
        let Some((id, relative)) = self.place_of(file) else { return false };
        self.rule_mut(&id).is_some_and(|rule| rule.rename_protected(&relative, &name, None))
    }

    pub(super) fn protect_file(&mut self, file: &Path) {
        let name = file.file_name().unwrap_or_default().to_string_lossy().to_string();
        let Some((id, relative)) = self.place_of(file) else { return };
        if let Some(rule) = self.rule_mut(&id) {
            rule.protect(&relative, [name]);
        }
    }

    fn place_of(&self, file: &Path) -> Option<(String, String)> {
        let (rule, relative) = self.rule_for_folder(file.parent()?)?;
        Some((rule.id.clone(), relative))
    }
}
