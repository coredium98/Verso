//! Which photos a window shows, and in which order: search, filter, sort and folders.
//!
//! Both apps ask this module, so a search finds the same photos on every system.

mod concepts;
mod search;
mod slice;
mod summary;

pub use slice::{FolderSlice, PhotoGap};
pub use summary::{people_of, FolderSummary, MapPin, PersonInFolder, PlaceInFolder, Portrait, YearInFolder};
pub use search::{PhotoSearch, SearchSuggestion, SearchToken, TokenKind};

use crate::metadata::MediaMetadataDTO;
use crate::naming::natural_key;
use crate::photo_index::{has_place, ScanInsight};
use search::Query;
use slice::{has_date, is_filled};
use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::HashMap;

/// The other apps only know stars, so a favorite is a photo with all of them.
pub(crate) const MOST_STARS: u8 = 5;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PhotoFilter {
    #[default]
    All,
    MissingDate,
    MissingPlace,
    Incomplete,
    Favorites,
}

impl PhotoFilter {
    fn keeps(self, photo: &MediaMetadataDTO) -> bool {
        match self {
            Self::All => true,
            Self::MissingDate => !has_date(photo),
            Self::MissingPlace => !has_place(photo),
            Self::Incomplete => {
                !(has_date(photo)
                    && has_place(photo)
                    && !photo.everyone().is_empty()
                    && is_filled(&photo.caption))
            }
            Self::Favorites => photo.rating == Some(MOST_STARS),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PhotoSort {
    #[default]
    Name,
    Date,
    Place,
    People,
    Rating,
    Modified,
    Size,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PhotoViewRequest {
    #[serde(rename = "ruleID")]
    pub rule_id: String,
    pub relative_subfolder_path: Option<String>,
    /// Only these photos of the folder, such as those of a place on the map.
    pub among: Option<Vec<String>>,
    /// Only the files directly in the folder that have no number yet.
    pub only_unnumbered: bool,
    /// Only a part of the folder, such as the photos of a person.
    pub slice: Option<FolderSlice>,
    pub search: PhotoSearch,
    pub sort: PhotoSort,
    pub is_descending: bool,
    /// Keeps the photos of each subfolder together.
    pub groups_folders: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoSection {
    /// Empty when the photos are not grouped, and for those at the top of the folder.
    pub folder: String,
    pub file_paths: Vec<String>,
}

/// How many photos each filter would show.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FilterCounts {
    pub all: usize,
    pub missing_date: usize,
    pub missing_place: usize,
    pub incomplete: usize,
    pub favorites: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoView {
    pub sections: Vec<PhotoSection>,
    pub counts: FilterCounts,
    pub suggestions: Vec<SearchSuggestion>,
}

impl PhotoViewRequest {
    /// `photos` come folder by folder, in the order of their names.
    pub fn view(
        &self,
        photos: &[MediaMetadataDTO],
        insights: &HashMap<String, ScanInsight>,
        language: &str,
    ) -> PhotoView {
        let count = |filter: PhotoFilter| photos.iter().filter(|photo| filter.keeps(photo)).count();
        let query = Query::new(&self.search);
        let mut shown: Vec<&MediaMetadataDTO> = photos
            .iter()
            .filter(|photo| self.search.filter.keeps(photo))
            .filter(|photo| query.finds(photo, insights.get(&photo.file_path)))
            .collect();
        self.arrange(&mut shown);
        PhotoView {
            sections: self.group(&shown),
            counts: FilterCounts {
                all: photos.len(),
                missing_date: count(PhotoFilter::MissingDate),
                missing_place: count(PhotoFilter::MissingPlace),
                incomplete: count(PhotoFilter::Incomplete),
                favorites: count(PhotoFilter::Favorites),
            },
            suggestions: search::suggest(photos, &self.search, language),
        }
    }

    /// Photos that say nothing about the chosen detail come last, in both directions. Equal photos
    /// keep the order of their names.
    fn arrange(&self, photos: &mut [&MediaMetadataDTO]) {
        fn by<K: Ord>(
            photos: &mut [&MediaMetadataDTO],
            is_descending: bool,
            key: impl Fn(&MediaMetadataDTO) -> Option<K>,
        ) {
            let mut keyed: Vec<(Option<K>, &MediaMetadataDTO)> =
                photos.iter().map(|photo| (key(photo), *photo)).collect();
            keyed.sort_by(|(a, _), (b, _)| match (a, b) {
                (Some(a), Some(b)) if is_descending => b.cmp(a),
                (Some(a), Some(b)) => a.cmp(b),
                (None, None) => Ordering::Equal,
                (a, _) => if a.is_none() { Ordering::Greater } else { Ordering::Less },
            });
            for (place, (_, photo)) in photos.iter_mut().zip(keyed) {
                *place = photo;
            }
        }
        let is_descending = self.is_descending;
        let text = |text: String| (!text.is_empty()).then(|| natural_key(&text));
        match self.sort {
            // Without the folders, only the name of the photo counts.
            PhotoSort::Name if !self.groups_folders => {
                by(photos, is_descending, |photo| text(photo.filename.clone()))
            }
            PhotoSort::Name if is_descending => photos.reverse(),
            PhotoSort::Name => {}
            // `1978:07:21 10:00:00` sorts as text.
            PhotoSort::Date => by(photos, is_descending, |photo| {
                let date = photo.capture_date_raw.as_deref()?.trim();
                (!date.is_empty()).then(|| date.to_string())
            }),
            PhotoSort::Place => by(photos, is_descending, |photo| text(photo.place_names().join(", "))),
            PhotoSort::People => by(photos, is_descending, |photo| text(photo.everyone().join(", "))),
            PhotoSort::Rating => by(photos, is_descending, |photo| photo.rating.filter(|stars| *stars > 0)),
            PhotoSort::Modified => by(photos, is_descending, |photo| Some(photo.modified_at_unix_ms)),
            PhotoSort::Size => by(photos, is_descending, |photo| Some(photo.file_size_bytes)),
        }
    }

    /// The folders come in the order of their first photo.
    fn group(&self, photos: &[&MediaMetadataDTO]) -> Vec<PhotoSection> {
        let mut sections: Vec<PhotoSection> = Vec::new();
        let mut places: HashMap<&str, usize> = HashMap::new();
        for photo in photos {
            let folder = if self.groups_folders { photo.relative_folder.as_str() } else { "" };
            let place = *places.entry(folder).or_insert_with(|| {
                sections.push(PhotoSection { folder: folder.to_string(), file_paths: Vec::new() });
                sections.len() - 1
            });
            sections[place].file_paths.push(photo.file_path.clone());
        }
        sections
    }
}

#[cfg(test)]
mod tests;
