//! What helps to recognize where a photo was taken: the whole picture, its details, and the colors
//! around the people.

use super::store::{bytes_from_base64, floats_from_base64};
use crate::grouping::l2_normalize;
use image::imageops::FilterType;
use image::{GrayImage, RgbImage};
use serde::Deserialize;

/// The photo is cut in three rows of three parts.
pub(super) const PARTS: usize = 9;
const PICTURE_SIDE: u32 = 128;
const PEOPLE_SIDE: u32 = 64;
const GREYS: usize = 4;
const HUES: usize = 12;
/// Each hue counts once when it is dark and once when it is light.
pub(super) const COLORS_SIZE: usize = GREYS + HUES * 2;

/// What the host saw. Only macOS can tell it today.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingReading {
    /// The whole photo, read at the size that the learned model knows.
    #[serde(deserialize_with = "floats_from_base64")]
    pub whole: Vec<f32>,
    /// One vector for each part, one after the other.
    #[serde(deserialize_with = "floats_from_base64")]
    pub parts: Vec<f32>,
    /// The whole photo in a square of 128 pixels: red, green and blue.
    #[serde(deserialize_with = "bytes_from_base64")]
    pub picture: Vec<u8>,
    /// Where the people are, in a square of 64 pixels: 255 on someone.
    #[serde(deserialize_with = "bytes_from_base64")]
    pub people: Vec<u8>,
}

/// Empty when the photo could not be read, so that it is not read again each time.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Setting {
    /// A unit vector.
    pub(super) whole: Vec<f32>,
    /// Whole numbers take four times less room, and give the same groups.
    pub(super) step: f32,
    pub(super) parts: Vec<i8>,
    /// Square roots, so that a product tells which share of the colors two photos have in common.
    pub(super) colors: Vec<f32>,
}

impl Setting {
    pub fn of(reading: SettingReading) -> Self {
        let read = || {
            let picture = RgbImage::from_raw(PICTURE_SIDE, PICTURE_SIDE, reading.picture)?;
            let people = GrayImage::from_raw(PEOPLE_SIDE, PEOPLE_SIDE, reading.people)?;
            let highest = reading.parts.iter().fold(0.0f32, |most, value| most.max(value.abs()));
            let is_complete = reading.parts.len().is_multiple_of(PARTS) && highest > 0.0;
            is_complete.then(|| {
                let step = highest / f32::from(i8::MAX);
                let parts = reading.parts.iter().map(|value| (value / step).round() as i8);
                Self {
                    whole: l2_normalize(&reading.whole),
                    step,
                    parts: parts.collect(),
                    colors: colors_around(&picture, &people),
                }
            })
        };
        read().unwrap_or_default()
    }
}

/// The colors of what is not someone.
fn colors_around(picture: &RgbImage, people: &GrayImage) -> Vec<f32> {
    let people =
        image::imageops::resize(people, PICTURE_SIDE, PICTURE_SIDE, FilterType::CatmullRom);
    let mut colors = [0.0f32; COLORS_SIZE];
    for (pixel, someone) in picture.pixels().zip(people.pixels()) {
        colors[color_of(pixel.0)] += 1.0 - f32::from(someone.0[0]) / 255.0;
    }
    let total = colors.iter().sum::<f32>().max(1e-6);
    colors.iter().map(|share| (share / total).sqrt()).collect()
}

fn color_of([red, green, blue]: [u8; 3]) -> usize {
    let [red, green, blue] = [red, green, blue].map(|value| f32::from(value) / 255.0);
    let (highest, lowest) = (red.max(green).max(blue), red.min(green).min(blue));
    let spread = highest - lowest;
    let strength = if highest > 0.0 { spread / highest } else { 0.0 };
    if strength < 0.18 || highest < 0.15 {
        return ((highest * GREYS as f32) as usize).min(GREYS - 1);
    }
    let sixth = if highest == red {
        ((green - blue) / spread).rem_euclid(6.0)
    } else if highest == green {
        (blue - red) / spread + 2.0
    } else {
        (red - green) / spread + 4.0
    };
    let hue = ((sixth / 6.0 * HUES as f32) as usize).min(HUES - 1);
    GREYS + hue * 2 + usize::from(highest > 0.55)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reading(paint: impl Fn(u32) -> [u8; 3], people: impl Fn(usize) -> u8) -> SettingReading {
        let pixels = 0..PICTURE_SIDE * PICTURE_SIDE;
        SettingReading {
            whole: vec![3.0, 4.0],
            parts: (0..PARTS * 4).map(|value| value as f32 - 10.0).collect(),
            picture: pixels.flat_map(|pixel| paint(pixel % PICTURE_SIDE)).collect(),
            people: (0..64 * 64).map(|pixel| people(pixel % 64)).collect(),
        }
    }

    #[test]
    fn the_colors_of_the_people_do_not_count() {
        // Someone in red covers the left half of a blue wall.
        let paint = |x| if x < 64 { [220, 20, 20] } else { [20, 20, 220] };
        let setting = Setting::of(reading(paint, |x| if x < 32 { 255 } else { 0 }));
        let blue = GREYS + 8 * 2 + 1;
        assert!(setting.colors[blue] > 0.98, "{:?}", setting.colors);
        let everything = Setting::of(reading(paint, |_| 0));
        assert!((everything.colors[blue].powi(2) - 0.5).abs() < 0.01);
    }

    #[test]
    fn the_details_keep_their_proportions() {
        let setting = Setting::of(reading(|_| [90, 90, 90], |_| 0));
        let back: Vec<f32> = setting.parts.iter().map(|&part| f32::from(part) * setting.step).collect();
        assert!((back[0] + 10.0).abs() < 0.11 && (back[35] - 25.0).abs() < 0.11, "{back:?}");
        assert_eq!(setting.whole, [0.6, 0.8]);
        assert_eq!(setting.colors[1], 1.0);
    }

    #[test]
    fn a_reading_that_is_not_complete_is_empty() {
        let mut cut = reading(|_| [90, 90, 90], |_| 0);
        cut.people.pop();
        assert_eq!(Setting::of(cut), Setting::default());
    }
}
