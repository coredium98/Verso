//! Groups the photos that seem to come from the same event, so that one date, one place and one
//! album can serve all of them.
//!
//! Each clue adds to the likelihood that two photos were taken at the same event, or takes some
//! away. The person always confirms: a wrong group costs a click, never a date.

use super::event_model;
use super::key_photos::{find_key_photos, KeyPhoto};
use super::look::Look;
use super::people::{region_of, tells_people_apart, Limits};
use super::setting::Setting;
use super::shared_place::{find_shared_place, has_place, SharedPlace};
use super::{local_photos, originals_first, DetectedFace, EventAnswer, PhotoIndex, PhotoScan};
use super::DUPLICATE_MAX_DISTANCE;
use crate::ai_engine::extract_front_stem_from_verso_filename;
use crate::grouping::{group_similar_hashes, pairs_above, similarity};
use crate::metadata::MediaMetadataDTO;
use crate::naming::natural_key;
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

/// Two photos are better compared by hand.
const FEWEST_PHOTOS: usize = 3;
/// Likelihood that links two photos.
const LINK: f32 = 0.6;
/// Average likelihood between all the photos of a group.
const WHOLE_GROUP: f32 = 0.4;
/// A few photos can look alike by chance, so they must suit each other better.
const FEW_PHOTOS: usize = 5;
const SMALL_GROUP: f32 = 0.65;
/// Two scenes of one day can have nothing in common, so this only takes a little away.
const OTHER_SCENE: f32 = -0.15;
/// Photos of each side that are compared before two groups become one.
const COMPARED: usize = 12;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EventClue {
    /// The same place, seen the same way.
    Scene,
    /// The same people with the same clothes.
    Clothes,
    /// The same shape, border and colors.
    Print,
    /// The same day.
    Date,
    /// Side by side in their folder.
    Neighbors,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventGroup {
    #[serde(rename = "groupID")]
    pub group_id: String,
    /// In the order of the folder.
    pub file_paths: Vec<String>,
    /// What most of the photos have in common. Empty when the person confirmed the group.
    pub clues: Vec<EventClue>,
    /// The person said that it is one event. It comes back when some of its photos can receive a
    /// place that was added since.
    pub is_confirmed: bool,
    pub place: Option<SharedPlace>,
}

/// The place of the event of some photos.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EventPlace {
    pub is_confirmed: bool,
    pub place: SharedPlace,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Events {
    pub groups: Vec<EventGroup>,
    /// Folders where nothing is proposed because the order of the photos does not help: they were
    /// mixed, or they all come from one event.
    pub unclear_folders: Vec<String>,
    /// The photos to date or to locate first.
    pub key_photos: Vec<KeyPhoto>,
}

/// The days when a photo can have been taken, counted from a fixed day.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct When {
    pub(super) first: i64,
    last: i64,
    /// False when only the month or the year is known.
    is_exact: bool,
}

impl When {
    pub(super) fn read(photo: &MediaMetadataDTO) -> Option<Self> {
        Self::parse(photo.capture_date_raw.as_deref()?.trim())
    }

    pub(super) fn parse(raw: &str) -> Option<Self> {
        let mut parts = raw.get(..10)?.split([':', '-', '/']).map(|part| part.parse::<i64>().ok());
        let (year, month, day) = (parts.next()??, parts.next()??, parts.next()??);
        if year == 0 || !(1..=12).contains(&month) || !(1..=31).contains(&day) {
            return None;
        }
        // Verso writes this when the person only knows the month or the year.
        let is_exact = !raw.ends_with("01 12:00:00");
        let (first, last) = match (is_exact, month) {
            (true, _) => (day_number(year, month, day), day_number(year, month, day)),
            (false, 1) => (day_number(year, 1, 1), day_number(year + 1, 1, 1) - 1),
            (false, 12) => (day_number(year, 12, 1), day_number(year + 1, 1, 1) - 1),
            (false, _) => (day_number(year, month, 1), day_number(year, month + 1, 1) - 1),
        };
        Some(Self { first, last, is_exact })
    }

    /// The days that suit both. `None` when they cannot be the same event, which can last until
    /// after midnight.
    fn and(self, other: Self) -> Option<Self> {
        let (first, last) = (self.first.min(other.first), self.last.max(other.last));
        let shared = (self.first.max(other.first), self.last.min(other.last));
        if self.is_exact && other.is_exact {
            return (last - first <= 1).then_some(Self { first, last, is_exact: true });
        }
        let is_exact = self.is_exact || other.is_exact;
        (shared.0 <= shared.1).then_some(Self { first: shared.0, last: shared.1, is_exact })
    }
}

/// Days since a fixed day, in the calendar used today.
fn day_number(year: i64, month: i64, day: i64) -> i64 {
    // The year starts in March, so that the day added every four years is its last one.
    let (year, month) = if month > 2 { (year, month - 3) } else { (year - 1, month + 9) };
    365 * year + year.div_euclid(4) - year.div_euclid(100) + year.div_euclid(400)
        + (153 * month + 2) / 5
        + day
}

/// `None` when the dates of two groups exclude each other.
fn agree(a: Option<When>, b: Option<When>) -> Option<Option<When>> {
    match (a, b) {
        (Some(a), Some(b)) => a.and(b).map(Some),
        (a, b) => Some(a.or(b)),
    }
}

struct Candidate<'a> {
    photo: &'a MediaMetadataDTO,
    feature_print: &'a [f32],
    scene_scale: SceneScale,
    scan: &'a PhotoScan,
    look: &'a Look,
    setting: Option<&'a Setting>,
    faces: &'a [DetectedFace],
    /// Lowercase name of each face, when it has one.
    names: Vec<Option<String>>,
    /// Long side divided by short side.
    shape: f32,
    when: Option<When>,
    /// Place in its folder.
    rank: usize,
    /// The person already answered for this photo.
    was_answered: bool,
}

