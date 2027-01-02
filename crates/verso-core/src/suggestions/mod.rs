//! What Verso proposes for the empty fields of the photos. Nothing is written here: the person
//! always checks it first.

mod captions;
mod clues;
mod date_problem;
mod shared_date;
mod story;
mod typed_date;

pub use date_problem::{open_date_problem, DateProblem};
use date_problem::date_problem_key;
pub use shared_date::{shared_date, SharedDate};
pub(crate) use clues::capitalized;
pub(crate) use story::completed;
pub use story::{KnownDetails, SpokenStory};
pub use typed_date::{DatePrecision, TypedDate};

use crate::calendar::known_day;
use crate::metadata::{FaceRegion, MediaMetadataDTO};
use crate::naming::{split_extension, MediaKind};
use crate::photo_index::{find_shared_place, has_place, Lives, PlaceChoice, ScanInsight};
use crate::places::{PlaceSource, PlaceSuggestionDTO};
use clues::{date_in, event_title, roll_of, NamedDate};
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};

/// How far a neighbour can be, in the order of the folder.
const NEIGHBORS: usize = 4;
const PRINTED_CONFIDENCE: u32 = 92;
const ROLL_DATE_CONFIDENCE: u32 = 91;
const ROLL_PLACE_CONFIDENCE: u32 = 89;
/// The text on the back was written by someone: it is more certain than a composed caption.
const BACK_CONFIDENCE: u32 = 92;
/// From here, a suggestion can be accepted with all the other sure ones.
const SAFE_CONFIDENCE: u32 = 88;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DateSource {
    /// The camera printed it on the photo.
    Printed,
    /// Another photo of the same roll has it.
    Roll,
    Filename,
    Folder,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DateSuggestion {
    pub file_path: String,
    /// What to put in the field.
    pub date_text: String,
    /// The other way to read a printed date: 5 7 94 is July 5 or May 7.
    pub other_date_text: Option<String>,
    pub display_label: String,
    /// What is written in the photo.
    pub exif_date_string: String,
    /// Out of 100.
    pub confidence: u32,
    pub source: DateSource,
    /// What is printed, or the name of the file or of the folder that tells it.
    pub evidence: String,
    pub roll: Option<String>,
    pub dismiss_key: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptionSuggestion {
    pub file_path: String,
    pub caption: String,
    pub confidence: u32,
    /// Someone wrote it on the back of the photo.
    pub is_text_on_back: bool,
    /// A composed caption is always read before it is accepted.
    pub is_safe: bool,
    pub dismiss_key: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NeighborDate {
    pub date_text: String,
    pub display_label: String,
    pub filename: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NeighborPlace {
    pub place: PlaceSuggestionDTO,
    pub filename: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Rotation {
    pub file_path: String,
    pub degrees: i32,
    pub dismiss_key: String,
}

/// What could fill the empty fields of some chosen photos.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoSuggestions {
    pub date: Option<DateSuggestion>,
    pub text_on_back: Option<CaptionSuggestion>,
    /// The rest is only for one photo.
    pub caption: Option<CaptionSuggestion>,
    pub rotation: Option<Rotation>,
    pub date_problem: Option<DateProblem>,
    /// To answer that this date is right. Nothing for a date that cannot be read.
    pub date_problem_key: Option<String>,
    /// The photos just before and after in the folder.
    pub neighbor_date: Option<NeighborDate>,
    pub neighbor_place: Option<NeighborPlace>,
    /// Everyone on the photo: the faces that it says, then those that still wait for a name.
    pub faces: Vec<FaceRegion>,
}

/// Photos of a folder that can receive the same date.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DateGroup {
    #[serde(rename = "groupID")]
    pub group_id: String,
    pub title: String,
    /// The roll, when the title does not already say it.
    pub other_roll: Option<String>,
    pub date: DateSuggestion,
    /// Almost sure, and the person did not ask to check it alone.
    pub is_safe: bool,
    pub file_paths: Vec<String>,
    pub dismiss_keys: Vec<String>,
}

/// Photos of a roll that can receive the place of the others.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceGroup {
    #[serde(rename = "groupID")]
    pub group_id: String,
    pub roll: String,
    pub place: PlaceChoice,
    /// A photo that has it.
    pub evidence: String,
    pub confidence: u32,
    pub is_safe: bool,
    pub file_paths: Vec<String>,
    pub dismiss_keys: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSuggestions {
    pub dates: Vec<DateGroup>,
    pub places: Vec<PlaceGroup>,
    pub captions: Vec<CaptionSuggestion>,
}

/// What is already decided about some photos of a folder.
#[derive(Debug, Clone, Default)]
pub struct Settled {
    /// Their printed date is proposed with their whole folder.
    pub dated_with_folder: HashSet<String>,
    /// Their printed date is always proposed alone.
    pub one_by_one: HashSet<String>,
    /// They already receive the place of their event.
    pub placed_with_event: HashSet<String>,
}

fn is_filled(text: &Option<String>) -> bool {
    text.as_deref().is_some_and(|text| !text.trim().is_empty())
}

fn has_date(photo: &MediaMetadataDTO) -> bool {
    is_filled(&photo.capture_date_raw)
}

fn is_photo(photo: &MediaMetadataDTO) -> bool {
    photo.media_kind == MediaKind::Photo
}

fn known_date(photo: &MediaMetadataDTO) -> Option<String> {
    known_day(photo.capture_date_raw.as_deref()?)
}

/// Rolls with the same number in two folders are two rolls.
type RollKey<'a> = (&'a str, String);

/// The photos of a folder, with all that helps to guess what they miss.
pub struct Suggester<'a> {
    photos: &'a [MediaMetadataDTO],
    insights: &'a HashMap<String, ScanInsight>,
    dismissed: &'a HashSet<String>,
    lives: &'a Lives,
    language: &'a str,
    /// The first dated photo of each roll, with its date.
    dated_rolls: HashMap<RollKey<'a>, (&'a MediaMetadataDTO, String)>,
}

