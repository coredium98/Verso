//! The printed dates of a folder, to confirm all together.
//!
//! One camera made most photos of a folder, so one photo can tell how the others are read, and one
//! answer of the person can serve all of them. A date that looks wrong is always shown apart.

use super::dating::Lives;
use super::events::When;
use super::people::people_in;
use super::{local_photos, PhotoIndex, PhotoScan};
use crate::metadata::MediaMetadataDTO;
use crate::printed_date::{find_printed_date, DayOrder, PrintedDate};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::path::{Path, PathBuf};

/// With fewer photos, a question about the folder takes longer than the photos themselves.
const FEWEST_PHOTOS: usize = 3;
/// Two dates further apart do not confirm each other.
const NEAR_DAYS: u64 = 365;
/// A date is alone when fewer than one other date in this many is near.
const LONE_SHARE: usize = 33;

/// Whether the printed dates of a folder can be trusted.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PrintedDatesTrust {
    /// They are proposed together.
    Yes,
    /// They are hidden, also those of the photos that come later.
    No,
    /// Each of them is proposed alone.
    OneByOne,
}

/// What the person said about the printed dates of one folder. Its subfolders are not concerned.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PrintedDatesChoice {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trust: Option<PrintedDatesTrust>,
    /// How to read `5 7 94`, when no photo of the folder tells it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order: Option<DayOrder>,
}

/// The answers of the person, by folder.
pub type PrintedDatesChoices = BTreeMap<PathBuf, PrintedDatesChoice>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FolderOrder {
    /// No photo tells it.
    Unknown,
    DayFirst,
    MonthFirst,
    /// Two cameras: a date with two readings stays unclear.
    Mixed,
}

impl FolderOrder {
    fn of<'a>(dates: impl Iterator<Item = &'a PrintedDate>, chosen: Option<DayOrder>) -> Self {
        dates.filter_map(PrintedDate::order).chain(chosen).fold(Self::Unknown, |known, order| {
            match (known, order) {
                (Self::Unknown | Self::DayFirst, DayOrder::DayFirst) => Self::DayFirst,
                (Self::Unknown | Self::MonthFirst, DayOrder::MonthFirst) => Self::MonthFirst,
                _ => Self::Mixed,
            }
        })
    }

    fn read<'a>(self, date: &'a PrintedDate) -> Option<&'a str> {
        match self {
            Self::DayFirst => date.read_as(DayOrder::DayFirst),
            Self::MonthFirst => date.read_as(DayOrder::MonthFirst),
            Self::Unknown | Self::Mixed => date.certain(),
        }
    }
}

/// Why a printed date may be wrong.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum DateDoubt {
    /// The day and the month can be exchanged.
    TwoReadings,
    BeforeBirth { name: String, year: i32 },
    AfterDeath { name: String, year: i32 },
    /// The other dates of the folder are more than a year away.
    Alone,
}

/// The photos that have the same printed date.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintedDay {
    /// One date, or two when the day and the month can be exchanged.
    #[serde(rename = "datesISO")]
    pub dates_iso: Vec<String>,
    /// What is printed, written in each way that was found.
    pub printed: Vec<String>,
    pub file_paths: Vec<String>,
    pub doubts: Vec<DateDoubt>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintedDatesFolder {
    pub folder_path: String,
    pub relative_folder: String,
    pub trust: Option<PrintedDatesTrust>,
    pub order: FolderOrder,
    /// Only the person can tell how to read some dates, now or in an earlier answer.
    pub asks_order: bool,
    pub photo_count: usize,
    /// First those to look at, then in the order of time. Empty when the dates are hidden.
    pub days: Vec<PrintedDay>,
}

/// The printed dates of some photos, read the way their folder tells.
pub(super) struct FolderReader<'a> {
    orders: HashMap<&'a Path, FolderOrder>,
    choices: &'a PrintedDatesChoices,
}

fn folder_of(photo: &MediaMetadataDTO) -> &Path {
    Path::new(&photo.file_path).parent().unwrap_or(Path::new(""))
}

pub(super) fn printed_on(scan: &PhotoScan) -> Option<PrintedDate> {
    find_printed_date(&[scan.ocr_date_raw.clone()?])
}

