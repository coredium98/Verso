//! What the copies of a photo say, and how the one that stays receives it.
//!
//! Nothing is guessed: when two copies contradict each other, the person is asked.

use crate::calendar::known_day;
use crate::metadata::{FaceRegion, MediaMetadataDTO, MediaMetadataPatch};
use crate::voice;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::Path;

/// Positions closer than this, in degrees, are the same place: about one kilometer.
const SAME_PLACE: f64 = 0.01;
/// Copies with the same shape show the same part of the picture, so their faces are at the same place.
const SAME_SHAPE: f64 = 0.01;

/// What a person gave to a photo. The trash would take it away with the photo.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", content = "text", rename_all = "camelCase")]
pub enum WrittenDetail {
    /// The day, such as `1985-07-14`, or only `1985-07` or `1985` when nobody knows more. A date that is
    /// no day is as it is written.
    Date(String),
    /// The names of the place, or its position when it has no name.
    Place(String),
    Person(String),
    Caption(String),
    /// From 1 to 5.
    Stars(String),
    /// The name of the photo that has a recording beside it.
    Voice(String),
}

/// What happens to the photo that stays when its copies leave.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MergePlan {
    /// What the photo that stays receives.
    pub added: Vec<WrittenDetail>,
    /// What nothing can keep.
    pub lost: Vec<WrittenDetail>,
    /// The copies do not say the same thing. One of each list is right.
    pub questions: Vec<Vec<WrittenDetail>>,
    /// The names of the photos that could not be read. Nobody knows what would be lost with them.
    pub unread: Vec<String>,
    /// A photo that leaves may not be a copy: something moved, or it was taken at another moment. The
    /// person looks before.
    pub may_differ: bool,
    /// Each photo that leaves has the same picture as one that stays, point for point.
    pub is_exact: bool,
    /// Every photo was read, and every question has its answer.
    pub is_ready: bool,
}

fn filled(text: &Option<String>) -> Option<&str> {
    text.as_deref().map(str::trim).filter(|text| !text.is_empty())
}

fn day_of(photo: &MediaMetadataDTO) -> Option<String> {
    let raw = filled(&photo.capture_date_raw)?;
    Some(known_day(raw).unwrap_or_else(|| raw.to_string()))
}

fn place_of(photo: &MediaMetadataDTO) -> Option<String> {
    let names = photo.place_names().join(", ");
    let gps = photo.gps.as_ref().map(|gps| format!("{:.4}, {:.4}", gps.latitude, gps.longitude));
    Some(names).filter(|names| !names.is_empty()).or(gps)
}

fn stars_of(photo: &MediaMetadataDTO) -> u8 {
    photo.rating.unwrap_or(0)
}

/// Everything that a photo says, without its voice.
pub fn written_details(photo: &MediaMetadataDTO) -> Vec<WrittenDetail> {
    let stars = Some(stars_of(photo)).filter(|stars| *stars > 0);
    let people = photo.everyone().into_iter().map(WrittenDetail::Person);
    let date = day_of(photo).map(WrittenDetail::Date);
    let first = date.into_iter().chain(place_of(photo).map(WrittenDetail::Place));
    let caption = filled(&photo.caption).map(|text| WrittenDetail::Caption(text.to_string()));
    let stars = stars.map(|stars| WrittenDetail::Stars(stars.to_string()));
    first.chain(people).chain(caption).chain(stars).collect()
}

/// True when two dates can both be right: `1985` and `1985-07-14`.
fn is_same_date(a: &MediaMetadataDTO, b: &MediaMetadataDTO) -> bool {
    day_of(a).zip(day_of(b)).is_some_and(|(a, b)| a.starts_with(&b) || b.starts_with(&a))
}

/// True when two photos can be at the same place: one says more than the other, or they are close.
fn is_same_place(a: &MediaMetadataDTO, b: &MediaMetadataDTO) -> bool {
    let names = |photo: &MediaMetadataDTO| -> HashSet<String> {
        photo.place_names().iter().map(|name| name.to_lowercase()).collect()
    };
    let (of_a, of_b) = (names(a), names(b));
    if !of_a.is_empty() && !of_b.is_empty() {
        return of_a.is_subset(&of_b) || of_b.is_subset(&of_a);
    }
    let close = |a: f64, b: f64| (a - b).abs() < SAME_PLACE;
    let positions = a.gps.as_ref().zip(b.gps.as_ref());
    positions.is_some_and(|(a, b)| close(a.latitude, b.latitude) && close(a.longitude, b.longitude))
}

