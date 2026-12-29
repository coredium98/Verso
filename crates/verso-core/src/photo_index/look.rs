//! What tells the photos of one day from those of another: the paper of the print, and what the
//! people wear.

use super::DetectedFace;
use image::{DynamicImage, Rgb, RgbImage};

/// Enough to see the clothes of a small person, and quick to read.
const LONGEST_SIDE: u32 = 400;
const GREYS: usize = 4;
const HUES: usize = 12;
/// Each hue counts once when it is dark and once when it is light.
pub(super) const CLOTHES_SIZE: usize = GREYS + HUES * 2;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct Look {
    /// Width of the white border of the print, compared with the short side of the photo. 0 when
    /// there is none.
    pub border: f32,
    /// Black and white, or a single tint such as sepia.
    pub is_monochrome: bool,
    /// Colors under each face, in the order of the faces. Unit vectors, or zeros when the clothes
    /// are not in the picture.
    pub clothes: Vec<Vec<f32>>,
}

impl Look {
    /// `rotation` is how many degrees the photo must turn clockwise to be upright.
    pub fn of(picture: &DynamicImage, rotation: i32, faces: &[DetectedFace]) -> Self {
        let picture = picture.thumbnail(LONGEST_SIDE, LONGEST_SIDE).to_rgb8();
        let is_monochrome = is_monochrome(&picture);
        let clothes = |face| match is_monochrome {
            // Without colors, most clothes are alike.
            true => vec![0.0; CLOTHES_SIZE],
            false => clothes_under(&picture, rotation, face),
        };
        Self {
            border: border_of(&picture),
            is_monochrome,
            clothes: faces.iter().map(clothes).collect(),
        }
    }
}

fn channels(pixel: &Rgb<u8>) -> [f32; 3] {
    pixel.0.map(|value| f32::from(value) / 255.0)
}

/// True when the colors only follow the light: a sepia print is brown, but always the same brown.
fn is_monochrome(picture: &RgbImage) -> bool {
    const FAINTEST_COLORS: f64 = 0.022;
    let count = f64::from(picture.width()) * f64::from(picture.height());
    let mut sums = [0.0f64; 8];
    for pixel in picture.pixels() {
        let [r, g, b] = channels(pixel).map(f64::from);
        let (light, warm, blue) = ((r + g + b) / 3.0, r - g, (r + g) / 2.0 - b);
        let values =
            [light, warm, blue, light * light, warm * warm, blue * blue, light * warm, light * blue];
        for (sum, value) in sums.iter_mut().zip(values) {
            *sum += value;
        }
    }
    let [light, warm, blue, light2, warm2, blue2, light_warm, light_blue] = sums.map(|s| s / count);
    let light_spread = (light2 - light * light).max(1e-6);
    let left_over = |mean: f64, squares: f64, with_light: f64| {
        let shared = with_light - light * mean;
        (squares - mean * mean - shared * shared / light_spread).max(0.0).sqrt()
    };
    left_over(warm, warm2, light_warm) < FAINTEST_COLORS
        && left_over(blue, blue2, light_blue) < FAINTEST_COLORS
}

/// The white border of a print goes around the photo. A pale sky is only on one side.
fn border_of(picture: &RgbImage) -> f32 {
    const WIDEST: f32 = 0.2;
    const NARROWEST: f32 = 0.012;
    let (width, height) = picture.dimensions();
    let short = width.min(height);
    let deepest = (short as f32 * WIDEST) as u32;
    let depth = |line: &dyn Fn(u32) -> Vec<[f32; 3]>| {
        (0..deepest).take_while(|&step| is_paper(&line(step))).count() as f32 / short as f32
    };
    // The corners belong to two sides.
    let row = |y: u32| (0..width).map(|x| channels(picture.get_pixel(x, y))).collect();
    let column = |x: u32| (0..height).map(|y| channels(picture.get_pixel(x, y))).collect();
    let mut sides = [
        depth(&|step| row(step)),
        depth(&|step| row(height - 1 - step)),
        depth(&|step| column(step)),
        depth(&|step| column(width - 1 - step)),
    ];
    sides.sort_by(f32::total_cmp);
    // One side can be missing: many scans are cut a little too close. A white wall behind the
    // photo has no end.
    let is_border = sides[1] >= NARROWEST && sides[2] < WIDEST - 0.02;
    if is_border { (sides[1] + sides[2]) / 2.0 } else { 0.0 }
}