impl<'a> FolderReader<'a> {
    /// The photos that already have a date count too: they show how the camera prints.
    pub fn new(
        photos: &[&'a MediaMetadataDTO],
        scans: &HashMap<String, PhotoScan>,
        choices: &'a PrintedDatesChoices,
    ) -> Self {
        let mut dates: HashMap<&Path, Vec<PrintedDate>> = HashMap::new();
        for photo in photos {
            let printed = scans.get(&photo.file_path).and_then(printed_on);
            dates.entry(folder_of(photo)).or_default().extend(printed);
        }
        let orders = dates.into_iter().map(|(folder, dates)| {
            let chosen = choices.get(folder).and_then(|choice| choice.order);
            (folder, FolderOrder::of(dates.iter(), chosen))
        });
        Self { orders: orders.collect(), choices }
    }

    /// The date printed on a photo. Two dates when it is unclear, none when the person hid them.
    pub fn dates(&self, photo: &MediaMetadataDTO, scan: &PhotoScan) -> Option<(PrintedDate, Vec<String>)> {
        let folder = folder_of(photo);
        let trust = self.choices.get(folder).and_then(|choice| choice.trust);
        if trust == Some(PrintedDatesTrust::No) {
            return None;
        }
        let printed = printed_on(scan)?;
        let order = self.orders.get(folder).copied().unwrap_or(FolderOrder::Unknown);
        let dates = match order.read(&printed) {
            Some(date) => vec![date.to_string()],
            None => printed.readings().map(str::to_string).collect(),
        };
        Some((printed, dates))
    }
}

/// The folders where the printed dates wait for an answer of the person, or were answered.
pub fn find_printed_dates(
    index: &PhotoIndex,
    photos: &[MediaMetadataDTO],
    choices: &PrintedDatesChoices,
    lives: &Lives,
) -> Result<Vec<PrintedDatesFolder>, String> {
    let photos = local_photos(photos);
    let paths: Vec<&str> = photos.iter().map(|photo| photo.file_path.as_str()).collect();
    let (scans, dismissed) = (index.scans(&paths)?, index.dismissed()?);
    let reader = FolderReader::new(&photos, &scans, choices);

    let mut folders: BTreeMap<&Path, Vec<&MediaMetadataDTO>> = BTreeMap::new();
    for photo in photos {
        folders.entry(folder_of(photo)).or_default().push(photo);
    }
    let has_date = |photo: &MediaMetadataDTO| {
        photo.capture_date_raw.as_ref().is_some_and(|date| !date.trim().is_empty())
    };
    let found = folders.into_iter().filter_map(|(folder, photos)| {
        let waiting: Vec<(&MediaMetadataDTO, &PhotoScan)> = photos
            .iter()
            .filter(|photo| !has_date(photo) && !dismissed.contains(&format!("ocr_date:{}", photo.file_path)))
            .filter_map(|photo| Some((*photo, scans.get(&photo.file_path)?)))
            .filter(|(_, scan)| printed_on(scan).is_some())
            .collect();
        let taught = photos.iter().filter_map(|photo| scans.get(&photo.file_path).and_then(printed_on));
        let is_unknown = FolderOrder::of(taught.collect::<Vec<_>>().iter(), None) == FolderOrder::Unknown;
        let is_unclear = |scan: &PhotoScan| printed_on(scan).is_some_and(|date| date.certain().is_none());
        let trust = choices.get(folder).and_then(|choice| choice.trust);
        let fewest = if trust.is_some() { 1 } else { FEWEST_PHOTOS };
        if waiting.len() < fewest {
            return None;
        }
        let known = photos.iter().filter_map(|photo| Some(When::read(photo)?.first)).collect();
        Some(PrintedDatesFolder {
            folder_path: folder.to_string_lossy().into_owned(),
            relative_folder: waiting[0].0.relative_folder.clone(),
            trust,
            order: reader.orders[folder],
            asks_order: is_unknown && waiting.iter().any(|(_, scan)| is_unclear(scan)),
            photo_count: waiting.len(),
            days: days_of(&reader, &waiting, known, lives),
        })
    });
    Ok(found.collect())
}

/// `known` holds the days of the photos of the folder that already have a date.
fn days_of(
    reader: &FolderReader,
    waiting: &[(&MediaMetadataDTO, &PhotoScan)],
    known: Vec<i64>,
    lives: &Lives,
) -> Vec<PrintedDay> {
    let mut days: BTreeMap<Vec<String>, PrintedDay> = BTreeMap::new();
    for (photo, scan) in waiting {
        let Some((printed, dates_iso)) = reader.dates(photo, scan) else { continue };
        let day = days.entry(dates_iso.clone()).or_insert_with(|| PrintedDay {
            doubts: if dates_iso.len() > 1 { vec![DateDoubt::TwoReadings] } else { Vec::new() },
            dates_iso,
            printed: Vec::new(),
            file_paths: Vec::new(),
        });
        for doubt in life_doubts(photo, &day.dates_iso, lives) {
            if !day.doubts.contains(&doubt) {
                day.doubts.push(doubt);
            }
        }
        if !day.printed.contains(&printed.raw) {
            day.printed.push(printed.raw);
        }
        day.file_paths.push(photo.file_path.clone());
    }

    let numbers_of = |day: &PrintedDay| -> Vec<i64> {
        day.dates_iso.iter().filter_map(|date| Some(When::parse(date)?.first)).collect()
    };
    let printed = days.values().flat_map(|day| vec![numbers_of(day); day.file_paths.len()]);
    let all: Vec<Vec<i64>> = printed.chain(known.into_iter().map(|day| vec![day])).collect();
    for day in days.values_mut() {
        if matches!(numbers_of(day)[..], [number] if is_alone(number, &all)) {
            day.doubts.push(DateDoubt::Alone);
        }
    }
    let mut days: Vec<PrintedDay> = days.into_values().collect();
    days.sort_by_key(|day| day.doubts.is_empty());
    days
}

/// `all` holds the possible days of each photo, with the photo itself.
fn is_alone(day: i64, all: &[Vec<i64>]) -> bool {
    let others = all.len().saturating_sub(1);
    let is_near = |days: &&Vec<i64>| days.iter().any(|other| other.abs_diff(day) <= NEAR_DAYS);
    let near = all.iter().filter(is_near).count().saturating_sub(1);
    near == 0 || near * LONE_SHARE < others
}

/// The people of the photo who were not alive on any of these dates.
fn life_doubts(photo: &MediaMetadataDTO, dates_iso: &[String], lives: &Lives) -> Vec<DateDoubt> {
    let years: Vec<i32> = dates_iso.iter().filter_map(|date| date.get(..4)?.parse().ok()).collect();
    let mut doubts = Vec::new();
    for (key, name) in people_in(photo) {
        if let Some(&year) = lives.births.get(&key).filter(|birth| years.iter().all(|year| year < birth)) {
            doubts.push(DateDoubt::BeforeBirth { name: name.clone(), year });
        }
        if let Some(&year) = lives.deaths.get(&key).filter(|death| years.iter().all(|year| year > death)) {
            doubts.push(DateDoubt::AfterDeath { name, year });
        }
    }
    doubts
}

#[cfg(test)]
mod tests {
    use super::super::testing::{photo, TestIndex};
    use super::*;

