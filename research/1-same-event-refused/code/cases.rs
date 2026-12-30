//! Runs find_events on prepared collections: the file CASES lists an index and its photos in order.
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use verso_core::photo_index::{find_events, PhotoIndex};

#[test]
fn run() {
    let text = std::fs::read_to_string(std::env::var("CASES").unwrap()).unwrap();
    let cases: Vec<serde_json::Value> = serde_json::from_str(&text).unwrap();
    let mut out = Vec::new();
    for case in cases {
        let index = PhotoIndex::new(PathBuf::from(case["index"].as_str().unwrap()));
        let known = index.known_metadata(&[Path::new(case["album"].as_str().unwrap())]).unwrap();
        let known: HashMap<String, _> = known.into_iter().map(|p| (p.file_path.clone(), p)).collect();
        // One folder, neutral names, and nothing that tells the day, except the dates the case gives.
        let photos: Vec<_> = case["photos"].as_array().unwrap().iter().enumerate().map(|(place, path)| {
            let mut photo = known[path.as_str().unwrap()].clone();
            photo.capture_date_raw = case["dates"].get(place).and_then(|date| date.as_str()).map(String::from);
            photo.gps = None;
            photo.relative_folder = "Scans".into();
            photo.filename = format!("{place:05}.jpg");
            photo
        }).collect();
        let start = std::time::Instant::now();
        let groups: Vec<_> = find_events(&index, &photos).unwrap().into_iter().map(|e| e.file_paths).collect();
        out.push(serde_json::json!({ "groups": groups, "ms": start.elapsed().as_millis() as u64 }));
    }
    std::fs::write(std::env::var("OUT").unwrap(), serde_json::to_string(&out).unwrap()).unwrap();
}
