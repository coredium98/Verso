//! Merges the copies of a photo: one stays and receives what the others say, then they leave.

use super::batch::RenameBatch;
use super::model::{rule_for_folder, AppState, RecordKind, RenameRecord, Replacement};
use super::photos::name_of;
use super::problem::Problem;
use super::timestamp::unique_id;
use super::{lock, RuleBook};
use crate::duplicates::{plan_merge, MergePlan, WrittenDetail};
use crate::metadata::{MediaMetadataDTO, MediaMetadataPatch};
use crate::metadata_engine::{FileOutcome, MetadataEdit};
use crate::safe_file::rename_without_replacing;
use crate::voice;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

#[derive(Deserialize)]
pub(super) struct MergeRequest {
    groups: Vec<Copies>,
}

/// Photos that show the same picture, once the person chose.
#[derive(Deserialize)]
struct Copies {
    /// The first one receives what the others say.
    keep: Vec<PathBuf>,
    leave: Vec<PathBuf>,
    /// What is right, where the copies contradict each other.
    #[serde(default)]
    answers: Vec<WrittenDetail>,
}

impl Copies {
    fn paths(&self) -> impl Iterator<Item = &PathBuf> {
        self.keep.iter().chain(&self.leave)
    }

    fn plan(&self, photos: &HashMap<PathBuf, MediaMetadataDTO>) -> (MergePlan, MediaMetadataPatch) {
        let known = |paths: &[PathBuf]| -> Vec<MediaMetadataDTO> {
            paths.iter().filter_map(|path| photos.get(path).cloned()).collect()
        };
        plan_merge(&known(&self.keep), &known(&self.leave), &self.answers)
    }
}

/// The first photo that could not be changed, in words.
pub(super) fn first_failure(outcomes: &[FileOutcome]) -> Option<(String, String)> {
    outcomes.iter().find_map(|outcome| Some((name_of(&outcome.path), outcome.error.as_ref()?.detail.clone())))
}

/// The photo that stays takes the place of the copies in their albums. It is next to them: a copy
/// that comes back has its place again.
pub(super) fn join_albums(state: &mut AppState, records: &mut [RenameRecord]) {
    for record in records {
        let original = record.original_path();
        let Some(kept) = &mut record.replaced_by else { continue };
        kept.albums.clear();
        for album in &mut state.albums {
            let place = |path: &Path| album.photos.iter().position(|photo| Path::new(photo) == path);
            if let (Some(at), None) = (place(&original), place(Path::new(&kept.photo))) {
                album.photos.insert(at + 1, kept.photo.clone());
                kept.albums.push(album.id.clone());
            }
        }
    }
}

pub(super) fn leave_albums(state: &mut AppState, records: &[RenameRecord]) {
    for kept in records.iter().filter_map(|record| record.replaced_by.as_ref()) {
        for album in state.albums.iter_mut().filter(|album| kept.albums.contains(&album.id)) {
            album.photos.retain(|photo| *photo != kept.photo);
        }
    }
}

impl RuleBook {
    fn read_copies(&self, groups: &[Copies]) -> HashMap<PathBuf, MediaMetadataDTO> {
        let paths: Vec<PathBuf> = groups.iter().flat_map(Copies::paths).cloned().collect();
        let photos = self.library.read_again(self.with_folders(paths));
        photos.into_iter().map(|photo| (PathBuf::from(&photo.file_path), photo)).collect()
    }

    /// What each merge would do. Nothing is written.
    pub(super) fn plan_merges(&self, request: &MergeRequest) -> Vec<MergePlan> {
        let photos = self.read_copies(&request.groups);
        request.groups.iter().map(|copies| copies.plan(&photos).0).collect()
    }

    /// A copy only leaves once the photo that stays has all that it says. One undo reverts the whole.
    pub(super) fn merge_duplicates(&self, request: MergeRequest) {
        let _action = lock(&self.actions);
        if self.refuse_when_locked().is_some() {
            return;
        }
        self.report(None);
        let photos = self.read_copies(&request.groups);
        let rules = self.read(|state| state.rules.clone());
        let is_watched = |path: &PathBuf| {
            photos.contains_key(path) && path.parent().is_some_and(|folder| rule_for_folder(&rules, folder).is_some())
        };
        let mut problem = None;
        let mut seen = HashSet::new();
        let mut merges = Vec::new();
        for copies in request.groups {
            if let Some(path) = copies.paths().find(|path| !is_watched(path)) {
                problem.get_or_insert(Problem::PhotoMissing { name: name_of(path) });
                continue;
            }
            let (plan, patch) = copies.plan(&photos);
            if let Some(name) = plan.unread.first() {
                problem.get_or_insert(Problem::CopyNotRead { name: name.clone() });
            }
            // A photo that another merge already uses must not leave, nor receive anything more.
            if copies.paths().all(|path| seen.insert(path.clone())) && plan.is_ready {
                merges.push((copies, patch));
            }
        }

        let id = unique_id("merge");
        let edits = merges.iter().map(|(copies, patch)| MetadataEdit { path: copies.keep[0].clone(), patch: patch.clone() });
        let outcomes = self.library.apply(&edits.collect::<Vec<_>>(), &id);
        if let Some((name, detail)) = first_failure(&outcomes) {
            problem.get_or_insert(Problem::NotWritten { name, detail });
        }
        let failed: HashSet<&Path> =
            outcomes.iter().filter(|outcome| outcome.error.is_some()).map(|outcome| outcome.path.as_path()).collect();
        let kept_for: HashMap<&PathBuf, &PathBuf> = merges
            .iter()
            .filter(|(copies, _)| !failed.contains(copies.keep[0].as_path()))
            .flat_map(|(copies, _)| copies.leave.iter().map(|path| (path, &copies.keep[0])))
            .collect();
        let leaving: Vec<PathBuf> =
            merges.iter().flat_map(|(copies, _)| &copies.leave).filter(|path| kept_for.contains_key(path)).cloned().collect();

        let mut batch = self.act_on_photos(RenameBatch::named(id), &leaving, |batch, rule, path| {
            let kept = kept_for[&path.to_path_buf()];
            let free = voice::path_of(kept).filter(|place| place.symlink_metadata().is_err());
            if let Some((voice, place)) = voice::leaving_with(path).zip(free) {
                rename_without_replacing(&voice, &place)
                    .map_err(|error| Problem::NotMoved { name: name_of(&voice), detail: error.to_string() })?;
                batch.remember(rule, &voice, &place, RecordKind::Move);
            }
            let before = batch.records.len();
            let result = batch.trash(rule, path);
            if let Some(record) = batch.records[before..].last_mut() {
                record.replaced_by = Some(Replacement { photo: kept.to_string_lossy().to_string(), albums: Vec::new() });
            }
            result
        });
        self.update(|state| join_albums(state, &mut batch.records));
        batch.problem = problem.or(batch.problem);
        self.commit(batch, |_, _| {});
    }
}