/// The different answers of some photos to one question. Each one is told by its fullest photo.
struct Choices<'a> {
    photos: Vec<&'a MediaMetadataDTO>,
    /// A photo that stays already gives this answer.
    is_kept: Vec<bool>,
}

impl<'a> Choices<'a> {
    fn of(
        keep: &'a [MediaMetadataDTO],
        leave: &'a [MediaMetadataDTO],
        is_same: impl Fn(&MediaMetadataDTO, &MediaMetadataDTO) -> bool,
        fullness: impl Fn(&MediaMetadataDTO) -> usize,
    ) -> Self {
        let mut choices = Self { photos: Vec::new(), is_kept: Vec::new() };
        let kept = keep.iter().map(|photo| (photo, true));
        for (photo, is_kept) in kept.chain(leave.iter().map(|photo| (photo, false))) {
            if fullness(photo) == 0 {
                continue;
            }
            match choices.photos.iter().position(|known| is_same(known, photo)) {
                Some(at) if fullness(photo) > fullness(choices.photos[at]) => choices.photos[at] = photo,
                Some(_) => {}
                None => {
                    choices.photos.push(photo);
                    choices.is_kept.push(is_kept);
                }
            }
        }
        choices
    }

    /// Something would be lost, and the photos do not agree on what is right.
    fn is_question(&self) -> bool {
        self.photos.len() > 1 && self.is_kept.contains(&false)
    }

    fn answer(&self, is_right: impl Fn(&MediaMetadataDTO) -> bool) -> Option<&'a MediaMetadataDTO> {
        match self.photos.as_slice() {
            [only] => Some(only),
            _ if self.is_question() => self.photos.iter().copied().find(|photo| is_right(photo)),
            _ => None,
        }
    }
}

/// Completes the place of `kept` with the one of `right`, or replaces it when it is another one.
fn write_place(kept: &MediaMetadataDTO, right: &MediaMetadataDTO, patch: &mut MediaMetadataPatch) {
    let completes = place_of(kept).is_none() || is_same_place(kept, right);
    let field = |before: &Option<String>, after: &Option<String>| match (filled(before), filled(after)) {
        (None, Some(after)) => Some(after.to_string()),
        (Some(before), after) if !completes && Some(before) != after => {
            Some(after.unwrap_or_default().to_string())
        }
        _ => None,
    };
    patch.sublocation = field(&kept.sublocation, &right.sublocation);
    patch.city = field(&kept.city, &right.city);
    patch.state = field(&kept.state, &right.state);
    patch.country = field(&kept.country, &right.country);
    if kept.gps.is_none() || !completes {
        patch.gps = right.gps.clone();
        // The position of another place would contradict the names.
        patch.removes_position = right.gps.is_none() && kept.gps.is_some();
    }
}

fn has_same_shape(a: &MediaMetadataDTO, b: &MediaMetadataDTO) -> bool {
    let shape = |photo: &MediaMetadataDTO| {
        let (width, height) = photo.pixel_width.zip(photo.pixel_height).filter(|size| size.1 > 0)?;
        Some(f64::from(width) / f64::from(height))
    };
    shape(a).zip(shape(b)).is_some_and(|(a, b)| (a / b - 1.0).abs() < SAME_SHAPE)
}

/// The faces that `leave` names and that `kept` does not show. None takes the place of another name.
fn faces_to_add(kept: &MediaMetadataDTO, leave: &[MediaMetadataDTO]) -> Vec<FaceRegion> {
    let is_near = |a: &FaceRegion, b: &FaceRegion| {
        (a.x - b.x).abs() < (a.width + b.width) / 2.0 && (a.y - b.y).abs() < (a.height + b.height) / 2.0
    };
    let mut named: Vec<FaceRegion> =
        kept.face_regions.iter().filter(|face| !face.name.trim().is_empty()).cloned().collect();
    let before = named.len();
    for face in leave.iter().filter(|copy| has_same_shape(kept, copy)).flat_map(|copy| &copy.face_regions) {
        let is_known = |known: &FaceRegion| {
            known.name.trim().to_lowercase() == face.name.trim().to_lowercase() || is_near(known, face)
        };
        if !face.name.trim().is_empty() && !named.iter().any(is_known) {
            named.push(face.clone());
        }
    }
    named.split_off(before)
}

