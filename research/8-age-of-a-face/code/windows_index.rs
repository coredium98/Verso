//! Analyzes the albums the way Windows does since 1.37.0, in an index of its own.
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::atomic::{AtomicUsize, Ordering};
use verso_core::ai_engine::analyze_photo;
use verso_core::photo_index::{PhotoIndex, PhotoStamp};

#[test]
fn index() {
    let root = PathBuf::from(std::env::var("VERSO_WORK").unwrap());
    let mut works: Vec<PathBuf> = std::fs::read_dir(&root).unwrap().map(|e| e.unwrap().path()).collect();
    works.sort();
    for work in works {
        let mac = PhotoIndex::new(work.join("Support/verso-index.sqlite"));
        let file = work.join("Windows/verso-index.sqlite");
        if file.exists() { continue; }
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        let photos = mac.known_metadata(&[work.join("Album").as_path() as &Path]).unwrap();
        // An album reached through a link has other paths than the index, and would look empty.
        let files = std::fs::read_dir(work.join("Album/Photos")).unwrap().count();
        assert_eq!(photos.len(), files, "{} is not read completely", work.display());
        let (next, done) = (AtomicUsize::new(0), Mutex::new(Vec::new()));
        std::thread::scope(|s| for _ in 0..5 { s.spawn(|| while let Some(p) = photos.get(next.fetch_add(1, Ordering::Relaxed)) {
            let stat = std::fs::metadata(&p.file_path).unwrap();
            let ms = stat.modified().unwrap().duration_since(std::time::UNIX_EPOCH).unwrap().as_millis() as i64;
            let stamp = PhotoStamp { path: p.file_path.clone(), file_size: stat.len(), modified_ms: ms };
            let found = analyze_photo(stamp).unwrap();
            done.lock().unwrap().push(found);
        }); });
        let mut done = done.into_inner().unwrap();
        done.sort_by(|a, b| a.photo.path.cmp(&b.photo.path));
        let index = PhotoIndex::new(file);
        index.save(verso_core::local_faces::face_model().id, &done).unwrap();
        index.save_metadata(&photos).unwrap();
        println!("WINDOWS {} {} {}", verso_core::local_faces::face_model().id, work.file_name().unwrap().to_string_lossy(), done.len());
    }
}