/// From when another photo counts as the same scene as this one. A flower looks like every other
/// flower, so each photo is measured against how much it usually looks like the library.
#[derive(Debug, Clone, Copy, PartialEq)]
struct SceneScale {
    alike: f32,
    same: f32,
}

impl SceneScale {
    /// `examples` are photos of the whole library.
    fn of(feature_print: &[f32], examples: &[Vec<f32>]) -> Self {
        const FEWEST_EXAMPLES: usize = 40;
        /// Nearly the same picture: the photo itself is one of the examples.
        const ITSELF: f32 = 0.9999;
        if examples.len() < FEWEST_EXAMPLES {
            return Self { alike: 0.80, same: 0.88 };
        }
        let scores = examples.iter().map(|example| similarity(feature_print, example));
        let scores: Vec<f32> = scores.filter(|score| (-1.0..ITSELF).contains(score)).collect();
        let count = scores.len().max(1) as f32;
        let mean = scores.iter().sum::<f32>() / count;
        let spread = (scores.iter().map(|s| (s - mean).powi(2)).sum::<f32>() / count).sqrt();
        let alike = (mean + 2.1 * spread).clamp(0.55, 0.94);
        let same = (mean + 3.9 * spread).clamp(alike + 0.03, 0.98);
        Self { alike, same }
    }

    /// 0 when the scene starts to look the same, 1 when it surely is. Less than 0 for others.
    fn place(self, likeness: f32) -> f32 {
        (likeness - self.alike) / (self.same - self.alike)
    }
}

/// What two photos have in common.
#[derive(Default)]
struct Comparison {
    likelihood: f32,
    clues: Vec<EventClue>,
}

impl Comparison {
    fn add(&mut self, likelihood: f32, clue: EventClue) {
        self.likelihood += likelihood;
        self.clues.push(clue);
    }
}

struct Comparer<'a> {
    candidates: Vec<Candidate<'a>>,
    /// False when the model that found the faces cannot tell that two of them are one person.
    knows_people: bool,
    /// Similarity of two faces of one person.
    same_person: f32,
}

impl Comparer<'_> {
    /// `None` when the two photos cannot be from the same event.
    fn compare(&self, a: usize, b: usize) -> Option<Comparison> {
        let (a, b) = (&self.candidates[a], &self.candidates[b]);
        let when = agree(a.when, b.when)?;
        let mut found = Comparison::default();

        let likeness = similarity(a.feature_print, b.feature_print);
        let place = (a.scene_scale.place(likeness) + b.scene_scale.place(likeness)) / 2.0;
        let likelihood = (0.3 + 0.35 * place).clamp(OTHER_SCENE, 0.65);
        match place >= 0.0 {
            true => found.add(likelihood, EventClue::Scene),
            false => found.likelihood += likelihood,
        }
        match self.compare_clothes(a, b) {
            Clothes { same: 0, changed: 0 } => {}
            // Someone who changed is a better sign of another day than a living room is of one.
            Clothes { same: 0, .. } => found.likelihood -= 0.5,
            Clothes { same: 1, .. } => found.add(0.5, EventClue::Clothes),
            _ => found.add(0.65, EventClue::Clothes),
        }
        match compare_prints(a, b) {
            0.0 => found.add(0.1, EventClue::Print),
            difference => found.likelihood -= difference,
        }
        match (a.when, b.when) {
            (Some(_), Some(_)) if when.is_some_and(|when| when.is_exact) => {
                found.add(0.4, EventClue::Date);
            }
            (Some(_), Some(_)) => found.likelihood += 0.1,
            _ => {}
        }
        if a.photo.relative_folder == b.photo.relative_folder {
            match a.rank.abs_diff(b.rank) {
                0..=3 => found.add(0.2, EventClue::Neighbors),
                4..=10 => found.add(0.1, EventClue::Neighbors),
                _ => {}
            }
        }
        Some(found)
    }

    fn compare_clothes(&self, a: &Candidate, b: &Candidate) -> Clothes {
        const SAME: f32 = 0.92;
        const CHANGED: f32 = 0.6;
        let is_seen = |clothes: &[f32]| clothes.iter().any(|share| *share > 0.0);
        let mut found = Clothes::default();
        for (face, (own, name)) in a.look.clothes.iter().zip(&a.names).enumerate() {
            if !is_seen(own) {
                continue;
            }
            // The clothes are compared first: it is much faster than the faces.
            let scores = b.look.clothes.iter().enumerate().filter(|(_, other)| is_seen(other));
            let scores = scores.map(|(other, clothes)| (other, similarity(own, clothes)));
            for (other, score) in scores.filter(|(_, score)| *score >= SAME || *score < CHANGED) {
                let (Some(face), Some(other_face)) = (a.faces.get(face), b.faces.get(other)) else {
                    continue;
                };
                let have_same_name = match (name, &b.names[other]) {
                    (Some(name), Some(other)) if name != other => continue,
                    (Some(_), Some(_)) => true,
                    _ => false,
                };
                let is_same_person = have_same_name
                    || similarity(&face.embedding, &other_face.embedding) >= self.same_person;
                match score >= SAME {
                    true if is_same_person => {
                        found.same += 1;
                        break;
                    }
                    false if have_same_name || is_same_person && self.knows_people => {
                        found.changed += 1;
                    }
                    _ => {}
                }
            }
        }
        found
    }
}

#[derive(Default)]
struct Clothes {
    /// People with the same clothes on both photos.
    same: usize,
    changed: usize,
}

/// How much two prints differ. A roll of film gives prints that are all the same, but one of them
/// can be cut.
fn compare_prints(a: &Candidate, b: &Candidate) -> f32 {
    let (narrow, wide) = (a.look.border.min(b.look.border), a.look.border.max(b.look.border));
    let has_other_border = wide > 0.0 && (narrow == 0.0 || wide - narrow > (wide * 0.3).max(0.012));
    let has_other_shape = (a.shape - b.shape).abs() > 0.06 * a.shape.max(b.shape);
    let has_other_colors = a.look.is_monochrome != b.look.is_monochrome;
    [(has_other_border, 0.3), (has_other_colors, 0.3), (has_other_shape, 0.1)]
        .into_iter()
        .filter_map(|(is_other, weight)| is_other.then_some(weight))
        .sum()
}

