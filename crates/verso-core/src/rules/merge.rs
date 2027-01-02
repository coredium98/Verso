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
use crate::photo_index::look_alike_key;
use crate::safe_file::rename_without_replacing;
use crate::same_picture::{is_exact, SmallPicture};
use crate::voice;
use serde::Deserialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::thread;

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

    /// True when each photo that leaves is a copy of one that stays, as `is_copy` tells.
    fn all_leave_a_copy(&self, is_copy: impl Fn(&Path, &Path) -> bool) -> bool {
        self.leave.iter().all(|path| self.keep.iter().any(|kept| is_copy(path, kept)))
    }

    /// Whether every photo that leaves is an exact copy, and whether one of them may be another photo.
    /// A blink is too small to be seen in the pictures, but the camera wrote another time.
    fn likeness(&self, photos: &HashMap<PathBuf, MediaMetadataDTO>, pictures: &SmallPictures) -> (bool, bool) {
        let time = |path: &Path| {
            photos.get(path)?.capture_date_raw.as_deref().map(str::trim).filter(|date| is_exact(date))
        };
        let look = |path: &Path| pictures.get(path)?.1.as_ref();
        let looks = |a: &Path, b: &Path| look(a).zip(look(b));
        let is_exactly = |a: &Path, b: &Path| looks(a, b).is_some_and(|(a, b)| a.is_exactly(b));
        let is_copy = |a: &Path, b: &Path| {
            let is_same_time = time(a).zip(time(b)).is_none_or(|(a, b)| a == b);
            is_exactly(a, b) || (is_same_time && looks(a, b).is_some_and(|(a, b)| a.is_copy_of(b)))
        };
        (self.all_leave_a_copy(is_exactly) && !self.leave.is_empty(), !self.all_leave_a_copy(is_copy))
    }
}

/// By path: when the photo was last changed, and how it looks. Nothing when it cannot be opened.
pub(super) type SmallPictures = HashMap<PathBuf, (i64, Option<SmallPicture>)>;

/// A large photo takes some hundred megabytes while it is open.
const MOST_OPEN_PHOTOS: usize = 4;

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
        let pictures = self.small_pictures(&photos);
        let plan = |copies: &Copies| {
            let (is_exact, may_differ) = copies.likeness(&photos, &pictures);
            MergePlan { is_exact, may_differ, ..copies.plan(&photos).0 }
        };
        request.groups.iter().map(plan).collect()
    }

    /// Opens each photo once: the person can answer several questions about the same ones.
    fn small_pictures(&self, photos: &HashMap<PathBuf, MediaMetadataDTO>) -> SmallPictures {
        let mut pictures = lock(&self.small_pictures);
        let version = |photo: &MediaMetadataDTO| photo.modified_at_unix_ms;
        pictures.retain(|path, (read_at, _)| photos.get(path).is_none_or(|photo| version(photo) == *read_at));
        let missing: Vec<(&PathBuf, i64)> = photos
            .iter()
            .filter(|(path, photo)| photo.metadata_loaded && !pictures.contains_key(*path))
            .map(|(path, photo)| (path, version(photo)))
            .collect();
        let threads = thread::available_parallelism().map_or(1, |count| count.get().min(MOST_OPEN_PHOTOS));
        let read: Vec<_> = thread::scope(|scope| {
            let parts = missing.chunks(missing.len().div_ceil(threads).max(1));
            let workers: Vec<_> = parts
                .map(|part| {
                    let open = |&(path, at): &(&PathBuf, i64)| (path.clone(), (at, SmallPicture::of(path)));
                    scope.spawn(move || part.iter().map(open).collect::<Vec<_>>())
                })
                .collect();
            workers.into_iter().flat_map(|worker| worker.join().unwrap_or_default()).collect()
        });
        pictures.extend(read);
        pictures.clone()
    }

    /// A copy only leaves once the photo that stays has all that it says. One undo reverts the whole.
    pub(super) fn merge_duplicates(&self, request: MergeRequest) {
        let _action = lock(&self.actions);
        if self.refuse_when_locked().is_some() {
            return;
        }
        self.report(None);
        lock(&self.small_pictures).clear();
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
        // Several photos that stay are kept on purpose: they are not offered again.
        let kept_together: Vec<String> = merges
            .iter()
            .filter(|(copies, _)| copies.keep.len() > 1 && !failed.contains(copies.keep[0].as_path()))
            .flat_map(|(copies, _)| copies.keep.iter().map(|path| look_alike_key(&path.to_string_lossy())))
            .collect();
        // The merge itself matters more than this.
        let _ = self.library.index.dismiss(&kept_together);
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
