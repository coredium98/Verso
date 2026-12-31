//! Finds who is on the photos: faces that look like someone already named, and groups of faces
//! that look like the same unknown person.

use super::{local_photos, originals_first, DetectedFace, PhotoIndex, DUPLICATE_MAX_DISTANCE};
use crate::grouping::{centroid, cluster_faces, group_similar_hashes, similarity, FaceThresholds};
use crate::local_faces::{ARCFACE_ID, AURAFACE_ID};
use crate::metadata::{FaceRegion, MediaMetadataDTO};
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap, HashSet};

/// Model of the macOS builds without the biometric one. It compares pictures, not identities.
const PICTURE_MODEL: &str = "vision-featureprint-v2";

/// False for the models that only compare pictures: two people can look the same to them.
pub(super) fn tells_people_apart(model: &str) -> bool {
    model != PICTURE_MODEL
}

/// Named faces compared one by one with an unknown face, on top of their average.
const EXAMPLES_PER_PERSON: usize = 8;

/// Faces that look like nobody else are only worth showing when there are few of them.
const MAX_FACES_TO_SHOW_ALONE: usize = 24;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FaceSuggestion {
    pub id: String,
    pub dismiss_key: String,
    pub file_path: String,
    pub filename: String,
    pub relative_folder: String,
    pub modified_at_unix_ms: i64,
    pub face_region: FaceRegion,
    pub suggested_name: String,
    pub confidence: i32,
    #[serde(rename = "visualDuplicateGroupID")]
    pub visual_duplicate_group_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PersonFace {
    pub id: String,
    pub dismiss_key: String,
    pub file_path: String,
    pub filename: String,
    pub relative_folder: String,
    pub modified_at_unix_ms: i64,
    pub face_region: FaceRegion,
    pub similarity_pct: i32,
    #[serde(rename = "visualDuplicateGroupID")]
    pub visual_duplicate_group_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PersonCluster {
    #[serde(rename = "clusterID")]
    pub cluster_id: String,
    pub faces: Vec<PersonFace>,
    pub distinct_photo_count: usize,
    pub average_similarity_pct: i32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PeopleAnalysis {
    pub engine_name: String,
    pub is_biometric_model_loaded: bool,
    pub indexed_photo_count: usize,
    pub total_local_photo_count: usize,
    pub known_suggestions: Vec<FaceSuggestion>,
    pub unknown_clusters: Vec<PersonCluster>,
}

/// Similarity needed to say that two faces are the same person.
pub(super) struct Limits {
    pub(super) known_person: f32,
    cluster: FaceThresholds,
}

impl Limits {
    /// The two last models are as strict as the one of macOS: see `results/group-limits.txt` in
    /// `research/7-open-models`.
    pub(super) fn of(model: &str) -> Self {
        let (known_person, average, minimum) = match model {
            PICTURE_MODEL => (0.68, 0.72, 0.64),
            AURAFACE_ID => (0.44, 0.45, 0.37),
            ARCFACE_ID => (0.47, 0.49, 0.39),
            _ => (0.48, 0.50, 0.40),
        };
        Self {
            known_person,
            cluster: FaceThresholds { average, minimum },
        }
    }
}

/// A face without a name.
#[derive(Clone, Copy)]
struct Unnamed<'a> {
    face: &'a DetectedFace,
    position: usize,
    photo: &'a MediaMetadataDTO,
}

impl Unnamed<'_> {
    fn region(&self, model: &str) -> FaceRegion {
        self.face.region(&self.photo.file_path, self.position, model)
    }

    /// `path:x:y`, precise enough to recognize the face after a new analysis.
    fn place(&self) -> String {
        let percent = |value: f64| (value * 100.0).round() as i64;
        let (x, y) = (percent(self.face.x), percent(self.face.y));
        format!("{}:{x}:{y}", self.photo.file_path)
    }

    fn cluster_dismiss_key(&self) -> String {
        format!("cluster:{}", self.place())
    }

    fn person_dismiss_key(&self, person: &str) -> String {
        format!("face:{}:{person}", self.place())
    }
}

#[derive(Default)]
struct KnownPerson<'a> {
    name: String,
    examples: Vec<&'a [f32]>,
    average: Vec<f32>,
}

impl KnownPerson<'_> {
    fn similarity(&self, embedding: &[f32]) -> f32 {
        let examples = self.examples.iter().take(EXAMPLES_PER_PERSON);
        examples
            .map(|example| similarity(embedding, example))
            .fold(similarity(embedding, &self.average), f32::max)
    }
}

