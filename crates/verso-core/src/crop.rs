//! Crops and straightens a photo, always on a copy.

use crate::photo_library::PhotoLibrary;
use crate::safe_file::free_path;
use crate::thumbnails::open_upright;
use image::{DynamicImage, RgbImage};
use serde::{Deserialize, Serialize};
use std::num::NonZero;
use std::path::PathBuf;
use std::thread;

/// Further than this, a person turns the photo by a quarter first.
pub const LARGEST_ANGLE: f64 = 45.0;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Area {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CropRequest {
    pub file_path: PathBuf,
    /// Clockwise, around the middle of the photo.
    pub degrees: f64,
    /// What to keep of the turned photo, from 0 to 1, in the rectangle of the photo before it turns.
    pub area: Area,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CroppedCopy {
    pub output_path: PathBuf,
}

/// Saves the chosen part of a photo beside it, with its details.
pub fn save_cropped_copy(
    library: &PhotoLibrary,
    request: &CropRequest,
) -> Result<CroppedCopy, String> {
    let source = &request.file_path;
    let photo = open_upright(source).ok_or("This photo format cannot be read")?;
    let framing = Framing::new((photo.width(), photo.height()), request.degrees, request.area)?;
    let picture = framing.cut(photo);
    let folder = source.parent().ok_or("The photo has no folder")?;
    let stem = source.file_stem().unwrap_or_default().to_string_lossy();
    let output_path = free_path(folder, &format!("{stem}_cropped"), "jpg");
    library.save_jpeg_part(source, &picture, &framing, &output_path)?;
    Ok(CroppedCopy { output_path })
}

/// Where the points of a photo go in its cropped and straightened copy.
#[derive(Debug, Clone, PartialEq)]
pub struct Framing {
    photo: (f64, f64),
    sine: f64,
    cosine: f64,
    left: u32,
    top: u32,
    pub width: u32,
    pub height: u32,
}

impl Framing {
    pub fn new(photo: (u32, u32), degrees: f64, area: Area) -> Result<Self, String> {
        let is_inside = |start: f64, length: f64| {
            start >= -1e-6 && length > 0.0 && start + length <= 1.0 + 1e-6
        };
        // This also refuses what is not a number.
        let is_usable = degrees.abs() <= LARGEST_ANGLE
            && is_inside(area.x, area.width)
            && is_inside(area.y, area.height);
        if !is_usable || photo.0 == 0 || photo.1 == 0 {
            return Err("This crop is outside of the photo".into());
        }
        let span = |start: f64, length: f64, side: u32| {
            let first = ((start * f64::from(side)).round().max(0.0) as u32).min(side - 1);
            let last = ((start + length) * f64::from(side)).round() as u32;
            (first, last.clamp(first + 1, side) - first)
        };
        let (left, width) = span(area.x, area.width, photo.0);
        let (top, height) = span(area.y, area.height, photo.1);
        let (sine, cosine) = degrees.to_radians().sin_cos();
        let photo = (f64::from(photo.0), f64::from(photo.1));
        Ok(Self { photo, sine, cosine, left, top, width, height })
    }

    /// The point of the photo that a point of the copy shows. Both are in pixels.
    fn origin_of(&self, x: f64, y: f64) -> (f64, f64) {
        let (middle_x, middle_y) = (self.photo.0 / 2.0, self.photo.1 / 2.0);
        let (x, y) = (x + f64::from(self.left) - middle_x, y + f64::from(self.top) - middle_y);
        (x * self.cosine + y * self.sine + middle_x, y * self.cosine - x * self.sine + middle_y)
    }

    /// Moves a place of the photo, such as a face, to the copy. `x` and `y` are its middle, and
    /// everything goes from 0 to 1. `None` when its middle was cut off.
    pub fn place(&self, area: Area) -> Option<Area> {
        let (middle_x, middle_y) = (self.photo.0 / 2.0, self.photo.1 / 2.0);
        let (x, y) = (area.x * self.photo.0 - middle_x, area.y * self.photo.1 - middle_y);
        let (x, y) = (x * self.cosine - y * self.sine, y * self.cosine + x * self.sine);
        let (x, y) = (x + middle_x - f64::from(self.left), y + middle_y - f64::from(self.top));
        let fit = |middle: f64, length: f64, side: u32| {
            let side = f64::from(side);
            let start = (middle - length / 2.0).max(0.0);
            let end = (middle + length / 2.0).min(side);
            let is_visible = (0.0..=side).contains(&middle);
            is_visible.then(|| ((start + end) / 2.0 / side, (end - start) / side))
        };
        let (x, width) = fit(x, area.width * self.photo.0, self.width)?;
        let (y, height) = fit(y, area.height * self.photo.1, self.height)?;
        Some(Area { x, y, width, height })
    }

    fn cut(&self, photo: DynamicImage) -> DynamicImage {
        if self.sine == 0.0 {
            return photo.crop_imm(self.left, self.top, self.width, self.height);
        }
        let photo = photo.into_rgb8();
        let mut copy = RgbImage::new(self.width, self.height);
        let workers = thread::available_parallelism().map_or(1, NonZero::get);
        let row_length = self.width as usize * 3;
        let rows_each = (self.height as usize).div_ceil(workers);
        thread::scope(|scope| {
            for (part, rows) in copy.chunks_mut(row_length * rows_each).enumerate() {
                let photo = &photo;
                scope.spawn(move || {
                    for (row, pixels) in rows.chunks_exact_mut(row_length).enumerate() {
                        let y = (part * rows_each + row) as f64 + 0.5;
                        for (column, pixel) in pixels.chunks_exact_mut(3).enumerate() {
                            let (x, y) = self.origin_of(column as f64 + 0.5, y);
                            pixel.copy_from_slice(&color_at(photo, x - 0.5, y - 0.5));
                        }
                    }
                });
            }
        });
        DynamicImage::ImageRgb8(copy)
    }
}

/// The color between the pixels of a photo, which keeps its details sharp (Catmull-Rom).
fn color_at(photo: &RgbImage, x: f64, y: f64) -> [u8; 3] {
    let (first_x, first_y) = (x.floor(), y.floor());
    let (across, down) = (weights((x - first_x) as f32), weights((y - first_y) as f32));
    let near = |first: f64, step: usize, side: u32| {
        (first as i64 + step as i64 - 1).clamp(0, i64::from(side) - 1) as u32
    };
    let columns = [0, 1, 2, 3].map(|step| near(first_x, step, photo.width()));
    let mut color = [0f32; 3];
    for (step, row_weight) in down.into_iter().enumerate() {
        let row = near(first_y, step, photo.height());
        for (column, weight) in columns.into_iter().zip(across) {
            let pixel = photo.get_pixel(column, row).0;
            for (sum, value) in color.iter_mut().zip(pixel) {
                *sum += f32::from(value) * weight * row_weight;
            }
        }
    }
    color.map(|value| value.round().clamp(0.0, 255.0) as u8)
}

fn weights(t: f32) -> [f32; 4] {
    [
        ((-0.5 * t + 1.0) * t - 0.5) * t,
        (1.5 * t - 2.5) * t * t + 1.0,
        ((-1.5 * t + 2.0) * t + 0.5) * t,
        (0.5 * t - 0.5) * t * t,
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::metadata::{FaceRegion, MediaMetadataPatch};
    use crate::metadata_engine::{ExifToolCommand, MetadataEdit};
    use image::codecs::jpeg::JpegEncoder;
    use image::{ImageEncoder, Rgb};
    use std::fs;

    const WHOLE: Area = Area { x: 0.0, y: 0.0, width: 1.0, height: 1.0 };

    fn face(name: &str, x: f64, y: f64) -> FaceRegion {
        let (name, id) = (name.to_string(), name.to_string());
        FaceRegion { id, name, x, y, width: 0.1, height: 0.1, source: "manual".into() }
    }

    #[test]
    fn a_place_follows_the_picture_that_turns() {
        // Turned clockwise, the right side of the photo goes down.
        let framing = Framing::new((200, 100), 30.0, WHOLE).unwrap();
        let place = framing.place(Area { x: 0.75, y: 0.5, width: 0.1, height: 0.1 }).unwrap();
        assert!((place.x - (100.0 + 50.0 * 0.866) / 200.0).abs() < 1e-3);
        assert!((place.y - (50.0 + 50.0 * 0.5) / 100.0).abs() < 1e-3);
        let (x, y) = framing.origin_of(place.x * 200.0, place.y * 100.0);
        assert!((x - 150.0).abs() < 1e-6 && (y - 50.0).abs() < 1e-6);
        assert!(framing.place(Area { x: 0.99, y: 0.95, width: 0.1, height: 0.1 }).is_none());
    }

    #[test]
    fn a_crop_outside_of_the_photo_is_refused() {
        let wide = Area { width: 1.2, ..WHOLE };
        let empty = Area { height: 0.0, ..WHOLE };
        let unknown = Area { x: f64::NAN, ..WHOLE };
        assert!([wide, empty, unknown].iter().all(|area| Framing::new((9, 9), 0.0, *area).is_err()));
        assert!(Framing::new((9, 9), 90.0, WHOLE).is_err());
        assert!(Framing::new((9, 9), f64::NAN, WHOLE).is_err());
        let sliver = Area { x: 1.0 - 1e-9, width: 1e-9, ..WHOLE };
        assert_eq!(Framing::new((9, 9), 0.0, sliver).unwrap().width, 1);
    }

    #[test]
    fn a_tilted_horizon_becomes_level() {
        // Sky above a horizon that goes down to the right by 5 degrees.
        let slope = 5f64.to_radians().tan();
        let tilted = RgbImage::from_fn(400, 300, |x, y| {
            let is_sky = f64::from(y) < 150.0 + (f64::from(x) - 200.0) * slope;
            if is_sky { Rgb([90, 160, 230]) } else { Rgb([40, 90, 40]) }
        });
        let area = Area { x: 0.15, y: 0.15, width: 0.7, height: 0.7 };
        let framing = Framing::new((400, 300), -5.0, area).unwrap();
        let level = framing.cut(DynamicImage::ImageRgb8(tilted)).into_rgb8();
        assert_eq!(level.dimensions(), (280, 210));
        for x in 0..280 {
            assert_eq!(level.get_pixel(x, 102).0, [90, 160, 230]);
            assert_eq!(level.get_pixel(x, 108).0, [40, 90, 40]);
        }
    }

    #[test]
    fn the_copy_keeps_its_details_and_the_original_does_not_change() {
        let folder = crate::safe_file::temporary_sibling(&std::env::temp_dir().join("crop"));
        fs::create_dir_all(&folder).unwrap();
        let exiftool = ExifToolCommand::locate(&ExifToolCommand::bundled_directories());
        let library = PhotoLibrary::new(exiftool, folder.join("undo"), folder.join("index.sqlite"));
        let source = folder.join("Été 1974.jpg");
        let mut profile = vec![7; 200];
        profile[16..20].copy_from_slice(b"RGB ");
        let mut encoder = JpegEncoder::new(fs::File::create(&source).unwrap());
        encoder.set_icc_profile(profile.clone()).unwrap();
        encoder.encode_image(&RgbImage::from_pixel(200, 100, Rgb([200, 40, 40]))).unwrap();
        // Windows does not let ExifTool read a file that is still open.
        drop(encoder);
        let patch = MediaMetadataPatch {
            exif_date_string: Some("1974:07:12 12:00:00".into()),
            caption: Some("Au chalet".into()),
            people: Some(vec!["Jeanne".into(), "Émile".into(), "Rose".into()]),
            face_regions: Some(vec![face("Jeanne", 0.25, 0.5), face("Émile", 0.9, 0.5)]),
            ..Default::default()
        };
        let edit = MetadataEdit { path: source.clone(), patch };
        assert_eq!(library.apply(&[edit], "details")[0].error, None);
        let original = fs::read(&source).unwrap();

        let area = Area { width: 0.5, ..WHOLE };
        let request = CropRequest { file_path: source.clone(), degrees: 0.0, area };
        let copies = [0; 2].map(|_| save_cropped_copy(&library, &request).unwrap().output_path);
        assert_eq!(copies[0], folder.join("Été 1974_cropped.jpg"));
        assert_eq!(copies[1], folder.join("Été 1974_cropped (2).jpg"));
        assert_eq!(fs::read(&source).unwrap(), original);
        assert_eq!(crate::thumbnails::color_profile(&copies[0]), Some(profile));

        let copy = library.read(vec![(copies[0].clone(), String::new())]).remove(0);
        assert_eq!((copy.pixel_width, copy.pixel_height), (Some(100), Some(100)));
        assert_eq!(copy.caption.as_deref(), Some("Au chalet"));
        assert_eq!(copy.capture_date_raw.as_deref(), Some("1974:07:12 12:00:00"));
        // Rose was named without a face: nothing says that the crop removed her.
        assert_eq!(copy.people, ["Jeanne", "Rose"]);
        let [jeanne] = &copy.face_regions[..] else { panic!("{:?}", copy.face_regions) };
        assert_eq!(jeanne.name, "Jeanne");
        assert!((jeanne.x - 0.5).abs() < 1e-3 && (jeanne.width - 0.2).abs() < 1e-3);
        // Windows keeps the files of a library that is still open.
        drop(library);
        let _ = fs::remove_dir_all(&folder);
    }
}
