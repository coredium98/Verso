//! Finds what the scans themselves show: printed dates, notes on the back, copies and look-alikes.

use super::printed_dates::{FolderReader, PrintedDatesChoices};
use super::{local_photos, PhotoIndex, PhotoScan, DUPLICATE_MAX_DISTANCE};
use crate::ai_engine::{canonical_photo_stem_key, extract_front_stem_from_verso_filename};
use crate::duplicates::{written_details, WrittenDetail};
use crate::grouping::{group_similar_hashes, similarity};
use crate::metadata::MediaMetadataDTO;
use crate::naming::is_without_loss;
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
    /// Clearly sharper than the other large copies. A small one always looks sharp.
    pub is_sharpest: bool,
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
        duplicate_groups: find_duplicates(&scanned, &dismissed),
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

/// What to dismiss when the person keeps photos that look the same.
pub fn look_alike_key(path: &str) -> String {
    format!("look_alike:{path}")
}

fn without_extension(path: &str) -> &str {
    path.rsplit_once('.').map_or(path, |(stem, _)| stem)
}

/// The photo that Verso made this copy from, without its extension.
fn original_of_copy(path: &str) -> Option<&str> {
    let stem = without_extension(path);
    ["_restored", "_cropped"].iter().filter_map(|mark| stem.rfind(mark)).max().map(|at| &stem[..at])
}

/// Files that show the same picture. Those that the person keeps only come back with a new one, and
/// a copy that the person asked Verso to make is not one too many.
fn find_duplicates(
    scanned: &[(&MediaMetadataDTO, &PhotoScan)],
    dismissed: &HashSet<String>,
) -> Vec<DuplicateGroup> {
    let originals: HashSet<&str> =
        scanned.iter().map(|(photo, _)| without_extension(&photo.file_path)).collect();
    let is_own_copy =
        |path: &str| original_of_copy(path).is_some_and(|original| originals.contains(original));
    let hashed: Vec<(&MediaMetadataDTO, &PhotoScan, u64)> = scanned
        .iter()
        .filter(|(photo, _)| !is_own_copy(&photo.file_path))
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
            let sharpest = sharpest_copy(&copies);
            let members = copies.iter().enumerate();
            DuplicateGroup {
                group_id: format!("dup-{}", copies[0].0.file_path),
                hamming_distance: group.min_distance,
                members: members
                    .map(|(rank, (photo, _))| DuplicateMember {
                        file_path: photo.file_path.clone(),
                        filename: photo.filename.clone(),
                        relative_folder: photo.relative_folder.clone(),
                        file_size_bytes: photo.file_size_bytes,
                        pixel_width: photo.pixel_width,
                        pixel_height: photo.pixel_height,
                        modified_at_unix_ms: photo.modified_at_unix_ms,
                        is_recommended_master: rank == 0,
                        is_sharpest: sharpest == Some(rank),
                        details: written_details(photo),
                    })
                    .collect(),
            }
        })
        .collect();
    let is_kept = |photo: &DuplicateMember| dismissed.contains(&look_alike_key(&photo.file_path));
    groups.retain(|group| !group.members.iter().all(is_kept));
    groups.sort_by_key(|group| (group.hamming_distance, Reverse(group.members.len())));
    groups
}

fn pixels(photo: &MediaMetadataDTO) -> u64 {
    u64::from(photo.pixel_width.unwrap_or(0)) * u64::from(photo.pixel_height.unwrap_or(0))
}

/// True for the copies that are about as large as the largest one.
fn is_large_among(copies: &[(&MediaMetadataDTO, Option<f64>)]) -> impl Fn(&MediaMetadataDTO) -> bool {
    let most = copies.iter().map(|(photo, _)| pixels(photo)).max().unwrap_or(0);
    move |photo| pixels(photo) as f64 >= most as f64 * 0.90
}

/// Less than this is the same for an eye.
const SEEN_SHARPER: f64 = 10.0;

/// The place of the copy that an eye sees sharper than the others.
fn sharpest_copy(copies: &[(&MediaMetadataDTO, Option<f64>)]) -> Option<usize> {
    let is_large = is_large_among(copies);
    let large = copies.iter().enumerate().filter(|(_, (photo, _))| is_large(photo));
    let mut scores: Vec<(usize, f64)> = large.filter_map(|(at, (_, score))| Some((at, (*score)?))).collect();
    scores.sort_by(|a, b| b.1.total_cmp(&a.1));
    let [(best, score), (_, next), ..] = scores[..] else { return None };
    (score >= next + SEEN_SHARPER).then_some(best)
}

