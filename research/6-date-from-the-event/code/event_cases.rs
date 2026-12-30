//! Asks when each undated photo was taken. CASES lists collections, OUT gets one period for each photo.
//! Copy it to `crates/verso-core/tests` of the version to measure.
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use verso_core::metadata::MediaMetadataDTO;
use verso_core::photo_index::{estimate_date, PhotoIndex};

#[test]
fn run() {
    let text = std::fs::read_to_string(std::env::var("CASES").unwrap()).unwrap();
    let cases: Vec<Value> = serde_json::from_str(&text).unwrap();
    let out = Mutex::new(vec![Value::Null; cases.len()]);
    let next = AtomicUsize::new(0);
    std::thread::scope(|scope| for _ in 0..8 {
        scope.spawn(|| while let Some((at, case)) = {
            let at = next.fetch_add(1, Ordering::Relaxed);
            cases.get(at).map(|case| (at, case))
        } {
            let index = PhotoIndex::new(PathBuf::from(case["index"].as_str().unwrap()));
            let album = Path::new(case["album"].as_str().unwrap());
            let known: HashMap<String, MediaMetadataDTO> = index
                .known_metadata(&[album]).unwrap().into_iter()
                .map(|photo| (photo.filename.clone(), photo)).collect();
            // One folder, neutral names, and nothing that tells the day, except the dates of the case.
            let photos: Vec<MediaMetadataDTO> = case["photos"].as_array().unwrap().iter().enumerate().map(|(place, shown)| {
                let mut photo = known[shown["file"].as_str().unwrap()].clone();
                photo.capture_date_raw = shown["date"].as_str().map(String::from);
                photo.gps = None;
                photo.people = Vec::new();
                photo.face_regions = Vec::new();
                photo.relative_folder = "Scans".into();
                photo.filename = format!("{place:05}.jpg");
                photo
            }).collect();
            let found: Vec<Value> = photos.iter().map(|photo| {
                if photo.capture_date_raw.is_some() { return Value::Null }
                let found = estimate_date(&index, &photo.file_path, &photos, &Default::default(), 2026).unwrap().unwrap();
                json!(found.period.map(|p| {
                    let kinds: Vec<Value> = found.clues.iter().map(|clue| json!(clue.kind)).collect();
                    json!([p.earliest_year, p.latest_year, p.best_year, kinds])
                }))
            }).collect();
            out.lock().unwrap()[at] = json!(found);
        });
    });
    std::fs::write(std::env::var("OUT").unwrap(), json!(&*out.lock().unwrap()).to_string()).unwrap();
}
