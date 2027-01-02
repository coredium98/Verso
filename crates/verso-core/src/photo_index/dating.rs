//! Estimates when an undated photo was taken, from the dated photos of the same person.
//!
//! Each clue says how likely every year is, and is never fully trusted: a scan can carry a wrong
//! date. The answer is the shortest period that holds most of the likelihood, or nothing.

use super::events::same_event;
use super::people::{analyze_people, people_in, FaceGroup, region_of, tells_people_apart};
use super::printed_dates::printed_on;
use super::shared_place::PreciseSpot;
use super::season::{season_signs, SeasonSign};
use super::PhotoIndex;
use crate::local_faces::AURAFACE_ID;
use crate::grouping::similarity;
use crate::metadata::{FaceRegion, MediaMetadataDTO};
use crate::naming::MediaKind;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::f64::consts::PI;
use std::ops::RangeInclusive;
use std::path::Path;

/// Birth or death years, by lowercase name.
pub type LifeYears = BTreeMap<String, i32>;

/// When people were born and died, as far as the person who uses Verso knows.
#[derive(Debug, Clone, Default)]
pub struct Lives {
    pub births: LifeYears,
    pub deaths: LifeYears,
    /// The contacts that gave some of the births, by lowercase name of the person.
    pub contacts: BTreeMap<String, String>,
}

impl Lives {
    /// `key` is the name in lowercase.
    pub fn of(&self, name: &str, key: &str) -> PersonLife {
        PersonLife {
            name: name.to_string(),
            birth_year: self.births.get(key).copied(),
            death_year: self.deaths.get(key).copied(),
            birth_contact: self.contacts.get(key).cloned(),
        }
    }
}