/// Puts the copy worth keeping first: as large as the largest one, then without loss, then sharpest. A
/// small PNG, such as a screenshot, never comes before a large JPEG.
///
/// Each copy is compared with the best values of the group, never with its neighbor. Comparing
/// neighbors with "almost equal" rules has no consistent order, and sorting then panics.
fn sort_best_copy_first(copies: &mut [(&MediaMetadataDTO, Option<f64>)]) {
    let is_large = is_large_among(copies);
    let large = || copies.iter().filter(|(photo, _)| is_large(photo));
    let lossless = large().any(|(photo, _)| is_without_loss(&photo.filename));
    let sharpest = large()
        .filter(|(photo, _)| is_without_loss(&photo.filename) == lossless)
        .filter_map(|(_, sharpness)| *sharpness)
        .fold(0.0, f64::max);

    copies.sort_by_cached_key(|(photo, sharpness)| {
        let sharpness = sharpness.unwrap_or(0.0);
        Reverse((
            is_large(photo),
            is_without_loss(&photo.filename),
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
    let dismissed = index.dismissed()?;
    let mut photos = local_photos(photos);
    photos.retain(|photo| !dismissed.contains(&format!("similar_scene:{}", photo.file_path)));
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
        assert!(members[0].is_sharpest && !members[1].is_sharpest);
        let json = serde_json::to_value(&found).unwrap();
        assert_eq!(json["duplicateGroups"][0]["groupID"], "dup-/album/sharp.jpg");
    }

    #[test]
    fn photos_that_the_person_keeps_only_come_back_with_a_new_one() {
        let test = TestIndex::new();
        let groups = |paths: &[&str]| {
            for path in paths {
                test.save(path, PhotoScan { dhash: Some(0x0102_0304), ..Default::default() }, Vec::new());
            }
            let photos: Vec<_> = paths.iter().map(|path| photo(path)).collect();
            analyze_scans(&test.index, &photos, &PrintedDatesChoices::new()).unwrap().duplicate_groups.len()
        };
        assert_eq!(groups(&["/album/a.jpg", "/album/b.jpg"]), 1);
        test.index.dismiss(&[look_alike_key("/album/a.jpg"), look_alike_key("/album/b.jpg")]).unwrap();
        assert_eq!(groups(&["/album/a.jpg", "/album/b.jpg"]), 0);
        assert_eq!(groups(&["/album/a.jpg", "/album/b.jpg", "/album/c.jpg"]), 1);
    }

    #[test]
    fn a_copy_made_by_verso_is_not_one_too_many() {
        let test = TestIndex::new();
        let names = |paths: &[&str]| -> Vec<Vec<String>> {
            for path in paths {
                test.save(path, PhotoScan { dhash: Some(0x0102_0304), ..Default::default() }, Vec::new());
            }
            let photos: Vec<_> = paths.iter().map(|path| photo(path)).collect();
            let found = analyze_scans(&test.index, &photos, &PrintedDatesChoices::new()).unwrap();
            found.duplicate_groups.into_iter().map(|group| group.members.into_iter().map(|m| m.filename).collect()).collect()
        };
        assert!(names(&["/album/a.tif", "/album/a_restored.jpg", "/album/a_restored_2.jpg", "/album/a_cropped (2).jpg"]).is_empty());
        // Without its original, or in another folder, it is a photo like the others.
        assert_eq!(names(&["/album/b_restored.jpg", "/album/c.jpg"])[0].len(), 2);
        assert_eq!(names(&["/album/a.tif", "/other/a_restored.jpg"])[0].len(), 2);
        // The real copies are still found.
        assert_eq!(names(&["/album/a.tif", "/album/a_restored.jpg", "/album/a copy.tif"])[0].len(), 2);
    }

    #[test]
    fn recommends_the_largest_copy_before_its_format() {
        let best = |copies: &[(&str, u32, f64)]| {
            let photos: Vec<(MediaMetadataDTO, f64)> = copies
                .iter()
                .map(|&(name, width, sharpness)| {
                    let (width, height) = (Some(width), Some(1_000));
                    let path = format!("/album/{name}");
                    (MediaMetadataDTO { pixel_width: width, pixel_height: height, ..photo(&path) }, sharpness)
                })
                .collect();
            let mut sorted: Vec<_> = photos.iter().map(|(photo, sharpness)| (photo, Some(*sharpness))).collect();
            sort_best_copy_first(&mut sorted);
            sorted[0].0.filename.clone()
        };
        assert_eq!(best(&[("screenshot.png", 400, 95.0), ("original.jpg", 4_000, 60.0)]), "original.jpg");
        assert_eq!(best(&[("sent.jpg", 4_000, 80.0), ("scan.tif", 3_900, 60.0)]), "scan.tif");
        assert_eq!(best(&[("camera.jpg", 4_000, 80.0), ("camera.CR2", 4_000, 60.0)]), "camera.CR2");
        assert_eq!(best(&[("soft.tif", 4_000, 20.0), ("sharp.png", 4_000, 60.0)]), "sharp.png");
    }

    #[test]
    fn only_a_difference_that_an_eye_sees_makes_a_copy_the_sharpest() {
        let sharpest = |copies: &[(u32, Option<f64>)]| {
            let sized = |&(width, sharpness): &(u32, Option<f64>)| {
                (MediaMetadataDTO { pixel_width: Some(width), pixel_height: Some(1_000), ..photo("/a.jpg") }, sharpness)
            };
            let photos: Vec<_> = copies.iter().map(sized).collect();
            sharpest_copy(&photos.iter().map(|(photo, sharpness)| (photo, *sharpness)).collect::<Vec<_>>())
        };
        assert_eq!(sharpest(&[(4_000, Some(50.0)), (4_000, Some(80.0))]), Some(1));
        assert_eq!(sharpest(&[(4_000, Some(80.0)), (4_000, Some(78.0))]), None);
        // The small one only looks sharp, and there is nothing to compare with it.
        assert_eq!(sharpest(&[(4_000, Some(50.0)), (400, Some(95.0))]), None);
        assert_eq!(sharpest(&[(4_000, Some(50.0)), (4_000, None)]), None);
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
        // Once ignored, it is not offered after the next save either.
        test.index.dismiss(&["similar_scene:/album/b.jpg".to_string()]).unwrap();
        assert!(find("/album/a.jpg").matches.is_empty());
    }
}
