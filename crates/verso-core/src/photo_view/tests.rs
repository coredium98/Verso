use super::*;
use crate::metadata::{FaceRegion, GPSCoordinate};
use crate::photo_index::testing::{named, photo};
use crate::photo_index::Lives;
use std::collections::HashSet;

fn family() -> Vec<MediaMetadataDTO> {
    let text = |text: &str| Some(text.to_string());
    vec![
        MediaMetadataDTO {
            capture_date_raw: text("1984:07:14 15:30:00"),
            sublocation: text("Vieux-Port"),
            city: text("Montréal"),
            country: text("Canada"),
            people: vec!["Claire".into(), "Henri".into()],
            caption: text("Été au port"),
            rating: Some(5),
            ..photo("/album/1984 Vacances/a.jpg")
        },
        MediaMetadataDTO {
            capture_date_raw: text("1992:12:25 10:00:00"),
            city: text("Québec"),
            country: text("Canada"),
            people: vec!["claire".into()],
            rating: Some(3),
            ..named("/album/1992 Noël/b.jpg", 0.2, "Luc")
        },
        MediaMetadataDTO {
            capture_date_raw: text("2001:07:03 18:00:00"),
            sublocation: text("Musée du Louvre"),
            city: text("Paris"),
            country: text("France"),
            people: vec!["Henri".into()],
            ..photo("/album/1984 Vacances/c.jpg")
        },
        photo("/album/1992 Noël/d.jpg"),
    ]
}

fn token(kind: TokenKind, value: &str) -> SearchToken {
    SearchToken { kind, value: value.to_string() }
}

fn view(request: &PhotoViewRequest) -> PhotoView {
    request.view(&family(), &HashMap::new(), "fr")
}

/// The photos in their order, by the letter that is their name.
fn letters(view: &PhotoView) -> String {
    let paths = view.sections.iter().flat_map(|section| &section.file_paths);
    paths.map(|path| path[path.len() - 5..].chars().next().unwrap()).collect()
}

fn found(text: &str, tokens: &[SearchToken]) -> String {
    let search = PhotoSearch { text: text.into(), tokens: tokens.to_vec(), ..Default::default() };
    letters(&view(&PhotoViewRequest { search, ..Default::default() }))
}

#[test]
fn finds_people_places_and_dates_without_accents() {
    assert_eq!(found("", &[]), "abcd");
    assert_eq!(found("claire", &[]), "ab");
    assert_eq!(found("LUC", &[]), "b");
    assert_eq!(found("montreal", &[]), "a");
    assert_eq!(found("louvre", &[]), "c");
    assert_eq!(found("ete", &[]), "a");
    assert_eq!(found("2001", &[]), "c");
    assert_eq!(found("noel", &[]), "bd", "the name of the folder counts");
}

#[test]
fn reads_months_in_both_languages() {
    assert_eq!(found("juillet", &[]), "ac");
    assert_eq!(found("july 2001", &[]), "c");
    assert_eq!(found("decembre", &[]), "b");
    assert_eq!(found("1984-07", &[]), "a");
    assert_eq!(found("7/2001", &[]), "c");
}

#[test]
fn every_token_and_every_word_must_be_found() {
    let tokens = [token(TokenKind::Person, "Henri"), token(TokenKind::Month, "07")];
    assert_eq!(found("", &tokens), "ac");
    assert_eq!(found("paris", &tokens), "c");
    assert_eq!(found("", &[token(TokenKind::Place, "Vieux-Port Montréal")]), "a");
    assert_eq!(found("", &[token(TokenKind::Year, "1992")]), "b");
}

#[test]
fn finds_what_the_picture_shows_and_the_text_on_it() {
    let insight = |path: &str, tags: &[&str], text: Option<&str>| {
        let insight = ScanInsight {
            file_path: path.to_string(),
            suggested_date_iso: None,
            other_date_iso: None,
            suggested_date_raw: None,
            suggested_story_text: text.map(str::to_string),
            suggested_rotation_deg: 0,
            scene_tags: tags.iter().map(|tag| tag.to_string()).collect(),
            dhash_hex: None,
            detected_color_cast: None,
            sharpness_score: None,
        };
        (path.to_string(), insight)
    };
    let insights = HashMap::from([
        insight("/album/1984 Vacances/a.jpg", &["cathedral", "slide_toy"], None),
        insight("/album/1992 Noël/d.jpg", &["beach", "umbrella", "cat"], Some("Papa sur le banc")),
    ]);
    let find = |text: &str| {
        let search = PhotoSearch { text: text.into(), ..Default::default() };
        let request = PhotoViewRequest { search, ..Default::default() };
        letters(&request.view(&family(), &insights, "fr"))
    };
    assert_eq!(find("plage parasol"), "d");
    assert_eq!(find("glissade"), "a");
    assert_eq!(find("banc"), "d");
    assert_eq!(find("chat"), "d", "a cathedral is not a cat");
}

