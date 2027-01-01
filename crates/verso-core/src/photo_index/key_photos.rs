//! The few photos to date or to locate first: one per event, where one answer can serve all the
//! others.

use super::events::{has_date, known_faces, EventGroup};
use super::people::people_in;
use super::shared_place::has_place;
use super::PhotoIndex;
use crate::metadata::MediaMetadataDTO;
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::HashMap;

const MOST_PHOTOS: usize = 5;
/// This far below the sharpest photo of its event, a photo is taken for a blurred one. Measured on
/// 300 public photos: the white border of a print hides a part of the blur, and with it a visible
/// blur still falls this low about 9 times in 10. A sharp photo does too in 17 to 32 % of groups of
/// unrelated photos: then another photo of the event is shown, which costs little.
const BLURRED: f64 = 12.0;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyPhoto {
    /// The easiest photo of the event to recognize.
    pub file_path: String,
    pub event: EventGroup,
    /// No photo of the event has a date.
    pub misses_date: bool,
    pub misses_place: bool,
}

/// What the person answered for the event of this photo: they do not know.
fn key_photo_dismissal(path: &str) -> String {
    format!("key_photo:{path}")
}

/// The biggest events without any date or any place, with one photo each.
pub(super) fn find_key_photos(
    index: &PhotoIndex,
    by_path: &HashMap<&str, &MediaMetadataDTO>,
    events: Vec<EventGroup>,
) -> Result<Vec<KeyPhoto>, String> {
    let dismissed = index.dismissed()?;
    let mut found = Vec::new();
    for event in events {
        if event.file_paths.iter().any(|path| dismissed.contains(&key_photo_dismissal(path))) {
            continue;
        }
        let photos: Vec<&MediaMetadataDTO> =
            event.file_paths.iter().filter_map(|path| by_path.get(path.as_str()).copied()).collect();
        let misses_date = !photos.iter().any(|photo| has_date(photo));
        let misses_place = !photos.iter().any(|photo| has_place(photo));
        if misses_date || misses_place {
            found.push((photos, KeyPhoto { file_path: String::new(), event, misses_date, misses_place }));
        }
    }
    found.sort_by_key(|(photos, _)| Reverse(photos.len()));
    found.truncate(MOST_PHOTOS);
    let mut keys = Vec::new();
    for (photos, key) in found {
        if let Some(file_path) = easiest_to_recognize(index, &photos)? {
            keys.push(KeyPhoto { file_path, ..key });
        }
    }
    Ok(keys)
}

/// The photo with the most people who have a name, then with the most faces, then the one in the
/// middle. A blurred photo only serves when all of them are.
fn easiest_to_recognize(
    index: &PhotoIndex,
    photos: &[&MediaMetadataDTO],
) -> Result<Option<String>, String> {
    let paths: Vec<&str> = photos.iter().map(|photo| photo.file_path.as_str()).collect();
    let (scans, (_, faces)) = (index.scans(&paths)?, known_faces(index, &paths)?);
    let sharpness = |path: &str| scans.get(path).and_then(|scan| scan.sharpness);
    let sharpest = paths.iter().filter_map(|path| sharpness(path)).fold(0.0, f64::max);
    let is_blurred = |path: &str| sharpness(path).is_some_and(|score| score < sharpest - BLURRED);
    let easiest = photos.iter().enumerate().max_by_key(|(place, photo)| {
        let path = photo.file_path.as_str();
        let from_middle = (2 * place + 1).abs_diff(photos.len());
        let face_count = faces.get(path).map_or(0, Vec::len);
        (!is_blurred(path), people_in(photo).len(), face_count, Reverse(from_middle), Reverse(*place))
    });
    Ok(easiest.map(|(_, photo)| photo.file_path.clone()))
}

#[cfg(test)]
mod tests {
    use super::super::testing::{face, photo, TestIndex, MODEL};
    use super::super::{PhotoAnalysis, PhotoScan, PhotoStamp};
    use super::*;

