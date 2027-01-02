//! Reads and edits photos, and keeps everything Verso knows about them in step.
//!
//! Both apps go through this module, so an edit, a rotation or a rename never leaves the photo
//! index or the undo history behind.

use crate::crop::Framing;
use crate::metadata::{fast_media_summary, read_header, MediaMetadataDTO};
use crate::naming::MediaKind;
use crate::metadata_engine::{
    changed_paths, ExifToolCommand, FileOutcome, MetadataEdit, MetadataEngine,
};
use crate::photo_index::PhotoIndex;
use crate::safe_file::is_held_by_a_writer;
use crate::sidecar;
use crate::thumbnails::color_profile;
use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageEncoder};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

const JPEG_QUALITY: u8 = 92;

pub struct PhotoLibrary {
    pub index: Arc<PhotoIndex>,
    metadata: MetadataEngine,
}

/// The index only avoids work: without it, photos are read and analyzed again. A problem with it
/// must never stop an edit.
impl PhotoLibrary {
    pub fn new(
        exiftool: Option<ExifToolCommand>,
        undo_directory: PathBuf,
        index_file: PathBuf,
    ) -> Self {
        Self {
            index: Arc::new(PhotoIndex::new(index_file)),
            metadata: MetadataEngine::new(exiftool, undo_directory),
        }
    }

    /// What is already known about these files, with their folder. No file is opened.
    pub fn recall(&self, files: Vec<(PathBuf, String)>) -> Vec<MediaMetadataDTO> {
        let mut items: Vec<MediaMetadataDTO> = files
            .into_iter()
            .filter_map(|(path, relative_folder)| fast_media_summary(&path, relative_folder))
            .collect();
        let _ = self.index.recall_metadata(&mut items);
        items
    }

    /// Metadata of these files, with their folder. Only what is not known yet is read.
    pub fn read(&self, files: Vec<(PathBuf, String)>) -> Vec<MediaMetadataDTO> {
        let mut items = self.recall(files);
        // Opening a photo that is only in the cloud would download it.
        for item in items.iter_mut().filter(|item| item.is_cloud_evicted) {
            item.metadata_loaded = true;
        }
        let (unread, mut fresh): (Vec<usize>, Vec<MediaMetadataDTO>) = items
            .iter()
            .enumerate()
            .filter(|(_, item)| !item.metadata_loaded)
            .map(|(position, item)| (position, item.clone()))
            .unzip();
        wait_for_other_programs(&fresh);
        fresh.iter_mut().for_each(read_header);
        self.metadata.describe(&mut fresh);
        // What could not be read now must be read the next time.
        let complete: Vec<MediaMetadataDTO> =
            fresh.iter().filter(|item| !is_busy(item)).cloned().collect();
        let _ = self.index.save_metadata(&complete);
        for (position, item) in unread.into_iter().zip(fresh) {
            items[position] = item;
        }
        items
    }

    /// Reads these files again, whatever is known of them. Those that could not be read, or that are
    /// only in the cloud, are not `metadata_loaded`: what is written in them is not known.
    pub fn read_again(&self, files: Vec<(PathBuf, String)>) -> Vec<MediaMetadataDTO> {
        let found = files.into_iter().filter_map(|(path, folder)| fast_media_summary(&path, folder));
        let (mut evicted, mut items): (Vec<_>, Vec<_>) = found.partition(|item| item.is_cloud_evicted);
        wait_for_other_programs(&items);
        for item in &mut items {
            read_header(item);
            item.metadata_loaded = false;
        }
        self.metadata.describe(&mut items);
        for item in items.iter_mut().filter(|item| is_busy(item)) {
            item.metadata_loaded = false;
        }
        evicted.iter_mut().for_each(|item| item.metadata_loaded = false);
        items.extend(evicted);
        items
    }

    /// Remembers what the Mac app read from these photos. Answers with those that macOS cannot read
    /// alone, completed: videos, the ones with a sidecar, and Photoshop files on older systems.
    pub fn remember(&self, items: Vec<MediaMetadataDTO>) -> Vec<MediaMetadataDTO> {
        let is_incomplete = |item: &MediaMetadataDTO| {
            let path = Path::new(&item.file_path);
            let is_video = item.media_kind == MediaKind::Video;
            let is_photoshop = path.extension().is_some_and(|e| e.eq_ignore_ascii_case("psd"));
            item.metadata_loaded
                && !item.is_cloud_evicted
                && (is_video || is_photoshop || sidecar::existing(path).is_some())
        };
        let (mut completed, mut items): (Vec<_>, Vec<_>) = items.into_iter().partition(is_incomplete);
        self.metadata.describe(&mut completed);
        items.extend_from_slice(&completed);
        let _ = self.index.save_metadata(&items);
        completed
    }