#[test]
fn filters_count_what_is_missing() {
    let counts = view(&PhotoViewRequest::default()).counts;
    let expected =
        FilterCounts { all: 4, missing_date: 1, missing_place: 1, incomplete: 3, favorites: 1 };
    assert_eq!(counts, expected);
    let only = |filter| {
        let search = PhotoSearch { filter, ..Default::default() };
        letters(&view(&PhotoViewRequest { search, ..Default::default() }))
    };
    assert_eq!(only(PhotoFilter::MissingDate), "d");
    assert_eq!(only(PhotoFilter::Favorites), "a");
    assert_eq!(only(PhotoFilter::Incomplete), "bcd");

    // A position without a name is a place too.
    let mut photos = family();
    photos[3].gps = Some(GPSCoordinate { latitude: 46.8, longitude: -71.2, altitude: None });
    let view = PhotoViewRequest::default().view(&photos, &HashMap::new(), "fr");
    assert_eq!(view.counts.missing_place, 0);
}

#[test]
fn photos_without_the_detail_come_last_in_both_directions() {
    let sorted = |sort, is_descending| {
        letters(&view(&PhotoViewRequest { sort, is_descending, ..Default::default() }))
    };
    assert_eq!(sorted(PhotoSort::Date, false), "abcd");
    assert_eq!(sorted(PhotoSort::Date, true), "cbad");
    assert_eq!(sorted(PhotoSort::Rating, true), "abcd");
    assert_eq!(sorted(PhotoSort::Rating, false), "bacd");
    assert_eq!(sorted(PhotoSort::Place, false), "cbad");
    assert_eq!(sorted(PhotoSort::Name, true), "dcba");
    assert_eq!(sorted(PhotoSort::Size, true), "abcd", "equal photos keep the order of the names");
}

#[test]
fn keeps_the_photos_of_a_folder_together() {
    let request = PhotoViewRequest { groups_folders: true, ..Default::default() };
    let grouped = view(&request);
    let folders: Vec<&str> = grouped.sections.iter().map(|s| s.folder.as_str()).collect();
    assert_eq!(folders, ["1984 Vacances", "1992 Noël"]);
    assert_eq!(letters(&grouped), "acbd");
}

#[test]
fn a_list_without_folders_follows_the_names_of_the_photos() {
    let mut photos = family();
    photos[0].filename = "scan 10.jpg".into();
    photos[1].filename = "scan 9.jpg".into();
    photos[2].filename = "1.jpg".into();
    photos[3].filename = "zoo.jpg".into();
    let list = |groups_folders| {
        let request = PhotoViewRequest { groups_folders, ..Default::default() };
        letters(&request.view(&photos, &HashMap::new(), "fr"))
    };
    assert_eq!(list(false), "cbad");
    assert_eq!(list(true), "acbd", "each folder keeps its own order");
}

#[test]
fn suggests_the_details_of_the_photos_that_are_not_chosen_yet() {
    let suggest = |text: &str, tokens: &[SearchToken], language: &str| -> Vec<(String, usize)> {
        let search = PhotoSearch { text: text.into(), tokens: tokens.to_vec(), ..Default::default() };
        let found = search::suggest(&family(), &search, language);
        found.into_iter().map(|found| (found.label, found.count)).collect()
    };
    assert_eq!(suggest("juil", &[], "fr"), [("Juillet".to_string(), 2)]);
    assert_eq!(suggest("juil", &[], "en"), [("July".to_string(), 2)]);
    assert_eq!(suggest("cl", &[], "fr"), [("Claire".to_string(), 2)]);
    assert_eq!(suggest("cl", &[token(TokenKind::Person, "claire")], "fr"), []);
    let all = suggest("", &[], "fr");
    assert_eq!(all.len(), 8);
    assert_eq!(all[0], ("Claire".to_string(), 2));
}

