//! YuNet: where the faces are. The calculation is the one of `FaceDetectorYN` in OpenCV.

use super::{run, text};
use image::imageops::{resize, FilterType};
use image::RgbImage;
use ort::session::Session;

/// Longest side of the picture that the model sees.
pub const LONGEST: u32 = 640;
const SURE: f32 = 0.6;
/// Two boxes that share more than this are the same face.
const SHARED: f64 = 0.3;
/// The model looks at the picture in squares of these sizes.
const STEPS: [usize; 3] = [8, 16, 32];

/// In pixels of the photo.
#[derive(Debug, Clone)]
pub struct FoundFace {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// Eyes, nose, corners of the mouth.
    pub points: [[f64; 2]; 5],
    pub sure: f32,
}

impl FoundFace {
    /// The mouth is under the eyes, not beside them.
    pub fn is_upright(&self) -> bool {
        let [left_eye, right_eye, _, left_mouth, right_mouth] = self.points;
        let from_eyes_to_mouth = |k: usize| left_mouth[k] + right_mouth[k] - left_eye[k] - right_eye[k];
        from_eyes_to_mouth(1) > from_eyes_to_mouth(0).abs()
    }
}

pub fn find(session: &mut Session, picture: &RgbImage) -> Result<Vec<FoundFace>, String> {
    let (width, height) = picture.dimensions();
    if width == 0 || height == 0 {
        return Ok(Vec::new());
    }
    let scale = (f64::from(LONGEST) / f64::from(width.max(height))).min(1.0);
    // Rounded like in the study.
    let reduced = |side: u32| ((f64::from(side) * scale).round_ties_even() as u32).max(1);
    let small = resize(picture, reduced(width), reduced(height), FilterType::Triangle);

    // The model wants blue first, and sides that are multiples of 32.
    let (columns, rows) = (small.width().next_multiple_of(32), small.height().next_multiple_of(32));
    let plane = (columns * rows) as usize;
    let mut values = vec![0.0; plane * 3];
    for (x, y, pixel) in small.enumerate_pixels() {
        let place = (y * columns + x) as usize;
        for (color, value) in pixel.0.iter().rev().enumerate() {
            values[color * plane + place] = f32::from(*value);
        }
    }

    let shape = [1, 3, i64::from(rows), i64::from(columns)];
    let mut found = run(session, "input", shape, &values, |answer| {
        let mut found = Vec::new();
        for step in STEPS {
            let read = |name: &str| {
                let (_, values) = answer[format!("{name}_{step}").as_str()]
                    .try_extract_tensor::<f32>()
                    .map_err(text)?;
                Ok::<_, String>(values)
            };
            let (class, object, boxes, points) = (read("cls")?, read("obj")?, read("bbox")?, read("kps")?);
            let size = step as f64;
            for (n, (class, object)) in class.iter().zip(object).enumerate() {
                let sure = (class.clamp(0.0, 1.0) * object.clamp(0.0, 1.0)).sqrt();
                if sure < SURE {
                    continue;
                }
                let across = columns as usize / step;
                let at = [(n % across) as f64, (n / across) as f64];
                let own = |values: &[f32], k: usize| f64::from(values[k]);
                let side = |k: usize| own(boxes, n * 4 + 2 + k).exp() * size / scale;
                let middle = |k: usize| (at[k] + own(boxes, n * 4 + k)) * size / scale;
                found.push(FoundFace {
                    x: middle(0) - side(0) / 2.0,
                    y: middle(1) - side(1) / 2.0,
                    width: side(0),
                    height: side(1),
                    points: std::array::from_fn(|p| {
                        std::array::from_fn(|k| (own(points, n * 10 + p * 2 + k) + at[k]) * size / scale)
                    }),
                    sure,
                });
            }
        }
        Ok(found)
    })?;

    found.sort_by(|a, b| b.sure.total_cmp(&a.sure));
    let mut kept: Vec<FoundFace> = Vec::new();
    for face in found {
        if kept.iter().all(|other| shared(other, &face) <= SHARED) {
            kept.push(face);
        }
    }
    Ok(kept)
}

/// The part that two boxes have in common, from 0 to 1.
fn shared(a: &FoundFace, b: &FoundFace) -> f64 {
    let width = (a.x + a.width).min(b.x + b.width) - a.x.max(b.x);
    let height = (a.y + a.height).min(b.y + b.height) - a.y.max(b.y);
    let both = width.max(0.0) * height.max(0.0);
    both / (a.width * a.height + b.width * b.height - both)
}