struct Group {
    members: Vec<usize>,
    when: Option<When>,
}

impl Group {
    /// Some members, taken at equal distances.
    fn sample(&self) -> impl Iterator<Item = usize> + '_ {
        self.members.iter().copied().step_by(self.members.len().div_ceil(COMPARED))
    }
}

/// Photos of the same events. `photos` must be complete: the dates and the names count.
pub fn find_events(
    index: &PhotoIndex,
    photos: &[MediaMetadataDTO],
) -> Result<Events, String> {
    let Grouped { groups, unclear_folders } = group_events(index, photos)?;
    let by_path: HashMap<&str, &MediaMetadataDTO> =
        photos.iter().map(|photo| (photo.file_path.as_str(), photo)).collect();
    // A whole folder where nothing is known has nothing to share yet, but one answer can serve it.
    let every_event = groups.iter().map(|(event, _)| event.clone()).collect();
    let key_photos = find_key_photos(index, &by_path, every_event)?;
    let unsettled = groups.into_iter().filter_map(|(event, is_settled)| (!is_settled).then_some(event));
    let mut groups: Vec<EventGroup> = unsettled.chain(confirmed_events(index, photos)?).collect();
    // First what saves the most work.
    groups.sort_by_cached_key(|event| {
        let members = event.file_paths.iter().filter_map(|path| by_path.get(path.as_str()).copied());
        Reverse((missing_details(members), event.file_paths.len()))
    });
    Ok(Events { groups, unclear_folders, key_photos })
}

/// The confirmed events where some photos can still receive a place.
fn confirmed_events(
    index: &PhotoIndex,
    photos: &[MediaMetadataDTO],
) -> Result<Vec<EventGroup>, String> {
    let (answers, dismissed) = (index.event_answers()?, index.dismissed()?);
    let mut events: BTreeMap<i64, Vec<&MediaMetadataDTO>> = BTreeMap::new();
    for photo in local_photos(photos) {
        if let Some(EventAnswer::Confirmed(event)) = answers.get(&photo.file_path) {
            events.entry(*event).or_default().push(photo);
        }
    }
    let events = events.into_iter().filter_map(|(event, mut members)| {
        sort_as_in_folders(&mut members);
        let mut place = find_shared_place(&members)?;
        place.missing.retain(|path| !dismissed.contains(&format!("pred_place:{path}")));
        (!place.missing.is_empty()).then(|| EventGroup {
            group_id: format!("confirmed-{event}"),
            file_paths: members.iter().map(|photo| photo.file_path.clone()).collect(),
            clues: Vec::new(),
            is_confirmed: true,
            place: Some(place),
        })
    });
    Ok(events.collect())
}

/// The place that the other photos of an event give to `paths`. `None` when these photos are not
/// all in one event, or when it has no place. `photos` holds every known photo.
pub fn find_event_place(
    index: &PhotoIndex,
    paths: &[String],
    photos: &[MediaMetadataDTO],
) -> Result<Option<EventPlace>, String> {
    let target = paths.first().and_then(|path| photos.iter().find(|p| p.file_path == *path));
    let Some(target) = target else { return Ok(None) };
    let mut members = same_event(index, target, photos)?;
    members.push(target);
    sort_as_in_folders(&mut members);
    let known: HashSet<&String> = members.iter().map(|photo| &photo.file_path).collect();
    if !paths.iter().all(|path| known.contains(path)) {
        return Ok(None);
    }
    let answers = index.event_answers()?;
    let is_confirmed = matches!(answers.get(&target.file_path), Some(EventAnswer::Confirmed(_)));
    Ok(find_shared_place(&members).map(|place| EventPlace { is_confirmed, place }))
}

/// The other photos of the event of `target`: the ones that the person confirmed, or else the ones
/// of its folder that seem to go with it. Empty when there is no group, or when it was refused.
pub(super) fn same_event<'a>(
    index: &PhotoIndex,
    target: &MediaMetadataDTO,
    photos: &'a [MediaMetadataDTO],
) -> Result<Vec<&'a MediaMetadataDTO>, String> {
    let answers = index.event_answers()?;
    match answers.get(&target.file_path) {
        Some(EventAnswer::Refused | EventAnswer::Unknown) => return Ok(Vec::new()),
        Some(answer @ EventAnswer::Confirmed(_)) => {
            let is_other = |photo: &&MediaMetadataDTO| {
                photo.file_path != target.file_path && answers.get(&photo.file_path) == Some(answer)
            };
            return Ok(photos.iter().filter(is_other).collect());
        }
        None => {}
    }
    let folder = Path::new(&target.file_path).parent();
    let is_beside = |photo: &&MediaMetadataDTO| Path::new(&photo.file_path).parent() == folder;
    let beside: Vec<MediaMetadataDTO> = photos.iter().filter(is_beside).cloned().collect();
    if beside.len() < FEWEST_PHOTOS {
        return Ok(Vec::new());
    }
    let groups = group_events(index, &beside)?.groups;
    let Some((group, _)) = groups.iter().find(|(group, _)| group.file_paths.contains(&target.file_path)) else {
        return Ok(Vec::new());
    };
    let members: HashSet<&String> = group.file_paths.iter().collect();
    let is_other = |photo: &&MediaMetadataDTO| {
        photo.file_path != target.file_path && members.contains(&photo.file_path)
    };
    Ok(photos.iter().filter(is_other).collect())
}

struct Grouped {
    /// Each event, with `true` when its photos have nothing to give to each other.
    groups: Vec<(EventGroup, bool)>,
    unclear_folders: Vec<String>,
}

