//! The groups of events of the app itself, with SigLIP 2. CASES lists collections, OUT gets their
//! groups. Each collection keeps its analysis of Windows, and receives what SigLIP 2 sees.
//! Copy it to `crates/verso-core/examples` to run it.
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use verso_core::metadata::MediaMetadataDTO;
use verso_core::photo_index::{find_events, PhotoIndex, SettingModel};

fn main() {
    let read = |name: &str| std::env::var(name).unwrap();
    let cases: Vec<Value> =
        serde_json::from_str(&std::fs::read_to_string(read("CASES")).unwrap()).unwrap();
    let mut out: Vec<Value> = Vec::new();
    for case in &cases {
        let index = PhotoIndex::new(PathBuf::from(case["index"].as_str().unwrap()));
        let album = Path::new(case["album"].as_str().unwrap());
        let known = index.known_metadata(&[album]).unwrap();
        let paths: Vec<&str> = known.iter().map(|photo| photo.file_path.as_str()).collect();
        for path in index.without_setting(SettingModel::Siglip2, &paths).unwrap() {
            index.study_setting(&path).unwrap();
        }
        let known: HashMap<String, MediaMetadataDTO> =
            known.into_iter().map(|photo| (photo.filename.clone(), photo)).collect();
        let mut number = HashMap::new();
        // One folder, neutral names, and nothing that tells the day.
        let photos: Vec<MediaMetadataDTO> = case["photos"].as_array().unwrap().iter().enumerate().map(|(place, file)| {
            let mut photo = known[file.as_str().unwrap()].clone();
            photo.capture_date_raw = None;
            photo.gps = None;
            photo.people = Vec::new();
            photo.face_regions = Vec::new();
            photo.relative_folder = "Scans".into();
            photo.filename = format!("{place:05}.jpg");
            number.insert(photo.file_path.clone(), place);
            photo
        }).collect();
        let found = find_events(&index, &photos).unwrap();
        let groups = found.groups.iter().map(|group| group.file_paths.iter().map(|path| number[path]).collect());
        out.push(json!({ "groups": groups.collect::<Vec<Vec<usize>>>(), "silent": !found.unclear_folders.is_empty() }));
    }
    std::fs::write(read("OUT"), json!(out).to_string()).unwrap();
}
