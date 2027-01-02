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

/// From this score, a name can be accepted with all the other sure suggestions.
const SAFE_SCORE: i32 = 88;

/// A face that waits for a name.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FaceToName {
    pub id: String,
    pub dismiss_key: String,
    pub file_path: String,
    pub filename: String,
    pub relative_folder: String,
    pub modified_at_unix_ms: i64,
    /// With the name of the person, when someone is recognized.
    pub face_region: FaceRegion,
    /// Out of 100: how much it looks like the person, or like the other faces of the group.
    pub score: i32,
    /// Someone is recognized, and almost surely.
    pub is_safe: bool,
}

/// Faces that look like the same person.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FaceGroup {
    pub id: String,
    /// Who it probably is. Nobody when this person has no name yet.
    pub person_name: Option<String>,
    pub photo_count: usize,
    /// The copies of one picture are together, the original first.
    pub tiles: Vec<Vec<FaceToName>>,
}

impl FaceGroup {
    fn new(id: String, person_name: Option<String>, faces: Vec<(Unnamed, FaceToName)>, hashes: &Hashes) -> Self {
        let photos: HashSet<&str> = faces.iter().map(|(face, _)| face.photo.file_path.as_str()).collect();
        let photo_count = photos.len();
        let pictures = copies(&faces.iter().map(|(face, _)| *face).collect::<Vec<_>>(), hashes);
        let mut tiles: Vec<Vec<(Unnamed, FaceToName)>> = Vec::new();
        let mut places: HashMap<String, usize> = HashMap::new();
        for (face, picture) in faces.into_iter().zip(pictures) {
            let place = match picture {
                Some(picture) => *places.entry(picture).or_insert(tiles.len()),
                None => tiles.len(),
            };
            if place == tiles.len() {
                tiles.push(Vec::new());
            }
            tiles[place].push(face);
        }
        let tiles = tiles.into_iter().map(|mut copies| {
            copies.sort_by(|(a, _), (b, _)| originals_first(a.photo, b.photo));
            copies.into_iter().map(|(_, face)| face).collect()
        });
        Self { id, person_name, photo_count, tiles: tiles.collect() }
    }

    pub fn faces(&self) -> impl Iterator<Item = &FaceToName> {
        self.tiles.iter().flatten()
    }
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PeopleAnalysis {
    pub engine_name: String,
    pub is_biometric_model_loaded: bool,
    pub indexed_photo_count: usize,
    pub total_local_photo_count: usize,
    /// First the people that Verso recognizes, then the others, from the ones on the most photos.
    pub groups: Vec<FaceGroup>,
}

/// The perceptual hash of each photo.
type Hashes = HashMap<String, Option<u64>>;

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