/// Analyzes `photos`. The people named in `gallery` are recognized too: it is usually the whole
/// watched folder, when `photos` only holds one of its subfolders.
pub fn analyze_people(
    index: &PhotoIndex,
    photos: &[MediaMetadataDTO],
    gallery: &[MediaMetadataDTO],
    model: &str,
) -> Result<PeopleAnalysis, String> {
    let limits = Limits::of(model);
    let photos = local_photos(photos);
    let paths: Vec<&str> = photos.iter().map(|p| p.file_path.as_str()).collect();
    let own_paths: HashSet<&str> = paths.iter().copied().collect();
    let gallery: Vec<&MediaMetadataDTO> = local_photos(gallery)
        .into_iter()
        .filter(|p| !own_paths.contains(p.file_path.as_str()) && named_faces(p).next().is_some())
        .collect();
    let gallery_paths: Vec<&str> = gallery.iter().map(|p| p.file_path.as_str()).collect();

    let mut faces = index.faces(model, &paths)?;
    faces.extend(index.faces(model, &gallery_paths)?);
    let hashes = index.hashes(&paths)?;
    let dismissed = index.dismissed()?;

    let known_people = known_people(gallery.iter().chain(&photos), &faces);
    let mut suggestions: Vec<(FaceSuggestion, Unnamed)> = Vec::new();
    let mut unknown: Vec<Unnamed> = Vec::new();
    for photo in &photos {
        let already_there = people_in(photo);
        for face in unnamed_faces(photo, &faces) {
            if dismissed.contains(&face.cluster_dismiss_key()) {
                continue;
            }
            let best = known_people
                .iter()
                .filter(|(key, _)| !already_there.contains_key(*key))
                .filter(|(key, _)| !dismissed.contains(&face.person_dismiss_key(key)))
                .map(|(key, person)| (key, person, person.similarity(&face.face.embedding)))
                .filter(|(_, _, score)| *score >= limits.known_person)
                .max_by(|a, b| a.2.total_cmp(&b.2));
            match best {
                Some((key, person, score)) => {
                    let confidence = percent(score, limits.known_person);
                    let suggestion = suggest(face, key, &person.name, confidence, model);
                    suggestions.push((suggestion, face));
                }
                None => unknown.push(face),
            }
        }
    }

    Ok(PeopleAnalysis {
        engine_name: model.to_string(),
        is_biometric_model_loaded: model != PICTURE_MODEL,
        indexed_photo_count: hashes.len(),
        total_local_photo_count: photos.len(),
        known_suggestions: sort_suggestions(suggestions, &hashes),
        unknown_clusters: cluster_unknown(&unknown, &limits.cluster, &hashes, model),
    })
}

fn named_faces(photo: &MediaMetadataDTO) -> impl Iterator<Item = &FaceRegion> {
    let regions = photo.face_regions.iter();
    regions.filter(|region| !region.name.trim().is_empty())
}

/// Everyone the metadata of the photo mentions, by lowercase name.
pub(crate) fn people_in(photo: &MediaMetadataDTO) -> BTreeMap<String, String> {
    let names = named_faces(photo).map(|region| &region.name).chain(&photo.people);
    let names = names.map(|name| name.trim()).filter(|name| !name.is_empty());
    names.map(|name| (name.to_lowercase(), name.to_string())).collect()
}

/// The named region that surrounds a face found by the analysis.
pub(super) fn region_of<'a>(
    regions: impl IntoIterator<Item = &'a FaceRegion>,
    face: &DetectedFace,
) -> Option<&'a FaceRegion> {
    let mut regions = regions.into_iter();
    regions.find(|region| !region.name.trim().is_empty() && is_same_face(region, face))
}

fn is_same_face(a: &FaceRegion, b: &DetectedFace) -> bool {
    (a.x - b.x).abs() < (a.width + b.width) * 0.35
        && (a.y - b.y).abs() < (a.height + b.height) * 0.35
}

fn known_people<'a>(
    photos: impl Iterator<Item = &'a &'a MediaMetadataDTO>,
    faces: &'a HashMap<String, Vec<DetectedFace>>,
) -> BTreeMap<String, KnownPerson<'a>> {
    let mut people: BTreeMap<String, KnownPerson> = BTreeMap::new();
    for photo in photos {
        for face in faces.get(&photo.file_path).into_iter().flatten() {
            let Some(region) = region_of(&photo.face_regions, face) else {
                continue;
            };
            let name = region.name.trim();
            let person = people.entry(name.to_lowercase()).or_default();
            if person.name.is_empty() {
                person.name = name.to_string();
            }
            person.examples.push(&face.embedding);
        }
    }
    for person in people.values_mut() {
        person.average = centroid(&person.examples);
    }
    people
}