    pub fn apply(&self, edits: &[MetadataEdit], undo_group: &str) -> Vec<FileOutcome> {
        let paths: Vec<PathBuf> = edits.iter().map(|edit| edit.path.clone()).collect();
        let apply = || self.metadata.apply(edits, undo_group);
        let outcomes = self.index.keep_through_edit(&paths, apply);
        let _ = self.index.forget_metadata(&changed_paths(&outcomes));
        outcomes
    }

    pub fn rotate(
        &self,
        paths: &[PathBuf],
        degrees_clockwise: i64,
        undo_group: &str,
    ) -> Vec<FileOutcome> {
        let outcomes = self.metadata.rotate(paths, degrees_clockwise, undo_group);
        let changed = changed_paths(&outcomes);
        let _ = self.index.forget_rotations(&changed);
        let _ = self.index.forget_metadata(&changed);
        outcomes
    }

    /// Reverts the latest edit or rotation. What cannot be restored for now stays in the history:
    /// `is_away` says which photos are only missing with their disk.
    pub fn undo_latest(&self, is_away: impl Fn(&Path) -> bool) -> Vec<FileOutcome> {
        let outcomes = self.metadata.undo_latest(is_away);
        let _ = self.index.forget_metadata(&changed_paths(&outcomes));
        outcomes
    }

    /// Does again the edit or the rotation that was undone last.
    pub fn redo_latest(&self, is_away: impl Fn(&Path) -> bool) -> Vec<FileOutcome> {
        let outcomes = self.metadata.redo_latest(is_away);
        let _ = self.index.forget_metadata(&changed_paths(&outcomes));
        outcomes
    }

    pub fn undone_at(&self) -> Option<u64> {
        self.metadata.undone_at()
    }

    /// True when the latest change inside photos was made for the action with this name.
    pub fn is_latest_action(&self, name: Option<&str>) -> bool {
        name.is_some() && self.metadata.latest_action_name().as_deref() == name
    }

    pub fn is_undone_action(&self, name: Option<&str>) -> bool {
        name.is_some() && self.metadata.undone_name().as_deref() == name
    }

    /// True when the next action to undo, or to redo, only turned photos.
    pub fn is_rotation(&self, is_undo: bool) -> bool {
        self.metadata.is_rotation(is_undo)
    }

    pub fn forget_undone(&self, is_old: impl Fn(u64) -> bool) {
        self.metadata.forget_undone(is_old);
    }

    pub fn can_undo(&self) -> bool {
        self.metadata.can_undo()
    }

    pub fn latest_action_at(&self) -> Option<u64> {
        self.metadata.latest_action_at()
    }

    /// Saves an upright picture made from `source` as a new JPEG file, with the metadata of
    /// `source`. Leaves no file behind when something fails.
    pub fn save_jpeg_copy(
        &self,
        source: &Path,
        picture: &DynamicImage,
        target: &Path,
    ) -> Result<(), String> {
        let mut jpeg = Vec::new();
        let mut encoder = JpegEncoder::new_with_quality(&mut jpeg, JPEG_QUALITY);
        if let Some(profile) = color_profile(source) {
            encoder.set_icc_profile(profile).map_err(|error| error.to_string())?;
        }
        encoder.encode_image(&picture.to_rgb8()).map_err(|error| error.to_string())?;
        let saved = fs::write(target, jpeg).map_err(|error| error.to_string());
        let copied = saved.and_then(|()| {
            self.metadata.copy_metadata(source, target).map_err(|error| error.detail)
        });
        copied.inspect_err(|_| {
            let _ = fs::remove_file(target);
        })
    }

    /// Saves a part of `source` like [`Self::save_jpeg_copy`]. Its faces stay on the right people.
    pub fn save_jpeg_part(
        &self,
        source: &Path,
        picture: &DynamicImage,
        framing: &Framing,
        target: &Path,
    ) -> Result<(), String> {
        self.save_jpeg_copy(source, picture, target)?;
        self.metadata.follow_framing(target, framing).map_err(|error| {
            let _ = fs::remove_file(target);
            error.detail
        })
    }

    /// Completes a file exported from a RAW photo with what its sidecar says.
    pub fn carry_sidecar(&self, source: &Path, exported: &Path) -> Result<(), String> {
        if sidecar::existing(source).is_none() {
            return Ok(());
        }
        if sidecar::path_of(exported).is_some() {
            return sidecar::copy(source, exported).map_err(|error| error.to_string());
        }
        self.metadata.copy_sidecar_into(source, exported).map_err(|error| error.detail)
    }

    /// Gives a file the date of its photo.
    pub fn align_file_date(&self, path: &Path) -> Result<(), String> {
        self.metadata.align_file_date(path).map_err(|error| error.detail)
    }

