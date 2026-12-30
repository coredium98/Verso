//! Reads photos with the code of the app, to compare its answers with those of the study.
//! Copy it to `crates/verso-core/examples`, then:
//! `cargo run --release -p verso-core --example app_faces list.txt out.bin [turn]`
//! One photo per line. Each face takes 517 numbers: photo, left, top, width, height, then the 512
//! of the person. With `turn`: photo, then the rotation that the app offers for the photo as it
//! is, turned left and turned right.

use std::io::Write;
use verso_core::ai_engine::analyze_photo;
use verso_core::local_faces::{face_model, read_faces};
use verso_core::photo_index::PhotoStamp;

fn main() {
    let arguments: Vec<String> = std::env::args().skip(1).collect();
    let list = std::fs::read_to_string(&arguments[0]).unwrap();
    let mut out = std::io::BufWriter::new(std::fs::File::create(&arguments[1]).unwrap());
    let mut write = |values: &[f32]| values.iter().for_each(|v| out.write_all(&v.to_le_bytes()).unwrap());
    println!("{:?}", face_model());
    let start = std::time::Instant::now();
    let mut faces = 0;
    for (number, path) in list.lines().enumerate() {
        let picture = verso_core::thumbnails::open_upright(path.as_ref()).unwrap();
        if arguments.len() > 2 {
            let turned = [picture.clone(), picture.rotate270(), picture.rotate90()];
            let answers = turned.map(|picture| {
                let file = std::env::temp_dir().join(format!("verso-turn-{}.png", std::process::id()));
                picture.thumbnail(1000, 1000).save(&file).unwrap();
                let path = file.to_string_lossy().to_string();
                let photo = analyze_photo(PhotoStamp { path, file_size: 1, modified_ms: 1 }).unwrap();
                std::fs::remove_file(file).unwrap();
                photo.scan.rotation_deg as f32
            });
            write(&[number as f32]);
            write(&answers);
            continue;
        }
        let size = [picture.width() as f64, picture.height() as f64];
        for face in read_faces(&picture) {
            faces += 1;
            let place = [face.x * size[0], face.y * size[1], face.width * size[0], face.height * size[1]];
            write(&[number as f32]);
            write(&place.map(|v| v as f32));
            write(&face.embedding);
        }
    }
    println!("{faces} faces in {:.1} s", start.elapsed().as_secs_f64());
}
