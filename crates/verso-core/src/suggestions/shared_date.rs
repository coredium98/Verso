//! The date of an event, from the photos that have one.

use super::typed_date::{DatePrecision, TypedDate};
use super::{has_date, known_date};
use crate::metadata::MediaMetadataDTO;
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedDate {
    pub display_label: String,
    /// What is written in the other photos.
    pub exif_date_string: String,
    /// The photos without any date.
    pub missing: Vec<String>,
}

/// The date that the most photos have. A full date comes before a month or a year alone, and the
/// first one wins a tie.
pub fn shared_date(photos: &[&MediaMetadataDTO], language: &str) -> Option<SharedDate> {
    let dates = photos.iter().filter_map(|photo| TypedDate::read(&known_date(photo)?, language));
    let mut dates: Vec<TypedDate> = dates.collect();
    if dates.iter().any(|date| date.precision == DatePrecision::Exact) {
        dates.retain(|date| date.precision == DatePrecision::Exact);
    }
    let count = |date: &TypedDate| dates.iter().filter(|other| *other == date).count();
    // `max_by_key` keeps the last one of a tie.
    let date = dates.iter().rev().max_by_key(|date| count(date))?;
    Some(SharedDate {
        display_label: date.display_label.clone(),
        exif_date_string: date.exif_date_string.clone(),
        missing: photos.iter().filter(|photo| !has_date(photo)).map(|photo| photo.file_path.clone()).collect(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::photo_index::testing::photo;

    fn shared(dates: &[&str]) -> Option<SharedDate> {
        let photos: Vec<MediaMetadataDTO> = dates
            .iter()
            .enumerate()
            .map(|(number, date)| MediaMetadataDTO {
                capture_date_raw: Some(date.to_string()),
                ..photo(&format!("/{number}.jpg"))
            })
            .collect();
        shared_date(&photos.iter().collect::<Vec<_>>(), "fr")
    }

    #[test]
    fn a_full_date_comes_before_a_year() {
        let found = shared(&["1974:01:01 12:00:00", "1974:01:01 12:00:00", "1974:07:12 15:00:00", ""]).unwrap();
        assert_eq!(found.display_label, "12 juillet 1974");
        assert_eq!(found.exif_date_string, "1974:07:12 12:00:00");
        assert_eq!(found.missing, ["/3.jpg"]);
    }

    #[test]
    fn says_only_what_is_known() {
        assert_eq!(shared(&["1974:01:01 12:00:00"]).unwrap().display_label, "1974");
        assert_eq!(shared(&["1974:07:01 12:00:00"]).unwrap().display_label, "Juillet 1974");
        // The camera gave this one: the first of July is a real day.
        assert_eq!(shared(&["1974:07:01 15:20:00"]).unwrap().display_label, "1er juillet 1974");
        assert_eq!(shared(&["", "0000:00:00 00:00:00"]), None);
    }

    #[test]
    fn the_most_frequent_date_wins_and_then_the_first() {
        let two = ["1974:07:12 15:00:00", "1974:07:13 15:00:00"];
        assert_eq!(shared(&two).unwrap().display_label, "12 juillet 1974");
        assert_eq!(shared(&[two[0], two[1], two[1]]).unwrap().display_label, "13 juillet 1974");
    }
}