    /// Follows files and folders that Verso renamed or moved, in order.
    pub fn follow_renames(&self, renames: &[(PathBuf, PathBuf)]) {
        self.metadata.follow_renames(renames);
        let _ = self.index.follow_renames(renames);
    }
}

/// True while another program holds the photo or its sidecar.
fn is_busy(item: &MediaMetadataDTO) -> bool {
    let photo = Path::new(&item.file_path);
    is_held_by_a_writer(photo)
        || sidecar::existing(photo).is_some_and(|sidecar| is_held_by_a_writer(&sidecar))
}

/// Programs usually close a file just after they save it.
fn wait_for_other_programs(items: &[MediaMetadataDTO]) {
    const LONGEST_WAIT: Duration = Duration::from_secs(1);
    let start = Instant::now();
    for item in items {
        while is_busy(item) && start.elapsed() < LONGEST_WAIT {
            thread::sleep(Duration::from_millis(50));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::metadata::MediaMetadataPatch;
    use std::fs::File;

    struct Fixture {
        folder: PathBuf,
        photo: PathBuf,
        library: PhotoLibrary,
    }

    impl Fixture {
        fn new() -> Self {
            let folder = crate::safe_file::temporary_sibling(&std::env::temp_dir().join("library"));
            fs::create_dir_all(&folder).unwrap();
            let photo = folder.join("a.jpg");
            let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/camera.jpg");
            fs::copy(fixture, &photo).unwrap();
            let exiftool = ExifToolCommand::locate(&ExifToolCommand::bundled_directories());
            let undo = folder.join("undo");
            let library = PhotoLibrary::new(exiftool, undo, folder.join("index.sqlite"));
            Self { folder, photo, library }
        }

        fn write_caption(&self, text: &str) {
            let patch = MediaMetadataPatch { caption: Some(text.into()), ..Default::default() };
            let edit = MetadataEdit { path: self.photo.clone(), patch };
            let outcomes = self.library.apply(&[edit], text);
            assert!(outcomes[0].error.is_none(), "{outcomes:?}");
        }

        fn caption(&self) -> Option<String> {
            let items = self.library.read(vec![(self.photo.clone(), String::new())]);
            assert!(items[0].metadata_loaded);
            items[0].caption.clone()
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.folder);
        }
    }

    #[test]
    fn opens_an_unchanged_photo_only_once() {
        let test = Fixture::new();
        test.write_caption("first");
        assert_eq!(test.caption().as_deref(), Some("first"));

        // Same size and date, but unreadable: the photo is not opened a second time.
        let before = fs::metadata(&test.photo).unwrap();
        fs::write(&test.photo, vec![0; before.len() as usize]).unwrap();
        let file = File::options().write(true).open(&test.photo).unwrap();
        file.set_modified(before.modified().unwrap()).unwrap();
        assert_eq!(test.caption().as_deref(), Some("first"));

        test.library.index.forget_metadata(&[&test.photo]).unwrap();
        assert_eq!(test.caption(), None);
    }

    #[test]
    fn edits_and_undo_replace_what_was_remembered() {
        let test = Fixture::new();
        let original = test.caption();
        for text in ["first", "other"] {
            test.write_caption(text);
            assert_eq!(test.caption().as_deref(), Some(text));
        }
        test.library.undo_latest(|_| false);
        assert_eq!(test.caption().as_deref(), Some("first"));
        test.library.undo_latest(|_| false);
        assert_eq!(test.caption(), original);
    }

    #[test]
    fn a_reading_that_ends_after_an_edit_does_not_replace_it() {
        let test = Fixture::new();
        let files = || vec![(test.photo.clone(), String::new())];
        let before = test.library.read(files());
        test.write_caption("first");
        assert_eq!(test.caption().as_deref(), Some("first"));

        test.library.remember(before);
        assert_eq!(test.library.recall(files())[0].caption.as_deref(), Some("first"));
    }

    #[test]
    fn a_sidecar_changed_by_another_program_is_read_again() {
        let mut test = Fixture::new();
        let photo = test.folder.join("a.nef");
        fs::rename(&test.photo, &photo).unwrap();
        test.photo = photo;
        test.write_caption("first");
        assert_eq!(test.caption().as_deref(), Some("first"));
        let sidecar = test.folder.join("a.xmp");
        let text = fs::read_to_string(&sidecar).unwrap().replace("first", "other");
        fs::write(&sidecar, text).unwrap();
        let file = File::options().write(true).open(&sidecar).unwrap();
        file.set_modified(std::time::SystemTime::now() + std::time::Duration::from_secs(5)).unwrap();
        // The other program still holds the file. Windows then refuses to open it.
        let _ = test.caption();
        drop(file);
        assert_eq!(test.caption().as_deref(), Some("other"));
    }
}
