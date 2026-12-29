//! The files beside a photo that belong to it: the `.xmp` file of a camera RAW, and the voice.
//!
//! Photo programs keep what a person says about a RAW photo in a file with the same name, so the
//! original never changes. The files are renamed, moved and thrown away together.

use crate::naming::{
    classify_media, is_camera_raw, split_extension, MediaKind, CAMERA_RAW_EXTENSIONS,
};
use crate::safe_file::{first_path, rename_without_replacing};
use crate::voice;
use std::collections::HashSet;
use std::fs;
use std::{io, iter};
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

/// The files that must follow this photo.
pub fn companions(photo: &Path) -> Vec<PathBuf> {
    let voice = voice::existing(photo).filter(|_| !voice::is_shared(photo));
    existing(photo).into_iter().chain(voice).collect()
}

/// First free name for a photo in another folder. A file that is already there never becomes its
/// companion.
pub fn free_path(folder: &Path, photo_name: &str) -> PathBuf {
    free_path_except(folder, photo_name, |_| false)
}

/// The same, without the names that `is_promised` to other files.
pub fn free_path_except(
    folder: &Path,
    photo_name: &str,
    is_promised: impl Fn(&Path) -> bool,
) -> PathBuf {
    let is_free = |path: &Path| path.symlink_metadata().is_err() && !is_promised(path);
    let (stem, extension) = split_extension(photo_name);
    first_path(folder, stem, extension, |path| {
        let companions = [path_of(path), voice::path_of(path)];
        is_free(path) && companions.iter().flatten().all(|companion| is_free(companion))
    })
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

/// Leaves out the companions: they follow their photo and never get a name of their own.
pub fn without_companions(names: Vec<String>) -> Vec<String> {
    let is_photo = |name: &str| classify_media(name) == MediaKind::Photo;
    let names = without(names, EXTENSION, is_camera_raw);
    without(names, voice::EXTENSION, is_photo)
}

/// Leaves out the files with this extension and the name of a photo that can own them.
fn without(names: Vec<String>, extension: &str, is_owner: impl Fn(&str) -> bool) -> Vec<String> {
    let is_companion = |name: &str| split_extension(name).1.eq_ignore_ascii_case(extension);
    if !names.iter().any(|name| is_companion(name)) {
        return names;
    }
    let stem = |name: &str| split_extension(name).0.to_string();
    let photos: HashSet<String> =
        names.iter().filter(|name| is_owner(name)).map(|name| stem(name)).collect();
    let is_kept = |name: &String| !(is_companion(name) && photos.contains(&stem(name)));
    names.into_iter().filter(is_kept).collect()
}

/// Renames a photo and its companions, or none of them. Never replaces a file.
pub fn rename_photo(from: &Path, to: &Path) -> io::Result<()> {
    let companions = companions(from).into_iter().map(|companion| {
        let renamed = to.with_extension(companion.extension().unwrap_or_default());
        (companion, renamed)
    });
    let files: Vec<_> = iter::once((from.to_path_buf(), to.to_path_buf())).chain(companions).collect();
    for (position, (old, new)) in files.iter().enumerate() {
        if let Err(error) = rename_without_replacing(old, new) {
            for (old, new) in files[..position].iter().rev() {
                let _ = rename_without_replacing(new, old);
            }
            return Err(error);
        }
    }
    Ok(())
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
        assert_eq!(without_companions(names), ["a.nef", "b.jpg", "b.xmp", "c.xmp"]);
        let names = ["a.jpg", "a.m4a", "b.mov", "b.m4a", "song.m4a"].map(String::from).to_vec();
        assert_eq!(without_companions(names), ["a.jpg", "b.mov", "b.m4a", "song.m4a"]);
    }

    #[test]
    fn the_voice_stays_with_the_photo_that_keeps_its_name() {
        let dir = crate::safe_file::temporary_sibling(&std::env::temp_dir().join("voice"));
        fs::create_dir_all(&dir).unwrap();
        let file = |name: &str| dir.join(name);
        for name in ["a.CR2", "a.jpg", "a.m4a"] {
            fs::write(file(name), name).unwrap();
        }
        rename_photo(&file("a.CR2"), &file("1.CR2")).unwrap();
        assert!(file("a.m4a").is_file() && !file("1.m4a").exists());
        rename_photo(&file("a.jpg"), &file("2.jpg")).unwrap();
        assert!(file("2.m4a").is_file() && !file("a.m4a").exists());
        // Undone in the other order, everything has its first name again.
        rename_photo(&file("2.jpg"), &file("a.jpg")).unwrap();
        rename_photo(&file("1.CR2"), &file("a.CR2")).unwrap();
        assert!(file("a.m4a").is_file());

        // A photo that arrives does not take the voice of another one.
        assert_eq!(free_path(&dir, "a.png"), file("a (2).png"));
        assert_eq!(free_path(&dir, "b.png"), file("b.png"));
        fs::remove_dir_all(&dir).unwrap();
    }
}
