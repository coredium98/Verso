//! The suggestions for photos with real-looking names, folders and findings.

use crate::places::PlaceSource;
use super::*;
use crate::metadata::GPSCoordinate;
use crate::photo_index::testing::photo;

fn dated(path: &str, date: &str) -> MediaMetadataDTO {
    MediaMetadataDTO { capture_date_raw: Some(date.to_string()), ..photo(path) }
}

fn insight(path: &str) -> ScanInsight {
    ScanInsight {
        file_path: path.to_string(),
        suggested_date_iso: None,
        other_date_iso: None,
        suggested_date_raw: None,
        suggested_story_text: None,
        suggested_rotation_deg: 0,
        scene_tags: Vec::new(),
        dhash_hex: None,
        detected_color_cast: None,
        sharpness_score: None,
    }
}

fn printed(path: &str, day: &str, other: Option<&str>) -> ScanInsight {
    ScanInsight {
        suggested_date_iso: Some(day.to_string()),
        other_date_iso: other.map(str::to_string),
        suggested_date_raw: Some("30 7 '95".to_string()),
        ..insight(path)
    }
}

/// Some photos of one folder, with what was found in them.
#[derive(Default)]
struct Folder {
    photos: Vec<MediaMetadataDTO>,
    insights: HashMap<String, ScanInsight>,
    dismissed: HashSet<String>,
    lives: Lives,
}

impl Folder {
    fn new(photos: Vec<MediaMetadataDTO>) -> Self {
        Self { photos, ..Self::default() }
    }

    fn with(mut self, insights: Vec<ScanInsight>) -> Self {
        self.insights = insights.into_iter().map(|found| (found.file_path.clone(), found)).collect();
        self
    }

    fn refuse(&mut self, key: &str) {
        self.dismissed.insert(key.to_string());
    }

    fn suggester(&self) -> Suggester<'_> {
        Suggester::new(&self.photos, &self.insights, &self.dismissed, &self.lives, "fr")
    }

    fn of(&self, paths: &[&str]) -> PhotoSuggestions {
        self.suggester().for_photos(&paths.iter().map(|path| path.to_string()).collect::<Vec<_>>())
    }

    fn all(&self, settled: &Settled) -> FolderSuggestions {
        self.suggester().for_folder(settled)
    }
}

const ROLL_1: &str = "/album/1990s/1995 - Été/596295-001.tif";
const ROLL_2: &str = "/album/1990s/1995 - Été/596295-002.tif";
const ROLL_3: &str = "/album/1990s/1995 - Été/596295-003.tif";
const HOLIDAYS: &str = "/album/1980s/1980 - Vacances/Vacances - 1985 - 004.tif";
const CHRISTMAS: &str = "/album/1990s/1997 - Noel/675757 - Noel 1997 - 01.tif";

#[test]
fn a_date_comes_from_the_roll_then_from_the_file_then_from_the_folder() {
    let folder = Folder::new(vec![
        photo(HOLIDAYS),
        photo(CHRISTMAS),
        dated(ROLL_1, "1995:07:30 12:00:00"),
        photo(ROLL_2),
        photo("/album/1990s/1996 - 30 ans Papa/IMG_0042.jpg"),
    ]);
    let found = |path: &str| {
        let date = folder.of(&[path]).date.unwrap();
        (date.source, date.date_text, date.confidence, date.evidence)
    };
    assert_eq!(found(ROLL_2), (DateSource::Roll, "1995-07-30".into(), 91, "596295-001.tif".into()));
    // The name of the file says 1985, even in the folder of 1980.
    assert_eq!(found(HOLIDAYS), (DateSource::Filename, "1985".into(), 90, "Vacances - 1985 - 004.tif".into()));
    assert_eq!(found(CHRISTMAS).1, "1997-12-25");
    assert_eq!(
        found("/album/1990s/1996 - 30 ans Papa/IMG_0042.jpg"),
        (DateSource::Folder, "1996".into(), 88, "1996 - 30 ans Papa".into())
    );
    assert_eq!(folder.of(&[ROLL_1]).date, None, "it already has a date");
}

#[test]
fn a_date_that_was_only_half_known_stays_half_known() {
    let folder = Folder::new(vec![dated(ROLL_1, "1995:07:01 12:00:00"), photo(ROLL_2)]);
    let found = folder.of(&[ROLL_2]);
    assert_eq!(found.date.unwrap().date_text, "1995-07");
    assert_eq!(found.neighbor_date.unwrap().date_text, "1995-07");
}