/// The faces that the analysis found in some photos, with the model that found them.
pub(super) fn known_faces(
    index: &PhotoIndex,
    paths: &[&str],
) -> Result<(String, HashMap<String, Vec<DetectedFace>>), String> {
    let models = paths.iter().map(|path| index.model_of(path));
    let model = models.filter_map(Result::transpose).next().transpose()?.unwrap_or_default();
    let faces = index.faces(&model, paths)?;
    Ok((model, faces))
}

fn group_events(index: &PhotoIndex, photos: &[MediaMetadataDTO]) -> Result<Grouped, String> {
    let answers = index.event_answers()?;
    let was_answered = |photo: &MediaMetadataDTO| answers.contains_key(&photo.file_path);
    let photos = without_copies(index, photos)?;
    let paths: Vec<&str> = photos.iter().map(|photo| photo.file_path.as_str()).collect();
    let (prints, scans) = (index.feature_prints(&paths)?, index.scans(&paths)?);
    let (looks, settings) = (index.looks(&paths)?, index.settings(&paths)?);
    let (model, faces) = known_faces(index, &paths)?;

    let examples = index.some_feature_prints(300)?;
    let mut ranks: HashMap<&str, usize> = HashMap::new();
    let mut candidates = Vec::new();
    for photo in &photos {
        let rank = ranks.entry(&photo.relative_folder).or_default();
        *rank += usize::from(!was_answered(photo));
        let path = &photo.file_path;
        // A photo that was not analyzed yet waits for the next time.
        let (Some(print), Some(scan), Some(look)) =
            (prints.get(path), scans.get(path), looks.get(path))
        else {
            continue;
        };
        let faces = faces.get(path).map_or(&[][..], Vec::as_slice);
        let name_of = |face| Some(region_of(&photo.face_regions, face)?.name.trim().to_lowercase());
        let side = |length: Option<u32>| length.filter(|length| *length > 0).unwrap_or(1) as f32;
        let (width, height) = (side(photo.pixel_width), side(photo.pixel_height));
        candidates.push(Candidate {
            photo,
            feature_print: print,
            scene_scale: SceneScale::of(print, &examples),
            scan,
            look,
            setting: settings.get(path),
            faces,
            names: faces.iter().map(name_of).collect(),
            shape: width.max(height) / width.min(height),
            when: When::read(photo),
            rank: *rank,
            was_answered: was_answered(photo),
        });
    }
    let comparer = Comparer {
        candidates,
        knows_people: tells_people_apart(&model),
        same_person: Limits::of(&model).known_person,
    };

    let mut found = Found::default();
    let mut others = Vec::new();
    for members in folders_of(&comparer.candidates) {
        if !group_in_order(&comparer.candidates, &members, &mut found) {
            others.extend(members.into_iter().filter(|&photo| !comparer.candidates[photo].was_answered));
        }
    }
    others.sort_unstable();
    let compared = group(&comparer, &others).into_iter();
    let compared: Vec<_> = compared.filter(|members| is_sure(&comparer, members)).collect();

    let is_event = |members: &&Vec<usize>| members.len() >= FEWEST_PHOTOS;
    let event = |members: &Vec<usize>, clues| {
        (event_of(&comparer, members, clues), is_settled(&comparer, members, &ranks))
    };
    let learned = found.groups.iter().filter(is_event);
    let learned = learned.map(|members| event(members, clues_in_order(members)));
    let compared = compared.iter().filter(is_event);
    let compared = compared.map(|members| event(members, clues_of(&comparer, members)));
    Ok(Grouped { groups: learned.chain(compared).collect(), unclear_folders: found.unclear_folders })
}

#[derive(Default)]
struct Found {
    groups: Vec<Vec<usize>>,
    unclear_folders: Vec<String>,
}

/// The candidates of each folder, in its order.
fn folders_of(candidates: &[Candidate]) -> Vec<Vec<usize>> {
    let mut folders: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
    for (number, candidate) in candidates.iter().enumerate() {
        folders.entry(&candidate.photo.relative_folder).or_default().push(number);
    }
    folders.into_values().collect()
}

/// Groups the photos of a folder with the learned model. False when it cannot serve: every photo
/// must have been read by the same model, and it was learned for photos that have no date.
fn group_in_order(candidates: &[Candidate], members: &[usize], found: &mut Found) -> bool {
    let dated = members.iter().filter(|&&photo| candidates[photo].when.is_some()).count();
    if dated * 2 > members.len() {
        return false;
    }
    let read = |&photo: &usize| {
        let Candidate { look, setting, .. } = &candidates[photo];
        let photo =
            event_model::Photo { setting: (*setting)?, is_monochrome: look.is_monochrome };
        photo.is_readable().then_some(photo)
    };
    let Some(photos) = members.iter().map(read).collect::<Option<Vec<_>>>() else {
        return false;
    };
    if photos.iter().any(|photo| photo.setting.model != photos[0].setting.model) {
        return false;
    }
    let when = |group: &[usize]| {
        let mut dates = group.iter().map(|&place| candidates[members[place]].when);
        dates.try_fold(None, agree)
    };
    let can_join = |a: &[usize], b: &[usize]| {
        when(a).zip(when(b)).is_some_and(|(a, b)| agree(a, b).is_some())
    };
    // The photos that already have an answer still help to see the order of the folder.
    let is_waiting = |photo: &usize| !candidates[*photo].was_answered;
    match event_model::group(&photos, &can_join) {
        Some(groups) => found.groups.extend(groups.into_iter().map(|group| {
            group.into_iter().map(|place| members[place]).filter(is_waiting).collect()
        })),
        None if members.iter().filter(|photo| is_waiting(photo)).count() >= FEWEST_PHOTOS => {
            found.unclear_folders.push(candidates[members[0]].photo.relative_folder.clone());
        }
        None => {}
    }
    true
}

fn sort_as_in_folders(photos: &mut [&MediaMetadataDTO]) {
    photos.sort_by_cached_key(|p| (natural_key(&p.relative_folder), natural_key(&p.filename)));
}