fn roll_key(photo: &MediaMetadataDTO) -> Option<RollKey<'_>> {
    Some((photo.relative_folder.as_str(), roll_of(&photo.filename)?.to_lowercase()))
}

impl<'a> Suggester<'a> {
    /// `insights` no longer have what the person refused.
    pub fn new(
        photos: &'a [MediaMetadataDTO],
        insights: &'a HashMap<String, ScanInsight>,
        dismissed: &'a HashSet<String>,
        lives: &'a Lives,
        language: &'a str,
    ) -> Self {
        let mut dated_rolls = HashMap::new();
        for photo in photos {
            if let (Some(date), Some(key)) = (known_date(photo), roll_key(photo)) {
                dated_rolls.entry(key).or_insert((photo, date));
            }
        }
        Self { photos, insights, dismissed, lives, language, dated_rolls }
    }

    fn is_dismissed(&self, scope: &str, photo: &MediaMetadataDTO) -> bool {
        self.dismissed.contains(&format!("{scope}:{}", photo.file_path))
    }

    fn suggest_date(
        &self,
        photo: &MediaMetadataDTO,
        NamedDate { text, date, confidence }: NamedDate,
        source: DateSource,
        evidence: &str,
    ) -> DateSuggestion {
        let scope = if source == DateSource::Printed { "ocr_date" } else { "pred_date" };
        DateSuggestion {
            file_path: photo.file_path.clone(),
            date_text: text,
            other_date_text: None,
            display_label: date.display_label,
            exif_date_string: date.exif_date_string,
            confidence,
            source,
            evidence: evidence.to_string(),
            roll: None,
            dismiss_key: format!("{scope}:{}", photo.file_path),
        }
    }

    fn named(&self, text: &str, confidence: u32) -> Option<NamedDate> {
        let date = TypedDate::read(text, self.language)?;
        Some(NamedDate { text: text.to_string(), date, confidence })
    }

