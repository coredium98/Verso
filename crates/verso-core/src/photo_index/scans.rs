//! Finds what the scans themselves show: printed dates, notes on the back, copies and look-alikes.

use super::printed_dates::{FolderReader, PrintedDatesChoices};
use super::{local_photos, PhotoIndex, PhotoScan, DUPLICATE_MAX_DISTANCE};
use crate::ai_engine::{canonical_photo_stem_key, extract_front_stem_from_verso_filename};
use crate::grouping::{group_similar_hashes, similarity};
use crate::metadata::MediaMetadataDTO;
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::{HashMap, HashSet};

/// Shorter texts found on a photo are usually noise.
const SHORTEST_STORY: usize = 12;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScanInsight {
    pub file_path: String,
    #[serde(rename = "suggestedDateISO")]
    pub suggested_date_iso: Option<String>,
    /// The other way to read an unclear date: 5 7 94 is July 5 or May 7.
    #[serde(rename = "otherDateISO")]
    pub other_date_iso: Option<String>,
    pub suggested_date_raw: Option<String>,
    pub suggested_story_text: Option<String>,
    pub suggested_rotation_deg: i32,
    pub scene_tags: Vec<String>,
    pub dhash_hex: Option<String>,
    pub detected_color_cast: Option<String>,
    pub sharpness_score: Option<f64>,
}