fn unnamed_faces<'a>(
    photo: &'a MediaMetadataDTO,
    faces: &'a HashMap<String, Vec<DetectedFace>>,
) -> impl Iterator<Item = Unnamed<'a>> {
    let found = faces.get(&photo.file_path).into_iter().flatten();
    found
        .enumerate()
        .filter(|(_, face)| region_of(&photo.face_regions, face).is_none())
        .map(move |(position, face)| Unnamed {
            face,
            position,
            photo,
        })
}

/// The faces that still need a name in each photo, except those that the person set aside.
pub fn unnamed_regions(
    index: &PhotoIndex,
    photos: &[MediaMetadataDTO],
) -> Result<HashMap<String, Vec<FaceRegion>>, String> {
    let dismissed = index.dismissed()?;
    let mut regions = HashMap::new();
    for photo in photos {
        let path = photo.file_path.as_str();
        let Some(model) = index.model_of(path)? else { continue };
        let faces = index.faces(&model, &[path])?;
        let unnamed = unnamed_faces(photo, &faces)
            .filter(|face| !dismissed.contains(&face.cluster_dismiss_key()))
            .map(|face| face.region(&model));
        regions.insert(path.to_string(), unnamed.collect());
    }
    Ok(regions)
}

fn suggest(
    face: Unnamed,
    person_key: &str,
    name: &str,
    confidence: i32,
    model: &str,
) -> FaceSuggestion {
    let mut region = face.region(model);
    region.name = name.to_string();
    FaceSuggestion {
        id: region.id.clone(),
        dismiss_key: face.person_dismiss_key(person_key),
        file_path: face.photo.file_path.clone(),
        filename: face.photo.filename.clone(),
        relative_folder: face.photo.relative_folder.clone(),
        modified_at_unix_ms: face.photo.modified_at_unix_ms,
        face_region: region,
        suggested_name: name.to_string(),
        confidence,
        visual_duplicate_group_id: None,
    }
}

/// Sorts by person, then by confidence, and marks the copies of the same picture.
fn sort_suggestions(
    mut suggestions: Vec<(FaceSuggestion, Unnamed)>,
    hashes: &HashMap<String, Option<u64>>,
) -> Vec<FaceSuggestion> {
    suggestions.sort_by(|(a, face_a), (b, face_b)| {
        let key = |s: &FaceSuggestion| (s.suggested_name.to_lowercase(), Reverse(s.confidence));
        let by_key = key(a).cmp(&key(b));
        by_key.then_with(|| originals_first(face_a.photo, face_b.photo))
    });
    for person in suggestions.chunk_by_mut(|a, b| a.0.suggested_name == b.0.suggested_name) {
        let faces: Vec<Unnamed> = person.iter().map(|(_, face)| *face).collect();
        for ((suggestion, _), group) in person.iter_mut().zip(copies(&faces, hashes)) {
            suggestion.visual_duplicate_group_id = group;
        }
    }
    suggestions.into_iter().map(|(suggestion, _)| suggestion).collect()
}

fn cluster_unknown(
    unknown: &[Unnamed],
    thresholds: &FaceThresholds,
    hashes: &HashMap<String, Option<u64>>,
    model: &str,
) -> Vec<PersonCluster> {
    let mut photo_numbers: HashMap<&str, u32> = HashMap::new();
    let photos: Vec<u32> = unknown
        .iter()
        .map(|face| {
            let next = photo_numbers.len() as u32;
            *photo_numbers.entry(&face.photo.file_path).or_insert(next)
        })
        .collect();
    let embeddings: Vec<&[f32]> = unknown.iter().map(|f| f.face.embedding.as_slice()).collect();
    let smallest = if unknown.len() <= MAX_FACES_TO_SHOW_ALONE { 1 } else { 2 };

    let mut clusters: Vec<PersonCluster> = cluster_faces(&embeddings, &photos, *thresholds)
        .into_iter()
        .filter(|members| members.len() >= smallest)
        .map(|members| {
            let faces: Vec<Unnamed> = members.iter().map(|&member| unknown[member]).collect();
            describe_cluster(faces, thresholds.minimum, hashes, model)
        })
        .collect();
    clusters.sort_by_key(|c| Reverse((c.faces.len(), c.average_similarity_pct)));
    clusters
}