    /// Photos of `/album`, with what is printed on each of them.
    fn album(test: &TestIndex, printed: &[(&str, &str)]) -> Vec<MediaMetadataDTO> {
        let save = |(name, text): &(&str, &str)| {
            let path = format!("/album/{name}");
            let scan = PhotoScan {
                ocr_date_raw: (!text.is_empty()).then(|| text.to_string()),
                ..Default::default()
            };
            test.save(&path, scan, Vec::new());
            photo(&path)
        };
        printed.iter().map(save).collect()
    }

    fn find(test: &TestIndex, photos: &[MediaMetadataDTO], choices: &PrintedDatesChoices) -> Vec<PrintedDatesFolder> {
        find_printed_dates(&test.index, photos, choices, &Lives::default()).unwrap()
    }

    fn choice(folder: &str, trust: Option<PrintedDatesTrust>, order: Option<DayOrder>) -> PrintedDatesChoices {
        [(PathBuf::from(folder), PrintedDatesChoice { trust, order })].into()
    }

    fn dates(folder: &PrintedDatesFolder) -> Vec<(Vec<&str>, usize, usize)> {
        let days = folder.days.iter();
        days.map(|day| {
            let dates = day.dates_iso.iter().map(String::as_str).collect();
            (dates, day.file_paths.len(), day.doubts.len())
        })
        .collect()
    }

    #[test]
    fn asks_once_for_a_folder_and_shows_the_strange_dates_first() {
        let test = TestIndex::new();
        let printed = [
            ("1.jpg", "30 7 '95"),
            ("2.jpg", "'95 7 30"),
            ("3.jpg", "31 7 '95"),
            ("4.jpg", "31 7 '05"),
            ("5.jpg", ""),
            ("sub/1.jpg", "30 7 '95"),
            ("sub/2.jpg", "30 7 '95"),
        ];
        let mut photos = album(&test, &printed);
        let found = find(&test, &photos, &PrintedDatesChoices::new());
        // Two photos keep their own suggestion.
        assert_eq!(found.len(), 1);
        assert_eq!((found[0].folder_path.as_str(), found[0].photo_count), ("/album", 4));
        assert_eq!(
            dates(&found[0]),
            [(vec!["2005-07-31"], 1, 1), (vec!["1995-07-30"], 2, 0), (vec!["1995-07-31"], 1, 0)]
        );
        assert_eq!(found[0].days[0].doubts, [DateDoubt::Alone]);
        assert_eq!(found[0].days[1].printed, ["30 7 '95", "'95 7 30"]);

        // A date of the person is never replaced, but it confirms the others.
        photos[4].capture_date_raw = Some("2005:08:02 12:00:00".into());
        photos[0].capture_date_raw = Some("1995:07:30 12:00:00".into());
        let found = find(&test, &photos, &PrintedDatesChoices::new());
        assert_eq!((found[0].photo_count, found[0].days[0].doubts.len()), (3, 0));
        test.index.dismiss(&["ocr_date:/album/2.jpg".into()]).unwrap();
        assert!(find(&test, &photos, &PrintedDatesChoices::new()).is_empty());
        // Once the person answered, even one new photo is shown.
        let trusted = choice("/album", Some(PrintedDatesTrust::Yes), None);
        assert_eq!(find(&test, &photos, &trusted)[0].photo_count, 2);
    }

