//! The place that some photos share, to give it to the ones that have none.
//!
//! "Magog" and "Chalet, Magog" agree: only what they have in common is proposed. "Magog" and
//! "Percé" do not, and then the person chooses.

use crate::metadata::{GPSCoordinate, MediaMetadataDTO};
use crate::naming::text::search_key;
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::HashSet;

/// Two positions this close are one place: a house and its garden, a church and its square.
const SAME_SPOT_METERS: f64 = 200.0;
const METERS_PER_DEGREE: f64 = 111_320.0;

/// A place as it can be written in a photo.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceChoice {
    pub gps: Option<GPSCoordinate>,
    pub sublocation: Option<String>,
    pub city: Option<String>,
    pub state: Option<String>,
    pub country: Option<String>,
    /// The photos that agree with it.
    pub photo_count: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SharedPlace {
    /// Never empty, the one that the most photos agree with first. It agrees with all the others
    /// when `is_sure`.
    pub choices: Vec<PlaceChoice>,
    /// False when the photos were taken at different places: nothing is chosen in advance.
    pub is_sure: bool,
    /// The photos without any place, the only ones that can receive one.
    pub missing: Vec<String>,
}

impl PlaceChoice {
    fn of(photo: &MediaMetadataDTO) -> Self {
        let text = |field: &Option<String>| {
            field.as_ref().map(|text| text.trim().to_string()).filter(|text| !text.is_empty())
        };
        Self {
            gps: photo.gps.clone(),
            sublocation: text(&photo.sublocation),
            city: text(&photo.city),
            state: text(&photo.state),
            country: text(&photo.country),
            photo_count: 1,
        }
    }

    fn fields(&self) -> [&Option<String>; 4] {
        [&self.sublocation, &self.city, &self.state, &self.country]
    }

    /// The most precise of its names.
    pub fn closest_name(&self) -> Option<&str> {
        self.fields().into_iter().flatten().next().map(String::as_str)
    }

    fn is_empty(&self) -> bool {
        self.gps.is_none() && self.fields().iter().all(|field| field.is_none())
    }

    /// A province or a country alone would only hide that the place is still unknown.
    fn is_close(&self) -> bool {
        self.sublocation.is_some() || self.city.is_some()
    }
}

/// Any place at all, even only a country: Verso never writes over it.
pub(crate) fn has_place(photo: &MediaMetadataDTO) -> bool {
    !PlaceChoice::of(photo).is_empty()
}

/// Without accents, case or punctuation.
fn name_key(name: &str) -> String {
    let key = search_key(name);
    let words = key.split(|letter: char| !letter.is_alphanumeric());
    words.filter(|word| !word.is_empty()).collect::<Vec<_>>().join(" ")
}

/// Some photos of one place.
struct Spot {
    place: PlaceChoice,
    /// From the closest to the widest, without accents or case. A person can also type
    /// "Chalet, Magog" in one field.
    names: Vec<String>,
    /// The field that holds the first name.
    level: usize,
    area: Area,
}

impl Spot {
    fn of(photo: &MediaMetadataDTO) -> Option<Self> {
        let place = PlaceChoice::of(photo);
        if place.is_empty() {
            return None;
        }
        let texts = place.fields().into_iter().flatten();
        let names = texts.flat_map(|text| text.split(',')).map(name_key);
        let names: Vec<String> = names.filter(|name| !name.is_empty()).collect();
        let level = place.fields().iter().position(|field| field.is_some()).unwrap_or_default();
        let area = place.gps.as_ref().map(Area::at).unwrap_or_default();
        Some(Self { place, names, level, area })
    }

    /// True when `other` is inside this place, or is this place.
    fn covers(&self, other: &Self) -> bool {
        let mut inside = other.names.iter();
        !self.names.is_empty() && self.names.iter().all(|name| inside.any(|other| other == name))
    }

