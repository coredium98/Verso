//! Photos that iCloud, OneDrive or a similar service keeps without their content on this computer.

use std::io;
use std::path::Path;

/// By default, macOS does not download a file for a program that reads it. This allows it, for this
/// thread only. The values are in `sys/resource.h`, and explained in `man setiopolicy_np`.
#[cfg(target_os = "macos")]
pub fn allow_downloads() {
    const FILES_WITHOUT_CONTENT: libc::c_int = 3;
    const THIS_THREAD: libc::c_int = 1;
    const DOWNLOAD: libc::c_int = 2;
    extern "C" {
        fn setiopolicy_np(kind: libc::c_int, scope: libc::c_int, policy: libc::c_int) -> libc::c_int;
    }
    // SAFETY: this is how `sys/resource.h` declares it, and it only takes numbers.
    if unsafe { setiopolicy_np(FILES_WITHOUT_CONTENT, THIS_THREAD, DOWNLOAD) } != 0 {
        eprintln!("Files in the cloud cannot be read: {}", io::Error::last_os_error());
    }
}

/// Windows downloads a file when a program reads it.
#[cfg(not(target_os = "macos"))]
pub fn allow_downloads() {}

/// Gives back the space of a file that was downloaded. It stays in the cloud.
#[cfg(target_os = "macos")]
pub fn free_space(path: &Path) -> io::Result<()> {
    use objc2_foundation::{NSFileManager, NSURL};
    let url = NSURL::from_file_path(path).ok_or(io::ErrorKind::InvalidInput)?;
    let freed = NSFileManager::defaultManager().evictUbiquitousItemAtURL_error(&url);
    freed.map_err(|error| io::Error::other(error.localizedDescription().to_string()))
}

/// The same as `attrib +u`, which OneDrive documents.
#[cfg(windows)]
pub fn free_space(path: &Path) -> io::Result<()> {
    use std::os::windows::fs::MetadataExt;
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::{
        SetFileAttributesW, FILE_ATTRIBUTE_UNPINNED, FILE_FLAGS_AND_ATTRIBUTES,
    };
    let attributes = FILE_FLAGS_AND_ATTRIBUTES(std::fs::metadata(path)?.file_attributes());
    // SAFETY: the path lives until the call returns.
    unsafe { SetFileAttributesW(&HSTRING::from(path), attributes | FILE_ATTRIBUTE_UNPINNED) }
        .map_err(io::Error::from)
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn free_space(_path: &Path) -> io::Result<()> {
    Ok(())
}