/// The photos to compare, in the order of their folder: the best copy of each one, without the
/// back of the prints.
fn without_copies<'a>(
    index: &PhotoIndex,
    photos: &'a [MediaMetadataDTO],
) -> Result<Vec<&'a MediaMetadataDTO>, String> {
    let is_front = |photo: &&MediaMetadataDTO| {
        extract_front_stem_from_verso_filename(&photo.filename, &photo.relative_folder).is_none()
    };
    let photos = local_photos(photos).into_iter().filter(is_front);
    let mut photos: Vec<&MediaMetadataDTO> = photos.collect();
    sort_as_in_folders(&mut photos);

    let paths: Vec<&str> = photos.iter().map(|photo| photo.file_path.as_str()).collect();
    let hashes = index.hashes(&paths)?;
    let hashed: Vec<(&MediaMetadataDTO, u64)> =
        photos.iter().filter_map(|p| Some((*p, (*hashes.get(&p.file_path)?)?))).collect();
    let values: Vec<u64> = hashed.iter().map(|(_, hash)| *hash).collect();
    let mut copies: HashSet<&str> = HashSet::new();
    for group in group_similar_hashes(&values, DUPLICATE_MAX_DISTANCE) {
        let mut members: Vec<&MediaMetadataDTO> =
            group.members.iter().map(|&member| hashed[member].0).collect();
        members.sort_by(|a, b| originals_first(a, b));
        copies.extend(members[1..].iter().map(|photo| photo.file_path.as_str()));
    }
    photos.retain(|photo| !copies.contains(photo.file_path.as_str()));
    Ok(photos)
}

/// Joins the most likely pairs first. Two groups become one when they suit each other as a whole,
/// so a chain of photos that only look like the next one never becomes an event.
fn group(comparer: &Comparer, photos: &[usize]) -> Vec<Vec<usize>> {
    let count = photos.len();
    let likelihood =
        |a: usize, b: usize| Some(comparer.compare(photos[a], photos[b])?.likelihood);
    let mut links: Vec<(usize, usize, f32)> = pairs_above(count, LINK, likelihood)
        .into_iter()
        .enumerate()
        .flat_map(|(a, others)| others.into_iter().map(move |(b, score)| (photos[a], photos[b], score)))
        .collect();
    links.sort_by(|a, b| b.2.total_cmp(&a.2).then((a.0, a.1).cmp(&(b.0, b.1))));

    let count = comparer.candidates.len();
    let mut group_of: Vec<usize> = (0..count).collect();
    let mut groups: Vec<Group> = (0..count)
        .map(|photo| Group { members: vec![photo], when: comparer.candidates[photo].when })
        .collect();
    // The same two groups are often linked by many photos.
    let mut refused: HashSet<[usize; 4]> = HashSet::new();
    for (a, b, _) in links {
        let (a, b) = (group_of[a].min(group_of[b]), group_of[a].max(group_of[b]));
        let attempt = [a, groups[a].members.len(), b, groups[b].members.len()];
        if a == b || refused.contains(&attempt) {
            continue;
        }
        let Some(when) = join(comparer, &groups[a], &groups[b]) else {
            refused.insert(attempt);
            continue;
        };
        let moved = std::mem::take(&mut groups[b].members);
        for &photo in &moved {
            group_of[photo] = a;
        }
        groups[a].members.extend(moved);
        groups[a].when = when;
    }
    let groups = groups.into_iter().map(|group| group.members);
    let mut groups: Vec<Vec<usize>> = groups.filter(|members| members.len() > 1).collect();
    groups.iter_mut().for_each(|members| members.sort_unstable());
    groups
}

/// When the photos of both groups were taken, if they can be from one event.
fn join(comparer: &Comparer, a: &Group, b: &Group) -> Option<Option<When>> {
    let when = agree(a.when, b.when)?;
    let (mut total, mut count) = (0.0, 0);
    for one in a.sample() {
        for other in b.sample() {
            total += comparer.compare(one, other)?.likelihood;
            count += 1;
        }
    }
    (total >= WHOLE_GROUP * count as f32).then_some(when)
}

fn is_sure(comparer: &Comparer, members: &[usize]) -> bool {
    let pairs = || (0..members.len()).flat_map(|a| (0..a).map(move |b| (members[a], members[b])));
    let likelihood = |(a, b)| comparer.compare(a, b).map_or(0.0, |found| found.likelihood);
    members.len() > FEW_PHOTOS
        || pairs().map(likelihood).sum::<f32>() >= SMALL_GROUP * pairs().count() as f32
}

/// True when nothing is left to do: these photos are a whole folder, and one of them cannot
/// complete the others.
fn is_settled(comparer: &Comparer, members: &[usize], sizes: &HashMap<&str, usize>) -> bool {
    let photos = || members.iter().map(|&member| comparer.candidates[member].photo);
    let folder = comparer.candidates[members[0]].photo.relative_folder.as_str();
    !folder.is_empty()
        && photos().all(|photo| photo.relative_folder == folder)
        && sizes.get(folder) == Some(&members.len())
        && missing_details(photos()) == 0
}

pub(super) fn has_date(photo: &MediaMetadataDTO) -> bool {
    photo.capture_date_raw.as_ref().is_some_and(|date| !date.trim().is_empty())
}

/// Dates and places that some photos can give to the others.
fn missing_details<'a>(photos: impl Iterator<Item = &'a MediaMetadataDTO>) -> usize {
    let (mut count, mut dates, mut places) = (0, 0, 0);
    for photo in photos {
        count += 1;
        dates += usize::from(has_date(photo));
        places += usize::from(has_place(photo));
    }
    [dates, places].into_iter().filter(|known| *known > 0).map(|known| count - known).sum()
}