/// The first photo of all was taken in this decade.
pub(crate) const FIRST_YEAR: i32 = 1820;
/// Part of the likelihood that the proposed period holds.
/// Measured on real people: with less, the period misses the true year too often.
const CONFIDENCE: f64 = 0.85;
/// A longer period helps nobody. A shorter limit hides honest answers about a long life.
const LONGEST_PERIOD: i32 = 40;
const MAX_PROOFS: usize = 4;
const MAX_SCENES: usize = 8;
/// How often the group of a photo says nothing about its year.
const EVENT_DOUBT: f64 = 0.15;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ClueKind {
    /// Photos of the same event.
    Event,
    /// Photos of the same scene.
    Scene,
    /// Photos with the same people.
    People,
    /// Photos where a person has the same face.
    Face,
    /// Photos of the same folder.
    Folder,
    /// Photos of the same precise place. It never changes the period.
    Place,
    /// Photos with the same shape and the same colors.
    Print,
    /// The birth of someone in the photo.
    Birth,
    /// The death of someone in the photo.
    Death,
    /// The birth of someone in another photo of the event.
    EventBirth,
    /// The death of someone in another photo of the event.
    EventDeath,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Proof {
    pub file_path: String,
    pub modified_at_unix_ms: i64,
    pub year: i32,
    /// Its date is the one that is printed on it.
    pub is_printed: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DateClue {
    pub kind: ClueKind,
    pub names: Vec<String>,
    pub first_year: i32,
    pub last_year: i32,
    pub photo_count: usize,
    /// False when this clue points to another period than the others.
    pub agrees: bool,
    pub proofs: Vec<Proof>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EstimatedPeriod {
    pub earliest_year: i32,
    pub latest_year: i32,
    pub best_year: i32,
    /// The day of the same event, when a photo of the same scene has one.
    #[serde(rename = "eventDateISO")]
    pub event_date_iso: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonLife {
    pub name: String,
    pub birth_year: Option<i32>,
    pub death_year: Option<i32>,
    /// The contact that gave the birth.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub birth_contact: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DateEstimate {
    pub file_path: String,
    /// `None` when the clues are missing or too vague.
    pub period: Option<EstimatedPeriod>,
    pub clues: Vec<DateClue>,
    /// The people of the photo, then the others of its event. Each known year makes the answer
    /// better.
    pub people: Vec<PersonLife>,
    /// What is clear in the photo itself. It never changes the period.
    pub signs: Vec<SeasonSign>,
}

/// A photo with a date.
struct Dated<'a> {
    photo: &'a MediaMetadataDTO,
    year: i32,
    /// `1978-07-21`, unless only the month or the year is known.
    day: Option<String>,
}

impl<'a> Dated<'a> {
    fn read(photo: &'a MediaMetadataDTO, this_year: i32) -> Option<Self> {
        let raw = photo.capture_date_raw.as_deref()?.trim();
        let year: i32 = raw.get(..4)?.parse().ok()?;
        let day = raw.get(..10).map(|day| day.replace([':', '/'], "-"));
        // Verso writes this when the person only knows the month or the year.
        let is_vague = raw.ends_with("01 12:00:00");
        (FIRST_YEAR..=this_year).contains(&year).then_some(Self {
            photo,
            year,
            day: day.filter(|_| !is_vague),
        })
    }
}

struct Vote<'a> {
    dated: &'a Dated<'a>,
    weight: f64,
}

/// What some dated photos say about the year.
struct Clue<'a> {
    kind: ClueKind,
    names: Vec<String>,
    votes: Vec<Vote<'a>>,
    /// Likelihood of each year. 1 when the clue says nothing about it.
    likelihood: Vec<f64>,
}

/// How far the years around a vote are still likely, and how often the clue is wrong.
struct Trust {
    years: f64,
    doubt: f64,
    strength: f64,
}

/// The years that are possible before looking at any clue.
struct Years(RangeInclusive<i32>);

impl Years {
    /// A little before the oldest dated photo, until now. Someone can have died long before it.
    /// Starting earlier was measured in `research/9-honest-periods`: it finds no older photo, and a Mac
    /// answers less often.
    fn around(dated: &[Dated], death: Option<&(i32, String)>, this_year: i32) -> Self {
        let oldest = dated.iter().map(|d| d.year).chain(death.map(|(year, _)| *year));
        let oldest = oldest.min().unwrap_or(this_year);
        Self((oldest - 10).max(FIRST_YEAR)..=this_year)
    }

    fn likelihood(&self, of: impl FnMut(i32) -> f64) -> Vec<f64> {
        self.0.clone().map(of).collect()
    }

    fn from_votes(&self, votes: &[Vote], trust: &Trust) -> Vec<f64> {
        let total: f64 = votes.iter().map(|vote| vote.weight).sum();
        // Compares the years near the votes with years taken by chance.
        let count = f64::from(self.0.end() - self.0.start() + 1);
        let height = count / (trust.years * (2.0 * PI).sqrt());
        self.likelihood(|year| {
            let near = votes.iter().map(|v| v.weight * closeness(year, v.dated.year, trust.years));
            let share = near.sum::<f64>() / total;
            (trust.doubt + (1.0 - trust.doubt) * share * height).powf(trust.strength)
        })
    }
}

fn closeness(a: i32, b: i32, years: f64) -> f64 {
    let distance = f64::from(a - b) / years;
    (-0.5 * distance * distance).exp()
}

/// Estimates the date of `path` from `photos`, which holds every known photo.
pub fn estimate_date(
    index: &PhotoIndex,
    path: &str,
    photos: &[MediaMetadataDTO],
    lives: &Lives,
    this_year: i32,
) -> Result<Option<DateEstimate>, String> {
    let Some(target) = photos.iter().find(|photo| photo.file_path == path) else {
        return Ok(None);
    };
    let others = photos.iter().filter(|p| p.media_kind == MediaKind::Photo && p.file_path != path);
    let dated: Vec<Dated> = others.filter_map(|photo| Dated::read(photo, this_year)).collect();
    let recognized = Recognized::find(index, target, photos)?;
    let event = same_event(index, target, photos)?;
    let own = LifeLimits::of(&recognized.names, lives);
    let mut names_of_event: BTreeMap<String, String> = event.iter().flat_map(|p| people_in(p)).collect();
    names_of_event.retain(|key, _| !recognized.names.contains_key(key));
    let others = LifeLimits::of(&names_of_event, lives);

    let years = Years::around(&dated, own.death.as_ref(), this_year);
    let first_year = *years.0.start();

    let scenes = scene_clue(index, target, &dated, &years)?;
    let mut clues: Vec<Clue> = event_clue(&event, &dated, &years).into_iter().chain(scenes).collect();
    let faces = face_clues(index, &recognized, &dated, &years)?;
    // The faces of a person already tell when this person was photographed.
    let has_faces_of = |name: &String| faces.iter().any(|clue| clue.names.contains(name));
    let people = people_clue(&recognized, &dated, &years);
    clues.extend(people.filter(|(clue, together)| {
        *together > 1 || !clue.names.iter().all(has_faces_of)
    }).map(|(clue, _)| clue));
    clues.extend(faces);
    clues.extend(folder_clue(target, &dated, &years));
    let has_solid_clue = !clues.is_empty();
    clues.extend(print_clue(index, target, &dated, &years)?);

    let likelihood = years.likelihood(|year| {
        let position = (year - first_year) as usize;
        let agreed: f64 = clues.iter().map(|clue| clue.likelihood[position]).product();
        // The group can be wrong, so its people only make a year less likely.
        let agreed = if others.allow(year) { agreed } else { agreed * EVENT_DOUBT };
        if own.allow(year) { agreed } else { 0.0 }
    });
    let period = shortest_period(&likelihood).filter(|_| has_solid_clue).map(|(first, last, best)| {
        let (earliest_year, latest_year) = (first_year + first as i32, first_year + last as i32);
        EstimatedPeriod {
            earliest_year,
            latest_year,
            best_year: first_year + best as i32,
            event_date_iso: event_day(&clues, earliest_year..=latest_year),
        }
    });

    let mut described: Vec<DateClue> = match &period {
        Some(period) => clues.iter().map(|clue| describe(clue, Some(period))).collect(),
        None => Vec::new(),
    };
    // Nobody measured it, so the person only reads it.
    let place = place_clue(target, photos, &event, &dated);
    described.extend(place.map(|(clue, main)| DateClue {
        first_year: *main.start(),
        last_year: *main.end(),
        ..describe(&clue, period.as_ref())
    }));
    if period.is_some() {
        // Only what says more than the people of the photo itself.
        let closer = others.within(&own);
        described.extend(own.describe(ClueKind::Birth, ClueKind::Death));
        described.extend(closer.describe(ClueKind::EventBirth, ClueKind::EventDeath));
    }
    described.sort_by_key(|clue| !clue.agrees);
    mark_printed(index, &dated, &mut described)?;
    let named = recognized.names.iter().chain(&names_of_event);
    let people = named.map(|(key, name)| lives.of(name, key));
    let people = people.collect();
    let (scans, settings) = (index.scans(&[path])?, index.settings(&[path])?);
    let signs = scans.get(path).map(|scan| season_signs(scan, settings.get(path), target.gps.as_ref()));
    let signs = signs.unwrap_or_default();
    Ok(Some(DateEstimate { file_path: path.to_string(), period, clues: described, people, signs }))
}

/// The last birth and the first death of some people, with their names. All of them were alive
/// in between.
#[derive(Clone, Default)]
struct LifeLimits {
    birth: Option<(i32, String)>,
    death: Option<(i32, String)>,
}

impl LifeLimits {
    /// `names` gives the name to show, by lowercase name.
    fn of(names: &BTreeMap<String, String>, lives: &Lives) -> Self {
        let known = |years: &LifeYears| -> Vec<(i32, String)> {
            names.iter().filter_map(|(key, name)| Some((*years.get(key)?, name.clone()))).collect()
        };
        Self {
            birth: known(&lives.births).into_iter().max_by_key(|(year, _)| *year),
            death: known(&lives.deaths).into_iter().min_by_key(|(year, _)| *year),
        }
    }

    fn allow(&self, year: i32) -> bool {
        self.birth.as_ref().is_none_or(|(birth, _)| year >= *birth)
            && self.death.as_ref().is_none_or(|(death, _)| year <= *death)
    }

    /// Without the limits that are no closer than the ones of `other`.
    fn within(&self, other: &Self) -> Self {
        let birth = other.birth.as_ref().map_or(i32::MIN, |(year, _)| *year);
        let death = other.death.as_ref().map_or(i32::MAX, |(year, _)| *year);
        Self {
            birth: self.birth.clone().filter(|(year, _)| *year > birth),
            death: self.death.clone().filter(|(year, _)| *year < death),
        }
    }

    fn describe(self, birth: ClueKind, death: ClueKind) -> impl Iterator<Item = DateClue> {
        let limits = [(birth, self.birth), (death, self.death)];
        limits.into_iter().filter_map(|(kind, limit)| {
            let (year, name) = limit?;
            Some(DateClue {
                kind,
                names: vec![name],
                first_year: year,
                last_year: year,
                photo_count: 0,
                agrees: true,
                proofs: Vec::new(),
            })
        })
    }
}

/// The shortest run of years that holds most of the likelihood, with the best year inside.
fn shortest_period(likelihood: &[f64]) -> Option<(usize, usize, usize)> {
    let total: f64 = likelihood.iter().sum();
    if total <= 0.0 {
        return None;
    }
    for length in 0..LONGEST_PERIOD as usize {
        let runs = likelihood.windows(length + 1).map(|run| run.iter().sum::<f64>()).enumerate();
        let Some((first, held)) = runs.max_by(|a, b| a.1.total_cmp(&b.1)) else {
            return None;
        };
        if held >= total * CONFIDENCE {
            let years = first..=first + length;
            let best = years.max_by(|&a, &b| likelihood[a].total_cmp(&likelihood[b]))?;
            return Some((first, first + length, best));
        }
    }
    None
}

fn describe(clue: &Clue, period: Option<&EstimatedPeriod>) -> DateClue {
    let is_near = |vote: &&Vote| {
        period.is_none_or(|period| {
            (period.earliest_year - 1..=period.latest_year + 1).contains(&vote.dated.year)
        })
    };
    let weight = |votes: &mut dyn Iterator<Item = &Vote>| votes.map(|v| v.weight).sum::<f64>();
    let all = weight(&mut clue.votes.iter());
    let agrees = weight(&mut clue.votes.iter().filter(is_near)) >= all * 0.5;

    let mut votes: Vec<&Vote> = clue.votes.iter().collect();
    votes.sort_by(|a, b| {
        let order = is_near(b).cmp(&is_near(a));
        order.then_with(|| b.weight.total_cmp(&a.weight))
    });
    let proofs = votes.iter().map(|vote| Proof {
        file_path: vote.dated.photo.file_path.clone(),
        modified_at_unix_ms: vote.dated.photo.modified_at_unix_ms,
        year: vote.dated.year,
        is_printed: false,
    });
    // One wrong date must not stretch the years that the person reads.
    let mut by_year: Vec<&Vote> = clue.votes.iter().collect();
    by_year.sort_by_key(|vote| vote.dated.year);
    let year_at = |share: f64| {
        let mut held = 0.0;
        let found = by_year.iter().find(|vote| {
            held += vote.weight;
            held >= all * share
        });
        found.or(by_year.last()).map_or(0, |vote| vote.dated.year)
    };
    DateClue {
        kind: clue.kind,
        names: clue.names.clone(),
        first_year: year_at(0.1),
        last_year: year_at(0.9),
        photo_count: clue.votes.len(),
        agrees,
        proofs: proofs.filter(|p| Path::new(&p.file_path).exists()).take(MAX_PROOFS).collect(),
    }
}

/// Tells which proofs have the date that is printed on them. The person can then trust them more.
fn mark_printed(index: &PhotoIndex, dated: &[Dated], clues: &mut [DateClue]) -> Result<(), String> {
    let paths: Vec<String> =
        clues.iter().flat_map(|clue| &clue.proofs).map(|proof| proof.file_path.clone()).collect();
    let scans = index.scans(&paths.iter().map(String::as_str).collect::<Vec<_>>())?;
    let days: HashMap<&str, &str> = dated
        .iter()
        .filter_map(|d| Some((d.photo.file_path.as_str(), d.day.as_deref()?)))
        .collect();
    for proof in clues.iter_mut().flat_map(|clue| &mut clue.proofs) {
        let printed = scans.get(&proof.file_path).and_then(printed_on);
        let day = days.get(proof.file_path.as_str());
        proof.is_printed = printed.zip(day).is_some_and(|(date, day)| date.readings().any(|d| d == *day));
    }
    Ok(())
}

/// The day shared by the photos of the same scene, when they all agree.
fn event_day(clues: &[Clue], period: RangeInclusive<i32>) -> Option<String> {
    let scene = clues.iter().find(|clue| clue.kind == ClueKind::Scene)?;
    let day = scene.votes.first()?.dated.day.clone()?;
    let same = |vote: &Vote| vote.dated.day.as_deref() == Some(day.as_str());
    (scene.votes.iter().all(same) && period.contains(&scene.votes[0].dated.year)).then_some(day)
}

/// The dated photos of the event. Their dates never exclude each other.
fn event_clue<'a>(
    event: &[&MediaMetadataDTO],
    dated: &'a [Dated<'a>],
    years: &Years,
) -> Option<Clue<'a>> {
    let members: HashSet<&str> = event.iter().map(|photo| photo.file_path.as_str()).collect();
    let votes = dated.iter().filter(|d| members.contains(d.photo.file_path.as_str()));
    let votes = votes.map(|dated| Vote { dated, weight: 1.0 }).collect();
    let trust = Trust { years: 1.0, doubt: EVENT_DOUBT, strength: 1.0 };
    clue(ClueKind::Event, Vec::new(), votes, years, &trust)
}