    /// Only the person can tell whether 5 7 94 is in July or in May: both are given.
    fn printed_date(&self, photo: &MediaMetadataDTO) -> Option<DateSuggestion> {
        let insight = self.insights.get(&photo.file_path).filter(|_| is_photo(photo) && !has_date(photo))?;
        let day = insight.suggested_date_iso.as_deref()?;
        let printed = insight.suggested_date_raw.as_deref().unwrap_or(day);
        let found = self.named(day, PRINTED_CONFIDENCE)?;
        let suggestion = self.suggest_date(photo, found, DateSource::Printed, printed);
        Some(DateSuggestion { other_date_text: insight.other_date_iso.clone(), ..suggestion })
    }

    /// The date of the roll, or else the one that the names tell. The name of the file is closer to
    /// the photo than its folder, and the closest folder comes before the others.
    fn predicted_date(&self, photo: &MediaMetadataDTO) -> Option<DateSuggestion> {
        if !is_photo(photo) || has_date(photo) || self.is_dismissed("pred_date", photo) {
            return None;
        }
        if let Some((dated, day)) = roll_key(photo).and_then(|key| self.dated_rolls.get(&key)) {
            if let Some(found) = self.named(day, ROLL_DATE_CONFIDENCE) {
                let suggestion = self.suggest_date(photo, found, DateSource::Roll, &dated.filename);
                return Some(DateSuggestion { roll: roll_of(&photo.filename).map(str::to_string), ..suggestion });
            }
        }
        if let Some(found) = date_in(split_extension(&photo.filename).0, true, self.language) {
            return Some(self.suggest_date(photo, found, DateSource::Filename, &photo.filename));
        }
        photo.relative_folder.rsplit('/').map(str::trim).find_map(|folder| {
            let found = date_in(folder, false, self.language)?;
            Some(self.suggest_date(photo, found, DateSource::Folder, folder))
        })
    }

    fn text_on_back(&self, photo: &MediaMetadataDTO) -> Option<CaptionSuggestion> {
        let insight = self.insights.get(&photo.file_path).filter(|_| !is_filled(&photo.caption))?;
        Some(CaptionSuggestion {
            file_path: photo.file_path.clone(),
            caption: insight.suggested_story_text.clone()?,
            confidence: BACK_CONFIDENCE,
            is_text_on_back: true,
            is_safe: BACK_CONFIDENCE >= SAFE_CONFIDENCE,
            dismiss_key: format!("ocr_story:{}", photo.file_path),
        })
    }

    fn composed_caption(&self, photo: &MediaMetadataDTO) -> Option<CaptionSuggestion> {
        let is_open = is_photo(photo) && !photo.is_cloud_evicted && !is_filled(&photo.caption);
        if !is_open || self.is_dismissed("ai_caption", photo) {
            return None;
        }
        let tags = self.insights.get(&photo.file_path).map_or(&[][..], |insight| &insight.scene_tags);
        let (caption, confidence) = captions::compose(photo, tags, self.language)?;
        Some(CaptionSuggestion {
            file_path: photo.file_path.clone(),
            caption,
            confidence,
            is_text_on_back: false,
            is_safe: false,
            dismiss_key: format!("ai_caption:{}", photo.file_path),
        })
    }