    /// `other` never has more names.
    fn is_same(&self, other: &Self) -> bool {
        if other.names.is_empty() {
            return self.area.is_known() && self.area.with(&other.area).is_one_spot();
        }
        // The city of Québec is not its province, but a typed "Québec" can be either.
        let same_level = self.level == other.level || self.level == 0 || other.level == 0;
        other.covers(self) && self.names.first() == other.names.first() && same_level
    }

    fn add(&mut self, other: &Self) {
        self.area = self.area.with(&other.area);
        self.place.photo_count += 1;
        if self.place.gps.is_none() {
            self.place.gps.clone_from(&other.place.gps);
        }
    }

    /// With its position only when all the photos in `area` were taken there.
    fn choice(&self, area: &Area) -> PlaceChoice {
        let gps = self.place.gps.clone().filter(|_| area.is_one_spot());
        // The height of one photo is not the one of the others.
        let gps = gps.map(|gps| GPSCoordinate { altitude: None, ..gps });
        PlaceChoice { gps, ..self.place.clone() }
    }
}

/// The smallest box around some positions. Without any, it covers nothing.
#[derive(Clone, Default)]
struct Area(Option<[f64; 4]>);

impl Area {
    fn at(gps: &GPSCoordinate) -> Self {
        Self(Some([gps.latitude, gps.latitude, gps.longitude, gps.longitude]))
    }

    fn is_known(&self) -> bool {
        self.0.is_some()
    }

    fn with(&self, other: &Self) -> Self {
        let (Some(a), Some(b)) = (self.0, other.0) else {
            return Self(self.0.or(other.0));
        };
        Self(Some([a[0].min(b[0]), a[1].max(b[1]), a[2].min(b[2]), a[3].max(b[3])]))
    }

    fn is_one_spot(&self) -> bool {
        self.0.is_none_or(|[south, north, west, east]| {
            let height = (north - south) * METERS_PER_DEGREE;
            let width = (east - west) * METERS_PER_DEGREE * north.to_radians().cos();
            height.hypot(width) <= SAME_SPOT_METERS
        })
    }
}

/// The different places of these photos, the most common first.
fn spots_of(photos: &[&MediaMetadataDTO]) -> Vec<Spot> {
    let mut known: Vec<Spot> = photos.iter().filter_map(|photo| Spot::of(photo)).collect();
    // The most detailed first, so that the others can join them. A position alone comes last.
    known.sort_by_key(|spot| Reverse(spot.names.len()));
    let mut spots: Vec<Spot> = Vec::new();
    for spot in known {
        let mut same = (0..spots.len()).filter(|&number| spots[number].is_same(&spot));
        match (same.next(), same.next()) {
            // Two chalets are known: "Chalet" alone tells neither.
            (Some(_), Some(_)) if !spot.names.is_empty() => spots.push(spot),
            (Some(number), _) => spots[number].add(&spot),
            (None, _) => spots.push(spot),
        }
    }
    spots.sort_by_key(|spot| Reverse(spot.place.photo_count));
    spots
}

/// The city that different places have in common, such as the chalet and the marina of Magog.
fn common_city(spots: &[Spot]) -> Option<PlaceChoice> {
    let shared = |field: fn(&PlaceChoice) -> &Option<String>| {
        let key = |spot: &Spot| field(&spot.place).as_deref().map(search_key);
        let first = key(&spots[0])?;
        let is_shared = spots.iter().all(|spot| key(spot).as_ref() == Some(&first));
        is_shared.then(|| field(&spots[0].place).clone()).flatten()
    };
    let (state, country) = (shared(|place| &place.state), shared(|place| &place.country));
    let photo_count = spots.iter().map(|spot| spot.place.photo_count).sum();
    let city = shared(|place| &place.city)?;
    Some(PlaceChoice { city: Some(city), state, country, photo_count, ..Default::default() })
}