/// Plans what the first photo of `keep` receives when the photos of `leave` go away. What another
/// photo that stays already says is not lost, so it is not copied.
pub fn plan_merge(
    keep: &[MediaMetadataDTO],
    leave: &[MediaMetadataDTO],
    answers: &[WrittenDetail],
) -> (MergePlan, MediaMetadataPatch) {
    let (mut plan, mut patch) = (MergePlan::default(), MediaMetadataPatch::default());
    let Some(kept) = keep.first().filter(|_| !leave.is_empty()) else { return (plan, patch) };
    let unread = keep.iter().chain(leave).filter(|photo| !photo.metadata_loaded);
    plan.unread = unread.map(|photo| photo.filename.clone()).collect();
    if !plan.unread.is_empty() {
        return (plan, patch);
    }
    plan.is_ready = true;

    let dates = Choices::of(keep, leave, is_same_date, |photo| day_of(photo).map_or(0, |day| day.len()));
    let date = |photo: &MediaMetadataDTO| day_of(photo).map(WrittenDetail::Date);
    let places = Choices::of(keep, leave, is_same_place, |photo| {
        photo.place_names().len() * 2 + usize::from(photo.gps.is_some())
    });
    let place = |photo: &MediaMetadataDTO| place_of(photo).map(WrittenDetail::Place);
    let is_answer = |detail: Option<WrittenDetail>| detail.is_some_and(|detail| answers.contains(&detail));
    let right_date = dates.answer(|photo| is_answer(date(photo)));
    let right_place = places.answer(|photo| is_answer(place(photo)));

    if dates.is_question() {
        plan.questions.push(dates.photos.iter().filter_map(|photo| date(photo)).collect());
        plan.is_ready &= right_date.is_some();
    }
    if places.is_question() {
        plan.questions.push(places.photos.iter().filter_map(|photo| place(photo)).collect());
        plan.is_ready &= right_place.is_some();
    }
    if let Some(right) = right_date.filter(|right| keep.iter().all(|photo| day_of(photo) != day_of(right))) {
        patch.exif_date_string = filled(&right.capture_date_raw).map(str::to_string);
        plan.added.extend(date(right));
    }
    if let Some(right) = right_place.filter(|right| !keep.iter().any(|photo| std::ptr::eq(photo, *right))) {
        write_place(kept, right, &mut patch);
        if place_of(kept) != place_of(right) {
            plan.added.extend(place(right));
        }
    }

    let everyone = |photos: &[MediaMetadataDTO]| MediaMetadataDTO {
        people: photos.iter().flat_map(MediaMetadataDTO::everyone).collect(),
        ..Default::default()
    };
    let known: HashSet<String> = everyone(keep).everyone().iter().map(|name| name.to_lowercase()).collect();
    let mut missing = everyone(leave).everyone();
    missing.retain(|name| !known.contains(&name.to_lowercase()));
    if !missing.is_empty() {
        patch.people = Some(kept.everyone().into_iter().chain(missing.clone()).collect());
        plan.added.extend(missing.into_iter().map(WrittenDetail::Person));
    }
    if keep.len() == 1 {
        patch.added_face_regions = Some(faces_to_add(kept, leave)).filter(|faces| !faces.is_empty());
    }

    for caption in leave.iter().filter_map(|photo| filled(&photo.caption)) {
        let mut texts = keep.iter().filter_map(|photo| filled(&photo.caption)).chain(
            patch.added_captions.iter().map(String::as_str),
        );
        if !texts.any(|known| known.contains(caption)) {
            patch.added_captions.push(caption.to_string());
            plan.added.push(WrittenDetail::Caption(caption.to_string()));
        }
    }

    let most = |photos: &[MediaMetadataDTO]| photos.iter().map(stars_of).max().unwrap_or(0);
    if most(leave) > most(keep) {
        patch.rating = Some(most(leave));
        plan.added.push(WrittenDetail::Stars(most(leave).to_string()));
    }

    // One recording can go beside the photo that stays. It has the name of the photo.
    let voice = |photo: &MediaMetadataDTO| voice::leaving_with(Path::new(&photo.file_path));
    let mut is_free = voice::existing(Path::new(&kept.file_path)).is_none()
        && voice::path_of(Path::new(&kept.file_path)).is_some();
    for copy in leave.iter().filter(|copy| voice(copy).is_some()) {
        let detail = WrittenDetail::Voice(copy.filename.clone());
        if is_free { plan.added.push(detail) } else { plan.lost.push(detail) }
        is_free = false;
    }
    (plan, patch)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::metadata::GPSCoordinate;
    use crate::photo_index::testing::{face, named, photo};
    use WrittenDetail::*;

    fn dated(path: &str, raw: &str) -> MediaMetadataDTO {
        MediaMetadataDTO { capture_date_raw: Some(raw.into()), ..photo(path) }
    }

    fn placed(path: &str, names: [&str; 2], gps: Option<(f64, f64)>) -> MediaMetadataDTO {
        let name = |text: &str| Some(text.to_string()).filter(|text| !text.is_empty());
        let gps = gps.map(|(latitude, longitude)| GPSCoordinate { latitude, longitude, altitude: None });
        MediaMetadataDTO { city: name(names[0]), country: name(names[1]), gps, ..photo(path) }
    }

    #[test]
    fn tells_what_is_written_in_a_photo() {
        let empty = photo("/album/a.jpg");
        assert_eq!(written_details(&empty), []);
        let written = MediaMetadataDTO {
            city: Some("Québec".into()),
            country: Some("Canada".into()),
            people: vec!["Zoé".into(), " Ana ".into()],
            caption: Some(" Au chalet ".into()),
            rating: Some(5),
            ..dated("/album/b.jpg", "1985:07:01 12:00:00")
        };
        let expected = serde_json::json!([
            { "kind": "date", "text": "1985-07" },
            { "kind": "place", "text": "Québec, Canada" },
            { "kind": "person", "text": "Zoé" },
            { "kind": "person", "text": "Ana" },
            { "kind": "caption", "text": "Au chalet" },
            { "kind": "stars", "text": "5" },
        ]);
        assert_eq!(serde_json::to_value(written_details(&written)).unwrap(), expected);
        assert_eq!(written_details(&dated("/album/c.jpg", "été 1985")), [Date("été 1985".into())]);
    }

    #[test]
    fn the_photo_that_stays_receives_what_only_its_copies_say() {
        let keep = [MediaMetadataDTO {
            people: vec!["Rose".into()],
            caption: Some("Noël chez Rose".into()),
            ..photo("/album/a.jpg")
        }];
        let leave = [
            MediaMetadataDTO {
                people: vec!["rose".into(), "Paul".into()],
                caption: Some("Le réveillon".into()),
                rating: Some(5),
                ..dated("/album/b.jpg", "1985:12:24 20:00:00")
            },
            // The same day at another hour contradicts nothing.
            MediaMetadataDTO { caption: Some("Noël".into()), ..dated("/album/c.jpg", "1985:12:24 12:00:00") },
        ];
        let (plan, patch) = plan_merge(&keep, &leave, &[]);
        assert!(plan.is_ready && plan.lost.is_empty() && plan.questions.is_empty(), "{plan:?}");
        let added = [
            Date("1985-12-24".into()), Person("Paul".into()), Caption("Le réveillon".into()), Stars("5".into()),
        ];
        assert_eq!(plan.added, added);
        assert_eq!(patch.exif_date_string.as_deref(), Some("1985:12:24 20:00:00"));
        assert_eq!(patch.people.unwrap(), ["Rose", "Paul"]);
        assert_eq!((patch.added_captions, patch.rating), (vec!["Le réveillon".to_string()], Some(5)));

        // Another photo that stays says it all: nothing is lost, so nothing is copied.
        let (plan, _) = plan_merge(&[keep[0].clone(), leave[0].clone()], &leave[1..], &[]);
        assert_eq!(plan, MergePlan { is_ready: true, ..Default::default() });
        // Nobody knows what a copy says while it is only in the cloud.
        let unread = MediaMetadataDTO { metadata_loaded: false, ..photo("/album/d.jpg") };
        let (plan, _) = plan_merge(&keep, &[leave[0].clone(), unread], &[]);
        assert_eq!(plan, MergePlan { unread: vec!["d.jpg".into()], ..Default::default() });
        // Nothing stays, or nothing leaves: there is nothing to merge.
        assert!(!plan_merge(&[], &leave, &[]).0.is_ready && !plan_merge(&keep, &[], &[]).0.is_ready);
    }

    #[test]
    fn two_dates_are_a_question_and_never_a_guess() {
        let (keep, leave) = ([dated("/album/a.jpg", "2019:03:02 10:00:00")], [dated("/album/b.jpg", "1985:07:14 12:00:00")]);
        let (plan, patch) = plan_merge(&keep, &leave, &[]);
        assert_eq!(plan.questions, [[Date("2019-03-02".into()), Date("1985-07-14".into())]]);
        assert!(!plan.is_ready && plan.added.is_empty() && patch.exif_date_string.is_none());

        let (plan, patch) = plan_merge(&keep, &leave, &[Date("1985-07-14".into())]);
        assert!(plan.is_ready);
        assert_eq!(plan.added, [Date("1985-07-14".into())]);
        assert_eq!(patch.exif_date_string.as_deref(), Some("1985:07:14 12:00:00"));
        let (plan, patch) = plan_merge(&keep, &leave, &[Date("2019-03-02".into())]);
        assert!(plan.is_ready && plan.added.is_empty() && patch.exif_date_string.is_none());
        // A year does not contradict a day of that year, which says more.
        let year = dated("/album/c.jpg", "1985:01:01 12:00:00");
        let (plan, patch) = plan_merge(std::slice::from_ref(&year), &leave, &[]);
        assert!(plan.is_ready && plan.questions.is_empty());
        assert_eq!(plan.added, [Date("1985-07-14".into())]);
        assert_eq!(patch.exif_date_string.as_deref(), Some("1985:07:14 12:00:00"));
        assert!(plan_merge(&leave, &[year], &[]).0.added.is_empty());
        // The answer to another question is no answer.
        assert!(!plan_merge(&keep, &leave, &[Date("1990-01-01".into())]).0.is_ready);
    }

    #[test]
    fn a_fuller_place_completes_and_another_one_is_a_question() {
        let magog = placed("/album/a.jpg", ["Magog", ""], None);
        let fuller = placed("/album/b.jpg", ["magog", "Canada"], Some((45.26, -72.14)));
        let (plan, patch) = plan_merge(std::slice::from_ref(&magog), &[fuller], &[]);
        assert!(plan.is_ready && plan.questions.is_empty());
        assert_eq!((patch.city, patch.country.as_deref()), (None, Some("Canada")));
        assert_eq!(patch.gps.unwrap().latitude, 45.26);

        let here = placed("/album/a.jpg", ["Magog", "Canada"], Some((45.26, -72.14)));
        let paris = placed("/album/b.jpg", ["Paris", ""], None);
        let (plan, _) = plan_merge(std::slice::from_ref(&here), std::slice::from_ref(&paris), &[]);
        assert_eq!(plan.questions, [[Place("Magog, Canada".into()), Place("Paris".into())]]);
        let (plan, patch) = plan_merge(&[here], &[paris], &[Place("Paris".into())]);
        assert!(plan.is_ready);
        // Nothing of the other place stays.
        assert_eq!((patch.city.as_deref(), patch.country.as_deref()), (Some("Paris"), Some("")));
        assert!(patch.gps.is_none() && patch.removes_position);
    }

    #[test]
    fn a_named_face_follows_only_when_the_picture_has_the_same_shape() {
        let keep = [named("/album/a.jpg", 0.2, "Rose")];
        let copy = MediaMetadataDTO {
            face_regions: vec![
                FaceRegion { name: "Paul".into(), ..face(0.7, &[]).region("/album/b.jpg", 0, "manual") },
                FaceRegion { name: "Marie".into(), ..face(0.21, &[]).region("/album/b.jpg", 1, "manual") },
            ],
            ..photo("/album/b.jpg")
        };
        let (_, patch) = plan_merge(&keep, std::slice::from_ref(&copy), &[]);
        let faces = patch.added_face_regions.unwrap();
        // Marie is where Rose already is: her name follows, and no face changes its name.
        assert_eq!(faces.iter().map(|face| face.name.as_str()).collect::<Vec<_>>(), ["Paul"]);
        assert_eq!(patch.people.unwrap(), ["Rose", "Paul", "Marie"]);

        let cropped = MediaMetadataDTO { pixel_width: Some(600), ..copy };
        let (plan, patch) = plan_merge(&keep, &[cropped], &[]);
        assert!(patch.added_face_regions.is_none());
        assert_eq!(plan.added, [Person("Paul".into()), Person("Marie".into())]);
    }
}