/// What the learned model looks at: the pictures, and the place of the photos in their folder.
fn clues_in_order(members: &[usize]) -> Vec<EventClue> {
    let places = members.iter().max().zip(members.iter().min()).map_or(0, |(last, first)| last - first);
    let are_neighbors = places < members.len() * 2;
    [EventClue::Scene].into_iter().chain(are_neighbors.then_some(EventClue::Neighbors)).collect()
}

fn event_of(comparer: &Comparer, members: &[usize], clues: Vec<EventClue>) -> EventGroup {
    let photos: Vec<&MediaMetadataDTO> =
        members.iter().map(|&member| comparer.candidates[member].photo).collect();
    let file_paths: Vec<String> = photos.iter().map(|photo| photo.file_path.clone()).collect();
    EventGroup {
        group_id: format!("event-{}", file_paths[0]),
        file_paths,
        clues,
        is_confirmed: false,
        place: find_shared_place(&photos),
    }
}

/// The clues that most photos of the group share.
fn clues_of(comparer: &Comparer, members: &[usize]) -> Vec<EventClue> {
    let mut shown: HashMap<usize, HashSet<usize>> = HashMap::new();
    let sample = || members.iter().copied().step_by(members.len().div_ceil(COMPARED * 4));
    for a in sample() {
        for b in sample().filter(|&b| b > a) {
            for clue in comparer.compare(a, b).unwrap_or_default().clues {
                shown.entry(clue as usize).or_default().extend([a, b]);
            }
        }
    }
    let have_same_colors = {
        let mut colors = members.iter().map(|&member| &comparer.candidates[member].scan.color_cast);
        let first = colors.next();
        colors.all(|cast| Some(cast) == first)
    };
    let is_common = |clue: &EventClue| {
        let photos = shown.get(&(*clue as usize)).map_or(0, HashSet::len);
        photos * 5 >= sample().count() * 3 && (*clue != EventClue::Print || have_same_colors)
    };
    use EventClue::{Clothes, Date, Neighbors, Print, Scene};
    [Scene, Clothes, Print, Date, Neighbors].into_iter().filter(is_common).collect()
}

#[cfg(test)]
mod tests {
    use super::super::testing::{face, photo, TestIndex, MODEL};
    use super::super::{PhotoAnalysis, PhotoStamp, SettingReading};
    use super::*;

    const RED: usize = 4;
    const BLUE: usize = 20;

    /// A photo that shows `scene`, where each person has the clothes of one color.
    struct Shot {
        photo: MediaMetadataDTO,
        scene: [f32; 3],
        border: f32,
        people: Vec<(f32, usize)>,
    }

    fn shot(path: &str, scene: [f32; 3]) -> Shot {
        Shot { photo: photo(path), scene, border: 0.04, people: Vec::new() }
    }

    impl Shot {
        fn dated(mut self, date: &str) -> Self {
            self.photo.capture_date_raw = Some(date.into());
            self
        }

        /// `who` is a direction: two people never have the same.
        fn with(mut self, who: f32, clothes: usize) -> Self {
            self.people.push((who, clothes));
            self
        }
    }

    fn find(test: &TestIndex, shots: &[Shot]) -> Vec<EventGroup> {
        let analyses: Vec<PhotoAnalysis> = shots.iter().enumerate().map(|(number, shot)| {
            let clothes = |&(_, color): &(f32, usize)| {
                let mut colors = vec![0.0; 28];
                colors[color] = 1.0;
                colors
            };
            let person = |&(who, _): &(f32, usize)| face(0.5, &[who.cos(), who.sin()]);
            PhotoAnalysis {
                photo: PhotoStamp::from(&shot.photo),
                scan: PhotoScan {
                    // Far from every other photo: these are not copies.
                    dhash: Some((number as u64 + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15)),
                    feature_print: crate::grouping::l2_normalize(&shot.scene),
                    ..Default::default()
                },
                faces: shot.people.iter().map(person).collect(),
                setting: None,
                look: Some(Look {
                    border: shot.border,
                    is_monochrome: false,
                    clothes: shot.people.iter().map(clothes).collect(),
                }),
            }
        }).collect();
        test.index.save(MODEL, &analyses).unwrap();
        let photos: Vec<MediaMetadataDTO> = shots.iter().map(|shot| shot.photo.clone()).collect();
        find_events(&test.index, &photos).unwrap().groups
    }

    fn names(group: &EventGroup) -> Vec<&str> {
        group.file_paths.iter().map(|path| path.rsplit('/').next().unwrap()).collect()
    }

    const LAKE: [f32; 3] = [1.0, 0.1, 0.0];
    const KITCHEN: [f32; 3] = [0.0, 1.0, 0.1];
    const CHURCH: [f32; 3] = [0.1, 0.0, 1.0];

    #[test]
    fn groups_the_same_scene_until_it_is_refused() {
        let test = TestIndex::new();
        let shots = [
            shot("/album/Box/1.jpg", LAKE),
            shot("/album/Box/2.jpg", KITCHEN),
            shot("/album/Box/3.jpg", LAKE),
            shot("/album/Box/4.jpg", LAKE),
            shot("/album/Box/5.jpg", CHURCH),
            shot("/album/Box/6.jpg", KITCHEN),
        ];
        let events = find(&test, &shots);
        // Two photos of the kitchen are too few.
        assert_eq!(events.len(), 1);
        assert_eq!(names(&events[0]), ["1.jpg", "3.jpg", "4.jpg"]);
        use EventClue::{Neighbors, Print, Scene};
        assert_eq!(events[0].clues, [Scene, Print, Neighbors]);
        let json = serde_json::to_value(&events[0]).unwrap();
        assert_eq!(json["groupID"], "event-/album/Box/1.jpg");
        assert_eq!(json["clues"][0], "scene");

        test.index.answer_event(&events[0].file_paths, false).unwrap();
        assert!(find(&test, &shots).is_empty());
    }