    fn to_name(self, name: &str, dismiss_key: String, score: i32, model: &str) -> FaceToName {
        let face_region = FaceRegion { name: name.to_string(), ..self.region(model) };
        FaceToName {
            id: face_region.id.clone(),
            dismiss_key,
            file_path: self.photo.file_path.clone(),
            filename: self.photo.filename.clone(),
            relative_folder: self.photo.relative_folder.clone(),
            modified_at_unix_ms: self.photo.modified_at_unix_ms,
            face_region,
            score,
            is_safe: !name.is_empty() && score >= SAFE_SCORE,
        }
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

/// Analyzes `photos`. The people named in `gallery` are recognized too: it is usually every watched
/// folder.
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
        .filter(|p| !own_paths.contains(p.file_path.as_str()) && !people_in(p).is_empty())
        .collect();
    let gallery_paths: Vec<&str> = gallery.iter().map(|p| p.file_path.as_str()).collect();

    let mut faces = index.faces(model, &paths)?;
    faces.extend(index.faces(model, &gallery_paths)?);
    let hashes = index.hashes(&paths)?;
    let dismissed = index.dismissed()?;

    let known_people = known_people(gallery.iter().chain(&photos), &faces, &dismissed);
    let mut recognized: BTreeMap<&str, Vec<(Unnamed, FaceToName)>> = BTreeMap::new();
    let mut unknown: Vec<Unnamed> = Vec::new();
    for photo in &photos {
        // Someone who is only in the list of people can be under this face.
        let already_there: HashSet<String> = named_faces(photo).map(|region| region.name.trim().to_lowercase()).collect();
        for face in faces_to_name(photo, &faces, &dismissed) {
            let best = known_people
                .iter()
                .filter(|(key, _)| !already_there.contains(*key))
                .filter(|(key, _)| !dismissed.contains(&face.person_dismiss_key(key)))
                .map(|(key, person)| (key, person, person.similarity(&face.face.embedding)))
                .filter(|(_, _, score)| *score >= limits.known_person)
                .max_by(|a, b| a.2.total_cmp(&b.2));
            match best {
                Some((key, person, score)) => {
                    let score = percent(score, limits.known_person);
                    let to_name = face.to_name(&person.name, face.person_dismiss_key(key), score, model);
                    recognized.entry(key).or_default().push((face, to_name));
                }
                None => unknown.push(face),
            }
        }
    }

    let recognized = recognized.into_iter().map(|(key, mut faces)| {
        faces.sort_by(|(face_a, a), (face_b, b)| {
            b.score.cmp(&a.score).then_with(|| originals_first(face_a.photo, face_b.photo))
        });
        FaceGroup::new(format!("known-{key}"), Some(known_people[key].name.clone()), faces, &hashes)
    });
    let mut groups: Vec<FaceGroup> = recognized.collect();
    groups.extend(group_unknown(&unknown, &limits.cluster, &hashes, model));
    Ok(PeopleAnalysis {
        engine_name: model.to_string(),
        is_biometric_model_loaded: model != PICTURE_MODEL,
        indexed_photo_count: hashes.len(),
        total_local_photo_count: photos.len(),
        groups,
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
    is_same_place((a.x, a.y, a.width, a.height), (b.x, b.y, b.width, b.height))
}

/// Two regions around the same face.
pub fn is_same_region(a: &FaceRegion, b: &FaceRegion) -> bool {
    is_same_place((a.x, a.y, a.width, a.height), (b.x, b.y, b.width, b.height))
}

/// Adds the faces that are not known yet.
pub fn merge_faces(mut known: Vec<FaceRegion>, found: Vec<FaceRegion>) -> Vec<FaceRegion> {
    for face in found {
        if !known.iter().any(|known| is_same_region(known, &face)) {
            known.push(face);
        }
    }
    known
}

/// Each place is its middle and its size.
fn is_same_place(a: (f64, f64, f64, f64), b: (f64, f64, f64, f64)) -> bool {
    (a.0 - b.0).abs() < (a.2 + b.2) * 0.35 && (a.1 - b.1).abs() < (a.3 + b.3) * 0.35
}

fn known_people<'a>(
    photos: impl Iterator<Item = &'a &'a MediaMetadataDTO>,
    faces: &'a HashMap<String, Vec<DetectedFace>>,
    dismissed: &HashSet<String>,
) -> BTreeMap<String, KnownPerson<'a>> {
    let mut people: BTreeMap<String, KnownPerson> = BTreeMap::new();
    for photo in photos {
        for face in faces.get(&photo.file_path).into_iter().flatten() {
            // A portrait with one person in its list shows this person.
            let is_alone = faces[&photo.file_path].len() == 1;
            let of_portrait = || only_answer(photo, faces, dismissed).filter(|_| is_alone);
            let named = region_of(&photo.face_regions, face).map(|region| region.name.trim());
            let Some(name) = named.or_else(of_portrait) else { continue };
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

/// The unnamed faces to ask about: not those that the person set aside, nor the only one of a photo
/// where a single person of the list has no face.
fn faces_to_name<'a>(
    photo: &'a MediaMetadataDTO,
    faces: &'a HashMap<String, Vec<DetectedFace>>,
    dismissed: &HashSet<String>,
) -> Vec<Unnamed<'a>> {
    if only_answer(photo, faces, dismissed).is_some() {
        return Vec::new();
    }
    unnamed_faces(photo, faces).filter(|face| !dismissed.contains(&face.cluster_dismiss_key())).collect()
}

/// Who is under the only unnamed face, when the list of people leaves one answer.
fn only_answer<'a>(
    photo: &'a MediaMetadataDTO,
    faces: &HashMap<String, Vec<DetectedFace>>,
    dismissed: &HashSet<String>,
) -> Option<&'a str> {
    let mut unnamed = unnamed_faces(photo, faces).filter(|face| !dismissed.contains(&face.cluster_dismiss_key()));
    unnamed.next().filter(|_| unnamed.next().is_none())?;
    let has_face = |name: &str| named_faces(photo).any(|region| region.name.trim().to_lowercase() == name.to_lowercase());
    let mut names = photo.people.iter().map(|name| name.trim()).filter(|name| !name.is_empty() && !has_face(name));
    names.next().filter(|_| names.next().is_none())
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
        let unnamed = faces_to_name(photo, &faces, &dismissed);
        regions.insert(path.to_string(), unnamed.iter().map(|face| face.region(&model)).collect());
    }
    Ok(regions)
}