fn describe_cluster(
    faces: Vec<Unnamed>,
    minimum: f32,
    hashes: &HashMap<String, Option<u64>>,
    model: &str,
) -> PersonCluster {
    let embeddings: Vec<&[f32]> = faces.iter().map(|f| f.face.embedding.as_slice()).collect();
    let average = centroid(&embeddings);
    let mut scored: Vec<(Unnamed, i32, i32)> = faces
        .into_iter()
        .map(|face| {
            let score = similarity(&face.face.embedding, &average);
            let alone = embeddings.len() == 1;
            let pct = if alone { 95 } else { percent(score, minimum) };
            // Steps instead of "almost equal", which would not be a consistent order.
            (face, pct, (score / 0.005).round() as i32)
        })
        .collect();
    scored.sort_by(|a, b| {
        let by_score = (b.1, b.2).cmp(&(a.1, a.2));
        by_score.then_with(|| originals_first(a.0.photo, b.0.photo))
    });

    let sorted: Vec<Unnamed> = scored.iter().map(|(face, ..)| *face).collect();
    let faces: Vec<PersonFace> = scored
        .iter()
        .zip(copies(&sorted, hashes))
        .map(|((face, pct, _), group)| {
            let region = face.region(model);
            PersonFace {
                id: region.id.clone(),
                dismiss_key: face.cluster_dismiss_key(),
                file_path: face.photo.file_path.clone(),
                filename: face.photo.filename.clone(),
                relative_folder: face.photo.relative_folder.clone(),
                modified_at_unix_ms: face.photo.modified_at_unix_ms,
                face_region: region,
                similarity_pct: *pct,
                visual_duplicate_group_id: group,
            }
        })
        .collect();
    let photos: HashSet<&str> = faces.iter().map(|face| face.file_path.as_str()).collect();
    PersonCluster {
        cluster_id: format!("cluster-{}", faces[0].id),
        distinct_photo_count: photos.len(),
        average_similarity_pct: faces.iter().map(|face| face.similarity_pct).sum::<i32>()
            / faces.len() as i32,
        faces,
    }
}

/// From 60, just above the limit, to 99.
fn percent(similarity: f32, limit: f32) -> i32 {
    let position = f64::from((similarity - limit) / (0.88 - limit)).clamp(0.0, 1.0);
    (60.0 + position * 39.0).round() as i32
}

/// Gives the same name to the faces whose photos are copies of one picture.
fn copies(faces: &[Unnamed], hashes: &HashMap<String, Option<u64>>) -> Vec<Option<String>> {
    let mut first_face: BTreeMap<&str, usize> = BTreeMap::new();
    for (position, face) in faces.iter().enumerate() {
        first_face.entry(&face.photo.file_path).or_insert(position);
    }
    let hashed: Vec<(&str, usize, u64)> = first_face
        .into_iter()
        .filter_map(|(path, face)| Some((path, face, (*hashes.get(path)?)?)))
        .collect();
    let values: Vec<u64> = hashed.iter().map(|&(_, _, hash)| hash).collect();

    let mut names: HashMap<&str, String> = HashMap::new();
    for group in group_similar_hashes(&values, DUPLICATE_MAX_DISTANCE) {
        let photo = |member: &usize| faces[hashed[*member].1].photo;
        let original = group.members.iter().map(photo).min_by(|a, b| originals_first(a, b));
        let name = original.map(|photo| format!("vdup-{}", photo.file_path));
        for member in &group.members {
            names.extend(name.clone().map(|name| (hashed[*member].0, name)));
        }
    }
    let paths = faces.iter().map(|face| face.photo.file_path.as_str());
    paths.map(|path| names.get(path).cloned()).collect()
}

#[cfg(test)]
mod tests {
    use super::super::testing::{face, named, photo, TestIndex, MODEL};
    use super::super::PhotoScan;
    use super::*;

    const PAPA: [f32; 4] = [0.92, 0.12, 0.04, 0.01];
    const PAPA_LATER: [f32; 4] = [0.90, 0.15, 0.03, 0.02];
    const JULIE: [f32; 4] = [0.05, 0.10, 0.94, 0.08];
    const JULIE_LATER: [f32; 4] = [0.04, 0.12, 0.92, 0.11];

