//! The `.xmp` file beside a camera RAW photo.
//!
//! Photo programs keep what a person says about a RAW photo in a file with the same name, so the
//! original never changes. The two files are renamed, moved and thrown away together.

use crate::naming::{is_camera_raw, split_extension, CAMERA_RAW_EXTENSIONS};
use crate::safe_file::rename_without_replacing;
use std::collections::HashSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

const EXTENSION: &str = "xmp";

/// Where the sidecar of this photo is, or would be. `None` for a photo that holds its own details.
pub fn path_of(photo: &Path) -> Option<PathBuf> {
    let name = photo.file_name()?.to_str()?;
    is_camera_raw(name).then(|| photo.with_extension(EXTENSION))
}

pub fn existing(photo: &Path) -> Option<PathBuf> {
    path_of(photo).filter(|sidecar| sidecar.is_file())
}

/// The photos that this file can belong to. They may not exist.
pub fn photos_of(sidecar: &Path) -> Vec<PathBuf> {
    if !sidecar.extension().is_some_and(|extension| extension.eq_ignore_ascii_case(EXTENSION)) {
        return Vec::new();
    }
    let extensions = CAMERA_RAW_EXTENSIONS.iter();
    extensions
        .flat_map(|extension| [extension.to_string(), extension.to_ascii_uppercase()])
        .map(|extension| sidecar.with_extension(extension))
        .collect()
}

/// When the sidecar last changed, in Unix milliseconds.
pub fn modified_ms(photo: &Path) -> Option<i64> {
    existing(photo).map(|sidecar| crate::metadata::file_stat_ms(&sidecar).1)
}

/// Leaves out the sidecars: they follow their photo and never get a name of their own.
pub fn without_sidecars(names: Vec<String>) -> Vec<String> {
    let is_sidecar_name = |name: &str| split_extension(name).1.eq_ignore_ascii_case(EXTENSION);
    if !names.iter().any(|name| is_sidecar_name(name)) {
        return names;
    }
    let stem = |name: &str| split_extension(name).0.to_string();
    let photos: HashSet<String> =
        names.iter().filter(|name| is_camera_raw(name)).map(|name| stem(name)).collect();
    let is_kept = |name: &String| !(is_sidecar_name(name) && photos.contains(&stem(name)));
    names.into_iter().filter(is_kept).collect()
}

/// Renames a photo and its sidecar, or neither of them. Never replaces a file.
pub fn rename_photo(from: &Path, to: &Path) -> io::Result<()> {
    let sidecar = existing(from).zip(path_of(to));
    rename_without_replacing(from, to)?;
    let Some((sidecar, new_sidecar)) = sidecar else {
        return Ok(());
    };
    rename_without_replacing(&sidecar, &new_sidecar).inspect_err(|_| {
        let _ = rename_without_replacing(to, from);
    })
}

/// Gives a copy of a photo the same sidecar.
pub fn copy(photo: &Path, copied: &Path) -> io::Result<()> {
    let Some((sidecar, target)) = existing(photo).zip(path_of(copied)) else {
        return Ok(());
    };
    if target.symlink_metadata().is_ok() {
        return Err(io::Error::new(io::ErrorKind::AlreadyExists, "this name is already used"));
    }
    fs::copy(sidecar, target).map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_raw_photo_and_its_sidecar_stay_together() {
        let dir = crate::safe_file::temporary_sibling(&std::env::temp_dir().join("sidecar"));
        fs::create_dir_all(&dir).unwrap();
        let file = |name: &str| dir.join(name);
        for name in ["a.CR2", "a.xmp", "b.jpg", "b.xmp", "c.xmp"] {
            fs::write(file(name), name).unwrap();
        }
        rename_photo(&file("a.CR2"), &file("1.CR2")).unwrap();
        assert_eq!(fs::read(file("1.xmp")).unwrap(), b"a.xmp");

        // Another file has the name that the sidecar needs: nothing moves.
        assert!(rename_photo(&file("1.CR2"), &file("c.CR2")).is_err());
        assert!(file("1.CR2").is_file() && file("1.xmp").is_file());

        // A JPEG holds its own details, so this file is not its sidecar.
        rename_photo(&file("b.jpg"), &file("2.jpg")).unwrap();
        assert!(file("b.xmp").is_file());

        copy(&file("1.CR2"), &file("d.CR2")).unwrap();
        assert_eq!(fs::read(file("d.xmp")).unwrap(), b"a.xmp");
        assert!(copy(&file("1.CR2"), &file("c.CR2")).is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn only_the_sidecar_of_a_photo_is_left_out() {
        let names = ["a.nef", "a.xmp", "b.jpg", "b.xmp", "c.xmp"].map(String::from).to_vec();
        assert_eq!(without_sidecars(names), ["a.nef", "b.jpg", "b.xmp", "c.xmp"]);
    }
}