fn group_unknown(
    unknown: &[Unnamed],
    thresholds: &FaceThresholds,
    hashes: &Hashes,
    model: &str,
) -> Vec<FaceGroup> {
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

    let groups = cluster_faces(&embeddings, &photos, *thresholds).into_iter();
    let mut groups: Vec<Vec<(Unnamed, FaceToName)>> = groups
        .filter(|members| members.len() >= smallest)
        .map(|members| {
            let faces: Vec<Unnamed> = members.iter().map(|&member| unknown[member]).collect();
            best_first(faces, thresholds.minimum, model)
        })
        .collect();
    groups.sort_by_key(|faces| {
        let total: i32 = faces.iter().map(|(_, face)| face.score).sum();
        Reverse((faces.len(), total / faces.len() as i32))
    });
    let groups = groups.into_iter();
    groups.map(|faces| FaceGroup::new(format!("cluster-{}", faces[0].1.id), None, faces, hashes)).collect()
}

/// The faces that look the most like the whole group come first.
fn best_first<'a>(faces: Vec<Unnamed<'a>>, minimum: f32, model: &str) -> Vec<(Unnamed<'a>, FaceToName)> {
    let embeddings: Vec<&[f32]> = faces.iter().map(|f| f.face.embedding.as_slice()).collect();
    let average = centroid(&embeddings);
    let is_alone = embeddings.len() == 1;
    let mut scored: Vec<(Unnamed, i32, i32)> = faces
        .into_iter()
        .map(|face| {
            let score = similarity(&face.face.embedding, &average);
            let pct = if is_alone { 95 } else { percent(score, minimum) };
            // Steps instead of "almost equal", which would not be a consistent order.
            (face, pct, (score / 0.005).round() as i32)
        })
        .collect();
    scored.sort_by(|a, b| {
        let by_score = (b.1, b.2).cmp(&(a.1, a.2));
        by_score.then_with(|| originals_first(a.0.photo, b.0.photo))
    });
    let scored = scored.into_iter();
    scored.map(|(face, pct, _)| (face, face.to_name("", face.cluster_dismiss_key(), pct, model))).collect()
}

/// From 60, just above the limit, to 99.
fn percent(similarity: f32, limit: f32) -> i32 {
    let position = f64::from((similarity - limit) / (0.88 - limit)).clamp(0.0, 1.0);
    (60.0 + position * 39.0).round() as i32
}