/// What the photos that have a place can give to the others. `None` when none of them has one.
pub fn find_shared_place(photos: &[&MediaMetadataDTO]) -> Option<SharedPlace> {
    let spots = spots_of(photos);
    let missing = photos.iter().filter(|photo| !has_place(photo));
    let missing = missing.map(|photo| photo.file_path.clone()).collect();
    let everywhere = spots.iter().fold(Area::default(), |area, spot| area.with(&spot.area));
    let wide = spots.iter().position(|spot| spots.iter().all(|other| spot.covers(other)));
    let wide = if spots.len() == 1 { Some(0) } else { wide };
    let mut choices: Vec<PlaceChoice> = spots.iter().map(|spot| spot.choice(&spot.area)).collect();
    let mut is_sure = false;
    if let Some(wide) = wide {
        // Everyone agrees with it, except on the position of the ones that say more.
        choices.remove(wide);
        let place = PlaceChoice {
            photo_count: spots.iter().map(|spot| spot.place.photo_count).sum(),
            ..spots[wide].choice(&everywhere)
        };
        is_sure = spots.len() == 1 || place.is_close();
        choices.insert(0, place);
    } else if let Some(city) = (spots.len() > 1).then(|| common_city(&spots)).flatten() {
        choices.insert(0, city);
    }
    (!choices.is_empty()).then_some(SharedPlace { choices, is_sure, missing })
}

/// The precise place of one photo: a chalet or a church, never a whole city.
pub(super) struct PreciseSpot {
    spot: Spot,
    /// The names of cities, provinces and countries in all the photos.
    wide_names: HashSet<String>,
}

impl PreciseSpot {
    pub(super) fn of(photo: &MediaMetadataDTO, photos: &[MediaMetadataDTO]) -> Option<Self> {
        let spot = Spot::of(photo)?;
        if spot.names.is_empty() {
            return Some(Self { spot, wide_names: HashSet::new() });
        }
        let wide = photos.iter().flat_map(|photo| [&photo.city, &photo.state, &photo.country]);
        let wide_names = wide.flatten().map(|name| name_key(name)).collect();
        let place = Self { spot, wide_names };
        place.is_precise(&place.spot).then_some(place)
    }

    /// The position of a photo with only a city can be the middle of that city: Verso writes it when
    /// the person chooses the city in the list. A city typed by hand is in the field of the chalets.
    fn is_precise(&self, spot: &Spot) -> bool {
        let Some(name) = spot.names.first() else {
            return spot.area.is_known();
        };
        spot.place.sublocation.is_some() && !self.wide_names.contains(name)
    }

    pub(super) fn holds(&self, photo: &MediaMetadataDTO) -> bool {
        let Some(other) = Spot::of(photo).filter(|other| self.is_precise(other)) else {
            return false;
        };
        let (ours, theirs) = (&self.spot.names, &other.names);
        let is_named = !ours.is_empty() && !theirs.is_empty();
        if self.spot.area.is_known() && other.area.is_known() {
            let has_same_name = !is_named || ours[0] == theirs[0];
            return has_same_name && self.spot.area.with(&other.area).is_one_spot();
        }
        // "Chalet" alone can be any chalet, and "Church, Magog" is not "Church, Percé".
        let (short, long) = if ours.len() < theirs.len() { (ours, theirs) } else { (theirs, ours) };
        is_named && long.starts_with(short) && (short.len() > 1 || short.len() == long.len())
    }

    /// "Chalet, Magog". Nothing for a position without a name.
    pub(super) fn name(&self) -> Option<String> {
        let PlaceChoice { sublocation, city, .. } = &self.spot.place;
        let names: Vec<&str> = [sublocation, city].into_iter().flatten().map(String::as_str).collect();
        (!names.is_empty()).then(|| names.join(", "))
    }
}

#[cfg(test)]
mod tests {
    use super::super::testing::photo;
    use super::*;

    /// `place` lists the sublocation, the city, the state and the country.
    fn at(place: [&str; 4]) -> MediaMetadataDTO {
        let [sublocation, city, state, country] =
            place.map(|text| (!text.is_empty()).then(|| text.to_string()));
        MediaMetadataDTO { sublocation, city, state, country, ..photo("/album/Box/known.jpg") }
    }

