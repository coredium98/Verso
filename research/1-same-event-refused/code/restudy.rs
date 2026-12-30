//! Adds the look that older analyses miss.
use std::path::{Path, PathBuf};
use verso_core::photo_index::PhotoIndex;
#[test]
fn restudy() {
    let root = PathBuf::from(std::env::var("VERSO_WORK").unwrap());
    let works: Vec<PathBuf> = std::fs::read_dir(&root).unwrap().map(|e| e.unwrap().path()).collect();
    std::thread::scope(|s| for part in works.chunks(works.len().div_ceil(4)) { s.spawn(move || for work in part {
        for kind in ["Support", "Windows"] {
            let index = PhotoIndex::new(work.join(kind).join("verso-index.sqlite"));
            let photos = index.known_metadata(&[work.join("Album").as_path() as &Path]).unwrap();
            let paths: Vec<&str> = photos.iter().map(|p| p.file_path.as_str()).collect();
            for path in index.without_look(&paths).unwrap() { index.study_look(&path).unwrap(); }
        }
    }); });
}