/// Gives the same name to the faces whose photos are copies of one picture.
fn copies(faces: &[Unnamed], hashes: &Hashes) -> Vec<Option<String>> {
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

    fn recognized(found: &PeopleAnalysis) -> Vec<&FaceToName> {
        let known = found.groups.iter().filter(|group| group.person_name.is_some());
        known.flat_map(FaceGroup::faces).collect()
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
        assert!(recognized(&cold).is_empty());
        assert_eq!((cold.indexed_photo_count, cold.total_local_photo_count), (3, 4));
        let sizes: Vec<usize> = cold.groups.iter().map(|group| group.faces().count()).collect();
        assert_eq!(sizes, [2, 2]);

        let warm = analyze(named(one, 0.3, "Papa"));
        assert_eq!(warm.groups[0].person_name.as_deref(), Some("Papa"));
        let [papa] = recognized(&warm)[..] else { panic!("{warm:?}") };
        assert_eq!((papa.file_path.as_str(), papa.face_region.name.as_str()), (two, "Papa"));
        assert!(papa.is_safe, "{}", papa.score);
        assert_eq!(warm.groups.len(), 2);
        assert!(warm.groups[1].faces().all(|face| !face.is_safe));

        let refused = [papa.dismiss_key.clone()];
        assert_eq!(refused[0], "face:/album/2.tif:40:40:papa");
        test.index.dismiss(&refused).unwrap();
        assert!(recognized(&analyze(named(one, 0.3, "Papa"))).is_empty());
    }

    #[test]
    fn recognizes_in_a_subfolder_people_named_elsewhere_in_the_gallery() {
        let test = TestIndex::new();
        let (named_photo, beach) = ("/album/1980/papa.tif", "/album/1995/beach.tif");
        test.save(named_photo, PhotoScan::default(), vec![face(0.4, &PAPA)]);
        test.save(beach, PhotoScan::default(), vec![face(0.5, &PAPA_LATER)]);
        let gallery = [named(named_photo, 0.4, "Papa"), photo(beach)];
        let found = analyze_people(&test.index, &[photo(beach)], &gallery, MODEL).unwrap();
        let paths: Vec<&str> = recognized(&found).iter().map(|face| face.file_path.as_str()).collect();
        assert_eq!(paths, [beach]);
        assert_eq!(found.total_local_photo_count, 1);

        // Faces of another model cannot be compared.
        let other = analyze_people(&test.index, &[photo(beach)], &gallery, PICTURE_MODEL).unwrap();
        assert!(recognized(&other).is_empty());
        assert!(!other.is_biometric_model_loaded);
    }

    #[test]
    fn a_name_in_the_list_of_people_answers_for_the_only_face_without_a_name() {
        let test = TestIndex::new();
        let (portrait, beach, couple) = ("/album/1.tif", "/album/2.tif", "/album/3.tif");
        test.save(portrait, PhotoScan::default(), vec![face(0.3, &PAPA)]);
        test.save(beach, PhotoScan::default(), vec![face(0.4, &PAPA_LATER)]);
        test.save(couple, PhotoScan::default(), vec![face(0.3, &PAPA_LATER), face(0.7, &JULIE)]);
        let listed = |path: &str, people: &[&str]| MediaMetadataDTO {
            people: people.iter().map(|name| name.to_string()).collect(),
            ..photo(path)
        };
        // The portrait is answered, and tells who is on the beach. On the photo of the couple, Papa is in
        // the list and his face is still proposed, since there are two.
        let photos = [listed(portrait, &["Papa"]), photo(beach), listed(couple, &["Papa"])];
        let found = analyze_people(&test.index, &photos, &[], MODEL).unwrap();
        let mut paths: Vec<&str> = recognized(&found).iter().map(|face| face.file_path.as_str()).collect();
        paths.sort();
        assert_eq!(paths, [beach, couple]);
        let unknown: Vec<f64> = found.groups[1..].iter().flat_map(FaceGroup::faces).map(|face| face.face_region.x).collect();
        assert_eq!((found.groups.len(), unknown), (2, vec![0.7]));

        // The family is not asked either, and two names without a face answer nothing.
        let waiting = |people: &[&str]| unnamed_regions(&test.index, &[listed(portrait, people)]).unwrap()[portrait].len();
        assert_eq!((waiting(&["Papa"]), waiting(&["Papa", "Julie"]), waiting(&[])), (0, 1, 1));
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

        assert_eq!(found.groups.len(), 1);
        assert_eq!(found.groups[0].photo_count, 4);
        let tiles: Vec<Vec<&str>> =
            found.groups[0].tiles.iter().map(|tile| tile.iter().map(|face| face.file_path.as_str()).collect()).collect();
        assert_eq!(tiles, [vec![original, rescan, copy], vec![other]]);
    }
}