/// What a person wrote in a photo. The trash would take it away with the photo.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(tag = "kind", content = "text", rename_all = "camelCase")]
pub enum WrittenDetail {
    /// The day, such as `1985-07-01`, or the date as it is written when it is not a day.
    Date(String),
    /// The names of the place, or its position when it has no name.
    Place(String),
    Person(String),
    Caption(String),
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateMember {
    pub file_path: String,
    pub filename: String,
    pub relative_folder: String,
    pub file_size_bytes: u64,
    pub pixel_width: Option<u32>,
    pub pixel_height: Option<u32>,
    pub modified_at_unix_ms: i64,
    pub is_recommended_master: bool,
    pub sharpness_score: Option<f64>,
    pub details: Vec<WrittenDetail>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    #[serde(rename = "groupID")]
    pub group_id: String,
    pub hamming_distance: u32,
    pub members: Vec<DuplicateMember>,
}

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScanAnalysis {
    pub insights: HashMap<String, ScanInsight>,
    pub duplicate_groups: Vec<DuplicateGroup>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SimilarPhoto {
    pub file_path: String,
    pub filename: String,
    pub relative_folder: String,
    pub similarity_pct: i32,
    pub has_date: bool,
    pub has_place: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SimilarPhotos {
    pub anchor_file_path: String,
    pub matches: Vec<SimilarPhoto>,
}

pub fn analyze_scans(
    index: &PhotoIndex,
    photos: &[MediaMetadataDTO],
    choices: &PrintedDatesChoices,
) -> Result<ScanAnalysis, String> {
    let photos = local_photos(photos);
    let paths: Vec<&str> = photos.iter().map(|photo| photo.file_path.as_str()).collect();
    let scans = index.scans(&paths)?;
    let dismissed = index.dismissed()?;
    let scanned = scanned(&photos, &scans);
    Ok(ScanAnalysis {
        insights: insights_of(&photos, &scans, &dismissed, choices),
        duplicate_groups: find_duplicates(&scanned),
    })
}

/// What the scans show, without looking for copies.
pub fn scan_insights(
    index: &PhotoIndex,
    photos: &[MediaMetadataDTO],
    choices: &PrintedDatesChoices,
) -> Result<HashMap<String, ScanInsight>, String> {
    let photos = local_photos(photos);
    let paths: Vec<&str> = photos.iter().map(|photo| photo.file_path.as_str()).collect();
    Ok(insights_of(&photos, &index.scans(&paths)?, &index.dismissed()?, choices))
}

fn scanned<'a>(
    photos: &[&'a MediaMetadataDTO],
    scans: &'a HashMap<String, PhotoScan>,
) -> Vec<(&'a MediaMetadataDTO, &'a PhotoScan)> {
    photos.iter().filter_map(|photo| Some((*photo, scans.get(&photo.file_path)?))).collect()
}

fn insights_of(
    photos: &[&MediaMetadataDTO],
    scans: &HashMap<String, PhotoScan>,
    dismissed: &HashSet<String>,
    choices: &PrintedDatesChoices,
) -> HashMap<String, ScanInsight> {
    let is_dismissed = |scope: &str, path: &str| dismissed.contains(&format!("{scope}:{path}"));
    let scanned = scanned(photos, scans);
    let reader = FolderReader::new(photos, scans, choices);

    // The scan of the back of a photo tells the story of its front.
    let backs: HashMap<String, &str> = scanned
        .iter()
        .filter_map(|(photo, scan)| {
            let front =
                extract_front_stem_from_verso_filename(&photo.filename, &photo.relative_folder)?;
            Some((front, story(scan)?))
        })
        .collect();

    scanned
        .iter()
        .map(|(photo, scan)| {
            let path = &photo.file_path;
            let front = canonical_photo_stem_key(&photo.filename, &photo.relative_folder);
            let own_story = || story(scan).filter(|s| s.chars().count() >= SHORTEST_STORY);
            let story = backs.get(&front).copied().or_else(own_story);
            let printed = reader.dates(photo, scan).filter(|_| !is_dismissed("ocr_date", path));
            let (raw, dates) = printed.map(|(printed, dates)| (printed.raw, dates)).unzip();
            let mut dates = dates.into_iter().flatten();
            let insight = ScanInsight {
                file_path: path.clone(),
                suggested_date_iso: dates.next(),
                other_date_iso: dates.next(),
                suggested_date_raw: raw,
                suggested_story_text: story
                    .filter(|_| !is_dismissed("ocr_story", path))
                    .map(str::to_string),
                suggested_rotation_deg: match is_dismissed("rotation", path) {
                    true => 0,
                    false => scan.rotation_deg,
                },
                scene_tags: scan.scene_tags.clone(),
                dhash_hex: scan.dhash.map(|hash| format!("{hash:016x}")),
                detected_color_cast: scan
                    .color_cast
                    .clone()
                    .filter(|_| !is_dismissed("color_cast", path)),
                sharpness_score: scan.sharpness,
            };
            (path.clone(), insight)
        })
        .collect()
}

fn story(scan: &PhotoScan) -> Option<&str> {
    let text = scan.ocr_text.as_deref()?.trim();
    (!text.is_empty()).then_some(text)
}

fn find_duplicates(scanned: &[(&MediaMetadataDTO, &PhotoScan)]) -> Vec<DuplicateGroup> {
    let hashed: Vec<(&MediaMetadataDTO, &PhotoScan, u64)> = scanned
        .iter()
        .filter_map(|&(photo, scan)| Some((photo, scan, scan.dhash?)))
        .collect();
    let hashes: Vec<u64> = hashed.iter().map(|&(_, _, hash)| hash).collect();
    let mut groups: Vec<DuplicateGroup> = group_similar_hashes(&hashes, DUPLICATE_MAX_DISTANCE)
        .into_iter()
        .map(|group| {
            let mut copies: Vec<(&MediaMetadataDTO, Option<f64>)> = group
                .members
                .iter()
                .map(|&member| (hashed[member].0, hashed[member].1.sharpness))
                .collect();
            sort_best_copy_first(&mut copies);
            let members = copies.iter().enumerate();
            DuplicateGroup {
                group_id: format!("dup-{}", copies[0].0.file_path),
                hamming_distance: group.min_distance,
                members: members
                    .map(|(rank, (photo, sharpness))| DuplicateMember {
                        file_path: photo.file_path.clone(),
                        filename: photo.filename.clone(),
                        relative_folder: photo.relative_folder.clone(),
                        file_size_bytes: photo.file_size_bytes,
                        pixel_width: photo.pixel_width,
                        pixel_height: photo.pixel_height,
                        modified_at_unix_ms: photo.modified_at_unix_ms,
                        is_recommended_master: rank == 0,
                        sharpness_score: *sharpness,
                        details: written_details(photo),
                    })
                    .collect(),
            }
        })
        .collect();
    groups.sort_by_key(|group| (group.hamming_distance, Reverse(group.members.len())));
    groups
}

fn written_details(photo: &MediaMetadataDTO) -> Vec<WrittenDetail> {
    let text = |text: &Option<String>| {
        text.as_deref().map(str::trim).filter(|text| !text.is_empty()).map(str::to_string)
    };
    let date = text(&photo.capture_date_raw).map(|raw| match raw.get(..10) {
        Some(day) if day.bytes().all(|b| b.is_ascii_digit() || b == b':' || b == b'-') => {
            day.replace(':', "-")
        }
        _ => raw,
    });
    let names = photo.place_names().join(", ");
    let position = || {
        let gps = photo.gps.as_ref()?;
        Some(format!("{:.4}, {:.4}", gps.latitude, gps.longitude))
    };
    let place = if names.is_empty() { position() } else { Some(names) };
    let people = photo.everyone().into_iter().map(WrittenDetail::Person);

    let first = date.map(WrittenDetail::Date).into_iter().chain(place.map(WrittenDetail::Place));
    first.chain(people).chain(text(&photo.caption).map(WrittenDetail::Caption)).collect()
}

/// Puts the copy worth keeping first: lossless, then as large as the largest one, then sharpest.
///
/// Each copy is compared with the best values of the group, never with its neighbor. Comparing
/// neighbors with "almost equal" rules has no consistent order, and sorting then panics.
fn sort_best_copy_first(copies: &mut [(&MediaMetadataDTO, Option<f64>)]) {
    let is_lossless = |photo: &MediaMetadataDTO| {
        let name = photo.filename.to_lowercase();
        [".tif", ".tiff", ".png"].iter().any(|e| name.ends_with(e))
    };
    let pixels = |photo: &MediaMetadataDTO| {
        u64::from(photo.pixel_width.unwrap_or(0)) * u64::from(photo.pixel_height.unwrap_or(0))
    };
    let lossless = copies.iter().any(|(photo, _)| is_lossless(photo));
    let best = || copies.iter().filter(|(photo, _)| is_lossless(photo) == lossless);
    let most_pixels = best().map(|(photo, _)| pixels(photo)).max().unwrap_or(0);
    let is_large = |photo: &MediaMetadataDTO| pixels(photo) as f64 >= most_pixels as f64 * 0.90;
    let sharpest = best()
        .filter(|(photo, _)| is_large(photo))
        .filter_map(|(_, sharpness)| *sharpness)
        .fold(0.0, f64::max);

    copies.sort_by_cached_key(|(photo, sharpness)| {
        let sharpness = sharpness.unwrap_or(0.0);
        Reverse((
            is_lossless(photo),
            is_large(photo),
            sharpness > sharpest - 2.0,
            pixels(photo),
            sharpness > sharpest - 0.5,
            photo.file_size_bytes,
        ))
    });
}

/// Photos of the same scene as `anchor`, most similar first. Every photo must be indexed before.
pub fn find_similar_photos(
    index: &PhotoIndex,
    anchor: &str,
    photos: &[MediaMetadataDTO],
    max_results: usize,
    min_similarity_pct: i32,
) -> Result<SimilarPhotos, String> {
    let photos = local_photos(photos);
    let mut paths: Vec<&str> = photos.iter().map(|photo| photo.file_path.as_str()).collect();
    paths.push(anchor);
    let prints = index.feature_prints(&paths)?;
    let anchor_print = prints.get(anchor).map_or(&[][..], Vec::as_slice);

    let has_text = |text: &Option<String>| text.as_ref().is_some_and(|t| !t.trim().is_empty());
    let mut matches: Vec<SimilarPhoto> = photos
        .iter()
        .filter(|photo| photo.file_path != anchor)
        .filter_map(|photo| {
            let print = prints.get(&photo.file_path)?;
            let comparable = !print.is_empty() && print.len() == anchor_print.len();
            let score = comparable.then(|| similarity(anchor_print, print))?;
            let similarity_pct = (score * 100.0).round().clamp(0.0, 100.0) as i32;
            (similarity_pct >= min_similarity_pct).then(|| SimilarPhoto {
                file_path: photo.file_path.clone(),
                filename: photo.filename.clone(),
                relative_folder: photo.relative_folder.clone(),
                similarity_pct,
                has_date: has_text(&photo.capture_date_raw),
                has_place: photo.gps.is_some()
                    || has_text(&photo.city)
                    || has_text(&photo.sublocation),
            })
        })
        .collect();
    matches.sort_by_cached_key(|m| (Reverse(m.similarity_pct), m.filename.to_lowercase()));
    if max_results > 0 {
        matches.truncate(max_results);
    }
    Ok(SimilarPhotos {
        anchor_file_path: anchor.to_string(),
        matches,
    })
}

#[cfg(test)]
mod tests {
    use super::super::testing::{photo, TestIndex};
    use super::*;

    #[test]
    fn suggests_dates_and_stories_until_they_are_refused() {
        let test = TestIndex::new();
        let (front, back) = ("/album/1985/001.tif", "/album/1985/001_verso.tif");
        let front_scan = PhotoScan {
            dhash: Some(0x00FF),
            rotation_deg: 90,
            ocr_date_iso: Some("1985-08-14".into()),
            ocr_date_raw: Some("'85 8 14".into()),
            scene_tags: vec!["beach".into()],
            color_cast: Some("faded".into()),
            ..Default::default()
        };
        let back_scan = PhotoScan {
            ocr_text: Some(" Au chalet ".into()),
            ..Default::default()
        };
        test.save(front, front_scan, Vec::new());
        test.save(back, back_scan, Vec::new());
        let photos = [photo(front), photo(back)];

        let found = analyze_scans(&test.index, &photos, &PrintedDatesChoices::new()).unwrap();
        let insight = &found.insights[front];
        assert_eq!(insight.suggested_story_text.as_deref(), Some("Au chalet"));
        assert_eq!(insight.suggested_rotation_deg, 90);
        assert_eq!(insight.dhash_hex.as_deref(), Some("00000000000000ff"));
        // Too short to be the story of the back itself.
        assert_eq!(found.insights[back].suggested_story_text, None);
        // The interface reads this exact name.
        let json = serde_json::to_value(insight).unwrap();
        assert_eq!(json["suggestedDateISO"], "1985-08-14");

        let scopes = ["ocr_date", "ocr_story", "rotation", "color_cast"];
        let keys = scopes.map(|scope| format!("{scope}:{front}"));
        test.index.dismiss(&keys).unwrap();
        let found = analyze_scans(&test.index, &photos, &PrintedDatesChoices::new()).unwrap();
        let insight = &found.insights[front];
        assert_eq!(insight.suggested_date_iso, None);
        assert_eq!(insight.suggested_date_raw, None);
        assert_eq!(insight.suggested_story_text, None);
        assert_eq!(insight.suggested_rotation_deg, 0);
        assert_eq!(insight.detected_color_cast, None);
        assert_eq!(insight.scene_tags, ["beach"]);
    }

    #[test]
    fn recommends_the_sharpest_of_two_copies_with_the_same_size() {
        let test = TestIndex::new();
        let scan = |sharpness| PhotoScan {
            dhash: Some(0x0102_0304_0506_0708),
            sharpness: Some(sharpness),
            ..Default::default()
        };
        test.save("/album/soft.jpg", scan(12.0), Vec::new());
        test.save("/album/sharp.jpg", scan(80.0), Vec::new());
        let photos = [photo("/album/soft.jpg"), photo("/album/sharp.jpg")];
        let found = analyze_scans(&test.index, &photos, &PrintedDatesChoices::new()).unwrap();
        assert_eq!(found.duplicate_groups.len(), 1);
        let members = &found.duplicate_groups[0].members;
        assert_eq!(members[0].filename, "sharp.jpg");
        assert!(members[0].is_recommended_master && !members[1].is_recommended_master);
        let json = serde_json::to_value(&found).unwrap();
        assert_eq!(json["duplicateGroups"][0]["groupID"], "dup-/album/sharp.jpg");
    }

    #[test]
    fn tells_what_is_written_in_each_copy() {
        let empty = photo("/album/a.jpg");
        assert_eq!(written_details(&empty), []);
        let written = MediaMetadataDTO {
            capture_date_raw: Some("1985:07:01 12:00:00".into()),
            city: Some("Québec".into()),
            country: Some("Canada".into()),
            people: vec!["Zoé".into(), " Ana ".into()],
            caption: Some(" Au chalet ".into()),
            ..photo("/album/b.jpg")
        };
        let found = serde_json::to_value(written_details(&written)).unwrap();
        let expected = serde_json::json!([
            { "kind": "date", "text": "1985-07-01" },
            { "kind": "place", "text": "Québec, Canada" },
            { "kind": "person", "text": "Zoé" },
            { "kind": "person", "text": "Ana" },
            { "kind": "caption", "text": "Au chalet" },
        ]);
        assert_eq!(found, expected);
        let odd = MediaMetadataDTO { capture_date_raw: Some("été 1985".into()), ..empty };
        assert_eq!(written_details(&odd), [WrittenDetail::Date("été 1985".into())]);
    }

    #[test]
    fn sorts_large_duplicate_groups_without_panicking() {
        let copies: Vec<(MediaMetadataDTO, Option<f64>)> = (0..400u32)
            .map(|index| {
                let copy = MediaMetadataDTO {
                    pixel_width: Some(1_000 + index * 37 % 300),
                    pixel_height: Some(1_000),
                    ..photo(&format!("/album/{index}.jpg"))
                };
                (copy, Some(f64::from(index * 53 % 97) / 10.0))
            })
            .collect();
        let mut sorted: Vec<(&MediaMetadataDTO, Option<f64>)> =
            copies.iter().map(|(photo, sharpness)| (photo, *sharpness)).collect();
        sort_best_copy_first(&mut sorted);
        let (best, sharpness) = sorted[0];
        assert!(best.pixel_width.unwrap() >= 1_169);
        assert!(sharpness.unwrap() > 7.0);
    }

    #[test]
    fn finds_photos_of_the_same_scene() {
        let test = TestIndex::new();
        let print = |values: &[f32]| PhotoScan {
            feature_print: crate::grouping::l2_normalize(values),
            ..Default::default()
        };
        test.save("/album/a.jpg", print(&[1.0, 0.0, 0.1]), Vec::new());
        test.save("/album/b.jpg", print(&[1.0, 0.1, 0.0]), Vec::new());
        test.save("/album/c.jpg", print(&[0.0, 1.0, 0.0]), Vec::new());
        test.save("/album/d.jpg", PhotoScan::default(), Vec::new());
        let photos = ["/album/a.jpg", "/album/b.jpg", "/album/c.jpg", "/album/d.jpg"].map(photo);
        let find = |anchor| find_similar_photos(&test.index, anchor, &photos, 24, 74).unwrap();
        let found = find("/album/a.jpg").matches;
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].file_path, "/album/b.jpg");
        assert!(!found[0].has_date && !found[0].has_place);
        assert!(find("/album/d.jpg").matches.is_empty());
    }
}
