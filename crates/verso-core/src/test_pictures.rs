//! Made-up photos for the tests.

use image::{DynamicImage, ImageFormat, Rgb, RgbImage};
use std::io::Cursor;

/// A picture that its `seed` makes different from the others.
pub fn picture(seed: u32) -> DynamicImage {
    let shade = |x: u32, y: u32| ((x / 40 * 37 + y / 45 * 91 + seed * 53) * (seed + 7) % 251) as u8;
    let picture = RgbImage::from_fn(360, 360, |x, y| Rgb([shade(x, y); 3]));
    DynamicImage::ImageRgb8(picture)
}

/// A JPEG with the date that a camera wrote.
pub fn photo(seed: u32, date: &str) -> Vec<u8> {
    let mut jpeg = Cursor::new(Vec::new());
    picture(seed).write_to(&mut jpeg, ImageFormat::Jpeg).unwrap();
    // One tag that leads to the details, and one detail: the date.
    let mut exif = b"Exif\0\0II*\0\x08\0\0\0\x01\0\x69\x87\x04\0\x01\0\0\0\x1a\0\0\0\0\0\0\0".to_vec();
    exif.extend(b"\x01\0\x03\x90\x02\0\x14\0\0\0\x2c\0\0\0\0\0\0\0");
    exif.extend(date.as_bytes());
    exif.push(0);
    let length = u16::try_from(exif.len() + 2).unwrap().to_be_bytes();
    let jpeg = jpeg.into_inner();
    [&jpeg[..2], &[0xff, 0xe1], &length[..], &exif[..], &jpeg[2..]].concat()
}
