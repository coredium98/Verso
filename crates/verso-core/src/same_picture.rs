//! Tells an edited photo from another photo, whatever their names are.

use crate::ai_engine::compute_dhash64_image;
use crate::metadata::{capture_date, is_only_in_cloud};
use crate::naming::is_camera_raw;
use crate::thumbnails::open_upright;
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
    use image::{DynamicImage, Rgb, RgbImage};
    use std::fs;

    fn picture(seed: u32) -> DynamicImage {
        let shade = |x: u32, y: u32| ((x / 40 * 37 + y / 45 * 91 + seed * 53) * (seed + 7) % 251) as u8;
        DynamicImage::ImageRgb8(RgbImage::from_fn(360, 360, |x, y| Rgb([shade(x, y); 3])))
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
