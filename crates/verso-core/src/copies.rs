//! Names of the copies that Verso makes beside a photo, in the language of the person.

use crate::naming::text::search_key;
use crate::safe_file::free_path;
use serde::Deserialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CopyKind {
    Restored,
    Cropped,
    /// One of the photos found on a scanned sheet.
    Part,
}

/// What follows the name of the photo. The French accent is here in its two forms, because a disk
/// can give back the other one.
const RESTORED: [&str; 3] = ["_restored", "_restaur\u{e9}e", "_restaure\u{301}e"];
const CROPPED: [&str; 3] = ["_cropped", "_recadr\u{e9}e", "_recadre\u{301}e"];
const PART: [&str; 2] = ["_crop_", "_extrait_"];

impl CopyKind {
    fn mark(self, language: &str) -> &'static str {
        let place = usize::from(language != "en");
        match self {
            Self::Restored => RESTORED[place],
            Self::Cropped => CROPPED[place],
            Self::Part => PART[place],
        }
    }
}

/// Free names for the copies of a photo, in its folder.
pub fn copy_paths(photo: &Path, kind: CopyKind, count: usize, language: &str) -> Vec<PathBuf> {
    let folder = photo.parent().unwrap_or(Path::new("."));
    let stem = photo.file_stem().unwrap_or_default().to_string_lossy();
    let mark = kind.mark(language);
    (1..=count)
        .map(|number| {
            let number = if kind == CopyKind::Part { number.to_string() } else { String::new() };
            free_path(folder, &format!("{stem}{mark}{number}"), "jpg")
        })
        .collect()
}

/// The photo that this copy shows again, without its extension. A part of a sheet shows another picture.
pub fn original_of_copy(path: &str) -> Option<&str> {
    let stem = path.rsplit_once('.').map_or(path, |(stem, _)| stem);
    let marks = RESTORED.iter().chain(&CROPPED);
    marks.filter_map(|mark| stem.rfind(mark)).max().map(|at| &stem[..at])
}

/// True for a copy whose colours need no repair, whatever the language was when Verso made it.
pub fn is_repaired_copy(path: &str) -> bool {
    let name = search_key(path.rsplit(['/', '\\']).next().unwrap_or_default());
    RESTORED.iter().chain(&PART).any(|mark| name.contains(&search_key(mark)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_have_the_language_of_the_person() {
        let name = |kind, language| {
            let paths = copy_paths(Path::new("/nowhere/arbre.tif"), kind, 2, language);
            paths.iter().map(|path| path.file_name().unwrap().to_string_lossy().to_string()).collect::<Vec<_>>()
        };
        assert_eq!(name(CopyKind::Restored, "en")[0], "arbre_restored.jpg");
        assert_eq!(name(CopyKind::Restored, "fr")[0], "arbre_restaurée.jpg");
        assert_eq!(name(CopyKind::Cropped, "fr")[0], "arbre_recadrée.jpg");
        assert_eq!(name(CopyKind::Part, "en"), ["arbre_crop_1.jpg", "arbre_crop_2.jpg"]);
        assert_eq!(name(CopyKind::Part, "fr"), ["arbre_extrait_1.jpg", "arbre_extrait_2.jpg"]);
    }

    #[test]
    fn copies_are_recognized_in_every_language() {
        for copy in ["_restored", "_cropped (2)", "_restaurée", "_recadrée", "_recadre\u{301}e"] {
            assert_eq!(original_of_copy(&format!("/a/arbre{copy}.jpg")), Some("/a/arbre"), "{copy}");
        }
        assert_eq!(original_of_copy("/a/arbre_extrait_1.jpg"), None);
        for copy in ["/Noël/arbre_restored.jpg", "C:\\Noël\\Scan_Crop_2.jpg", "/a/b_restaurée.jpg", "/a/b_extrait_1.jpg"] {
            assert!(is_repaired_copy(copy), "{copy}");
        }
        assert!(!is_repaired_copy("/my_restored photos/arbre.jpg"));
        assert!(!is_repaired_copy("/a/arbre_recadrée.jpg"));
    }
}