fn scene_clue<'a>(
    index: &PhotoIndex,
    target: &MediaMetadataDTO,
    dated: &'a [Dated<'a>],
    years: &Years,
) -> Result<Option<Clue<'a>>, String> {
    let mut paths: Vec<&str> = dated.iter().map(|d| d.photo.file_path.as_str()).collect();
    paths.push(&target.file_path);
    let prints = index.feature_prints(&paths)?;
    let Some(own) = prints.get(&target.file_path).filter(|print| !print.is_empty()) else {
        return Ok(None);
    };
    let compared: Vec<(&Dated, f64)> = dated
        .iter()
        .filter_map(|d| Some((d, prints.get(&d.photo.file_path)?)))
        .filter(|(_, print)| print.len() == own.len())
        .map(|(d, print)| (d, f64::from(similarity(own, print))))
        .collect();
    let limit = same_scene_limit(&compared);
    let mut scenes: Vec<Vote> = compared
        .into_iter()
        .filter(|(_, score)| *score >= limit)
        .map(|(dated, score)| Vote { dated, weight: score - limit + 0.02 })
        .collect();
    scenes.sort_by(|a, b| b.weight.total_cmp(&a.weight));
    scenes.truncate(MAX_SCENES);
    let trust = Trust { years: 1.0, doubt: 0.08, strength: 1.0 };
    Ok(clue(ClueKind::Scene, Vec::new(), scenes, years, &trust))
}

/// Photos of the same scene are much more alike than the other photos of the same person. The
/// limit follows them, because each system measures the likeness in its own way.
fn same_scene_limit(compared: &[(&Dated, f64)]) -> f64 {
    const LOWEST: f64 = 0.80;
    if compared.len() < 20 {
        return 0.86;
    }
    let count = compared.len() as f64;
    let mean = compared.iter().map(|(_, score)| score).sum::<f64>() / count;
    let spread = compared.iter().map(|(_, score)| (score - mean).powi(2)).sum::<f64>() / count;
    (mean + 2.5 * spread.sqrt()).clamp(LOWEST, 0.97)
}

/// Everyone in the photo, named by the person or recognized.
struct Recognized {
    /// Name to show, by lowercase name.
    names: BTreeMap<String, String>,
    model: Option<String>,
    /// Similar faces were already compared with these ones.
    embeddings: HashMap<String, Vec<f32>>,
}

impl Recognized {
    fn find(
        index: &PhotoIndex,
        target: &MediaMetadataDTO,
        photos: &[MediaMetadataDTO],
    ) -> Result<Self, String> {
        let mut names = people_in(target);
        let mut embeddings = HashMap::new();
        let model = index.model_of(&target.file_path)?;
        if let Some(model) = &model {
            let found = analyze_people(index, std::slice::from_ref(target), photos, model)?;
            let mut regions: Vec<&FaceRegion> = target.face_regions.iter().collect();
            for face in found.groups.iter().filter(|group| group.person_name.is_some()).flat_map(FaceGroup::faces) {
                let name = face.face_region.name.trim();
                names.entry(name.to_lowercase()).or_insert_with(|| name.to_string());
                regions.push(&face.face_region);
            }
            let faces = index.faces(model, &[&target.file_path])?;
            for face in faces.get(&target.file_path).into_iter().flatten() {
                if let Some(region) = region_of(regions.iter().copied(), face) {
                    embeddings.insert(region.name.trim().to_lowercase(), face.embedding.clone());
                }
            }
        }
        Ok(Self { names, model, embeddings })
    }
}

