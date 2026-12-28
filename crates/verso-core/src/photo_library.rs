//! Reads and edits photos, and keeps everything Verso knows about them in step.
//!
//! Both apps go through this module, so an edit, a rotation or a rename never leaves the photo
//! index or the undo history behind.

use crate::metadata::{fast_media_summary, read_header, MediaMetadataDTO};
use crate::metadata_engine::{
    changed_paths, EditError, ExifToolCommand, FileOutcome, MetadataEdit, MetadataEngine,
};
use crate::photo_index::PhotoIndex;
use std::path::{Path, PathBuf};
use std::sync::Arc;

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

    /// Metadata of these files, with their folder. Only what is not known yet is read.
    pub fn read(&self, files: Vec<(PathBuf, String)>) -> Vec<MediaMetadataDTO> {
        let mut items: Vec<MediaMetadataDTO> = files
            .into_iter()
            .filter_map(|(path, relative_folder)| fast_media_summary(&path, relative_folder))
            .collect();
        let _ = self.index.recall_metadata(&mut items);
        let (unread, mut fresh): (Vec<usize>, Vec<MediaMetadataDTO>) = items
            .iter()
            .enumerate()
            .filter(|(_, item)| !item.metadata_loaded)
            .map(|(position, item)| (position, item.clone()))
            .unzip();
        fresh.iter_mut().for_each(read_header);
        self.metadata.describe(&mut fresh);
        let _ = self.index.save_metadata(&fresh);
        for (position, item) in unread.into_iter().zip(fresh) {
            items[position] = item;
        }
        items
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

    /// Reverts the latest edit or rotation. Photos that could not be restored stay in the history.
    pub fn undo_latest(&self) -> Vec<FileOutcome> {
        let outcomes = self.metadata.undo_latest();
        let _ = self.index.forget_metadata(&changed_paths(&outcomes));
        outcomes
    }

    pub fn can_undo(&self) -> bool {
        self.metadata.can_undo()
    }

    pub fn latest_action_at(&self) -> Option<u64> {
        self.metadata.latest_action_at()
    }

    /// Copies the metadata of `source` to an upright picture exported from it.
    pub fn copy_metadata(&self, source: &Path, exported: &Path) -> Result<(), EditError> {
        self.metadata.copy_metadata(source, exported)
    }

    /// Follows files and folders that Verso renamed or moved, in order.
    pub fn follow_renames(&self, renames: &[(PathBuf, PathBuf)]) {
        self.metadata.follow_renames(renames);
        let _ = self.index.follow_renames(renames);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::metadata::MediaMetadataPatch;
    use std::fs::{self, File};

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
        test.library.undo_latest();
        assert_eq!(test.caption().as_deref(), Some("first"));
        test.library.undo_latest();
        assert_eq!(test.caption(), original);
    }
}
