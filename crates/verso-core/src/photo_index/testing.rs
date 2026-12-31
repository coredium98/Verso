//! Shared by the tests of the photo index.

use super::{DetectedFace, PhotoAnalysis, PhotoIndex, PhotoScan, PhotoStamp};
use crate::metadata::{FaceRegion, MediaMetadataDTO};
use crate::naming::MediaKind;
use std::fs;
use std::path::PathBuf;

pub const MODEL: &str = "arcface-r100-ane";

/// Index in its own folder, removed at the end of the test.
pub struct TestIndex {
    pub folder: PathBuf,
    pub index: PhotoIndex,
}

impl TestIndex {
    pub fn new() -> Self {
        let folder = crate::safe_file::temporary_sibling(&std::env::temp_dir().join("index"));
        let index = PhotoIndex::new(folder.join("verso-index.sqlite"));
        Self { folder, index }
    }

    /// Same file, as if Verso had been restarted.
    pub fn reopen(&mut self) {
        self.index = PhotoIndex::new(self.folder.join("verso-index.sqlite"));
    }

    pub fn save(&self, path: &str, scan: PhotoScan, faces: Vec<DetectedFace>) {
        let photo = PhotoStamp::from(&photo(path));
        let analysis = PhotoAnalysis { photo, scan, faces, look: None, setting: None };
        self.index.save(MODEL, &[analysis]).unwrap();
    }
}

impl Drop for TestIndex {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.folder);
    }
}

/// Photo in the folder `/album`.
pub fn photo(path: &str) -> MediaMetadataDTO {
    let (folder, filename) = path.rsplit_once('/').unwrap_or(("", path));
    MediaMetadataDTO {
        file_path: path.to_string(),
        filename: filename.to_string(),
        media_kind: MediaKind::Photo,
        file_size_bytes: 1024,
        pixel_width: Some(800),
        pixel_height: Some(600),
        capture_date_raw: None,
        camera_make: None,
        camera_model: None,
        gps: None,
        city: None,
        state: None,
        country: None,
        sublocation: None,
        caption: None,
        rating: None,
        people: Vec::new(),
        face_regions: Vec::new(),
        relative_folder: folder.trim_start_matches("/album").trim_matches('/').to_string(),
        modified_at_unix_ms: 1_700_000_000_000,
        is_cloud_evicted: false,
        metadata_loaded: true,
    }
}

pub fn face(x: f64, embedding: &[f32]) -> DetectedFace {
    DetectedFace {
        x,
        y: 0.4,
        width: 0.15,
        height: 0.15,
        embedding: crate::grouping::l2_normalize(embedding),
    }
}

/// The photo, once the person at `x` was named.
pub fn named(path: &str, x: f64, name: &str) -> MediaMetadataDTO {
    let region = FaceRegion {
        name: name.to_string(),
        ..face(x, &[]).region(path, 0, "manual")
    };
    MediaMetadataDTO {
        face_regions: vec![region],
        ..photo(path)
    }
}