/// Also tells how many people of the photo are together in these photos.
fn people_clue<'a>(
    recognized: &Recognized,
    dated: &'a [Dated<'a>],
    years: &Years,
) -> Option<(Clue<'a>, usize)> {
    let wanted: HashSet<&String> = recognized.names.keys().collect();
    let shared: Vec<(&Dated, Vec<String>)> = dated
        .iter()
        .map(|d| {
            let there = people_in(d.photo).into_keys();
            (d, there.filter(|name| wanted.contains(name)).collect::<Vec<_>>())
        })
        .filter(|(_, there)| !there.is_empty())
        .collect();
    let most = shared.iter().map(|(_, there)| there.len()).max()?;
    let together = shared.into_iter().filter(|(_, there)| there.len() == most);
    let mut names = HashSet::new();
    let votes: Vec<Vote> = together
        .map(|(dated, there)| {
            names.extend(there);
            Vote { dated, weight: 1.0 }
        })
        .collect();
    let mut names: Vec<String> =
        names.iter().filter_map(|key| recognized.names.get(key).cloned()).collect();
    names.sort();
    // One person is photographed during a whole life. A group usually is not.
    let strength = if most == 1 { 0.5 } else { 1.0 };
    let trust = Trust { years: 2.5, doubt: 0.1, strength };
    clue(ClueKind::People, names, votes, years, &trust).map(|clue| (clue, most))
}

/// How the years follow a face, for each face model. `docs/measurements.md` tells how it was measured.
struct Ageing {
    /// Years between two faces that have nothing in common.
    reach: f64,
    /// How fast two faces that look less alike stop saying the same year.
    likeness: f64,
    /// Years between two photos with the same face. Four years more than what the public figures
    /// gave: with less, many photos or a few wrong dates make the answer too sure of itself.
    noise: f64,
    /// How often a face says nothing about the year.
    doubt: f64,
}

impl Ageing {
    const VISION: Self = Self { reach: 15.19, likeness: 1.588, noise: 4.08, doubt: 0.146 };
    /// Hardly uses how alike two faces look: the years of the other photos count the most. Settings
    /// learned for AuraFace were right more often, but `research/9-honest-periods` did not prove that
    /// they are better: they also answer less often.
    const CAREFUL: Self = Self { reach: 1.054, likeness: 0.991, noise: 9.07, doubt: 0.131 };

    fn of(model: &str) -> &'static Self {
        if tells_people_apart(model) && model != AURAFACE_ID { &Self::VISION } else { &Self::CAREFUL }
    }

    fn shared_years(&self, likeness: f64) -> f64 {
        self.reach.powi(2) * (-(1.0 - likeness) / self.likeness).exp() + SPREAD_OF_A_LIFE
    }

    /// The most likely year of a face, and the variance around it, from faces with a known year.
    fn year_of(&self, own: &[f32], examples: &[Example]) -> Option<(f64, f64)> {
        let middle = examples.iter().map(|e| f64::from(e.dated.year)).sum::<f64>() / examples.len() as f64;
        let shared: Vec<Vec<f64>> = examples
            .iter()
            .enumerate()
            .map(|(row, a)| {
                let before = examples[..=row].iter().enumerate();
                before
                    .map(|(column, b)| {
                        let own_noise = if row == column { self.noise.powi(2) } else { 0.0 };
                        self.shared_years(f64::from(similarity(&a.embedding, &b.embedding))) + own_noise
                    })
                    .collect()
            })
            .collect();
        let lower = lower_triangle(shared)?;
        let with_own = examples.iter().map(|e| self.shared_years(f64::from(similarity(own, &e.embedding))));
        let known = solve_lower(&lower, with_own);
        let years = solve_lower(&lower, examples.iter().map(|e| f64::from(e.dated.year) - middle));
        let year = middle + known.iter().zip(&years).map(|(a, b)| a * b).sum::<f64>();
        let explained = known.iter().map(|a| a * a).sum::<f64>();
        let variance = self.reach.powi(2) + SPREAD_OF_A_LIFE + self.noise.powi(2) - explained;
        Some((year, variance.max(1.0)))
    }
}

/// A person is photographed during about 20 years around the middle of the known photos.
const SPREAD_OF_A_LIFE: f64 = 400.0;

/// The Cholesky factor of a matrix given by its lower half.
fn lower_triangle(mut matrix: Vec<Vec<f64>>) -> Option<Vec<Vec<f64>>> {
    for row in 0..matrix.len() {
        for column in 0..=row {
            let done: f64 = (0..column).map(|k| matrix[row][k] * matrix[column][k]).sum();
            let left = matrix[row][column] - done;
            matrix[row][column] = if row > column {
                left / matrix[column][column]
            } else if left > 0.0 {
                left.sqrt()
            } else {
                return None;
            };
        }
    }
    Some(matrix)
}

fn solve_lower(lower: &[Vec<f64>], values: impl Iterator<Item = f64>) -> Vec<f64> {
    let mut found: Vec<f64> = Vec::with_capacity(lower.len());
    for (row, value) in lower.iter().zip(values) {
        let done: f64 = row.iter().zip(&found).map(|(a, b)| a * b).sum();
        found.push((value - done) / row[found.len()]);
    }
    found
}

/// A dated photo of someone, and how much the face looks like the one of the undated photo.
struct Example<'a> {
    dated: &'a Dated<'a>,
    score: f64,
    embedding: Vec<f32>,
}

/// A face changes with age: photos where it looks alike are usually close in time.
fn face_clues<'a>(
    index: &PhotoIndex,
    recognized: &Recognized,
    dated: &'a [Dated<'a>],
    years: &Years,
) -> Result<Vec<Clue<'a>>, String> {
    const FEWEST_EXAMPLES: usize = 4;
    /// Keeps the calculation short for someone who is in thousands of photos.
    const MOST_EXAMPLES: usize = 200;
    let Some(model) = &recognized.model else {
        return Ok(Vec::new());
    };
    let with_faces: Vec<&Dated> = dated
        .iter()
        .filter(|d| d.photo.face_regions.iter().any(|region| {
            recognized.embeddings.contains_key(&region.name.trim().to_lowercase())
        }))
        .collect();
    let paths: Vec<&str> = with_faces.iter().map(|d| d.photo.file_path.as_str()).collect();
    let faces = index.faces(model, &paths)?;
    let mut examples: BTreeMap<String, Vec<Example>> = BTreeMap::new();
    for dated in with_faces {
        for face in faces.get(&dated.photo.file_path).into_iter().flatten() {
            let Some(region) = region_of(&dated.photo.face_regions, face) else { continue };
            let key = region.name.trim().to_lowercase();
            if let Some(own) = recognized.embeddings.get(&key) {
                let score = f64::from(similarity(own, &face.embedding));
                let embedding = face.embedding.clone();
                examples.entry(key).or_default().push(Example { dated, score, embedding });
            }
        }
    }
    let ageing = Ageing::of(model);
    let clues = examples.into_iter().filter(|(_, found)| found.len() >= FEWEST_EXAMPLES);
    let clues = clues.filter_map(|(key, mut found)| {
        found.sort_by(|a, b| b.score.total_cmp(&a.score));
        found.truncate(MOST_EXAMPLES);
        let (year, variance) = ageing.year_of(&recognized.embeddings[&key], &found)?;
        let near = years.likelihood(|y| (-0.5 * (f64::from(y) - year).powi(2) / variance).exp());
        let total = near.iter().sum::<f64>().max(f64::MIN_POSITIVE);
        let share = (1.0 - ageing.doubt) * near.len() as f64 / total;
        let likelihood = near.iter().map(|near| ageing.doubt + share * near).collect();
        // The closest faces are the ones that the person can check.
        let best = found[0].score;
        let closest = (found.len() as f64).sqrt().ceil().max(3.0) as usize;
        let votes = found.into_iter().take(closest).map(|example| Vote {
            dated: example.dated,
            weight: ((example.score - best) / 0.05).exp(),
        });
        let name = recognized.names.get(&key).cloned().unwrap_or(key);
        Some(Clue { kind: ClueKind::Face, names: vec![name], votes: votes.collect(), likelihood })
    });
    Ok(clues.collect())
}

