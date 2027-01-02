//! A part of a folder, such as the photos of a person or of a year.

use crate::metadata::MediaMetadataDTO;
use crate::photo_index::{has_place, Lives};
use crate::suggestions::open_date_problem;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// What can be wrong or missing in a photo.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PhotoGap {
    ImpossibleDate,
    MissingPeople,
    MissingDate,
    MissingPlace,
    MissingStory,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum FolderSlice {
    Person { name: String },
    Year { year: i32 },
    Decade { decade: i32 },
    Place { place: String },
    Gap { gap: PhotoGap },
}

pub(super) fn is_filled(text: &Option<String>) -> bool {
    text.as_deref().is_some_and(|text| !text.trim().is_empty())
}

pub(super) fn has_date(photo: &MediaMetadataDTO) -> bool {
    is_filled(&photo.capture_date_raw)
}

/// A date without a readable year belongs to no year.
pub(super) fn year_of(photo: &MediaMetadataDTO) -> Option<i32> {
    photo.capture_date_raw.as_deref()?.trim().get(..4)?.parse().ok().filter(|year| *year > 0)
}

pub(super) fn decade_of(year: i32) -> i32 {
    year - year % 10
}

/// The two most precise parts of a place.
pub(super) fn place_label(photo: &MediaMetadataDTO) -> Option<String> {
    let text = |field: &Option<String>| field.as_deref().map(str::trim).filter(|name| !name.is_empty()).map(str::to_string);
    let names = [text(&photo.sublocation), text(&photo.city), text(&photo.country)];
    let known: Vec<String> = match &names {
        [Some(_), _, _] => names[..2].iter().flatten().cloned().collect(),
        _ => names[1..].iter().flatten().cloned().collect(),
    };
    (!known.is_empty()).then(|| known.join(", "))
}

impl PhotoGap {
    fn is_in(self, photo: &MediaMetadataDTO, lives: &Lives, dismissed: &HashSet<String>) -> bool {
        match self {
            Self::ImpossibleDate => open_date_problem(photo, lives, dismissed).is_some(),
            Self::MissingPeople => photo.everyone().is_empty(),
            Self::MissingDate => !has_date(photo),
            Self::MissingPlace => !has_place(photo),
            Self::MissingStory => !is_filled(&photo.caption),
        }
    }
}

impl FolderSlice {
    pub fn holds(&self, photo: &MediaMetadataDTO, lives: &Lives, dismissed: &HashSet<String>) -> bool {
        match self {
            Self::Person { name } => {
                let wanted = name.trim().to_lowercase();
                photo.everyone().iter().any(|name| name.to_lowercase() == wanted)
            }
            Self::Year { year } => year_of(photo) == Some(*year),
            Self::Decade { decade } => year_of(photo).map(decade_of) == Some(*decade),
            Self::Place { place } => place_label(photo).as_ref() == Some(place),
            Self::Gap { gap } => gap.is_in(photo, lives, dismissed),
        }
    }
}
