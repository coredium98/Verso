use super::*;
use crate::test_pictures::draw_face;
use image::{Rgb, RgbImage};

fn portrait(side: u32, middle: (f64, f64)) -> DynamicImage {
    let mut img = RgbImage::from_pixel(side, side, Rgb([112, 146, 172]));
    draw_face(&mut img, middle, f64::from(side) * 0.3, [222, 176, 148]);
    DynamicImage::ImageRgb8(img)
}

#[test]
fn finds_a_face_and_where_it_is() {
    let faces = read_faces(&portrait(400, (150.0, 220.0)));
    let [face] = &faces[..] else { panic!("{} faces", faces.len()) };
    // The middle of the face, not its corner.
    let middle = (face.x, face.y);
    assert!((middle.0 - 0.375).abs() < 0.05 && (middle.1 - 0.55).abs() < 0.08, "{middle:?}");
    assert!(face.width > 0.2 && face.height > 0.2, "{} x {}", face.width, face.height);
    assert_eq!(face.embedding.len(), 512);
    let length: f32 = face.embedding.iter().map(|value| value * value).sum();
    assert!((length - 1.0).abs() < 1e-3);

    let empty = DynamicImage::ImageRgb8(RgbImage::from_pixel(300, 200, Rgb([112, 146, 172])));
    assert_eq!(read_faces(&empty), []);
}

#[test]
fn knows_the_same_person_in_a_photo_of_another_size() {
    let [small, large] = [300, 1500].map(|side| {
        let middle = f64::from(side) / 2.0;
        read_faces(&portrait(side, (middle, middle))).remove(0).embedding
    });
    let likeness = crate::grouping::similarity(&small, &large);
    // What the app needs to offer a name.
    assert!(likeness > 0.44, "{likeness}");
}

#[test]
fn tells_which_way_is_up() {
    let photo = portrait(400, (200.0, 200.0));
    assert_eq!(rotation_to_upright(&photo), 0);
    assert_eq!(rotation_to_upright(&photo.rotate270()), 90);
    assert_eq!(rotation_to_upright(&photo.rotate90()), 270);
}

#[test]
fn straightens_a_face_that_is_already_at_its_place() {
    let mut picture = RgbImage::new(200, 150);
    for (x, y, pixel) in picture.enumerate_pixels_mut() {
        *pixel = Rgb([x as u8, y as u8, 7]);
    }
    let places = [[38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041]];
    let square = straighten(&picture, &places.map(|[x, y]| [x + 20.0, y + 10.0]));
    let at = |color: usize, x: usize, y: usize| square[(color * SIDE + y) * SIDE + x];
    for (x, y) in [(0, 0), (50, 30), (111, 111)] {
        let found = [at(0, x, y), at(1, x, y), at(2, x, y)];
        let expected = [x as f32 + 20.0, y as f32 + 10.0, 7.0];
        assert!(found.iter().zip(expected).all(|(a, b)| (a - b).abs() < 0.01), "{found:?}");
    }
    // Outside of the photo.
    let square = straighten(&picture, &places.map(|[x, y]| [x - 60.0, y]));
    assert_eq!(square[56 * SIDE + 10], 0.0);
}

#[test]
fn only_accepts_the_expected_file_as_a_model_of_the_person() {
    let folder = std::env::temp_dir().join(format!("verso-own-model-{}", std::process::id()));
    fs::create_dir_all(&folder).unwrap();
    let file = folder.join(OWN_FILE);
    assert_eq!(own_file_state(None), OwnFile::Absent);
    assert_eq!(own_file_state(Some(&file)), OwnFile::Absent);
    fs::write(&file, "something else").unwrap();
    assert_eq!(own_file_state(Some(&file)), OwnFile::Refused);
    // The right size is not enough.
    fs::File::create(&file).unwrap().set_len(OWN_FILE_SIZE).unwrap();
    assert_eq!(own_file_state(Some(&file)), OwnFile::Refused);
    fs::remove_dir_all(folder).unwrap();
}