fn folder_clue<'a>(
    target: &MediaMetadataDTO,
    dated: &'a [Dated<'a>],
    years: &Years,
) -> Option<Clue<'a>> {
    const FEWEST_PHOTOS: usize = 2;
    let folder = Path::new(&target.file_path).parent();
    let is_beside = |d: &&Dated| Path::new(&d.photo.file_path).parent() == folder;
    let votes: Vec<Vote> =
        dated.iter().filter(is_beside).map(|dated| Vote { dated, weight: 1.0 }).collect();
    // The photos directly in the watched folder usually have nothing in common.
    let is_named = !target.relative_folder.trim().is_empty();
    // "Family", from 1932 to 2025, says nothing about the year of one of its photos.
    let is_of_one_time = main_years(&votes).is_some();
    let trust = Trust { years: 1.5, doubt: 0.15, strength: 1.0 };
    clue(ClueKind::Folder, Vec::new(), votes, years, &trust)
        .filter(|clue| is_named && is_of_one_time && clue.votes.len() >= FEWEST_PHOTOS)
}

/// The years of most of the photos, when they are close to the middle one. `None` when the photos
/// come from too many years.
fn main_years(votes: &[Vote]) -> Option<RangeInclusive<i32>> {
    const YEARS_AROUND: i32 = 5;
    let mut years: Vec<i32> = votes.iter().map(|vote| vote.dated.year).collect();
    years.sort_unstable();
    let middle = years.get(years.len() / 2).copied()?;
    let count = years.len();
    years.retain(|year| (year - middle).abs() <= YEARS_AROUND);
    (years.len() * 4 >= count * 3).then(|| years[0]..=years[years.len() - 1])
}

/// The dated photos of the same chalet or the same church, in other folders. A place where the
/// family went all its life says nothing.
fn place_clue<'a>(
    target: &MediaMetadataDTO,
    photos: &[MediaMetadataDTO],
    event: &[&MediaMetadataDTO],
    dated: &'a [Dated<'a>],
) -> Option<(Clue<'a>, RangeInclusive<i32>)> {
    const FEWEST_PHOTOS: usize = 3;
    let place = PreciseSpot::of(target, photos)?;
    // Its folder and its event already speak for these ones.
    let folder = Path::new(&target.file_path).parent();
    let is_known = |photo: &MediaMetadataDTO| {
        Path::new(&photo.file_path).parent() == folder
            || event.iter().any(|member| member.file_path == photo.file_path)
    };
    let votes = dated.iter().filter(|d| !is_known(d.photo) && place.holds(d.photo));
    let votes: Vec<Vote> = votes.map(|dated| Vote { dated, weight: 1.0 }).collect();
    let main = main_years(&votes).filter(|_| votes.len() >= FEWEST_PHOTOS)?;
    let names = place.name().into_iter().collect();
    Some((Clue { kind: ClueKind::Place, names, votes, likelihood: Vec::new() }, main))
}

/// Shape and colors of a print, which follow the fashion and the film of its time.
#[derive(PartialEq)]
struct PrintStyle {
    shape: i64,
    colors: Option<String>,
    is_black_and_white: bool,
}

fn print_clue<'a>(
    index: &PhotoIndex,
    target: &MediaMetadataDTO,
    dated: &'a [Dated<'a>],
    years: &Years,
) -> Result<Option<Clue<'a>>, String> {
    const FEWEST_PHOTOS: usize = 8;
    /// Below this, the style says almost nothing about the year.
    const SMALLEST_CONTRAST: f64 = 1.6;
    let mut paths: Vec<&str> = dated.iter().map(|d| d.photo.file_path.as_str()).collect();
    paths.push(&target.file_path);
    let scans = index.scans(&paths)?;
    let style_of = |photo: &MediaMetadataDTO| {
        let scan = scans.get(&photo.file_path)?;
        let (width, height) = (f64::from(photo.pixel_width?), f64::from(photo.pixel_height?));
        Some(PrintStyle {
            shape: (width.max(height) / width.min(height).max(1.0) * 12.0).round() as i64,
            colors: scan.color_cast.clone(),
            is_black_and_white: scan.scene_tags.iter().any(|tag| tag == "black_and_white"),
        })
    };
    let Some(style) = style_of(target) else {
        return Ok(None);
    };
    let known: Vec<(&Dated, bool)> = dated
        .iter()
        .filter_map(|d| Some((d, style_of(d.photo)? == style)))
        .collect();
    let same: Vec<Vote> = known
        .iter()
        .filter(|(_, is_same)| *is_same)
        .map(|(dated, _)| Vote { dated, weight: 1.0 })
        .collect();
    if same.len() < FEWEST_PHOTOS {
        return Ok(None);
    }
    // Most photos can come from the same years. What matters is how common the style was then.
    let usual = same.len() as f64 / known.len() as f64;
    let share = years.likelihood(|year| {
        let near = |is_counted: &dyn Fn(bool) -> bool| {
            let counted = known.iter().filter(|(_, is_same)| is_counted(*is_same));
            counted.map(|(d, _)| closeness(year, d.year, 3.0)).sum::<f64>()
        };
        (near(&|is_same| is_same) + 4.0 * usual) / (near(&|_| true) + 4.0)
    });
    let highest = share.iter().copied().fold(0.0, f64::max);
    if highest < usual * SMALLEST_CONTRAST {
        return Ok(None);
    }
    let likelihood = share.iter().map(|share| (share / highest).max(0.2).powf(0.6)).collect();
    Ok(Some(Clue { kind: ClueKind::Print, names: Vec::new(), votes: same, likelihood }))
}

fn clue<'a>(
    kind: ClueKind,
    names: Vec<String>,
    votes: Vec<Vote<'a>>,
    years: &Years,
    trust: &Trust,
) -> Option<Clue<'a>> {
    let likelihood = (!votes.is_empty()).then(|| years.from_votes(&votes, trust))?;
    Some(Clue { kind, names, votes, likelihood })
}

#[cfg(test)]
mod tests {
    use super::super::testing::{face, named, photo, TestIndex, MODEL};
    use super::super::{Look, PhotoAnalysis, PhotoScan, PhotoStamp};
    use super::*;

    const NOW: i32 = 2026;

    fn dated(photo: MediaMetadataDTO, date: &str) -> MediaMetadataDTO {
        MediaMetadataDTO { capture_date_raw: Some(format!("{date} 14:30:00")), ..photo }
    }

    fn print(feature_print: &[f32]) -> PhotoScan {
        PhotoScan { feature_print: feature_print.to_vec(), ..Default::default() }
    }

    fn estimate(test: &TestIndex, path: &str, photos: &[MediaMetadataDTO], births: &[(&str, i32)]) -> DateEstimate {
        let births = births.iter().map(|(name, year)| (name.to_string(), *year)).collect();
        estimate_with(test, path, photos, Lives { births, ..Default::default() })
    }

    fn estimate_with(test: &TestIndex, path: &str, photos: &[MediaMetadataDTO], lives: Lives) -> DateEstimate {
        estimate_date(&test.index, path, photos, &lives, NOW).unwrap().unwrap()
    }