    fn with_gps(photo: MediaMetadataDTO, latitude: f64, longitude: f64) -> MediaMetadataDTO {
        let gps = Some(GPSCoordinate { latitude, longitude, altitude: Some(300.0) });
        MediaMetadataDTO { gps, ..photo }
    }

    fn find(known: &[MediaMetadataDTO]) -> SharedPlace {
        let unknown = photo("/album/Box/unknown.jpg");
        let found = find_shared_place(&known.iter().chain([&unknown]).collect::<Vec<_>>()).unwrap();
        assert_eq!(found.missing, ["/album/Box/unknown.jpg"]);
        found
    }

    /// "Chalet, Magog (2)" for each choice.
    fn labels(found: &SharedPlace) -> Vec<String> {
        let label = |choice: &PlaceChoice| {
            let names: Vec<&str> = choice.fields().into_iter().flatten().map(String::as_str).collect();
            format!("{} ({})", names.join(", "), choice.photo_count)
        };
        found.choices.iter().map(label).collect()
    }

    const MAGOG: [&str; 4] = ["", "Magog", "Québec", "Canada"];
    const CHALET: [&str; 4] = ["Chalet", "Magog", "Québec", "Canada"];
    const MARINA: [&str; 4] = ["Marina", "Magog", "Québec", "Canada"];
    const PERCE: [&str; 4] = ["", "Percé", "Québec", "Canada"];

    #[test]
    fn nothing_is_shared_without_a_place() {
        assert_eq!(find_shared_place(&[]), None);
        assert_eq!(find_shared_place(&[&photo("/a.jpg"), &at(["", " ", "", ""])]), None);
        assert!(has_place(&at(["", "", "", "Canada"])));
    }

    #[test]
    fn a_wider_place_agrees_with_a_closer_one() {
        let found = find(&[at(CHALET), at(CHALET), at(MAGOG)]);
        assert!(found.is_sure);
        assert_eq!(labels(&found), ["Magog, Québec, Canada (3)", "Chalet, Magog, Québec, Canada (2)"]);
        // Also when a person typed them in one field.
        let found = find(&[at(["Chalet, magog", "", "", ""]), at(MAGOG), at(CHALET)]);
        assert!(found.is_sure);
        assert_eq!(labels(&found)[0], "Magog, Québec, Canada (3)");
    }

    #[test]
    fn different_places_leave_the_choice_to_the_person() {
        let found = find(&[at(MAGOG), at(PERCE), at(PERCE)]);
        assert!(!found.is_sure);
        assert_eq!(labels(&found), ["Percé, Québec, Canada (2)", "Magog, Québec, Canada (1)"]);
        // The city they share is one more choice, and is not chosen in advance.
        let found = find(&[at(CHALET), at(MARINA)]);
        assert!(!found.is_sure);
        assert_eq!((found.choices.len(), labels(&found)[0].as_str()), (3, "Magog, Québec, Canada (2)"));
        // A country says too little to be proposed.
        let found = find(&[at(MAGOG), at(["", "", "", "Canada"])]);
        assert!(!found.is_sure);
    }

    #[test]
    fn one_place_can_be_written_in_several_ways() {
        let found = find(&[at(["perce", "", "", ""]), at(PERCE), at(["", "PERCÉ", "", ""])]);
        assert!(found.is_sure);
        assert_eq!(labels(&found), ["Percé, Québec, Canada (3)"]);
        // The province is not the city that has its name.
        let city = at(["", "Québec", "Québec", "Canada"]);
        assert_eq!(find(&[city, at(["", "", "Québec", "Canada"])]).choices.len(), 2);
        // "Chalet" alone does not tell which one.
        let chalets = [at(CHALET), at(["Chalet", "Percé", "", ""]), at(["Chalet", "", "", ""])];
        assert_eq!(find(&chalets).choices.len(), 3);
    }

