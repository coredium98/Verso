//! Looks at where a photo was taken, for the systems that cannot do it themselves.
//!
//! SigLIP 2 turns the photo into numbers that are close for two photos of one place. The faces have
//! their own models, in `local_faces`. `research/7-open-models` tells how this one was chosen, and
//! the photos must be read exactly as there: the groups of events were learned with these numbers.

use crate::local_models::{open_model, run, start_runtime, text, Slot};
use crate::photo_index::{Setting, SettingModel};
use image::imageops::FilterType;
use image::{DynamicImage, RgbImage};
use ort::session::Session;
use std::ops::Range;

const FILE: &str = "siglip2.onnx";
/// The photo is read in a square of this side, whatever its shape.
const SIDE: u32 = 224;
/// It is then cut in 14 rows of 14 small squares. Each one has its own numbers.
const SQUARES: usize = 14;
pub(crate) const VECTOR_SIZE: usize = 768;
/// The nine parts of the photo, from the small squares of one single reading.
const EDGES: [Range<usize>; 3] = [0..5, 5..9, 9..14];

static MODEL: Slot<Session> = Slot::new();

/// False when the model did not come with this copy of Verso. Cheap to call.
pub fn can_read_settings() -> bool {
    start_runtime().is_ok_and(|runtime| runtime.folder.join(FILE).is_file())
}

/// Reads an upright photo.
pub fn read_setting(img: &DynamicImage) -> Result<Setting, String> {
    let picture = img.to_rgb8();
    let pixels = prepare(&picture);
    let side = i64::from(SIDE);
    let open = || open_model(&start_runtime()?.folder.join(FILE));
    let (whole, parts) = MODEL.with(SettingModel::Siglip2.id(), open, |session| {
        run(session, "pixel_values", [1, 3, side, side], &pixels, |answer| {
            let numbers = |place: usize, size: usize| {
                let (_, numbers) = answer[place].try_extract_tensor::<f32>().map_err(text)?;
                let is_expected = numbers.len() == size;
                is_expected.then_some(numbers).ok_or_else(|| format!("{} numbers", numbers.len()))
            };
            let squares = numbers(0, SQUARES * SQUARES * VECTOR_SIZE)?;
            Ok((numbers(1, VECTOR_SIZE)?.to_vec(), parts_of(squares)))
        })
    })?;
    Ok(Setting::from_siglip2(whole, &parts, &picture))
}

/// Red, then green, then blue, from -1 to 1.
fn prepare(picture: &RgbImage) -> Vec<f32> {
    let small = image::imageops::resize(picture, SIDE, SIDE, FilterType::Triangle);
    let of_color = |color: usize| small.pixels().map(move |pixel| f32::from(pixel.0[color]) / 127.5 - 1.0);
    (0..3).flat_map(of_color).collect()
}

/// The mean of the small squares of each part.
fn parts_of(squares: &[f32]) -> Vec<f32> {
    let mut parts = Vec::with_capacity(EDGES.len() * EDGES.len() * VECTOR_SIZE);
    for rows in EDGES {
        for columns in EDGES {
            let mut sums = vec![0.0f32; VECTOR_SIZE];
            for square in rows.clone().flat_map(|row| columns.clone().map(move |c| row * SQUARES + c)) {
                let numbers = &squares[square * VECTOR_SIZE..(square + 1) * VECTOR_SIZE];
                sums.iter_mut().zip(numbers).for_each(|(sum, value)| *sum += value);
            }
            let count = (rows.len() * columns.len()) as f32;
            parts.extend(sums.iter().map(|sum| sum / count));
        }
    }
    parts
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::grouping::{l2_normalize, similarity};
    use crate::test_pictures::{draw_face, picture};
    use image::Rgb;

    #[test]
    fn reads_the_same_photo_alike_and_another_one_less() {
        assert!(can_read_settings());
        let likeness = |a: &DynamicImage, b: &DynamicImage| {
            let [a, b] = [a, b].map(|img| l2_normalize(&read_setting(img).unwrap().whole));
            assert_eq!(a.len(), VECTOR_SIZE);
            similarity(&a, &b)
        };
        let mut portrait = RgbImage::from_pixel(400, 300, Rgb([112, 146, 172]));
        draw_face(&mut portrait, (200.0, 160.0), 110.0, [222, 176, 148]);
        let portrait = DynamicImage::ImageRgb8(portrait);
        let smaller = portrait.resize(280, 210, FilterType::Triangle);
        let same = likeness(&portrait, &smaller);
        let other = likeness(&portrait, &picture(3));
        assert!(same > 0.95 && other < same - 0.1, "{same} {other}");
    }

    #[test]
    fn each_part_is_the_mean_of_its_small_squares() {
        let squares: Vec<f32> = (0..SQUARES * SQUARES)
            .flat_map(|square| std::iter::repeat_n(square as f32, VECTOR_SIZE))
            .collect();
        let parts = parts_of(&squares);
        assert_eq!(parts.len(), 9 * VECTOR_SIZE);
        // The middles of the first, of the fifth and of the last part.
        assert_eq!([parts[0], parts[4 * VECTOR_SIZE], parts[9 * VECTOR_SIZE - 1]], [30.0, 97.5, 165.0]);
    }
}
