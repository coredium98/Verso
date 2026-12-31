//! The groups of events when most photos of a folder have a date. CASES lists collections, OUT gets their groups.
//! Copy it to `crates/verso-core/tests` of the version to measure.
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use verso_core::metadata::MediaMetadataDTO;
use verso_core::photo_index::{find_events, PhotoIndex};

#[test]
fn run() {
    let text = std::fs::read_to_string(std::env::var("CASES").unwrap()).unwrap();
    let cases: Vec<Value> = serde_json::from_str(&text).unwrap();
    let out: Vec<Value> = cases.iter().map(|case| {
        let index = PhotoIndex::new(PathBuf::from(case["index"].as_str().unwrap()));
        let album = Path::new(case["album"].as_str().unwrap());
        let known: HashMap<String, MediaMetadataDTO> = index
            .known_metadata(&[album]).unwrap().into_iter()
            .map(|photo| (photo.filename.clone(), photo)).collect();
        let mut number = HashMap::new();
        // One folder, neutral names, and nothing that tells the day.
        let photos: Vec<MediaMetadataDTO> = case["photos"].as_array().unwrap().iter().enumerate().map(|(place, listed)| {
            let mut photo = known[listed["file"].as_str().unwrap()].clone();
            photo.capture_date_raw = listed["date"].as_str().map(Into::into);
            photo.gps = None;
            photo.people = Vec::new();
            photo.face_regions = Vec::new();
            photo.relative_folder = "Scans".into();
            photo.filename = format!("{place:05}.jpg");
            number.insert(photo.file_path.clone(), place);
            photo
        }).collect();
        let found = find_events(&index, &photos).unwrap();
        json!(found.groups.iter().map(|group| group.file_paths.iter().map(|path| number[path]).collect()).collect::<Vec<Vec<usize>>>())
    }).collect();
    std::fs::write(std::env::var("OUT").unwrap(), json!(out).to_string()).unwrap();
}