#[test]
fn the_date_that_is_printed_comes_first_with_both_readings() {
    let mut folder = Folder::new(vec![photo(HOLIDAYS), photo(ROLL_2)])
        .with(vec![printed(ROLL_2, "1994-07-05", Some("1994-05-07"))]);
    let date = folder.of(&[HOLIDAYS, ROLL_2]).date.unwrap();
    assert_eq!((date.source, date.date_text.as_str()), (DateSource::Printed, "1994-07-05"));
    assert_eq!((date.other_date_text.as_deref(), date.evidence.as_str()), (Some("1994-05-07"), "30 7 '95"));
    assert_eq!(date.dismiss_key, format!("ocr_date:{ROLL_2}"));
    // Nobody can accept it with others before the person chooses.
    let groups = folder.all(&Settled::default()).dates;
    assert_eq!(groups.iter().map(|group| &group.file_paths[..]).collect::<Vec<_>>(), [[HOLIDAYS]]);

    folder.refuse(&format!("pred_date:{HOLIDAYS}"));
    assert_eq!(folder.of(&[HOLIDAYS]).date, None);
}

#[test]
fn neighbours_only_help_with_what_is_missing() {
    let gps = Some(GPSCoordinate { latitude: 46.941, longitude: -71.468, altitude: None });
    let first = MediaMetadataDTO {
        sublocation: Some("Village Vacances".into()),
        city: Some("Valcartier".into()),
        country: Some("Canada".into()),
        gps,
        ..dated(ROLL_1, "1995:07:30 10:00:00")
    };
    let elsewhere = dated("/album/Autre/a.jpg", "1950:01:02 10:00:00");
    let folder = Folder::new(vec![first, photo(ROLL_2), dated(ROLL_3, "1995:08:02 10:00:00"), elsewhere]);
    let found = folder.of(&[ROLL_2]);
    let date = found.neighbor_date.unwrap();
    assert_eq!((date.date_text.as_str(), date.filename.as_str()), ("1995-07-30", "596295-001.tif"));
    let place = found.neighbor_place.unwrap().place;
    assert_eq!(place.label, "Village Vacances, Valcartier, Canada");
    assert_eq!((place.latitude, place.source), (Some(46.941), PlaceSource::Photo));

    let found = folder.of(&[ROLL_3]);
    assert_eq!(found.neighbor_date, None);
    assert!(found.neighbor_place.is_some());
    // A chosen photo is no neighbour of the others.
    assert_eq!(folder.of(&[ROLL_2, ROLL_1]).neighbor_date.unwrap().date_text, "1995-08-02");
    assert_eq!(folder.of(&[]), PhotoSuggestions::default());
}

#[test]
fn photos_of_one_roll_form_one_group() {
    let folder = Folder::new(vec![photo(ROLL_2), photo(ROLL_3), photo(CHRISTMAS), dated(ROLL_1, "1995:07:30 12:00:00")]);
    let groups = folder.all(&Settled::default()).dates;
    let titles: Vec<_> = groups.iter().map(|group| (group.title.as_str(), group.other_roll.as_deref())).collect();
    assert_eq!(titles, [("Noel", Some("675757")), ("Été", Some("596295"))]);
    assert_eq!(groups[1].file_paths, [ROLL_2, ROLL_3]);
    assert_eq!(groups[1].date.exif_date_string, "1995:07:30 12:00:00");
    assert_eq!(groups[1].dismiss_keys[1], format!("pred_date:{ROLL_3}"));
}

#[test]
fn printed_dates_follow_what_the_person_said_of_the_folder() {
    let folder = Folder::new(vec![photo(ROLL_1), photo(ROLL_2), photo(ROLL_3)])
        .with([ROLL_1, ROLL_2, ROLL_3].map(|path| printed(path, "1995-07-30", None)).into());
    let paths = |settled: &Settled| -> Vec<(Vec<String>, bool)> {
        folder.all(settled).dates.into_iter().map(|group| (group.file_paths, group.is_safe)).collect()
    };
    assert_eq!(paths(&Settled::default()), [([ROLL_1, ROLL_2, ROLL_3].map(str::to_string).into(), true)]);
    let one_by_one = [ROLL_1, ROLL_2].map(str::to_string).into();
    let dated_with_folder = [ROLL_3.to_string()].into();
    assert_eq!(
        paths(&Settled { one_by_one, dated_with_folder, ..Settled::default() }),
        [(vec![ROLL_1.to_string()], false), (vec![ROLL_2.to_string()], false)]
    );
}