    #[test]
    fn hides_the_dates_of_one_folder_only() {
        let test = TestIndex::new();
        let photos = album(&test, &["1", "2", "3", "sub/1", "sub/2", "sub/3"].map(|name| (name, "30 7 '95")));
        let hidden = choice("/album", Some(PrintedDatesTrust::No), None);
        let found = find(&test, &photos, &hidden);
        assert_eq!((found[0].photo_count, found[0].days.len()), (3, 0));
        assert_eq!((found[1].photo_count, found[1].days.len(), found[1].trust), (3, 1, None));
    }

    #[test]
    fn one_photo_tells_how_the_others_are_read() {
        let test = TestIndex::new();
        let photos = album(&test, &[("1", "5 7 94"), ("2", "5 23 94"), ("3", "'94 6 8"), ("4", "6 8 94")]);
        let found = find(&test, &photos, &PrintedDatesChoices::new());
        assert_eq!(found[0].order, FolderOrder::MonthFirst);
        assert_eq!(
            dates(&found[0]),
            [(vec!["1994-05-07"], 1, 0), (vec!["1994-05-23"], 1, 0), (vec!["1994-06-08"], 2, 0)]
        );
    }

    #[test]
    fn an_unclear_date_waits_for_the_person() {
        let test = TestIndex::new();
        let photos = album(&test, &[("1", "5 7 94"), ("2", "5 7 94"), ("3", "'94 6 8")]);
        let found = find(&test, &photos, &PrintedDatesChoices::new());
        assert_eq!((found[0].order, found[0].asks_order), (FolderOrder::Unknown, true));
        assert_eq!(dates(&found[0])[0], (vec!["1994-07-05", "1994-05-07"], 2, 1));
        let told = choice("/album", None, Some(DayOrder::DayFirst));
        let found = find(&test, &photos, &told);
        // The person can change this answer.
        assert_eq!((found[0].order, found[0].asks_order), (FolderOrder::DayFirst, true));
        assert_eq!(dates(&found[0]), [(vec!["1994-06-08"], 1, 0), (vec!["1994-07-05"], 2, 0)]);
    }

    #[test]
    fn two_cameras_leave_a_date_unclear_and_the_apostrophe_still_marks_the_year() {
        let test = TestIndex::new();
        let photos = album(&test, &[("1", "23 5 94"), ("2", "5 23 94"), ("3", "5 7 94"), ("4", "'94 5 7")]);
        // Even an earlier answer of the person does not decide here.
        for choices in [PrintedDatesChoices::new(), choice("/album", None, Some(DayOrder::DayFirst))] {
            let found = find(&test, &photos, &choices);
            assert_eq!((found[0].order, found[0].asks_order), (FolderOrder::Mixed, false));
            assert_eq!(
                dates(&found[0]),
                [
                    (vec!["1994-07-05", "1994-05-07"], 1, 1),
                    (vec!["1994-05-07"], 1, 0),
                    (vec!["1994-05-23"], 2, 0),
                ]
            );
        }
    }

    #[test]
    fn a_date_outside_a_life_is_doubtful() {
        let test = TestIndex::new();
        let mut photos = album(&test, &["1", "2", "3"].map(|name| (name, "30 7 '95")));
        photos[1].people = vec!["Rose".into(), "Paul".into()];
        let lives = Lives { births: [("rose".into(), 1998)].into(), deaths: [("paul".into(), 1990)].into(), ..Default::default() };
        let found = find_printed_dates(&test.index, &photos, &PrintedDatesChoices::new(), &lives).unwrap();
        let expected = [
            DateDoubt::AfterDeath { name: "Paul".into(), year: 1990 },
            DateDoubt::BeforeBirth { name: "Rose".into(), year: 1998 },
        ];
        assert_eq!(found[0].days[0].doubts, expected);
    }
}