    /// For some photos chosen together: the first answer for a photo that misses this field.
    pub fn for_photos(&self, paths: &[String]) -> PhotoSuggestions {
        let chosen: HashSet<&str> = paths.iter().map(String::as_str).collect();
        let by_path: HashMap<&str, &MediaMetadataDTO> =
            self.photos.iter().filter(|photo| chosen.contains(photo.file_path.as_str()))
                .map(|photo| (photo.file_path.as_str(), photo)).collect();
        let photos: Vec<&MediaMetadataDTO> = paths.iter().filter_map(|path| by_path.get(path.as_str()).copied()).collect();
        let printed = photos.iter().find_map(|photo| self.printed_date(photo));
        let single = if let [single] = photos[..] { Some(single) } else { None };
        let problem = single.and_then(|photo| open_date_problem(photo, self.lives, self.dismissed));
        let (neighbor_date, neighbor_place) = photos.first().map_or((None, None), |first| self.neighbors(first, &chosen));
        PhotoSuggestions {
            date: printed.or_else(|| photos.iter().find_map(|photo| self.predicted_date(photo))),
            text_on_back: photos.iter().find_map(|photo| self.text_on_back(photo)),
            caption: single.and_then(|photo| self.composed_caption(photo)),
            rotation: single.and_then(|photo| {
                let degrees = self.insights.get(&photo.file_path)?.suggested_rotation_deg;
                (degrees != 0).then(|| Rotation {
                    file_path: photo.file_path.clone(),
                    degrees,
                    dismiss_key: format!("rotation:{}", photo.file_path),
                })
            }),
            date_problem_key: problem.as_ref().filter(|problem| **problem != DateProblem::Unreadable).and(single).and_then(date_problem_key),
            date_problem: problem,
            neighbor_date: neighbor_date.filter(|_| photos.iter().any(|photo| !has_date(photo))),
            neighbor_place: neighbor_place.filter(|_| photos.iter().any(|photo| !has_place(photo))),
            faces: Vec::new(),
        }
    }

    /// The closest photos of the same folder that have a date, or a place with a name.
    fn neighbors(&self, first: &MediaMetadataDTO, chosen: &HashSet<&str>) -> (Option<NeighborDate>, Option<NeighborPlace>) {
        let folder: Vec<&MediaMetadataDTO> =
            self.photos.iter().filter(|photo| photo.relative_folder == first.relative_folder).collect();
        let Some(place) = folder.iter().position(|photo| photo.file_path == first.file_path) else {
            return (None, None);
        };
        let around = || {
            let places = (1..=NEIGHBORS).flat_map(|distance| [place.checked_sub(distance), Some(place + distance)]);
            let photos = places.flatten().filter_map(|place| folder.get(place).copied());
            photos.filter(|photo| !chosen.contains(photo.file_path.as_str()))
        };
        let date = around().find_map(|photo| {
            let date_text = known_date(photo)?;
            let display_label = TypedDate::read(&date_text, self.language)?.display_label;
            Some(NeighborDate { date_text, display_label, filename: photo.filename.clone() })
        });
        let place = around().find(|photo| !photo.place_names().is_empty()).map(|photo| NeighborPlace {
            place: place_of(photo),
            filename: photo.filename.clone(),
        });
        (date, place)
    }

    /// Everything that waits for the person in the folder.
    pub fn for_folder(&self, settled: &Settled) -> FolderSuggestions {
        let captions = self.photos.iter().filter(|photo| is_photo(photo) && !photo.is_cloud_evicted);
        FolderSuggestions {
            dates: self.date_groups(settled),
            places: self.place_groups(&settled.placed_with_event),
            captions: captions
                .filter_map(|photo| self.text_on_back(photo).or_else(|| self.composed_caption(photo)))
                .collect(),
        }
    }

