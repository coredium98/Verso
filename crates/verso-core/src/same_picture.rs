//! Tells an edited photo from another photo, whatever their names are.

use crate::ai_engine::compute_dhash64_image;
use crate::metadata::{capture_date, is_only_in_cloud};
use crate::naming::is_camera_raw;
use crate::thumbnails::open_upright;
use sha2::{Digest, Sha256};
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;

/// Different bits allowed between two versions of a photo. Both systems do not reduce pictures the
/// same way, and an edit changes the light.
pub const MAX_DISTANCE: u32 = 10;

/// Programs that only change the details of a photo leave its picture, at the end, as it was.
const COMPARED_END: u64 = 64 * 1024;

/// The perceptual hash of the picture. Opening a photo that is only in the cloud would download it.
pub fn look_of(path: &Path) -> Option<u64> {
    let picture = if is_only_in_cloud(path) { None } else { open_upright(path) };
    picture.as_ref().map(compute_dhash64_image)
}

/// False for a date that a person gave to a whole set of scans: Verso writes noon when it does not
/// know the time.
pub fn is_exact(date: &str) -> bool {
    !date.ends_with("12:00:00") && !date.ends_with("00:00:00")
}

/// The side of a small picture, and of the squares that are compared in it.
const SIDE: usize = 64;
const SQUARE: usize = 4;
const MARGIN: usize = 2;
/// The most that one square of a copy differs, where 1 is the contrast of the whole picture. Copies
/// that were made smaller or saved again stay under 0.15, and a hand that moved gives 0.5 or more.
const MOST_CHANGED: f32 = 0.3;

/// A small gray picture, to tell a copy from the photo that was taken just after.
#[derive(Clone)]
pub struct SmallPicture {
    points: Vec<f32>,
    /// The same only for two pictures with the same points, whatever their files say besides.
    fingerprint: [u8; 32],
}

impl SmallPicture {
    pub fn of(path: &Path) -> Option<Self> {
        let picture = if is_only_in_cloud(path) { None } else { open_upright(path) }?;
        let small = picture.thumbnail_exact(SIDE as u32, SIDE as u32).to_luma32f();
        let size = [picture.width(), picture.height()].map(u32::to_le_bytes);
        let fingerprint = Sha256::new().chain_update(size.concat()).chain_update(picture.as_bytes()).finalize().into();
        Some(Self { points: small.into_raw(), fingerprint })
    }

    /// True when every point is the same. Two shots never are, even one right after the other.
    pub fn is_exactly(&self, other: &Self) -> bool {
        self.fingerprint == other.fingerprint
    }

    /// True when nothing moved between the two. The light may be different, as after an edit.
    pub fn is_copy_of(&self, other: &Self) -> bool {
        let moves = [0, 1, 2];
        moves.iter().any(|&x| moves.iter().any(|&y| self.most_changed(other, x, y) <= MOST_CHANGED))
    }

    /// How much the most different square changed, with `other` moved by one point at most.
    fn most_changed(&self, other: &Self, x: usize, y: usize) -> f32 {
        let size = SIDE - 2 * MARGIN;
        let part = |picture: &Self, left: usize, top: usize| -> Vec<f32> {
            let rows = (top..top + size).map(|row| row * SIDE + left);
            let points: Vec<f32> = rows.flat_map(|at| picture.points[at..at + size].iter().copied()).collect();
            let mean = points.iter().sum::<f32>() / points.len() as f32;
            points.iter().map(|point| point - mean).collect()
        };
        let (a, b) = (part(self, MARGIN, MARGIN), part(other, MARGIN - 1 + x, MARGIN - 1 + y));
        let product = |a: &[f32], b: &[f32]| a.iter().zip(b).map(|(a, b)| a * b).sum::<f32>() / a.len() as f32;
        let light = product(&a, &b) / product(&b, &b).max(1e-6);
        let contrast = product(&a, &a).sqrt().max(0.03);
        let squares = (0..size).step_by(SQUARE).flat_map(|top| (0..size).step_by(SQUARE).map(move |left| (top, left)));
        let changed = squares.map(|(top, left)| {
            let points = (top..top + SQUARE).flat_map(|row| (left..left + SQUARE).map(move |column| row * size + column));
            let sum: f32 = points.map(|at| a[at] - light * b[at]).sum();
            (sum / (SQUARE * SQUARE) as f32).abs() / contrast
        });
        changed.fold(0.0, f32::max)
    }
}

/// What two files say about each other.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Likeness {
    /// The same photo, even edited or turned.
    Same,
    /// Two photos.
    Other,
    /// The picture is different, but it can be the same photo: a crop does that.
    Unclear,
    /// Nothing tells it, for example for videos.
    Unknown,
}