    #[test]
    fn close_positions_are_one_place_and_far_ones_are_not() {
        let (latitude, longitude) = (45.2668, -72.1494);
        let gps = |found: &SharedPlace| found.choices[0].gps.clone();
        let near = with_gps(photo("/near.jpg"), latitude + 0.001, longitude);
        let far = with_gps(photo("/far.jpg"), latitude + 0.01, longitude);
        let chalet = with_gps(at(CHALET), latitude, longitude);
        let found = find(&[near.clone(), chalet.clone()]);
        assert!(found.is_sure);
        assert_eq!(labels(&found), ["Chalet, Magog, Québec, Canada (2)"]);
        assert_eq!(gps(&found), Some(GPSCoordinate { latitude, longitude, altitude: None }));
        assert!(!find(&[far.clone(), chalet.clone()]).is_sure);
        assert!(!find(&[far.clone(), near]).is_sure);
        // The same city, seen from two streets: its name is sure, and no position is.
        let found = find(&[with_gps(at(MAGOG), latitude, longitude), with_gps(at(MAGOG), 45.29, longitude)]);
        assert_eq!((found.is_sure, gps(&found)), (true, None));
        // The middle of the city is not where the chalet is.
        let found = find(&[chalet, with_gps(at(MAGOG), 45.29, longitude)]);
        assert_eq!((found.is_sure, gps(&found)), (true, None));
        assert!(found.choices[1].gps.is_some());
    }

    #[test]
    fn a_precise_place_is_never_a_whole_city() {
        let photos = [at(MAGOG), at(CHALET), at(PERCE), at(["", "", "", "Canada"])];
        let is_precise = |photo: &MediaMetadataDTO| PreciseSpot::of(photo, &photos).is_some();
        assert!(is_precise(&at(CHALET)) && is_precise(&at(["Chalet", "", "", ""])));
        assert!(is_precise(&with_gps(photo("/a.jpg"), 45.27, -72.15)));
        assert!(!is_precise(&at(MAGOG)));
        // The middle of the city, that comes with its name.
        assert!(!is_precise(&with_gps(at(MAGOG), 45.27, -72.15)));
        // A city typed by hand.
        assert!(!is_precise(&at(["magog", "", "", ""])) && !is_precise(&at(["Percé, Québec", "", "", ""])));
        assert!(!is_precise(&photo("/a.jpg")));
    }

    #[test]
    fn a_precise_place_holds_only_its_own_photos() {
        let photos = [at(CHALET), at(PERCE)];
        let holds = |a: &MediaMetadataDTO, b: &MediaMetadataDTO| {
            let found = PreciseSpot::of(a, &photos).unwrap().holds(b);
            assert_eq!(found, PreciseSpot::of(b, &photos).is_some_and(|other| other.holds(a)));
            found
        };
        assert!(holds(&at(CHALET), &at(["Chalet, magog", "", "", ""])));
        assert!(!holds(&at(CHALET), &at(MARINA)) && !holds(&at(CHALET), &at(MAGOG)));
        assert!(!holds(&at(CHALET), &at(["Chalet", "Percé", "Québec", "Canada"])));
        assert!(!holds(&at(CHALET), &at(["Chalet", "", "", ""])));
        assert!(holds(&at(["Chalet", "", "", ""]), &at(["chalet", "", "", ""])));
        // The positions decide, and the names never contradict them.
        let here = with_gps(at(CHALET), 45.2700, -72.1500);
        assert!(holds(&here, &with_gps(photo("/a.jpg"), 45.2710, -72.1500)));
        assert!(!holds(&here, &with_gps(at(CHALET), 45.2900, -72.1500)));
        assert!(!holds(&here, &with_gps(at(MARINA), 45.2701, -72.1500)));
        assert_eq!(PreciseSpot::of(&here, &photos).unwrap().name().as_deref(), Some("Chalet, Magog"));
    }
}
