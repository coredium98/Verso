//! Turns, scales and moves a face so that its eyes, nose and mouth are where the models of people
//! expect them.

use image::RgbImage;

/// Side of the square that the models of people read.
pub const SIDE: usize = 112;

const PLACES: [[f64; 2]; 5] =
    [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];

/// Red, then green, then blue, each from 0 to 255. What is outside of the photo is black.
pub fn straighten(picture: &RgbImage, points: &[[f64; 2]; 5]) -> Vec<f32> {
    let middle = |points: &[[f64; 2]; 5]| {
        [0, 1].map(|k| points.iter().map(|point| point[k]).sum::<f64>() / 5.0)
    };
    let (from, to) = (middle(points), middle(&PLACES));
    // From the square to the photo: the turn and the scale with the least error on the five points.
    let (mut along, mut across, mut size) = (0.0, 0.0, 0.0);
    for (point, place) in points.iter().zip(&PLACES) {
        let (a, b) = ([point[0] - from[0], point[1] - from[1]], [place[0] - to[0], place[1] - to[1]]);
        along += a[0] * b[0] + a[1] * b[1];
        across += a[0] * b[1] - a[1] * b[0];
        size += a[0] * a[0] + a[1] * a[1];
    }
    let (along, across) = (along / size, across / size);
    let scale = along.hypot(across);
    let mut square = vec![0.0; SIDE * SIDE * 3];
    if !scale.is_finite() || scale <= 0.0 {
        return square;
    }
    let (cos, sin) = (along / scale / scale, across / scale / scale);

    // A face much larger than the square is reduced first, or some of its pixels would be lost.
    let block = ((1.0 / scale / 1.5) as u32).max(1);
    let (width, height) = (picture.width().div_ceil(block), picture.height().div_ceil(block));
    for row in 0..SIDE {
        for column in 0..SIDE {
            let (x, y) = (column as f64 + 0.5 - to[0], row as f64 + 0.5 - to[1]);
            let x_in = (cos * x + sin * y + from[0]) / f64::from(block);
            let y_in = (cos * y - sin * x + from[1]) / f64::from(block);
            if !(0.0..f64::from(width)).contains(&x_in) || !(0.0..f64::from(height)).contains(&y_in) {
                continue;
            }
            let (left, top) = ((x_in - 0.5).floor(), (y_in - 0.5).floor());
            let (right_share, bottom_share) = (x_in - 0.5 - left, y_in - 0.5 - top);
            for (down, vertical) in [(0.0, 1.0 - bottom_share), (1.0, bottom_share)] {
                for (over, horizontal) in [(0.0, 1.0 - right_share), (1.0, right_share)] {
                    let color = average(
                        picture,
                        (left + over).clamp(0.0, f64::from(width - 1)) as u32 * block,
                        (top + down).clamp(0.0, f64::from(height - 1)) as u32 * block,
                        block,
                    );
                    for (k, value) in color.iter().enumerate() {
                        square[(k * SIDE + row) * SIDE + column] += (value * vertical * horizontal) as f32;
                    }
                }
            }
        }
    }
    square
}

/// Average color of a square block of pixels, cut at the edges of the picture.
fn average(picture: &RgbImage, left: u32, top: u32, side: u32) -> [f64; 3] {
    let (right, bottom) = ((left + side).min(picture.width()), (top + side).min(picture.height()));
    let mut sum = [0u32; 3];
    for y in top..bottom {
        for x in left..right {
            for (total, value) in sum.iter_mut().zip(picture.get_pixel(x, y).0) {
                *total += u32::from(value);
            }
        }
    }
    let count = f64::from((right - left) * (bottom - top));
    sum.map(|total| f64::from(total) / count)
}