    #[test]
    fn a_confirmed_event_comes_back_when_one_of_its_photos_gets_a_place() {
        let test = TestIndex::new();
        let mut photos: Vec<MediaMetadataDTO> = ["Lake/1", "Lake/2", "Box/3", "Box/4"]
            .map(|name| photo(&format!("/album/{name}.jpg")))
            .into();
        let path = |number: usize| format!("/album/{}/{number}.jpg", if number < 3 { "Lake" } else { "Box" });
        test.index.answer_event(&[path(1), path(2), path(3)], true).unwrap();
        let find = |photos: &[MediaMetadataDTO]| find_events(&test.index, photos).unwrap().groups;
        let place_of = |numbers: &[usize], photos: &[MediaMetadataDTO]| {
            let paths: Vec<String> = numbers.iter().map(|&number| path(number)).collect();
            find_event_place(&test.index, &paths, photos).unwrap()
        };
        assert!(find(&photos).is_empty());
        assert_eq!(place_of(&[1], &photos), None);

        photos[0].city = Some("Magog".into());
        let found = find(&photos);
        assert_eq!(found.len(), 1);
        assert!(found[0].is_confirmed && found[0].clues.is_empty());
        let place = found[0].place.as_ref().unwrap();
        assert_eq!(place.missing, [path(3), path(2)]);
        assert!(place.is_sure);
        // Each photo gives the same answer as the group, also from another folder.
        let alone = place_of(&[3], &photos).unwrap();
        assert!(alone.is_confirmed);
        assert_eq!(alone.place.choices, place.choices);
        assert_eq!(place_of(&[2, 3], &photos), Some(alone));
        // The last photo is not in this event.
        assert_eq!(place_of(&[3, 4], &photos), None);
        assert_eq!(place_of(&[4], &photos), None);

        // A place that was refused for a photo is not proposed with the folder again.
        test.index.dismiss(&[2, 3].map(|number| format!("pred_place:{}", path(number)))).unwrap();
        assert!(find(&photos).is_empty());
        // These photos are not one event after all.
        test.index.answer_event(&[path(1), path(2), path(3)], false).unwrap();
        assert_eq!(place_of(&[3], &photos), None);
    }

    #[test]
    fn a_group_that_waits_for_an_answer_already_tells_its_places() {
        let test = TestIndex::new();
        let lake = |number: usize| shot(&format!("/album/Box/{number}.jpg"), LAKE);
        let other = shot("/album/Box/5.jpg", KITCHEN);
        let mut shots = [lake(1), lake(2), lake(3), lake(4), other];
        assert_eq!(find(&test, &shots)[0].place, None);
        shots[0].photo.city = Some("Magog".into());
        shots[1].photo.city = Some("Percé".into());
        let place = find(&test, &shots)[0].place.clone().unwrap();
        assert_eq!((place.is_sure, place.choices.len(), place.missing.len()), (false, 2, 2));
        let photos = shots.map(|shot| shot.photo);
        let alone = find_event_place(&test.index, &["/album/Box/4.jpg".into()], &photos).unwrap();
        assert_eq!(alone, Some(EventPlace { is_confirmed: false, place }));
    }

    #[test]
    fn the_same_clothes_join_different_scenes_and_other_clothes_part_the_same_one() {
        let test = TestIndex::new();
        let (rose, paul) = (0.0, 1.5);
        let events = find(&test, &[
            shot("/album/Box/1.jpg", LAKE).with(rose, RED),
            shot("/album/Box/2.jpg", KITCHEN).with(rose, RED),
            shot("/album/Box/3.jpg", CHURCH).with(rose, RED).with(paul, BLUE),
            // The same kitchen, another day.
            shot("/album/Box/4.jpg", KITCHEN).with(rose, BLUE),
            shot("/album/Box/5.jpg", KITCHEN).with(rose, BLUE),
            shot("/album/Box/6.jpg", KITCHEN).with(rose, BLUE),
        ]);
        let found: Vec<Vec<&str>> = events.iter().map(names).collect();
        assert_eq!(found, [["1.jpg", "2.jpg", "3.jpg"], ["4.jpg", "5.jpg", "6.jpg"]]);
        assert!(events[0].clues.contains(&EventClue::Clothes));
        assert!(!events[0].clues.contains(&EventClue::Scene));
    }

    /// Six events of five photos, read as Apple Vision would. `place` gives the photo at each
    /// place of the folder.
    fn read_box(test: &TestIndex, place: impl Fn(usize) -> usize) -> Vec<MediaMetadataDTO> {
        use super::super::event_model::VECTOR_SIZE;
        // Always the same noise, from -0.5 to 0.5.
        let noise = |seed: usize| {
            let mut state = seed as u64 + 1;
            std::iter::repeat_with(move || {
                state = state.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
                (state >> 40) as f32 / (1u64 << 24) as f32 - 0.5
            })
        };
        let near = |scene: usize, photo: usize, size: usize| -> Vec<f32> {
            noise(scene * 7919).zip(noise(100_000 + photo)).take(size).map(|(a, b)| a + b * 0.4).collect()
        };
        let mut photos = Vec::new();
        for number in 0..30 {
            let (shown, path) = (place(number), format!("/album/Box/{number:02}.jpg"));
            let scan = PhotoScan {
                dhash: Some((number as u64 + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15)),
                feature_print: vec![1.0],
                ..Default::default()
            };
            let look = Some(Look::default());
            let stamp = PhotoStamp::from(&photo(&path));
            let analysis = PhotoAnalysis { photo: stamp, scan, faces: Vec::new(), look, setting: None };
            test.index.save(MODEL, &[analysis]).unwrap();
            let paints = [[200, 40, 40], [40, 200, 40], [40, 40, 200]];
            let colors = |pixel: usize| paints[(shown / 5 + pixel % 2) % 3];
            let reading = SettingReading {
                whole: near(shown / 5, shown, VECTOR_SIZE),
                parts: near(shown / 5, shown, VECTOR_SIZE * 9),
                picture: (0..128 * 128).flat_map(colors).collect(),
                people: vec![0; 64 * 64],
            };
            test.index.save_setting(&path, &Setting::of(reading)).unwrap();
            photos.push(photo(&path));
        }
        photos
    }