pub fn compare(a: &Path, b: &Path) -> Likeness {
    if is_only_in_cloud(a) || is_only_in_cloud(b) {
        return Likeness::Unknown;
    }
    if have_same_end(a, b).unwrap_or(false) {
        return Likeness::Same;
    }
    let taken = |path| capture_date(path).filter(|date| is_exact(date));
    let has_same_date = taken(a).zip(taken(b)).map(|(a, b)| a == b);
    if has_same_date == Some(true) {
        return Likeness::Same;
    }
    match (have_same_look(a, b), has_same_date) {
        (Some(true), None) => Likeness::Same,
        (Some(false), Some(false)) => Likeness::Other,
        (Some(_), _) => Likeness::Unclear,
        // Photo programs do not change the date in a camera RAW.
        (None, Some(false)) if is_raw(a) && is_raw(b) => Likeness::Other,
        (None, _) => Likeness::Unknown,
    }
}

fn is_raw(path: &Path) -> bool {
    path.file_name().and_then(|name| name.to_str()).is_some_and(is_camera_raw)
}

fn have_same_look(a: &Path, b: &Path) -> Option<bool> {
    let (picture, other) = (open_upright(a)?, look_of(b)?);
    // The copy can be from before a rotation.
    let small = picture.thumbnail_exact(256, 256);
    let turned = [small.rotate90(), small.rotate180(), small.rotate270()];
    let mut looks = turned.iter().map(compute_dhash64_image).chain([compute_dhash64_image(&picture)]);
    Some(looks.any(|look| (look ^ other).count_ones() <= MAX_DISTANCE))
}

fn have_same_end(a: &Path, b: &Path) -> io::Result<bool> {
    let (mut a, mut b) = (File::open(a)?, File::open(b)?);
    let shortest = a.metadata()?.len().min(b.metadata()?.len());
    let length = (shortest / 2).min(COMPARED_END);
    let end = |file: &mut File| {
        file.seek(SeekFrom::End(-(length as i64)))?;
        let mut bytes = vec![0; length as usize];
        file.read_exact(&mut bytes).map(|()| bytes)
    };
    Ok(length > 0 && end(&mut a)? == end(&mut b)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::safe_file::temporary_sibling;
    use crate::test_pictures::picture;
    use image::DynamicImage;
    use std::fs;

    #[test]
    fn a_copy_is_told_from_the_photo_taken_just_after() {
        let folder = temporary_sibling(&std::env::temp_dir().join("small-picture"));
        fs::create_dir_all(&folder).unwrap();
        let small = |name: &str, picture: &DynamicImage| {
            let path = folder.join(name);
            picture.to_rgb8().save(&path).unwrap();
            SmallPicture::of(&path).unwrap()
        };
        let photo = picture(1);
        let original = small("a.png", &photo);
        let (width, height) = (photo.width(), photo.height());
        assert!(small("again.jpg", &photo).is_copy_of(&original));
        assert!(small("smaller.jpg", &photo.thumbnail(width / 2, height / 2)).is_copy_of(&original));
        assert!(small("lighter.jpg", &photo.brighten(12)).is_copy_of(&original));
        // The same points in another file are an exact copy. Saving a JPEG again changes them.
        assert!(small("same.bmp", &photo).is_exactly(&original));
        assert!(!small("again.jpg", &photo).is_exactly(&original));
        assert!(!small("turned.png", &photo.rotate90()).is_exactly(&original));
        // A hand that was not there.
        let mut moved = photo.to_rgb8();
        for (x, y) in (0..width / 8).flat_map(|x| (0..height / 8).map(move |y| (x, y))) {
            let point = moved.get_pixel_mut(width / 2 + x, height / 2 + y);
            point.0 = point.0.map(|value| 255 - value);
        }
        assert!(!small("moved.jpg", &moved.into()).is_copy_of(&original));
        assert!(!small("other.jpg", &picture(2)).is_copy_of(&original));
        assert!(SmallPicture::of(&folder.join("missing.jpg")).is_none());
        fs::remove_dir_all(&folder).unwrap();
    }

    #[test]
    fn an_edited_photo_is_the_same_and_another_one_is_not() {
        let folder = temporary_sibling(&std::env::temp_dir().join("same-picture"));
        fs::create_dir_all(&folder).unwrap();
        let save = |name: &str, picture: DynamicImage| {
            let path = folder.join(name);
            picture.to_rgb8().save(&path).unwrap();
            path
        };
        let photo = save("a.jpg", picture(1));
        for (name, edited) in [
            ("smaller.png", picture(1).thumbnail(200, 200)),
            ("lighter.jpg", picture(1).brighten(12)),
            ("turned.jpg", picture(1).rotate90()),
        ] {
            assert_eq!(compare(&photo, &save(name, edited)), Likeness::Same, "{name}");
        }
        assert_eq!(compare(&photo, &save("b.jpg", picture(2))), Likeness::Unclear);
        let text = |name: &str, content: &str| {
            fs::write(folder.join(name), content).unwrap();
            folder.join(name)
        };
        // Only the details at the start of the file changed.
        let (before, after) = (text("a.mov", "date 1 the same film"), text("b.mov", "a longer date the same film"));
        assert_eq!(compare(&before, &after), Likeness::Same);
        assert_eq!(compare(&before, &text("c.mov", "something else")), Likeness::Unknown);
        fs::remove_dir_all(&folder).unwrap();
    }
}