    fn people(path: &str, names: &[&str]) -> MediaMetadataDTO {
        MediaMetadataDTO { people: names.iter().map(|name| name.to_string()).collect(), ..photo(path) }
    }

    #[test]
    fn the_same_scene_gives_the_day_of_the_event() {
        let test = TestIndex::new();
        let photos = [
            photo("/album/x.jpg"),
            dated(photo("/album/a.jpg"), "1978:08:14"),
            dated(photo("/album/b.jpg"), "1978:08:14"),
            dated(photo("/album/c.jpg"), "1994:01:02"),
        ];
        let prints = [[1.0, 0.1, 0.0], [1.0, 0.15, 0.0], [1.0, 0.0, 0.1], [0.0, 0.1, 1.0]];
        for (photo, scene) in photos.iter().zip(&prints) {
            test.save(&photo.file_path, print(scene), Vec::new());
        }
        let found = estimate(&test, "/album/x.jpg", &photos, &[]);
        let period = found.period.unwrap();
        assert_eq!(period.best_year, 1978);
        assert!(period.earliest_year >= 1976 && period.latest_year <= 1980, "{period:?}");
        assert_eq!(period.event_date_iso.as_deref(), Some("1978-08-14"));
        assert_eq!(found.clues[0].kind, ClueKind::Scene);
        assert_eq!(found.clues[0].photo_count, 2);
        // The interface reads these exact names.
        let json = serde_json::to_value(&period).unwrap();
        assert_eq!(json["eventDateISO"], "1978-08-14");
    }

    /// A box where three photos show one party and three others a lake. The party is on `party`.
    fn a_box(test: &TestIndex, party: &str) -> Vec<MediaMetadataDTO> {
        let mut photos: Vec<MediaMetadataDTO> =
            (1..=6).map(|number| photo(&format!("/album/Box/{number}.jpg"))).collect();
        for (number, photo) in photos.iter().enumerate() {
            let scene: &[f32] = if number < 3 { &[1.0, 0.1] } else { &[0.1, 1.0] };
            let dhash = Some((number as u64 + 1).wrapping_mul(0x9E37_79B9_7F4A_7C15));
            let scan = PhotoScan { dhash, ..print(&crate::grouping::l2_normalize(scene)) };
            let stamp = PhotoStamp::from(photo);
            let look = Some(Look::default());
            let analysis = PhotoAnalysis { photo: stamp, scan, faces: Vec::new(), look, setting: None };
            test.index.save(MODEL, &[analysis]).unwrap();
        }
        photos[0].capture_date_raw = Some(format!("{party} 14:30:00"));
        // The lake was photographed over many years, so the box itself says nothing.
        photos.extend([1950, 1962, 2004, 2011].map(|year| {
            dated(photo(&format!("/album/Box/lake {year}.jpg")), &format!("{year}:07:01"))
        }));
        photos
    }

    fn clue_of(found: &DateEstimate, kind: ClueKind) -> Option<&DateClue> {
        found.clues.iter().find(|clue| clue.kind == kind)
    }

    #[test]
    fn the_dated_photo_of_an_event_gives_its_year_to_the_others() {
        let test = TestIndex::new();
        let photos = a_box(&test, "1984:12:24");
        let found = estimate(&test, "/album/Box/3.jpg", &photos, &[]);
        let period = found.period.as_ref().unwrap();
        assert!(period.earliest_year >= 1981 && period.latest_year <= 1987, "{period:?}");
        assert_eq!(clue_of(&found, ClueKind::Event).unwrap().photo_count, 1);
        // The photos of the lake have no date, so their group says nothing.
        let found = estimate(&test, "/album/Box/5.jpg", &photos, &[]);
        assert_eq!(clue_of(&found, ClueKind::Event), None);
        // The answer of the person decides, whatever the pictures look like.
        let answer = |is_same_event| {
            let paths = ["/album/Box/1.jpg", "/album/Box/3.jpg", "/album/Box/5.jpg"].map(String::from);
            test.index.answer_event(&paths, is_same_event).unwrap();
            estimate(&test, "/album/Box/5.jpg", &photos, &[])
        };
        assert_eq!(clue_of(&answer(true), ClueKind::Event).unwrap().photo_count, 1);
        assert_eq!(clue_of(&answer(false), ClueKind::Event), None);
    }

    #[test]
    fn the_lives_of_an_event_make_years_less_likely_but_never_impossible() {
        let test = TestIndex::new();
        let mut photos = a_box(&test, "1984:12:24");
        photos[2].people = vec!["Paul".into()];
        photos[1].people = vec!["Rose".into(), "Paul".into()];
        let lives = |births: &[(&str, i32)], deaths: &[(&str, i32)]| {
            let years = |known: &[(&str, i32)]| known.iter().map(|(n, y)| (n.to_string(), *y)).collect();
            Lives { births: years(births), deaths: years(deaths), ..Default::default() }
        };
        let ask = |lives| estimate_with(&test, "/album/Box/3.jpg", &photos, lives);
        let without = ask(lives(&[], &[])).period.unwrap();
        let names: Vec<String> = ask(lives(&[], &[])).people.into_iter().map(|p| p.name).collect();
        assert_eq!(names, ["Paul", "Rose"]);

        let found = ask(lives(&[("rose", 1984)], &[]));
        let period = found.period.as_ref().unwrap();
        assert!(period.earliest_year > without.earliest_year, "{period:?} {without:?}");
        assert_eq!(clue_of(&found, ClueKind::EventBirth).unwrap().names, ["Rose"]);

        // Rose died before the date of the party: one of the two is wrong, and nothing is hidden.
        let found = ask(lives(&[], &[("rose", 1960)]));
        assert!(found.period.is_some());
        assert_eq!(clue_of(&found, ClueKind::EventDeath).unwrap().first_year, 1960);

        // Paul is on the photo itself, so his death is a limit. Rose's says nothing more.
        let found = ask(lives(&[], &[("paul", 1983), ("rose", 1999)]));
        assert!(found.period.as_ref().is_none_or(|period| period.latest_year <= 1983));
        assert_eq!(clue_of(&found, ClueKind::EventDeath), None);
    }

    #[test]
    fn a_sign_of_a_season_is_told_even_without_a_period() {
        let test = TestIndex::new();
        let scene_tags = vec!["christmas_tree".into(), "indoor".into()];
        test.save("/album/x.jpg", PhotoScan { scene_tags, ..Default::default() }, Vec::new());
        let found = estimate(&test, "/album/x.jpg", &[photo("/album/x.jpg")], &[]);
        assert_eq!((found.period, found.signs), (None, vec![SeasonSign::Christmas]));
    }

    #[test]
    fn snow_gets_its_months_from_the_place_of_the_photo() {
        let test = TestIndex::new();
        test.save("/album/x.jpg", PhotoScan::default(), Vec::new());
        let snow = crate::photo_index::season::setting_that_shows(0);
        test.index.save_setting("/album/x.jpg", &snow).unwrap();
        let mut shot = photo("/album/x.jpg");
        let without_place = estimate(&test, "/album/x.jpg", &[shot.clone()], &[]);
        let expected = (None, vec![SeasonSign::Snow]);
        assert_eq!((without_place.period, without_place.signs), expected);
        shot.gps = Some(crate::metadata::GPSCoordinate { latitude: 46.8, longitude: -71.2, altitude: None });
        let with_place = estimate(&test, "/album/x.jpg", &[shot], &[]);
        let expected = (None, vec![SeasonSign::SnowNovemberToApril]);
        assert_eq!((with_place.period, with_place.signs), expected);
    }