/// Light, without strong colors, and the same almost everywhere. A printed date is allowed.
fn is_paper(line: &[[f32; 3]]) -> bool {
    let light = |[r, g, b]: [f32; 3]| (r + g + b) / 3.0;
    let mut lights: Vec<f32> = line.iter().map(|&pixel| light(pixel)).collect();
    lights.sort_by(f32::total_cmp);
    let Some(&usual) = lights.get(lights.len() / 2) else {
        return false;
    };
    let is_plain = |&&[r, g, b]: &&[f32; 3]| {
        (light([r, g, b]) - usual).abs() < 0.07 && r.max(g).max(b) - r.min(g).min(b) < 0.22
    };
    usual > 0.7 && line.iter().filter(is_plain).count() as f32 >= line.len() as f32 * 0.88
}

/// The colors of the chest: it starts below the chin and is a little wider than the head.
fn clothes_under(picture: &RgbImage, rotation: i32, face: &DetectedFace) -> Vec<f32> {
    const FEWEST_PIXELS: usize = 60;
    let (width, height) = (f64::from(picture.width()), f64::from(picture.height()));
    let (x, y) = (face.x * width, face.y * height);
    let (face_width, face_height) = (face.width * width, face.height * height);
    // Where the feet are in a photo that lies on its side.
    let (down_x, down_y) = match rotation.rem_euclid(360) {
        90 => (1.0, 0.0),
        180 => (0.0, -1.0),
        270 => (-1.0, 0.0),
        _ => (0.0, 1.0),
    };
    let (long, wide) = if down_y == 0.0 { (face_width, face_height) } else { (face_height, face_width) };
    let (middle_x, middle_y) = (x + down_x * long * 1.7, y + down_y * long * 1.7);
    let (along, across) = (long * 0.7, wide * 0.8);
    let (half_x, half_y) = if down_y == 0.0 { (along, across) } else { (across, along) };
    let span = |middle: f64, half: f64, side: f64| {
        let limit = |value: f64| value.round().clamp(0.0, side) as u32;
        limit(middle - half)..limit(middle + half)
    };
    let (columns, rows) = (span(middle_x, half_x, width), span(middle_y, half_y, height));

    let mut colors = vec![0.0f32; CLOTHES_SIZE];
    let pixels = columns.len() * rows.len();
    let expected = 4.0 * half_x * half_y;
    if pixels < FEWEST_PIXELS || (pixels as f64) < expected * 0.4 {
        return colors;
    }
    for (x, y) in rows.flat_map(|y| columns.clone().map(move |x| (x, y))) {
        count_color(&mut colors, channels(picture.get_pixel(x, y)));
    }
    // With square roots, `similarity` tells which part of the colors two clothes share.
    colors.iter().map(|share| (share / pixels as f32).sqrt()).collect()
}

/// Shares a pixel between its nearest greys, or its nearest hues, so that a small change of the
/// light never moves all of it.
fn count_color(colors: &mut [f32], [r, g, b]: [f32; 3]) {
    let (highest, lowest) = (r.max(g).max(b), r.min(g).min(b));
    let strength = highest - lowest;
    let color = ((strength - 0.07) / 0.13).clamp(0.0, 1.0);

    let grey = (r + g + b) / 3.0 * (GREYS - 1) as f32;
    let (level, part) = (grey as usize, grey.fract());
    colors[level.min(GREYS - 1)] += (1.0 - color) * (1.0 - part);
    colors[(level + 1).min(GREYS - 1)] += (1.0 - color) * part;
    if color == 0.0 {
        return;
    }

    let sixth = if highest == r {
        ((g - b) / strength).rem_euclid(6.0)
    } else if highest == g {
        (b - r) / strength + 2.0
    } else {
        (r - g) / strength + 4.0
    };
    let hue = sixth / 6.0 * HUES as f32;
    let (first, part) = (hue as usize % HUES, hue.fract());
    let light = ((highest - 0.3) / 0.4).clamp(0.0, 1.0);
    for (hue, hue_part) in [(first, 1.0 - part), ((first + 1) % HUES, part)] {
        let place = GREYS + hue * 2;
        colors[place] += color * hue_part * (1.0 - light);
        colors[place + 1] += color * hue_part * light;
    }
}

