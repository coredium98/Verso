//! Naming rules shared by both apps. Nothing here touches the disk.
//!
//! `shared/fixtures/naming-reference.json` holds answers that must never change.

mod folders;
mod inbox;
mod sequence;
mod series;
mod spaces;
pub(crate) mod text;

#[cfg(test)]
mod reference_tests;

pub use folders::{
    capitalize_first_letter, new_folder_name, normalize_folder_name, plan_matching_capitals,
};
pub use inbox::{plan_inbox, suggest_ignored_prefix, InboxGroup, InboxPlan};
pub use sequence::{format_sequence, is_same_shot, visible, Numbering, PlannedRename, SequenceReader};
pub use series::{detect_series, plan_combine_series, plan_rename_series, DetectedSeries, SeriesTarget};
pub use spaces::{clean_spaces, plan_space_cleanup, SpaceCleanup, SpaceIssue, SpaceIssues};
pub use text::{
    name_key, natural_key, same_name, same_text, search_key, sanitize_prefix, sanitize_separator,
    sort_naturally, split_extension,
};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CounterScope {
    /// Every prefix has its own numbers.
    PerPrefix,
    /// Numbers continue across all the prefixes used in the folder.
    PerFolder,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RuleTargetMode {
    Subfolders,
    DirectFolder,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MediaFilterMode {
    PhotosAndVideos,
    PhotosOnly,
    VideosOnly,
    AllFiles,
}

impl MediaFilterMode {
    pub fn matches(self, kind: MediaKind) -> bool {
        match self {
            MediaFilterMode::PhotosAndVideos => kind != MediaKind::Other,
            MediaFilterMode::PhotosOnly => kind == MediaKind::Photo,
            MediaFilterMode::VideosOnly => kind == MediaKind::Video,
            MediaFilterMode::AllFiles => true,
        }
    }

    /// True for a finished, visible file of the wanted kind.
    pub fn accepts(self, filename: &str) -> bool {
        !is_hidden_or_temp(filename) && self.matches(classify_media(filename))
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MediaKind {
    Photo,
    Video,
    #[default]
    Other,
}

pub const PHOTO_EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "png", "heic", "heif", "tif", "tiff", "webp", "gif", "bmp", "dng", "raw", "cr2",
    "cr3", "nef", "arw", "orf", "raf", "rw2", "pef", "avif", "jxl", "psd",
];

/// Camera files whose details belong in a sidecar. A DNG holds its own.
pub const CAMERA_RAW_EXTENSIONS: &[&str] =
    &["raw", "cr2", "cr3", "nef", "arw", "orf", "raf", "rw2", "pef"];

const VIDEO_EXTENSIONS: &[&str] = &[
    "mov", "mp4", "m4v", "avi", "mkv", "webm", "mts", "m2ts", "3gp", "mpg", "mpeg",
];

const UNFINISHED_EXTENSIONS: &[&str] = &[
    "tmp", "temp", "part", "partial", "download", "crdownload", "opdownload", "swp", "lock",
];

fn has_extension(filename: &str, extensions: &[&str]) -> bool {
    let (_, extension) = split_extension(filename);
    extensions.iter().any(|known| extension.eq_ignore_ascii_case(known))
}

pub fn classify_media(filename: &str) -> MediaKind {
    if has_extension(filename, PHOTO_EXTENSIONS) {
        MediaKind::Photo
    } else if has_extension(filename, VIDEO_EXTENSIONS) {
        MediaKind::Video
    } else {
        MediaKind::Other
    }
}

pub fn is_camera_raw(filename: &str) -> bool {
    has_extension(filename, CAMERA_RAW_EXTENSIONS)
}

/// A format that keeps all that the camera or the scanner saw. A JPEG loses a little at each save.
pub fn is_without_loss(filename: &str) -> bool {
    is_camera_raw(filename) || has_extension(filename, &["tif", "tiff", "png", "dng", "psd"])
}

/// A download or a copy that another program has not finished.
pub fn is_unfinished(filename: &str) -> bool {
    has_extension(filename, UNFINISHED_EXTENSIONS)
}

pub fn is_hidden_or_temp(filename: &str) -> bool {
    filename.is_empty()
        || filename.starts_with('.')
        || filename.starts_with("~$")
        || filename.eq_ignore_ascii_case("thumbs.db")
        || filename.eq_ignore_ascii_case("desktop.ini")
        || is_unfinished(filename)
}
