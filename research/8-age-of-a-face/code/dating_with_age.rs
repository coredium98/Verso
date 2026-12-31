//! Runs estimate_date on prepared libraries, with and without the age of the face.
//! Copy it to `crates/verso-core/tests` of a copy of the core that has the clue `AGE` (`age_clue.patch`).
//! The file CASES lists the photos, and OUT gets two periods for each case: today, then with the age.
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use verso_core::metadata::{FaceRegion, MediaMetadataDTO};
use verso_core::photo_index::{estimate_date, Lives, PhotoIndex, AGE};

#[test]
fn run() {
    let text = std::fs::read_to_string(std::env::var("CASES").unwrap()).unwrap();
    let all: serde_json::Value = serde_json::from_str(&text).unwrap();
    let index = PhotoIndex::new(PathBuf::from(all["index"].as_str().unwrap()));
    let known = index.known_metadata(&[Path::new(all["album"].as_str().unwrap())]).unwrap();
    let known: HashMap<String, MediaMetadataDTO> = known.into_iter().map(|p| (p.file_path.clone(), p)).collect();
    let cases = all["cases"].as_array().unwrap();
    let next = std::sync::atomic::AtomicUsize::new(0);
    let out = std::sync::Mutex::new(vec![serde_json::Value::Null; cases.len()]);
    std::thread::scope(|scope| for _ in 0..6 { scope.spawn(|| while let Some((at, case)) = {
        let at = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed); cases.get(at).map(|case| (at, case))
    } {
        let photos: Vec<MediaMetadataDTO> = case["photos"].as_array().unwrap().iter().map(|p| {
            let mut photo = known[p["path"].as_str().unwrap()].clone();
            let name = p["name"].as_str().unwrap().to_string();
            photo.capture_date_raw = p["year"].as_i64().map(|year| format!("{year}:06:15 10:00:00"));
            photo.gps = None;
            photo.relative_folder = String::new();
            photo.people = vec![name.clone()];
            photo.face_regions = p["face"].as_array().map(|f| {
                let at = |k: usize| f[k].as_f64().unwrap();
                vec![FaceRegion { id: "1".into(), name, x: at(0), y: at(1), width: at(2), height: at(3), source: "xmp".into() }]
            }).unwrap_or_default();
            photo
        }).collect();
        let lives = Lives { births: serde_json::from_value(case["births"].clone()).unwrap(), ..Default::default() };
        let target = case["target"].as_str().unwrap();
        let ask = |age: Option<(i32, Vec<f64>)>| {
            AGE.with(|a| *a.borrow_mut() = age);
            serde_json::to_value(estimate_date(&index, target, &photos, &lives, 2026).unwrap().unwrap().period).unwrap()
        };
        let mut found = vec![ask(None)];
        for age in case["ages"].as_array().unwrap() {
            found.push(ask(serde_json::from_value(age.clone()).unwrap()));
        }
        out.lock().unwrap()[at] = found.into();
    }); });
    std::fs::write(std::env::var("OUT").unwrap(), serde_json::to_string(&*out.lock().unwrap()).unwrap()).unwrap();
}
