//! Why a photo cannot have been taken on its date. A doubt is not enough.

use crate::calendar::{is_day, parts_of};
use crate::metadata::MediaMetadataDTO;
use crate::photo_index::{Lives, PersonLife, FIRST_YEAR};
use crate::rules::timestamp::{iso_timestamp, now_ms};
use serde::Serialize;
use std::collections::HashSet;

const DAY_MS: i64 = 86_400_000;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum DateProblem {
    Future,
    TooOld,
    Unreadable,
    BeforeBirth { person: PersonLife },
    AfterDeath { person: PersonLife },
}

/// The answer "this date is right". Another date of the photo is asked about again.
pub fn date_problem_key(photo: &MediaMetadataDTO) -> Option<String> {
    let (year, month, day) = parts_of(photo.capture_date_raw.as_deref()?.trim())?;
    Some(format!("date_problem:{}:{year}:{month}:{day}", photo.file_path))
}

/// Nothing when the person said that the date is right.
pub fn open_date_problem(photo: &MediaMetadataDTO, lives: &Lives, dismissed: &HashSet<String>) -> Option<DateProblem> {
    let problem = date_problem(photo, lives)?;
    let is_right = date_problem_key(photo).is_some_and(|key| dismissed.contains(&key));
    (!is_right || problem == DateProblem::Unreadable).then_some(problem)
}

/// Nothing for a photo without a date.
fn date_problem(photo: &MediaMetadataDTO, lives: &Lives) -> Option<DateProblem> {
    let raw = photo.capture_date_raw.as_deref().map(str::trim).filter(|raw| !raw.is_empty())?;
    let parts = parts_of(raw).filter(|(year, month, day)| *year > 0 && is_day(*year, *month, *day));
    let Some((year, month, day)) = parts else { return Some(DateProblem::Unreadable) };
    if year < FIRST_YEAR {
        return Some(DateProblem::TooOld);
    }
    // It can already be tomorrow where the photo was taken.
    let tomorrow = iso_timestamp(now_ms() + DAY_MS);
    if format!("{year:04}-{month:02}-{day:02}").as_str() > &tomorrow[..10] {
        return Some(DateProblem::Future);
    }
    photo.everyone().into_iter().find_map(|name| {
        let key = name.to_lowercase();
        let (birth_year, death_year) = (lives.births.get(&key).copied(), lives.deaths.get(&key).copied());
        let person = PersonLife { name, birth_year, death_year, birth_contact: lives.contacts.get(&key).cloned() };
        if birth_year.is_some_and(|birth| birth > year) {
            Some(DateProblem::BeforeBirth { person })
        } else if death_year.is_some_and(|death| death < year) {
            Some(DateProblem::AfterDeath { person })
        } else {
            None
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::photo_index::testing::photo;
    use crate::rules::timestamp::this_year;

    fn problem(date: &str) -> Option<DateProblem> {
        let lives = Lives {
            births: [("rose".to_string(), 1950), ("paul".to_string(), 1900)].into(),
            deaths: [("paul".to_string(), 1980)].into(),
            ..Default::default()
        };
        let people = vec!["Rose".to_string(), "Paul".to_string()];
        date_problem(&MediaMetadataDTO { capture_date_raw: Some(date.into()), people, ..photo("/a.jpg") }, &lives)
    }

    #[test]
    fn a_date_that_the_person_says_is_right_is_not_asked_again() {
        let lives = Lives { births: [("rose".to_string(), 1950)].into(), ..Default::default() };
        let dated = |date: &str| MediaMetadataDTO {
            capture_date_raw: Some(date.into()),
            people: vec!["Rose".into()],
            ..photo("/a.jpg")
        };
        let key = date_problem_key(&dated("1920:07:12 10:00:00")).unwrap();
        assert_eq!(key, "date_problem:/a.jpg:1920:7:12");
        let dismissed = HashSet::from([key]);
        assert_eq!(open_date_problem(&dated("1920:07:12 10:00:00"), &lives, &dismissed), None);
        assert!(open_date_problem(&dated("1921:07:12 10:00:00"), &lives, &dismissed).is_some());
    }

    #[test]
    fn finds_the_dates_that_cannot_be() {
        let person = |name: &str, birth, death| PersonLife {
            name: name.into(),
            birth_year: Some(birth),
            death_year: death,
            birth_contact: None,
        };
        for (date, expected) in [
            ("1960:07:12 10:00:00", None),
            ("1950", None),
            ("1960:07", None),
            ("", None),
            ("0000:00:00 00:00:00", Some(DateProblem::Unreadable)),
            ("1975:02:31 10:00:00", Some(DateProblem::Unreadable)),
            ("été", Some(DateProblem::Unreadable)),
            ("1700:01:01 00:00:00", Some(DateProblem::TooOld)),
            ("1940:01:01 00:00:00", Some(DateProblem::BeforeBirth { person: person("Rose", 1950, None) })),
            ("1985:01:01 00:00:00", Some(DateProblem::AfterDeath { person: person("Paul", 1900, Some(1980)) })),
        ] {
            assert_eq!(problem(date), expected, "{date}");
        }
        assert_eq!(problem(&format!("{}:01:01 00:00:00", this_year() + 2)), Some(DateProblem::Future));
    }

    #[test]
    fn today_and_tomorrow_are_possible() {
        let date = |later: i64| iso_timestamp(now_ms() + later * DAY_MS)[..10].replace('-', ":");
        let found = |later: i64| {
            let capture_date_raw = Some(format!("{} 23:59:59", date(later)));
            date_problem(&MediaMetadataDTO { capture_date_raw, ..photo("/a.jpg") }, &Lives::default())
        };
        assert_eq!((found(0), found(1)), (None, None));
        assert_eq!(found(3), Some(DateProblem::Future));
    }
}