#[test]
fn the_place_of_a_roll_goes_to_its_other_photos() {
    let at = |path: &str, city: &str| MediaMetadataDTO { city: Some(city.into()), ..photo(path) };
    let mut folder = Folder::new(vec![at(ROLL_1, "Montréal"), photo(ROLL_2), photo(ROLL_3)]);
    let places = folder.all(&Settled::default()).places;
    assert_eq!(places.len(), 1);
    assert_eq!((places[0].roll.as_str(), places[0].evidence.as_str()), ("596295", "596295-001.tif"));
    assert_eq!(places[0].file_paths, [ROLL_2, ROLL_3]);
    assert_eq!(places[0].place.city.as_deref(), Some("Montréal"));

    folder.refuse(&format!("pred_place:{ROLL_2}"));
    assert_eq!(folder.all(&Settled::default()).places[0].file_paths, [ROLL_3]);
    // Their event already gives them a place.
    let placed_with_event = [ROLL_2, ROLL_3].map(str::to_string).into();
    assert_eq!(folder.all(&Settled { placed_with_event, ..Settled::default() }).places, []);
    // A roll that went to two places says nothing.
    let folder = Folder::new(vec![at(ROLL_1, "Montréal"), at(ROLL_2, "Percé"), photo(ROLL_3)]);
    assert_eq!(folder.all(&Settled::default()).places, []);
}

#[test]
fn a_caption_says_what_is_known() {
    let party = MediaMetadataDTO {
        city: Some("Montréal".into()),
        people: vec!["Papa".into(), "Maman".into()],
        ..dated(ROLL_1, "1995:07:30 12:00:00")
    };
    let tags = vec!["outdoor".to_string(), "beach".to_string()];
    let mut folder = Folder::new(vec![party.clone()])
        .with(vec![ScanInsight { scene_tags: tags.clone(), ..insight(ROLL_1) }]);
    let caption = folder.of(&[ROLL_1]).caption.unwrap();
    assert_eq!(caption.caption, "Été, à la plage avec Papa et Maman, Montréal, 30 juillet 1995");
    assert_eq!(caption.confidence, 90);
    let english = captions::compose(&party, &tags, "en").unwrap().0;
    assert_eq!(english, "Été, at the beach with Papa and Maman, Montréal, July 30, 1995");

    folder.refuse(&format!("ai_caption:{ROLL_1}"));
    assert_eq!(folder.of(&[ROLL_1]).caption, None);
    let written = MediaMetadataDTO { caption: Some("Souvenir".into()), ..party };
    assert_eq!(Folder::new(vec![written]).of(&[ROLL_1]).caption, None);
}

#[test]
fn a_caption_needs_more_than_one_fact() {
    let compose = |photo: &MediaMetadataDTO| captions::compose(photo, &[], "fr").map(|found| found.0);
    assert_eq!(compose(&photo("/album/IMG_1.jpg")), None);
    let with = |names: &[&str]| MediaMetadataDTO {
        people: names.iter().map(|name| name.to_string()).collect(),
        city: Some("Percé".into()),
        ..photo("/album/IMG_1.jpg")
    };
    // A place alone is already shown beside the photo.
    assert_eq!(compose(&with(&[])), None);
    assert_eq!(compose(&with(&["Léo"])).as_deref(), Some("Souvenir avec Léo, Percé"));
    assert_eq!(compose(&with(&["Léo", "Rose", "Paul"])).as_deref(), Some("Souvenir avec Léo, Rose et Paul, Percé"));
    assert_eq!(
        compose(&with(&["Léo", "Rose", "Paul", "Anne"])).as_deref(),
        Some("Souvenir avec Léo, Rose et 2 autres, Percé")
    );
}

#[test]
fn the_text_on_the_back_comes_before_a_composed_caption() {
    let text = Some("Au chalet avec Rose".to_string());
    let folder = Folder::new(vec![photo(CHRISTMAS)])
        .with(vec![ScanInsight { suggested_story_text: text, suggested_rotation_deg: 90, ..insight(CHRISTMAS) }]);
    let found = folder.of(&[CHRISTMAS]);
    assert_eq!(found.text_on_back.unwrap().caption, "Au chalet avec Rose");
    assert_eq!(found.rotation.unwrap().degrees, 90);
    let captions = folder.all(&Settled::default()).captions;
    assert_eq!(captions.len(), 1);
    assert!(captions[0].is_text_on_back);
}