    fn date_groups(&self, settled: &Settled) -> Vec<DateGroup> {
        let mut groups: Vec<DateGroup> = Vec::new();
        let mut places = HashMap::new();
        for photo in self.photos {
            let path = &photo.file_path;
            if photo.is_cloud_evicted {
                continue;
            }
            let date = match self.printed_date(photo) {
                Some(_) if settled.dated_with_folder.contains(path) => continue,
                // Nobody has said yet which of the two dates is right.
                Some(DateSuggestion { other_date_text: Some(_), .. }) => continue,
                Some(printed) => printed,
                None => match self.predicted_date(photo) {
                    Some(predicted) => predicted,
                    None => continue,
                },
            };
            let is_printed = date.source == DateSource::Printed;
            let is_one_by_one = is_printed && settled.one_by_one.contains(path);
            let roll = roll_of(&photo.filename);
            let key = format!(
                "{}::{}::{}::{}",
                photo.relative_folder,
                if is_printed { "printed" } else { roll.unwrap_or_default() },
                date.exif_date_string,
                if is_one_by_one { path } else { "" },
            );
            let place = *places.entry(key.clone()).or_insert_with(|| {
                let folder = photo.relative_folder.rsplit('/').next().unwrap_or_default();
                let title = event_title(&photo.filename, &photo.relative_folder)
                    .or_else(|| (!folder.is_empty()).then(|| folder.to_string()))
                    .unwrap_or_else(|| date.display_label.clone());
                let is_new = |roll: &&str| !title.to_lowercase().contains(&roll.to_lowercase());
                groups.push(DateGroup {
                    group_id: format!("date:{key}"),
                    other_roll: roll.filter(is_new).map(str::to_string),
                    title,
                    date: date.clone(),
                    is_safe: false,
                    file_paths: Vec::new(),
                    dismiss_keys: Vec::new(),
                });
                groups.len() - 1
            });
            let group = &mut groups[place];
            group.file_paths.push(path.clone());
            group.dismiss_keys.push(date.dismiss_key.clone());
            if date.confidence > group.date.confidence {
                group.date = date;
            }
            group.is_safe = group.date.confidence >= SAFE_CONFIDENCE && !is_one_by_one;
        }
        groups.sort_by_key(|group| (Reverse(group.date.confidence), Reverse(group.file_paths.len())));
        groups
    }

    /// A roll that went to different places gets no suggestion.
    fn place_groups(&self, placed_with_event: &HashSet<String>) -> Vec<PlaceGroup> {
        let mut order = Vec::new();
        let mut rolls: HashMap<RollKey, Vec<&MediaMetadataDTO>> = HashMap::new();
        for photo in self.photos {
            let is_open = is_photo(photo) && !photo.is_cloud_evicted && !placed_with_event.contains(&photo.file_path);
            let Some(key) = roll_key(photo).filter(|_| is_open) else { continue };
            rolls.entry(key.clone()).or_insert_with(|| { order.push(key); Vec::new() }).push(photo);
        }
        let groups = order.into_iter().filter_map(|key| {
            let photos = &rolls[&key];
            let located = photos.iter().find(|photo| has_place(photo))?;
            let shared = find_shared_place(photos).filter(|shared| shared.is_sure)?;
            let dismiss_key = |path: &String| format!("pred_place:{path}");
            let missing = shared.missing.into_iter();
            let file_paths: Vec<String> =
                missing.filter(|path| !self.dismissed.contains(&dismiss_key(path))).collect();
            (!file_paths.is_empty()).then_some(())?;
            Some(PlaceGroup {
                group_id: format!("place:{}::{}", key.0, key.1),
                roll: roll_of(&located.filename)?.to_string(),
                place: shared.choices.into_iter().next()?,
                evidence: located.filename.clone(),
                confidence: ROLL_PLACE_CONFIDENCE,
                is_safe: ROLL_PLACE_CONFIDENCE >= SAFE_CONFIDENCE,
                dismiss_keys: file_paths.iter().map(dismiss_key).collect(),
                file_paths,
            })
        });
        let mut groups: Vec<PlaceGroup> = groups.collect();
        groups.sort_by_key(|group| Reverse(group.file_paths.len()));
        groups
    }
}

/// The place of another photo, as if it came from the list.
fn place_of(photo: &MediaMetadataDTO) -> PlaceSuggestionDTO {
    let label = photo.place_names().join(", ");
    let text = |field: &Option<String>| field.as_deref().unwrap_or_default().trim().to_string();
    PlaceSuggestionDTO {
        id: format!("photo:{label}"),
        label,
        city: text(&photo.city),
        state: text(&photo.state),
        country: text(&photo.country),
        sublocation: Some(text(&photo.sublocation)).filter(|name| !name.is_empty()),
        latitude: photo.gps.as_ref().map(|gps| gps.latitude),
        longitude: photo.gps.as_ref().map(|gps| gps.longitude),
        source: PlaceSource::Photo,
    }
}

#[cfg(test)]
mod tests;
