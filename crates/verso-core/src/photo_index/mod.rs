//! Local analysis of the photos: who is on them, what they show and which ones look alike.
//!
//! The hosts look at the pictures, with Vision and Core ML on macOS and `ai_engine` elsewhere.
//! Everything that follows is the same on every system: storage, suggestions and grouping.

mod dating;
mod event_model;
mod events;
mod key_photos;
mod look;
mod people;
mod printed_dates;
mod scans;
mod season;
mod setting;
mod shared_place;
mod store;
#[cfg(test)]
pub(crate) mod testing;

pub use dating::{estimate_date, DateEstimate, LifeYears, Lives, PersonLife};
pub(crate) use dating::FIRST_YEAR;
pub use events::{find_event_place, find_events, EventClue, EventGroup, EventPlace, Events};
pub use key_photos::KeyPhoto;
pub use look::Look;
pub use people::{analyze_people, is_same_region, merge_faces, unnamed_regions, FaceGroup, FaceToName, PeopleAnalysis};
pub(crate) use people::people_in;
pub use printed_dates::{
    find_printed_dates, DateDoubt, FolderOrder, PrintedDatesChoice, PrintedDatesChoices, PrintedDatesFolder,
    PrintedDatesTrust, PrintedDay,
};
pub use scans::{
    analyze_scans, find_similar_photos, look_alike_key, scan_insights, DuplicateGroup, DuplicateMember, ScanAnalysis,
    ScanInsight, SimilarPhoto, SimilarPhotos,
};
pub use season::SeasonSign;
pub use setting::{Setting, SettingModel, SettingReading};
pub(crate) use shared_place::has_place;
pub use shared_place::{find_shared_place, PlaceChoice, SharedPlace};
pub(crate) use store::{follow_paths, split_dismissal};
pub use store::{DetectedFace, EventAnswer, EventAnswerChange, PhotoAnalysis, PhotoIndex, PhotoScan, PhotoStamp};

use crate::metadata::MediaMetadataDTO;
use crate::naming::MediaKind;
use serde::Serialize;
use std::cmp::Ordering;

/// Different bits allowed between the perceptual hashes of two copies of the same photo.
pub(crate) const DUPLICATE_MAX_DISTANCE: u32 = 5;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct IndexStats {
    pub indexed_photo_count: usize,
    pub indexed_face_count: usize,
    pub dismissed_suggestion_count: usize,
    pub database_size_bytes: u64,
    pub active_face_model: String,
}

impl From<&MediaMetadataDTO> for PhotoStamp {
    fn from(photo: &MediaMetadataDTO) -> Self {
        Self {
            path: photo.file_path.clone(),
            file_size: photo.file_size_bytes,
            modified_ms: photo.modified_at_unix_ms,
        }
    }
}

/// Photos whose content is on this computer. Opening the others would download them.
fn local_photos(items: &[MediaMetadataDTO]) -> Vec<&MediaMetadataDTO> {
    items
        .iter()
        .filter(|item| item.media_kind == MediaKind::Photo && !item.is_cloud_evicted)
        .collect()
}

/// Shows originals before copies, then the least nested file, then the shortest path.
fn originals_first(a: &MediaMetadataDTO, b: &MediaMetadataDTO) -> Ordering {
    let key = |photo: &MediaMetadataDTO| {
        let full = format!("{}/{}", photo.relative_folder, photo.filename).to_lowercase();
        let is_copy = full
            .split(|c: char| !c.is_alphanumeric())
            .any(|word| word == "copy" || word == "copie");
        let folders = photo.relative_folder.split(['/', '\\']);
        let depth = folders.filter(|name| !name.is_empty()).count();
        (is_copy, depth, photo.file_path.len())
    };
    let by_key = key(a).cmp(&key(b));
    by_key.then_with(|| a.file_path.cmp(&b.file_path))
}