    fn hashed(dhash: u64) -> PhotoScan {
        PhotoScan {
            dhash: Some(dhash),
            ..Default::default()
        }
    }

    #[test]
    fn groups_unknown_people_then_recognizes_them_once_named() {
        let test = TestIndex::new();
        let (one, two, three) = ("/album/1.tif", "/album/2.tif", "/album/3.tif");
        test.save(one, PhotoScan::default(), vec![face(0.3, &PAPA), face(0.7, &JULIE)]);
        test.save(two, PhotoScan::default(), vec![face(0.4, &PAPA_LATER)]);
        test.save(three, PhotoScan::default(), vec![face(0.5, &JULIE_LATER)]);
        let not_indexed = photo("/album/4.tif");
        let analyze = |first| {
            let photos = [first, photo(two), photo(three), not_indexed.clone()];
            analyze_people(&test.index, &photos, &[], MODEL).unwrap()
        };

        let cold = analyze(photo(one));
        assert!(cold.known_suggestions.is_empty());
        assert_eq!((cold.indexed_photo_count, cold.total_local_photo_count), (3, 4));
        let sizes: Vec<usize> = cold.unknown_clusters.iter().map(|c| c.faces.len()).collect();
        assert_eq!(sizes, [2, 2]);

        let warm = analyze(named(one, 0.3, "Papa"));
        assert_eq!(warm.known_suggestions.len(), 1);
        assert_eq!(warm.known_suggestions[0].suggested_name, "Papa");
        assert_eq!(warm.known_suggestions[0].file_path, two);
        assert_eq!(warm.unknown_clusters.len(), 1);

        let refused = [warm.known_suggestions[0].dismiss_key.clone()];
        assert_eq!(refused[0], "face:/album/2.tif:40:40:papa");
        test.index.dismiss(&refused).unwrap();
        assert!(analyze(named(one, 0.3, "Papa")).known_suggestions.is_empty());
    }

    #[test]
    fn recognizes_in_a_subfolder_people_named_elsewhere_in_the_gallery() {
        let test = TestIndex::new();
        let (named_photo, beach) = ("/album/1980/papa.tif", "/album/1995/beach.tif");
        test.save(named_photo, PhotoScan::default(), vec![face(0.4, &PAPA)]);
        test.save(beach, PhotoScan::default(), vec![face(0.5, &PAPA_LATER)]);
        let gallery = [named(named_photo, 0.4, "Papa"), photo(beach)];
        let found = analyze_people(&test.index, &[photo(beach)], &gallery, MODEL).unwrap();
        assert_eq!(found.known_suggestions.len(), 1);
        assert_eq!(found.known_suggestions[0].file_path, beach);
        assert_eq!(found.total_local_photo_count, 1);

        // Faces of another model cannot be compared.
        let other = analyze_people(&test.index, &[photo(beach)], &gallery, PICTURE_MODEL).unwrap();
        assert!(other.known_suggestions.is_empty());
        assert!(!other.is_biometric_model_loaded);
    }

    #[test]
    fn marks_copies_of_one_picture_and_shows_an_original_first() {
        let test = TestIndex::new();
        let hash = 0x1C38_92A0_4410_0F00;
        let copy = "/album/2000/Julie copy/040 copy.tif";
        let (original, rescan, other) =
            ("/album/2000/040.tif", "/album/2000/047.tif", "/album/2000/099.tif");
        test.save(copy, hashed(hash), vec![face(0.3, &JULIE)]);
        test.save(original, hashed(hash), vec![face(0.3, &JULIE)]);
        test.save(rescan, hashed(hash ^ 0b11), vec![face(0.3, &JULIE)]);
        test.save(other, hashed(!hash), vec![face(0.5, &JULIE)]);
        let photos = [copy, original, rescan, other].map(photo);
        let found = analyze_people(&test.index, &photos, &[], MODEL).unwrap();

        assert_eq!(found.unknown_clusters.len(), 1);
        let faces = &found.unknown_clusters[0].faces;
        assert_ne!(faces[0].file_path, copy);
        for face in faces {
            let expected = (face.file_path != other).then(|| format!("vdup-{original}"));
            assert_eq!(face.visual_duplicate_group_id, expected, "{}", face.file_path);
        }

        // The interface reads these exact names.
        let json = serde_json::to_value(&found).unwrap();
        let cluster = &json["unknownClusters"][0];
        assert!(cluster["clusterID"].is_string());
        assert!(cluster["faces"][1]["visualDuplicateGroupID"].is_string());
    }
}