#[test]
fn a_name_counts_once_however_it_is_written() {
    let mut photo = named("/album/a.jpg", 0.2, "PAUL");
    photo.people = vec!["Paul ".into(), "Élise".into(), "élise".into(), " ".into()];
    photo.face_regions.push(FaceRegion { name: String::new(), ..photo.face_regions[0].clone() });
    assert_eq!(photo.everyone(), ["Paul", "Élise"]);
}

#[test]
fn a_part_of_the_folder_holds_the_photos_that_the_summary_counted() {
    let (photos, lives) = (family(), Lives::default());
    let count = |slice: FolderSlice| photos.iter().filter(|photo| slice.holds(photo, &lives, &HashSet::new())).count();
    let summary = FolderSummary::of(&photos);
    assert_eq!(summary.photo_count, 4);
    assert_eq!((summary.with_date, summary.with_place, summary.with_people, summary.with_story), (3, 3, 3, 1));
    for (gap, missing) in [
        (PhotoGap::MissingDate, 1),
        (PhotoGap::MissingPlace, 1),
        (PhotoGap::MissingPeople, 1),
        (PhotoGap::MissingStory, 3),
    ] {
        assert_eq!(count(FolderSlice::Gap { gap }), missing, "{gap:?}");
    }
    let years: Vec<i32> = summary.years.iter().map(|found| found.year).collect();
    assert_eq!(years, [1984, 1992, 2001]);
    let decades: Vec<i32> = summary.decades.iter().map(|found| found.year).collect();
    assert_eq!(decades, [1980, 1990, 2000]);
    assert_eq!(count(FolderSlice::Decade { decade: 1980 }), 1);
    let places: Vec<&str> = summary.places.iter().map(|found| found.place.as_str()).collect();
    assert_eq!(places, ["Musée du Louvre, Paris", "Québec, Canada", "Vieux-Port, Montréal"]);
    for found in &summary.places {
        assert_eq!(count(FolderSlice::Place { place: found.place.clone() }), found.photo_count);
    }
    // Claire and claire are one person.
    let people: Vec<(&str, usize)> =
        summary.people.iter().map(|person| (person.name.as_str(), person.photo_count)).collect();
    assert_eq!(people, [("Claire", 2), ("Henri", 2), ("Luc", 1)]);
    for person in &summary.people {
        assert_eq!(count(FolderSlice::Person { name: person.name.clone() }), person.photo_count);
    }
}

#[test]
fn a_face_is_a_better_portrait_than_a_photo() {
    let whole = MediaMetadataDTO { people: vec!["Luc".into()], ..photo("/a.jpg") };
    let summary = FolderSummary::of(&[whole.clone(), named("/b.jpg", 0.2, "Luc"), named("/c.jpg", 0.4, "Luc")]);
    assert_eq!(summary.people[0].portrait.file_path, "/b.jpg");
    assert!(summary.people[0].portrait.face_region.is_some());
    assert_eq!(FolderSummary::of(&[whole]).people[0].portrait, Portrait { file_path: "/a.jpg".into(), face_region: None });
}

#[test]
fn photos_taken_near_each_other_share_a_pin() {
    let at = |path: &str, latitude: f64, longitude: f64, city: Option<&str>| MediaMetadataDTO {
        gps: Some(GPSCoordinate { latitude, longitude, altitude: None }),
        city: city.map(str::to_string),
        ..photo(path)
    };
    let pins = FolderSummary::of(&[
        at("/a.jpg", 48.85, 2.35, None),
        at("/b.jpg", 45.50, -73.56, Some("Montréal")),
        at("/c.jpg", 45.52, -73.60, None),
        at("/d.jpg", f64::NAN, 2.0, None),
    ]).map;
    let shown: Vec<(&str, &[String])> = pins.iter().map(|pin| (pin.label.as_str(), &pin.file_paths[..])).collect();
    assert_eq!(shown, [("Montréal", &["/b.jpg".to_string(), "/c.jpg".into()][..]), ("", &["/a.jpg".to_string()][..])]);
    assert!((pins[0].latitude - 45.51).abs() < 1e-9 && (pins[0].longitude + 73.58).abs() < 1e-9);
}
