//! What a folder holds: who, when, where, and how many photos say it.

use super::slice::{decade_of, has_date, is_filled, place_label, year_of};
use crate::metadata::{FaceRegion, MediaMetadataDTO};
use crate::naming::natural_key;
use crate::photo_index::has_place;
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap};

/// A picture of a person: the face, or the whole photo when no face has this name.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Portrait {
    pub file_path: String,
    pub face_region: Option<FaceRegion>,
}

impl Portrait {
    pub fn of(photo: &MediaMetadataDTO) -> Self {
        Self { file_path: photo.file_path.clone(), face_region: None }
    }

    /// `key` is a name in lowercase.
    fn of_person(photo: &MediaMetadataDTO, key: &str) -> Self {
        let face = photo.face_regions.iter().find(|face| face.name.trim().to_lowercase() == key);
        Self { face_region: face.cloned(), ..Self::of(photo) }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PersonInFolder {
    pub name: String,
    pub photo_count: usize,
    pub portrait: Portrait,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct YearInFolder {
    pub year: i32,
    pub photo_count: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceInFolder {
    pub place: String,
    pub photo_count: usize,
}

/// Photos that were taken near each other.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapPin {
    /// The place of its first photo. Empty when it has no name.
    pub label: String,
    pub latitude: f64,
    pub longitude: f64,
    pub file_paths: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSummary {
    pub photo_count: usize,
    pub with_date: usize,
    pub with_place: usize,
    pub with_people: usize,
    pub with_story: usize,
    /// From the oldest.
    pub years: Vec<YearInFolder>,
    /// The first year of each one.
    pub decades: Vec<YearInFolder>,
    /// From the one with the most photos, then by name. The same for the people and the map.
    pub places: Vec<PlaceInFolder>,
    pub people: Vec<PersonInFolder>,
    pub map: Vec<MapPin>,
}

impl FolderSummary {
    pub fn of(photos: &[MediaMetadataDTO]) -> Self {
        let count = |has: &dyn Fn(&MediaMetadataDTO) -> bool| photos.iter().filter(|photo| has(photo)).count();
        let years = || photos.iter().filter_map(year_of);
        Self {
            photo_count: photos.len(),
            with_date: count(&has_date),
            with_place: count(&has_place),
            with_people: count(&|photo| !photo.everyone().is_empty()),
            with_story: count(&|photo| is_filled(&photo.caption)),
            years: count_years(years()),
            decades: count_years(years().map(decade_of)),
            places: places_of(photos),
            people: people_of(photos),
            map: map_of(photos),
        }
    }
}

fn count_years(years: impl Iterator<Item = i32>) -> Vec<YearInFolder> {
    let mut counts: BTreeMap<i32, usize> = BTreeMap::new();
    years.for_each(|year| *counts.entry(year).or_default() += 1);
    counts.into_iter().map(|(year, photo_count)| YearInFolder { year, photo_count }).collect()
}

fn places_of(photos: &[MediaMetadataDTO]) -> Vec<PlaceInFolder> {
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    photos.iter().filter_map(place_label).for_each(|place| *counts.entry(place).or_default() += 1);
    let places = counts.into_iter().map(|(place, photo_count)| PlaceInFolder { place, photo_count });
    let mut places: Vec<PlaceInFolder> = places.collect();
    places.sort_by_cached_key(|found| (Reverse(found.photo_count), natural_key(&found.place)));
    places
}

/// Everyone in the photos, whatever the case of their name.
pub fn people_of(photos: &[MediaMetadataDTO]) -> Vec<PersonInFolder> {
    let mut people: BTreeMap<String, PersonInFolder> = BTreeMap::new();
    for photo in photos {
        for name in photo.everyone() {
            let key = name.to_lowercase();
            let portrait = Portrait::of_person(photo, &key);
            let person = people.entry(key).or_insert_with(|| PersonInFolder { name, photo_count: 0, portrait: portrait.clone() });
            person.photo_count += 1;
            // A face makes a better portrait than a whole photo.
            if person.portrait.face_region.is_none() && portrait.face_region.is_some() {
                person.portrait = portrait;
            }
        }
    }
    let mut people: Vec<PersonInFolder> = people.into_values().collect();
    people.sort_by_cached_key(|person| (Reverse(person.photo_count), natural_key(&person.name)));
    people
}

/// One pin for each half degree: about 50 km.
fn map_of(photos: &[MediaMetadataDTO]) -> Vec<MapPin> {
    let mut pins: Vec<MapPin> = Vec::new();
    let mut places: HashMap<(i32, i32), usize> = HashMap::new();
    for photo in photos {
        let Some(gps) = photo.gps.as_ref().filter(|gps| gps.latitude.is_finite() && gps.longitude.is_finite()) else {
            continue;
        };
        let square = |degrees: f64| (degrees * 2.0).round() as i32;
        let place = *places.entry((square(gps.latitude), square(gps.longitude))).or_insert_with(|| {
            let label = place_label(photo).unwrap_or_default();
            pins.push(MapPin { label, latitude: 0.0, longitude: 0.0, file_paths: Vec::new() });
            pins.len() - 1
        });
        let pin = &mut pins[place];
        pin.latitude += gps.latitude;
        pin.longitude += gps.longitude;
        pin.file_paths.push(photo.file_path.clone());
    }
    for pin in &mut pins {
        pin.latitude /= pin.file_paths.len() as f64;
        pin.longitude /= pin.file_paths.len() as f64;
    }
    pins.sort_by_key(|pin| Reverse(pin.file_paths.len()));
    pins
}