    /// A photo with a number of faces and a sharpness.
    fn save(test: &TestIndex, photo: &MediaMetadataDTO, faces: usize, sharpness: f64) {
        let analysis = PhotoAnalysis {
            photo: PhotoStamp::from(photo),
            scan: PhotoScan { sharpness: Some(sharpness), ..Default::default() },
            faces: (0..faces).map(|number| face(0.1 * number as f64, &[1.0, 0.0])).collect(),
            setting: None,
            look: None,
        };
        test.index.save(MODEL, &[analysis]).unwrap();
    }

    fn event(photos: &[MediaMetadataDTO]) -> EventGroup {
        let file_paths: Vec<String> = photos.iter().map(|photo| photo.file_path.clone()).collect();
        EventGroup {
            group_id: format!("event-{}", file_paths[0]),
            file_paths,
            clues: Vec::new(),
            is_confirmed: false,
            place: None,
        }
    }

    fn find(test: &TestIndex, events: &[Vec<MediaMetadataDTO>]) -> Vec<KeyPhoto> {
        let by_path = events.iter().flatten().map(|photo| (photo.file_path.as_str(), photo)).collect();
        find_key_photos(&test.index, &by_path, events.iter().map(|e| event(e)).collect()).unwrap()
    }

    fn roll(name: &str, count: usize) -> Vec<MediaMetadataDTO> {
        (1..=count).map(|number| photo(&format!("/Boîte/{name}{number}.jpg"))).collect()
    }

    #[test]
    fn shows_the_photo_that_is_the_easiest_to_recognize() {
        let test = TestIndex::new();
        let mut photos = roll("a", 5);
        photos.iter().for_each(|photo| save(&test, photo, 0, 60.0));
        let shown = |photos: &[MediaMetadataDTO]| find(&test, &[photos.to_vec()])[0].file_path.clone();
        assert_eq!(shown(&photos), "/Boîte/a3.jpg");
        save(&test, &photos[4], 4, 60.0);
        assert_eq!(shown(&photos), "/Boîte/a5.jpg");
        // One name says more than many faces.
        photos[0].people = vec!["Rose".into()];
        assert_eq!(shown(&photos), "/Boîte/a1.jpg");
        // It is blurred, and another photo of the event is not.
        save(&test, &photos[0], 1, 47.0);
        assert_eq!(shown(&photos), "/Boîte/a5.jpg");
        photos.iter().for_each(|photo| save(&test, photo, 0, 20.0));
        assert_eq!(shown(&photos), "/Boîte/a1.jpg");
    }

    #[test]
    fn leaves_out_an_event_that_has_a_date_and_a_place() {
        let test = TestIndex::new();
        let (mut dated, mut known) = (roll("a", 3), roll("b", 4));
        dated[1].capture_date_raw = Some("1974:07:12 12:00:00".into());
        known[0].capture_date_raw = Some("1974:07:12 12:00:00".into());
        known[3].city = Some("Magog".into());
        let found = find(&test, &[dated, known, roll("c", 5)]);
        let sizes: Vec<usize> = found.iter().map(|key| key.event.file_paths.len()).collect();
        assert_eq!(sizes, [5, 3]);
    }

    #[test]
    fn keeps_the_five_biggest_events_and_forgets_the_unknown_ones() {
        let test = TestIndex::new();
        let events: Vec<_> = (3..10).map(|count| roll(&format!("{count}-"), count)).collect();
        let sizes = |test: &TestIndex| -> Vec<usize> {
            find(test, &events).iter().map(|key| key.event.file_paths.len()).collect()
        };
        assert_eq!(sizes(&test), [9, 8, 7, 6, 5]);
        // "I do not know" on any photo of an event is an answer for all of it.
        test.index.dismiss(&[key_photo_dismissal("/Boîte/8-2.jpg")]).unwrap();
        assert_eq!(sizes(&test), [9, 7, 6, 5, 4]);
    }
}
