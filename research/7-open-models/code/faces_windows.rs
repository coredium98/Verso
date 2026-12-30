//! Reads faces the way Verso does on Windows. FACES_IN has one path on each line.
//! FACES_OUT gets, for each face, the place of the photo in the list, the box and the numbers.
//! `detect_and_embed_faces` is made public in the copy that is measured. Nothing else changes.
use verso_core::ai_engine::detect_and_embed_faces;

#[test]
fn run() {
    let paths = std::fs::read_to_string(std::env::var("FACES_IN").unwrap()).unwrap();
    let mut out: Vec<f32> = Vec::new();
    for (number, path) in paths.lines().enumerate() {
        let picture = image::open(path).unwrap();
        let (w, h) = (f64::from(picture.width()), f64::from(picture.height()));
        for face in detect_and_embed_faces(&picture) {
            let place = [number as f64, face.x * w, face.y * h, face.width * w, face.height * h];
            out.extend(place.map(|value| value as f32));
            out.extend(&face.embedding);
        }
    }
    let bytes: Vec<u8> = out.iter().flat_map(|value| value.to_le_bytes()).collect();
    std::fs::write(std::env::var("FACES_OUT").unwrap(), bytes).unwrap();
}
