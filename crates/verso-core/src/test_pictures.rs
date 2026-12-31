//! Made-up photos for the tests.

use image::{DynamicImage, ImageFormat, Rgb, RgbImage};
use std::io::Cursor;
use std::path::Path;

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

/// A drawn face. `width` is the one of the head.
pub fn draw_face(img: &mut RgbImage, middle: (f64, f64), width: f64, skin: [u8; 3]) {
    let mut oval = |x: f64, y: f64, wide: f64, high: f64, color: [u8; 3]| {
        let (x, y) = (middle.0 + x * width, middle.1 + y * width);
        for (column, row, pixel) in img.enumerate_pixels_mut() {
            let across = (f64::from(column) - x) / (wide * width);
            let down = (f64::from(row) - y) / (high * width);
            if across * across + down * down <= 1.0 {
                *pixel = Rgb(color);
            }
        }
    };
    let darker = skin.map(|value| (f64::from(value) * 0.72) as u8);
    oval(0.0, -0.12, 0.56, 0.68, [58, 40, 30]);
    oval(0.0, 0.0, 0.5, 0.64, skin);
    for side in [-1.0, 1.0] {
        oval(side * 0.2, -0.2, 0.11, 0.022, [52, 36, 28]);
        oval(side * 0.2, -0.09, 0.085, 0.045, [246, 244, 240]);
        oval(side * 0.2, -0.09, 0.042, 0.043, [48, 34, 26]);
        oval(side * 0.05, 0.14, 0.03, 0.018, darker);
    }
    oval(0.0, 0.08, 0.035, 0.1, darker);
    oval(0.0, 0.31, 0.16, 0.045, [168, 72, 70]);
}

/// A picture of 240 pixels with one drawn face.
pub fn save_portrait(path: &Path, background: [u8; 3]) {
    let mut img = RgbImage::from_pixel(240, 240, Rgb(background));
    draw_face(&mut img, (120.0, 125.0), 80.0, [222, 176, 148]);
    img.save(path).unwrap();
}
