//! Signs of a time of the year that are clear in a photo. Without one, Verso says nothing.
//!
//! A sign never changes the years of an estimate. `research/6-date-from-the-event` tells how often
//! each one is right with the labels of Apple Vision, and why a beach, a costume or a plain pumpkin
//! is not here. `research/7-open-models` does the same for SigLIP 2, which only knows snow.

use super::setting::{Setting, SettingModel};
use super::PhotoScan;
use crate::grouping::{l2_normalize, similarity};
use crate::metadata::GPSCoordinate;
use serde::Serialize;
use std::sync::OnceLock;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SeasonSign {
    Christmas,
    Halloween,
    /// Nothing tells in which half of the world.
    Snow,
    SnowNovemberToApril,
    SnowMayToOctober,
}

/// The labels that Apple Vision gives to each sign. The shared code of Windows gives none of them.
const LABELS: [(SeasonSign, &[&str]); 2] = [
    (SeasonSign::Christmas, &["christmas_tree", "christmas_decoration", "santa_claus"]),
    (SeasonSign::Halloween, &["jack_o_lantern"]),
];

pub(super) fn season_signs(
    scan: &PhotoScan,
    setting: Option<&Setting>,
    place: Option<&GPSCoordinate>,
) -> Vec<SeasonSign> {
    let is_seen = |labels: &[&str]| scan.scene_tags.iter().any(|tag| labels.contains(&tag.as_str()));
    let labels = LABELS.into_iter().filter_map(|(sign, labels)| is_seen(labels).then_some(sign));
    let snow = setting.is_some_and(shows_snow).then(|| snow_at(place));
    labels.chain(snow).collect()
}

/// The months are only told where they are known. Between the tropics, snow stays on the highest
/// mountains and says nothing about the month.
fn snow_at(place: Option<&GPSCoordinate>) -> SeasonSign {
    const TROPIC: f64 = 23.44;
    match place.map(|place| place.latitude) {
        Some(latitude) if latitude > TROPIC => SeasonSign::SnowNovemberToApril,
        Some(latitude) if latitude < -TROPIC => SeasonSign::SnowMayToOctober,
        _ => SeasonSign::Snow,
    }
}

/// True when the photo is closer to some words about snow than to any ordinary thing.
fn shows_snow(setting: &Setting) -> bool {
    const TEXTS_OF_SNOW: usize = 3;
    static NUMBERS: OnceLock<Vec<f32>> = OnceLock::new();
    if setting.model != SettingModel::Siglip2 || setting.whole.is_empty() {
        return false;
    }
    let numbers = NUMBERS.get_or_init(|| {
        let file: &[u8] = include_bytes!("../../models/snow-siglip2.bin");
        file.as_chunks().0.iter().map(|number| f32::from_le_bytes(*number)).collect()
    });
    let (limit, texts) = (numbers[0], &numbers[1..]);
    let whole = l2_normalize(&setting.whole);
    let closest = |texts: &[f32]| {
        texts.chunks(whole.len()).map(|text| similarity(&whole, text)).fold(f32::MIN, f32::max)
    };
    let (snow, ordinary) = texts.split_at(TEXTS_OF_SNOW * whole.len());
    closest(snow) - closest(ordinary) >= limit
}

/// What SigLIP 2 would see in a photo that shows exactly one of the texts. The first ones are about
/// snow.
#[cfg(test)]
pub(super) fn setting_that_shows(text: usize) -> Setting {
    let file: &[u8] = include_bytes!("../../models/snow-siglip2.bin");
    let numbers: Vec<f32> = file.as_chunks().0.iter().map(|n| f32::from_le_bytes(*n)).collect();
    let whole = numbers[1..].chunks(768).nth(text).unwrap().iter().map(|n| n * 11.0).collect();
    Setting { model: SettingModel::Siglip2, whole, ..Default::default() }
}

#[cfg(test)]
mod tests {
    use super::setting_that_shows as seen;
    use super::*;

    #[test]
    fn the_months_of_snow_need_a_place() {
        let signs = |setting: &Setting, latitude: Option<f64>| {
            let place = latitude.map(|latitude| GPSCoordinate { latitude, longitude: -71.0, altitude: None });
            season_signs(&PhotoScan::default(), Some(setting), place.as_ref())
        };
        // The first texts are about snow, the others about ordinary things.
        assert_eq!(signs(&seen(0), None), [SeasonSign::Snow]);
        assert_eq!(signs(&seen(1), Some(46.8)), [SeasonSign::SnowNovemberToApril]);
        assert_eq!(signs(&seen(2), Some(-45.0)), [SeasonSign::SnowMayToOctober]);
        // Kilimanjaro.
        assert_eq!(signs(&seen(0), Some(-3.1)), [SeasonSign::Snow]);
        assert_eq!(signs(&seen(3), Some(46.8)), []);
        assert_eq!(signs(&seen(60), Some(46.8)), []);
        // The words only suit the numbers of one model.
        let of_vision = Setting { model: SettingModel::Vision, ..seen(0) };
        assert_eq!(signs(&of_vision, Some(46.8)), []);
        assert_eq!(signs(&Setting::unreadable(SettingModel::Siglip2), Some(46.8)), []);
    }

    #[test]
    fn only_a_clear_sign_counts() {
        let signs = |tags: &[&str]| {
            let scene_tags = tags.iter().map(|tag| tag.to_string()).collect();
            season_signs(&PhotoScan { scene_tags, ..Default::default() }, None, None)
        };
        assert_eq!(signs(&["snow", "winter", "beach", "pumpkin", "costume"]), []);
        assert_eq!(signs(&["santa_claus", "christmas_tree"]), [SeasonSign::Christmas]);
        assert_eq!(signs(&["jack_o_lantern", "pumpkin"]), [SeasonSign::Halloween]);
    }
}
