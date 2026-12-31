//! Background analysis of the photos of every watched folder, one at a time.

use crate::ai_engine::analyze_photo;
use crate::local_faces::face_model;
use crate::local_scenes::can_read_settings;
use crate::metadata::{list_media, fast_media_summary, MediaMetadataDTO};
use crate::naming::MediaKind;
use crate::photo_index::{PhotoIndex, PhotoStamp, SettingModel};
use serde::Serialize;
use std::collections::HashSet;
use std::panic::catch_unwind;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

/// Leaves time for the interface between two photos.
const PAUSE_BETWEEN_PHOTOS: Duration = Duration::from_millis(12);

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexingProgress {
    pub is_indexing: bool,
    pub is_paused: bool,
    pub processed_count: usize,
    pub total_count: usize,
    pub current_filename: Option<String>,
}

pub type ProgressListener = Arc<dyn Fn(IndexingProgress) + Send + Sync>;

/// What was not looked at yet in a photo.
#[derive(Clone, Copy)]
enum Missing {
    Everything,
    /// An earlier version of Verso did the rest.
    Look,
    Setting,
    Text,
}

pub struct PhotoIndexer {
    pub index: Arc<PhotoIndex>,
    progress: Mutex<IndexingProgress>,
    listener: Mutex<Option<ProgressListener>>,
    running: AtomicBool,
    /// Set when the folders changed. A running pass stops and starts over with the new ones.
    requested: AtomicBool,
    /// Counts the resets. An analysis started before a reset must not be saved after it.
    resets: Mutex<u64>,
}

impl PhotoIndexer {
    pub fn new(index: Arc<PhotoIndex>) -> Self {
        Self {
            index,
            progress: Mutex::default(),
            listener: Mutex::default(),
            running: AtomicBool::new(false),
            requested: AtomicBool::new(false),
            resets: Mutex::default(),
        }
    }

    pub fn set_listener(&self, listener: ProgressListener) {
        *lock(&self.listener) = Some(listener);
    }

    pub fn has_listener(&self) -> bool {
        lock(&self.listener).is_some()
    }

    pub fn progress(&self) -> IndexingProgress {
        lock(&self.progress).clone()
    }

    pub fn set_paused(&self, paused: bool) -> IndexingProgress {
        self.report(|progress| {
            progress.is_paused = paused;
            if paused {
                progress.is_indexing = false;
                progress.current_filename = None;
            }
        })
    }

    /// Analyzes what is missing on a background thread, unless the person paused it.
    pub fn start(self: &Arc<Self>, folders: impl Fn() -> Vec<PathBuf> + Send + 'static) {
        if self.progress().is_paused {
            return;
        }
        self.requested.store(true, Ordering::SeqCst);
        if self.running.swap(true, Ordering::SeqCst) {
            return;
        }
        let indexer = Arc::clone(self);
        let work = move || loop {
            while indexer.requested.swap(false, Ordering::SeqCst) {
                indexer.run(&folders(), PAUSE_BETWEEN_PHOTOS);
            }
            indexer.running.store(false, Ordering::SeqCst);
            // A request made just before this line did not start a thread.
            if !indexer.requested.load(Ordering::SeqCst)
                || indexer.running.swap(true, Ordering::SeqCst)
            {
                break;
            }
        };
        let thread = std::thread::Builder::new().name("verso-photo-indexer".into());
        if thread.spawn(work).is_err() {
            self.running.store(false, Ordering::SeqCst);
        }
    }

    /// One complete pass over `folders`, on this thread.
    pub fn run(&self, folders: &[PathBuf], pause: Duration) {
        if let Err(error) = self.run_pass(folders, pause) {
            eprintln!("Photo analysis stopped: {error}");
        }
        self.report(|progress| {
            progress.is_indexing = false;
            progress.current_filename = None;
        });
    }