    #[test]
    fn a_vague_date_never_becomes_the_day_of_an_event() {
        let test = TestIndex::new();
        let mut known = photo("/album/a.jpg");
        known.capture_date_raw = Some("1978:01:01 12:00:00".into());
        let photos = [photo("/album/x.jpg"), known];
        for photo in &photos {
            test.save(&photo.file_path, print(&[1.0, 0.0]), Vec::new());
        }
        let period = estimate(&test, "/album/x.jpg", &photos, &[]).period.unwrap();
        assert_eq!((period.best_year, period.event_date_iso), (1978, None));
    }

    #[test]
    fn people_together_give_a_period_and_a_birth_shortens_it() {
        let test = TestIndex::new();
        let mut photos = vec![people("/album/x.jpg", &["Jeanne", "Paul", "Émile"])];
        for year in 1974..=1981 {
            let path = format!("/album/{year}.jpg");
            photos.push(dated(people(&path, &["jeanne", "Paul"]), &format!("{year}:05:03")));
        }
        for year in [1955, 1999, 2010] {
            let path = format!("/album/{year}.jpg");
            photos.push(dated(people(&path, &["Jeanne"]), &format!("{year}:05:03")));
        }
        let found = estimate(&test, "/album/x.jpg", &photos, &[]);
        let wide = found.period.unwrap();
        assert!(wide.earliest_year >= 1971 && wide.latest_year <= 1984, "{wide:?}");
        assert_eq!(found.clues[0].names, ["Jeanne", "Paul"]);
        assert_eq!((found.clues[0].first_year, found.clues[0].last_year), (1974, 1981));
        assert!(found.people.iter().any(|p| p.name == "Émile" && p.birth_year.is_none()));

        let found = estimate(&test, "/album/x.jpg", &photos, &[("émile", 1979)]);
        let period = found.period.unwrap();
        assert!(period.earliest_year >= 1979, "{period:?}");
        assert!(period.latest_year - period.earliest_year < wide.latest_year - wide.earliest_year);
        let birth = found.clues.iter().find(|clue| clue.kind == ClueKind::Birth).unwrap();
        assert_eq!((birth.names[0].as_str(), birth.first_year), ("Émile", 1979));
    }

    #[test]
    fn one_wrong_date_changes_nothing_and_is_not_hidden() {
        let test = TestIndex::new();
        let mut photos = vec![MediaMetadataDTO {
            people: vec!["Jeanne".into(), "Paul".into()],
            ..photo("/album/Chalet/x.jpg")
        }];
        for (number, year) in [1983, 1984, 1984, 1985].into_iter().enumerate() {
            let path = format!("/album/Chalet/{number}.jpg");
            photos.push(dated(photo(&path), &format!("{year}:07:03")));
        }
        // These photos of the couple only have the date of their scan.
        for number in 0..3 {
            let path = format!("/album/scan{number}.jpg");
            photos.push(dated(people(&path, &["Jeanne", "Paul"]), "2019:02:03"));
        }
        test.save("/album/Chalet/x.jpg", print(&[1.0, 0.0]), Vec::new());
        for (number, photo) in photos[1..5].iter().enumerate() {
            test.save(&photo.file_path, print(&[1.0, 0.05 * number as f32]), Vec::new());
        }
        let found = estimate(&test, "/album/Chalet/x.jpg", &photos, &[]);
        let period = found.period.unwrap();
        assert!((1983..=1985).contains(&period.best_year), "{period:?}");
        let couple = found.clues.iter().find(|clue| clue.kind == ClueKind::People).unwrap();
        assert!(!couple.agrees && couple.last_year == 2019);
        assert!(found.clues[0].agrees);
    }

    #[test]
    fn a_folder_counts_only_when_its_photos_are_of_one_time() {
        let test = TestIndex::new();
        let clues = |years: &[i32]| {
            let mut photos = vec![photo("/album/Famille/x.jpg")];
            for (number, year) in years.iter().enumerate() {
                let path = format!("/album/Famille/{number}.jpg");
                photos.push(dated(photo(&path), &format!("{year}:07:03")));
            }
            estimate(&test, "/album/Famille/x.jpg", &photos, &[])
        };
        // The date of one scan does not hide that the others go together.
        let period = clues(&[1983, 1984, 1984, 1985, 2019]).period.unwrap();
        assert_eq!(period.best_year, 1984);
        let mixed = clues(&[1932, 1950, 1968, 1969, 1970, 1990, 2010, 2025]);
        assert_eq!((mixed.period, mixed.clues), (None, Vec::new()));
    }

    /// Photos of the chalet of Magog, each in its own folder.
    fn at_the_chalet(years: &[i32]) -> Vec<MediaMetadataDTO> {
        let at = |photo| MediaMetadataDTO {
            sublocation: Some("Chalet".to_string()),
            city: Some("Magog".to_string()),
            ..photo
        };
        let others = years.iter().enumerate().map(|(number, year)| {
            at(dated(photo(&format!("/album/{number}/a.jpg")), &format!("{year}:07:03")))
        });
        [at(photo("/album/x/x.jpg"))].into_iter().chain(others).collect()
    }

    #[test]
    fn a_place_is_told_but_never_changes_the_period() {
        let test = TestIndex::new();
        let photos = at_the_chalet(&[1974, 1975, 1977, 1979, 2019]);
        let found = estimate(&test, "/album/x/x.jpg", &photos, &[]);
        assert_eq!((found.period, found.clues.len()), (None, 1));
        let clue = &found.clues[0];
        assert_eq!((clue.kind, clue.photo_count, clue.agrees), (ClueKind::Place, 5, true));
        assert_eq!(clue.names, ["Chalet, Magog"]);
        // The wrong date is counted, but does not stretch the years of the others.
        assert_eq!((clue.first_year, clue.last_year), (1974, 1979));
        // With a folder of another time, the period stays the same with and without the place.
        let folder = |photos: Vec<MediaMetadataDTO>| {
            let beside = [1990, 1991, 1991].iter().enumerate();
            let beside = beside.map(|(number, year)| {
                dated(photo(&format!("/album/x/{number}.jpg")), &format!("{year}:07:03"))
            });
            photos.into_iter().chain(beside).collect::<Vec<_>>()
        };
        let mut nowhere = photos.clone();
        (nowhere[0].sublocation, nowhere[0].city) = (None, None);
        let told = estimate(&test, "/album/x/x.jpg", &folder(photos), &[]);
        let silent = estimate(&test, "/album/x/x.jpg", &folder(nowhere), &[]);
        assert!(told.period.is_some());
        assert_eq!(told.period, silent.period);
        assert!(clue_of(&silent, ClueKind::Place).is_none());
        assert!(!clue_of(&told, ClueKind::Place).unwrap().agrees);
    }

