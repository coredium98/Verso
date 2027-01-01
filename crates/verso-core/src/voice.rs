//! The voice of the person who tells the story of a photo.
//!
//! The recording is an ordinary sound file with the name of the photo, so a family can listen to it
//! in fifty years, without Verso. It follows its photo when that one is renamed or moved.

use crate::naming::{classify_media, split_extension, MediaKind, PHOTO_EXTENSIONS};
use crate::safe_file::{rename_without_replacing, TemporaryFile};
use base64::{engine::general_purpose::STANDARD, Engine};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

pub const EXTENSION: &str = "m4a";

/// Where the voice of this photo is, or would be. `None` for anything else than a photo.
pub fn path_of(photo: &Path) -> Option<PathBuf> {
    let name = photo.file_name()?.to_str()?;
    (classify_media(name) == MediaKind::Photo).then(|| photo.with_extension(EXTENSION))
}

pub fn existing(photo: &Path) -> Option<PathBuf> {
    path_of(photo).filter(|voice| voice.is_file())
}

/// True when another photo has the same name, such as a camera RAW and its JPEG. The voice then
/// stays with the photo that keeps this name.
pub fn is_shared(photo: &Path) -> bool {
    let name = photo.file_name().unwrap_or_default().to_string_lossy();
    let own = split_extension(&name).1;
    let others = PHOTO_EXTENSIONS.iter().filter(|extension| !own.eq_ignore_ascii_case(extension));
    others
        .flat_map(|extension| [extension.to_string(), extension.to_ascii_uppercase()])
        .any(|extension| photo.with_extension(extension).is_file())
}

/// The voice that goes away with this photo. One that another photo also uses stays.
pub fn leaving_with(photo: &Path) -> Option<PathBuf> {
    existing(photo).filter(|_| !is_shared(photo))
}

/// Puts a copy of a recording beside its photo. Never replaces a file.
pub fn keep(photo: &Path, recording: &Path) -> io::Result<()> {
    let not_a_photo = || io::Error::new(io::ErrorKind::InvalidInput, "this file is not a photo");
    let voice = path_of(photo).ok_or_else(not_a_photo)?;
    // A copy can stop halfway: it gets its name only once it is complete.
    let copied = TemporaryFile::beside(&voice);
    fs::copy(recording, copied.path())?;
    fs::File::options().write(true).open(copied.path())?.sync_all()?;
    rename_without_replacing(copied.path(), &voice)
}

/// The sound, as an address that a page can play.
pub fn as_data_url(voice: &Path) -> io::Result<String> {
    Ok(format!("data:audio/mp4;base64,{}", STANDARD.encode(fs::read(voice)?)))
}