    fn run_pass(&self, folders: &[PathBuf], pause: Duration) -> Result<(), String> {
        let mut seen = HashSet::new();
        let mut photos: Vec<MediaMetadataDTO> = Vec::new();
        for folder in folders.iter().filter(|folder| folder.is_dir()) {
            let items: Vec<MediaMetadataDTO> = list_media(folder, folder, true)
                .into_iter()
                .filter_map(|(path, relative_folder)| fast_media_summary(&path, relative_folder))
                .collect();
            let existing: Vec<&str> = items.iter().map(|item| item.file_path.as_str()).collect();
            self.index.forget_missing(folder, &existing)?;
            photos.extend(items.into_iter().filter(|item| {
                item.media_kind == MediaKind::Photo
                    && !item.is_cloud_evicted
                    && seen.insert(item.file_path.clone())
            }));
        }

        let pending = self.pending(&photos)?;
        let total = photos.len();
        let already_done = total - pending.len();
        for (position, &(photo, missing)) in pending.iter().enumerate() {
            let progress = self.progress();
            if progress.is_paused || self.requested.load(Ordering::SeqCst) {
                return Ok(());
            }
            self.report(|progress| {
                progress.is_indexing = true;
                progress.processed_count = already_done + position;
                progress.total_count = total;
                progress.current_filename = Some(photo.filename.clone());
            });
            self.analyze_one(photo, missing)?;
            std::thread::sleep(pause);
        }
        self.report(|progress| {
            progress.processed_count = total;
            progress.total_count = total;
        });
        Ok(())
    }

    /// Deletes everything the analysis found, even when a photo is being analyzed.
    pub fn clear(&self) -> Result<(), String> {
        let mut resets = lock(&self.resets);
        *resets += 1;
        self.index.clear()
    }

    /// Analyzes what is missing among `photos` before it returns.
    pub fn analyze_now(&self, photos: &[MediaMetadataDTO]) -> Result<(), String> {
        let mut pending = self.pending(photos)?.into_iter();
        pending.try_for_each(|(photo, missing)| self.analyze_one(photo, missing))
    }

    fn pending<'a>(
        &self,
        photos: &'a [MediaMetadataDTO],
    ) -> Result<Vec<(&'a MediaMetadataDTO, Missing)>, String> {
        let local: Vec<&MediaMetadataDTO> = photos
            .iter()
            .filter(|photo| photo.media_kind == MediaKind::Photo && !photo.is_cloud_evicted)
            .collect();
        let stamps: Vec<PhotoStamp> = local.iter().map(|photo| PhotoStamp::from(*photo)).collect();
        let outdated = self.index.outdated(face_model().id, &stamps)?;
        let outdated: HashSet<String> = outdated.into_iter().collect();
        let paths: Vec<&str> = local.iter().map(|photo| photo.file_path.as_str()).collect();
        let without_look: HashSet<String> = self.index.without_look(&paths)?.into_iter().collect();
        let without_setting: HashSet<String> = match can_read_settings() {
            true => self.index.without_setting(SettingModel::Siglip2, &paths)?.into_iter().collect(),
            false => HashSet::new(),
        };
        let without_text: HashSet<String> = self.index.without_text(&paths)?.into_iter().collect();
        let missing = |photo: &MediaMetadataDTO| match &photo.file_path {
            path if outdated.contains(path) => Some(Missing::Everything),
            path if without_look.contains(path) => Some(Missing::Look),
            path if without_setting.contains(path) => Some(Missing::Setting),
            path if without_text.contains(path) => Some(Missing::Text),
            _ => None,
        };
        Ok(local.into_iter().filter_map(|photo| Some((photo, missing(photo)?))).collect())
    }

    fn analyze_one(&self, photo: &MediaMetadataDTO, missing: Missing) -> Result<(), String> {
        match missing {
            Missing::Look => return self.index.study_look(&photo.file_path),
            Missing::Setting => return self.index.study_setting(&photo.file_path),
            Missing::Text => return self.index.study_text(&photo.file_path),
            Missing::Everything => {}
        }
        let photo = PhotoStamp::from(photo);
        let model = face_model().id;
        let resets_before = *lock(&self.resets);
        // One unusual picture must not stop the analysis of all the others.
        let Ok(Some(analysis)) = catch_unwind(|| analyze_photo(photo)) else {
            return Ok(());
        };
        let resets = lock(&self.resets);
        if *resets != resets_before {
            return Ok(());
        }
        self.index.save(model, &[analysis])
    }

    fn report(&self, change: impl FnOnce(&mut IndexingProgress)) -> IndexingProgress {
        let progress = {
            let mut progress = lock(&self.progress);
            change(&mut progress);
            progress.clone()
        };
        let listener = lock(&self.listener).clone();
        if let Some(listener) = listener {
            listener(progress.clone());
        }
        progress
    }
}

fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, RgbImage};
    use std::fs;
    use std::path::Path;
    use std::time::Instant;

    struct Library(PathBuf);

    impl Library {
        fn new() -> Self {
            let folder = crate::safe_file::temporary_sibling(&std::env::temp_dir().join("library"));
            fs::create_dir_all(&folder).unwrap();
            Self(folder)
        }

        fn add(&self, folder: &str, count: u8) -> PathBuf {
            let folder = self.0.join(folder);
            fs::create_dir_all(&folder).unwrap();
            for number in 0..count {
                let color = |x: u32, y: u32| Rgb([(x * 4) as u8, (y * 4) as u8, number * 30]);
                let picture = RgbImage::from_fn(64, 64, color);
                picture.save(folder.join(format!("{number}.png"))).unwrap();
            }
            folder
        }

        fn indexer(&self) -> Arc<PhotoIndexer> {
            Arc::new(PhotoIndexer::new(Arc::new(PhotoIndex::new(self.0.join("index.sqlite")))))
        }
    }

    impl Drop for Library {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn indexed_photos(indexer: &PhotoIndexer) -> usize {
        indexer.index.stats(face_model().id).unwrap().indexed_photo_count
    }

    fn wait_for_photos(indexer: &PhotoIndexer, count: usize) {
        let start = Instant::now();
        while indexed_photos(indexer) != count || indexer.progress().is_indexing {
            assert!(start.elapsed() < Duration::from_secs(30), "{:?}", indexer.progress());
            std::thread::sleep(Duration::from_millis(5));
        }
    }

    #[test]
    fn analyzes_new_photos_and_forgets_deleted_ones() {
        let library = Library::new();
        let folder = library.add("album", 3);
        fs::write(folder.join("broken.png"), "not a picture").unwrap();
        let indexer = library.indexer();

        // The same folder twice does not count the photos twice.
        indexer.run(&[folder.clone(), folder.clone()], Duration::ZERO);
        assert_eq!(indexed_photos(&indexer), 3);
        let progress = indexer.progress();
        assert_eq!((progress.processed_count, progress.total_count), (4, 4));
        assert!(!progress.is_indexing);

        fs::remove_file(folder.join("0.png")).unwrap();
        indexer.run(&[folder.clone(), Path::new("/not/connected").into()], Duration::ZERO);
        assert_eq!(indexed_photos(&indexer), 2);
    }

    #[test]
    fn analyzes_a_folder_added_during_a_pass() {
        let library = Library::new();
        let folders = Arc::new(Mutex::new(vec![library.add("first", 4)]));
        let indexer = library.indexer();
        let start = |indexer: &Arc<PhotoIndexer>| {
            let folders = Arc::clone(&folders);
            indexer.start(move || lock(&folders).clone());
        };

        indexer.set_paused(true);
        start(&indexer);
        assert!(!indexer.running.load(Ordering::SeqCst));

        indexer.set_paused(false);
        start(&indexer);
        lock(&folders).push(library.add("second", 2));
        start(&indexer);
        wait_for_photos(&indexer, 6);
    }

    #[test]
    fn saves_nothing_after_a_reset() {
        let library = Library::new();
        let folder = library.add("album", 8);
        let indexer = library.indexer();
        let running = Arc::clone(&indexer);
        indexer.start(move || vec![folder.clone()]);
        let start = Instant::now();
        while indexed_photos(&running) < 2 {
            assert!(start.elapsed() < Duration::from_secs(30));
            std::thread::yield_now();
        }

        indexer.set_paused(true);
        indexer.clear().unwrap();
        while indexer.running.load(Ordering::SeqCst) {
            std::thread::sleep(Duration::from_millis(2));
        }
        assert_eq!(indexed_photos(&indexer), 0);
    }
}