    #[test]
    fn a_folder_in_order_is_cut_where_the_place_changes() {
        let test = TestIndex::new();
        let mut photos = read_box(&test, |number| number);
        let events = find_events(&test.index, &photos).unwrap();
        assert!(events.unclear_folders.is_empty());
        let mut sizes: Vec<(String, usize)> = events
            .groups
            .iter()
            .map(|group| (names(group)[0].to_string(), group.file_paths.len()))
            .collect();
        sizes.sort();
        let expected = ["00.jpg", "05.jpg", "10.jpg", "15.jpg", "20.jpg", "25.jpg"];
        assert_eq!(sizes, expected.map(|first| (first.to_string(), 5)));
        let clues = [EventClue::Scene, EventClue::Neighbors];
        assert!(events.groups.iter().all(|group| group.clues == clues));

        // An answer takes a group away, and leaves the others as they were.
        let answered: Vec<String> = (0..5).map(|n| format!("/album/Box/{n:02}.jpg")).collect();
        test.index.answer_event(&answered, false).unwrap();
        assert_eq!(find_events(&test.index, &photos).unwrap().groups.len(), 5);

        // Two dates that exclude each other are never in one group.
        photos[10].capture_date_raw = Some("1974:07:12 15:00:00".into());
        photos[12].capture_date_raw = Some("1981:07:12 15:00:00".into());
        let groups = find_events(&test.index, &photos).unwrap().groups;
        let has = |group: &EventGroup, name| names(group).contains(&name);
        assert!(!groups.iter().any(|group| has(group, "10.jpg") && has(group, "12.jpg")));
    }

    #[test]
    fn nothing_is_proposed_when_the_order_does_not_help() {
        let test = TestIndex::new();
        // Each photo is followed by one of another event.
        let mixed = read_box(&test, |number| number * 7 % 30);
        let events = find_events(&test.index, &mixed).unwrap();
        let unclear_folders = vec!["Box".into()];
        assert_eq!(events, Events { unclear_folders, ..Default::default() });
    }

    #[test]
    fn another_date_or_another_paper_is_another_event() {
        let test = TestIndex::new();
        let lake = |number: usize| shot(&format!("/album/Lake/{number}.jpg"), LAKE);
        let events = find(&test, &[
            lake(1).dated("1974:07:12 15:00:00"),
            lake(2),
            lake(3).dated("1974:07:13 01:00:00"),
            // Only the month is known.
            lake(4).dated("1974:07:01 12:00:00"),
            lake(5).dated("1981:07:12 15:00:00"),
            Shot { border: 0.0, ..lake(6) },
        ]);
        assert_eq!(events.len(), 1);
        assert_eq!(names(&events[0]), ["1.jpg", "2.jpg", "3.jpg", "4.jpg"]);
    }

    #[test]
    fn a_folder_that_is_already_one_complete_event_is_left_alone() {
        let test = TestIndex::new();
        let day = "1974:07:12 15:00:00";
        let lake = |number: usize| shot(&format!("/album/Lake/{number}.jpg"), LAKE).dated(day);
        assert!(find(&test, &[lake(1), lake(2), lake(3)]).is_empty());
        // One photo can now receive the date of the others.
        let without_date = shot("/album/Lake/4.jpg", LAKE);
        assert_eq!(find(&test, &[lake(1), lake(2), lake(3), without_date]).len(), 1);
    }

    #[test]
    fn a_vague_date_covers_its_whole_month_or_year() {
        let when = |raw: &str| {
            let dated = MediaMetadataDTO { capture_date_raw: Some(raw.into()), ..photo("/a.jpg") };
            When::read(&dated)
        };
        let day = when("1972-02-29 10:00:00").unwrap();
        assert!(when("1972:02:01 12:00:00").unwrap().and(day) == Some(day));
        assert!(when("1972:01:01 12:00:00").unwrap().and(day) == Some(day));
        assert!(when("1972:03:01 12:00:00").unwrap().and(day).is_none());
        assert!(day.and(when("1972:03:01 00:30:00").unwrap()).is_some());
        assert!(day.and(when("1972:03:02 00:30:00").unwrap()).is_none());
        assert_eq!([when("0000:00:00 00:00:00"), when("1974"), when("été 1974")], [None; 3]);
    }

    #[test]
    fn a_likeness_counts_less_for_a_photo_that_looks_like_many_others() {
        // Flowers all share a direction, and rooms are far from each other.
        let vector = |shared: f32, own: usize| {
            let mut values = vec![0.0; 81];
            values[0] = shared;
            values[own] = (1.0 - shared * shared).sqrt();
            values
        };
        let flowers = (1..=40).map(|own| vector(0.8, own));
        let library: Vec<Vec<f32>> = flowers.chain((41..=80).map(|own| vector(0.0, own))).collect();
        let flower = SceneScale::of(&library[0], &library);
        let room = SceneScale::of(&library[50], &library);
        assert!(flower.place(0.7) < 0.0, "{flower:?}");
        assert!(room.place(0.7) > 0.0, "{room:?}");
        // Too few photos to know what is usual.
        let usual = SceneScale { alike: 0.80, same: 0.88 };
        assert_eq!(SceneScale::of(&library[0], &library[..10]), usual);
    }

    #[test]
    fn a_long_series_stays_fast() {
        let test = TestIndex::new();
        let shots: Vec<Shot> = (0..1500)
            .map(|number| shot(&format!("/album/Box/{number}.jpg"), [LAKE, KITCHEN, CHURCH][number % 3]))
            .collect();
        let start = std::time::Instant::now();
        let events = find(&test, &shots);
        assert_eq!(events.iter().map(|event| event.file_paths.len()).sum::<usize>(), 1500);
        assert!(start.elapsed().as_secs() < 20, "{:?}", start.elapsed());
    }
}