    #[test]
    fn a_place_says_nothing_about_a_whole_life_or_from_too_few_photos() {
        let test = TestIndex::new();
        let is_told = |photos: &[MediaMetadataDTO]| {
            !estimate(&test, "/album/x/x.jpg", photos, &[]).clues.is_empty()
        };
        assert!(is_told(&at_the_chalet(&[1974, 1975, 1977])));
        assert!(!is_told(&at_the_chalet(&[1974, 1975])));
        assert!(!is_told(&at_the_chalet(&[1950, 1962, 1974, 1986, 1998, 2010])));
        // The folder already tells about its own photos.
        let mut beside = at_the_chalet(&[1974, 1975, 1977]);
        beside[1].file_path = "/album/x/a.jpg".to_string();
        assert!(clue_of(&estimate(&test, "/album/x/x.jpg", &beside, &[]), ClueKind::Place).is_none());
    }

    #[test]
    fn says_nothing_without_enough_clues() {
        let test = TestIndex::new();
        let mut photos = vec![people("/album/x.jpg", &["Jeanne"])];
        let found = estimate(&test, "/album/x.jpg", &photos, &[]);
        assert_eq!((found.period, found.clues), (None, Vec::new()));
        assert_eq!(found.people[0].name, "Jeanne");
        for year in (1950..2020).step_by(5) {
            let path = format!("/album/{year}.jpg");
            photos.push(dated(people(&path, &["Jeanne"]), &format!("{year}:05:03")));
        }
        assert_eq!(estimate(&test, "/album/x.jpg", &photos, &[]).period, None);
        let lives = Lives::default();
        assert_eq!(estimate_date(&test.index, "/album/gone.jpg", &photos, &lives, NOW), Ok(None));
    }

    /// One photo every three years. The face turns slowly, from one side to the other.
    fn a_life(test: &TestIndex, years: std::ops::RangeInclusive<i32>) -> Vec<MediaMetadataDTO> {
        let first = *years.start();
        years.step_by(3).map(|year| {
            let path = format!("/album/{year}.jpg");
            let turn = (year - first) as f32 / 60.0;
            test.save(&path, PhotoScan::default(), vec![face(0.2, &[turn.cos(), turn.sin()])]);
            dated(named(&path, 0.2, "Jeanne"), &format!("{year}:05:03"))
        }).collect()
    }

    #[test]
    fn a_face_gives_a_period_inside_a_long_life() {
        let test = TestIndex::new();
        let mut photos = a_life(&test, 1950..=2010);
        for position in [4, 10, 16] {
            let known = photos[position].capture_date_raw.take();
            let path = photos[position].file_path.clone();
            let year = 1950 + 3 * position as i32;
            let found = estimate(&test, &path, &photos, &[]);
            let period = found.period.unwrap();
            assert!((period.earliest_year..=period.latest_year).contains(&year), "{year}: {period:?}");
            assert!(period.latest_year - period.earliest_year < LONGEST_PERIOD, "{period:?}");
            // The faces already tell when this person was photographed.
            assert_eq!(found.clues.iter().map(|clue| clue.kind).collect::<Vec<_>>(), [ClueKind::Face]);
            photos[position].capture_date_raw = known;
        }
    }

    #[test]
    fn the_closest_faces_pull_the_year_and_an_unknown_face_stays_vague() {
        let test = TestIndex::new();
        let photos = a_life(&test, 1950..=2010);
        let dated: Vec<Dated> = photos.iter().filter_map(|photo| Dated::read(photo, NOW)).collect();
        let examples: Vec<Example> = dated.iter().map(|dated| {
            let turn = (dated.year - 1950) as f32 / 60.0;
            Example { dated, score: 0.0, embedding: vec![turn.cos(), turn.sin()] }
        }).collect();
        let (young, sure) = Ageing::VISION.year_of(&[1.0, 0.0], &examples).unwrap();
        let (old, _) = Ageing::VISION.year_of(&[1.0f32.cos(), 1.0f32.sin()], &examples).unwrap();
        let (_, vague) = Ageing::VISION.year_of(&[-1.0, 0.0], &examples).unwrap();
        assert!(young < 1965.0 && old > 1995.0, "{young} {old}");
        assert!(vague > sure, "{vague} {sure}");
    }

    /// Repeatable numbers around 0, with a spread of 1.
    struct Chance(u64);

    impl Chance {
        fn unit(&mut self) -> f64 {
            self.0 = self.0.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1_442_695_040_888_963_407);
            (self.0 >> 33) as f64 / (1u64 << 31) as f64
        }

        fn normal(&mut self) -> f64 {
            (0..12).map(|_| self.unit()).sum::<f64>() - 6.0
        }
    }

    /// A family during 60 years. Faces drift with age, and one date in twenty is wrong.
    #[test]
    fn the_period_is_right_about_as_often_as_it_says() {
        let results = [7, 21, 99].map(answers_for_a_family);
        let [photos, answers, right] = [0, 1, 2].map(|i| results.iter().map(|r| r[i]).sum::<usize>());
        println!("{right} right of {answers} answers for {photos} photos: {results:?}");
        // An answer that is always right because it is never given helps nobody.
        assert!(answers * 8 >= photos);
        assert!(right as f64 >= answers as f64 * CONFIDENCE * 0.95);
    }

    /// How many photos lost their date, got an answer, and got the right one.
    fn answers_for_a_family(seed: u64) -> [usize; 3] {
        let test = TestIndex::new();
        let mut chance = Chance(seed);
        let family = [("Jeanne", 1940), ("Paul", 1938), ("Émile", 1965), ("Rose", 1968), ("Léa", 1992)];
        let identities: Vec<Vec<f64>> =
            family.iter().map(|_| (0..24).map(|_| chance.normal()).collect()).collect();
        let mut photos = Vec::new();
        let mut truth = Vec::new();
        for number in 0..400 {
            let year = 1950 + (chance.unit() * 60.0) as i32;
            let there: Vec<usize> = (0..family.len())
                .filter(|&who| family[who].1 <= year && chance.unit() < 0.45)
                .collect();
            let Some(&first) = there.first() else { continue };
            let path = format!("/album/{number}.jpg");
            let age = f64::from(year - family[first].1) / 60.0;
            let embedding: Vec<f32> = identities[first]
                .iter()
                .enumerate()
                .map(|(i, base)| {
                    let drift = if i % 2 == 0 { age * 3.0 } else { 0.0 };
                    (base + drift + chance.normal() * 0.25) as f32
                })
                .collect();
            // The real models give faces of length 1.
            let length = embedding.iter().map(|value| value * value).sum::<f32>().sqrt();
            let embedding: Vec<f32> = embedding.iter().map(|value| value / length).collect();
            test.save(&path, PhotoScan::default(), vec![face(0.2, &embedding)]);
            let mut item = named(&path, 0.2, family[first].0);
            item.people = there.iter().map(|&who| family[who].0.to_string()).collect();
            let shown = if chance.unit() < 0.05 { 2019 } else { year };
            photos.push(dated(item, &format!("{shown}:06:15")));
            truth.push(year);
        }
        let (mut answers, mut right) = (0, 0);
        for position in (0..photos.len()).step_by(4) {
            let known = photos[position].capture_date_raw.take();
            let path = photos[position].file_path.clone();
            if let Some(period) = estimate(&test, &path, &photos, &[]).period {
                answers += 1;
                let year = truth[position];
                right += usize::from((period.earliest_year..=period.latest_year).contains(&year));
            }
            photos[position].capture_date_raw = known;
        }
        [photos.len().div_ceil(4), answers, right]
    }
}