#[cfg(test)]
mod tests {
    use super::super::testing::face;
    use super::*;
    use crate::grouping::similarity;

    /// Someone in front of a green field.
    fn someone(shirt: [u8; 3]) -> RgbImage {
        RgbImage::from_fn(400, 300, |x, y| match (x, y) {
            (170..230, 90..150) => Rgb([224, 172, 140]),
            (150..250, 150..290) => Rgb(shirt),
            _ => Rgb([70, 130, 60]),
        })
    }

    fn look(picture: RgbImage, rotation: i32, face: DetectedFace) -> Look {
        Look::of(&DynamicImage::ImageRgb8(picture), rotation, &[face])
    }

    #[test]
    fn the_same_clothes_are_recognized_in_another_light_and_on_the_side() {
        let place = DetectedFace { x: 0.5, y: 0.4, width: 0.15, height: 0.2, ..face(0.5, &[1.0]) };
        let red = look(someone([190, 30, 40]), 0, place.clone());
        let darker = look(someone([165, 24, 36]), 0, place.clone());
        let blue = look(someone([40, 60, 180]), 0, place.clone());
        assert!(similarity(&red.clothes[0], &darker.clothes[0]) > 0.9);
        assert!(similarity(&red.clothes[0], &blue.clothes[0]) < 0.5);

        // The head is on the left: the photo must turn by 90 degrees.
        let lying = image::imageops::rotate270(&someone([190, 30, 40]));
        let place = DetectedFace { x: 0.4, y: 0.5, width: 0.2, height: 0.15, ..place };
        let lying = look(lying, 90, place);
        assert!(similarity(&red.clothes[0], &lying.clothes[0]) > 0.95);
    }

    #[test]
    fn clothes_that_nobody_can_see_say_nothing() {
        let low = DetectedFace { x: 0.5, y: 0.95, width: 0.15, height: 0.2, ..face(0.5, &[1.0]) };
        assert_eq!(look(someone([190, 30, 40]), 0, low.clone()).clothes, [vec![0.0; CLOTHES_SIZE]]);
        let sepia = RgbImage::from_fn(400, 300, |x, _| {
            let light = x as f32 / 400.0;
            Rgb([255.0, 225.0, 180.0].map(|tint| (tint * light) as u8))
        });
        let sepia = look(sepia, 0, DetectedFace { y: 0.3, ..low });
        assert!(sepia.is_monochrome);
        assert_eq!(sepia.clothes, [vec![0.0; CLOTHES_SIZE]]);
    }

    #[test]
    fn a_white_border_goes_around_the_print() {
        let print = |border: u32| {
            let mut picture = RgbImage::from_pixel(800, 600, Rgb([242, 238, 226]));
            for (x, y, pixel) in someone([190, 30, 40]).enumerate_pixels() {
                let (x, y) = (x * 2, y * 2);
                for (x, y) in [(x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)] {
                    if (border..800 - border).contains(&x) && (border..600 - border).contains(&y) {
                        picture.put_pixel(x, y, *pixel);
                    }
                }
            }
            picture
        };
        let border = |picture: RgbImage| look(picture, 0, face(0.5, &[1.0])).border;
        assert!((border(print(30)) - 0.05).abs() < 0.008);
        assert_eq!(border(print(0)), 0.0);
        // A pale sky, and a white wall behind everything.
        let sky = RgbImage::from_fn(400, 300, |_, y| {
            if y < 60 { Rgb([235, 238, 242]) } else { Rgb([70, 130, 60]) }
        });
        assert_eq!(border(sky), 0.0);
        assert_eq!(border(RgbImage::from_pixel(400, 300, Rgb([240, 240, 240]))), 0.0);
    }
}
