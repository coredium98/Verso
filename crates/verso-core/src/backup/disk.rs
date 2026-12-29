//! What the backup asks from the system about disks and files.

use std::fs::{self, File};
use std::io;
use std::path::Path;

/// True when both folders are on the same disk.
#[cfg(unix)]
pub fn is_same(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    let disk = |path: &Path| fs::metadata(path).ok().map(|metadata| metadata.dev());
    disk(a).is_some() && disk(a) == disk(b)
}

#[cfg(windows)]
pub fn is_same(a: &Path, b: &Path) -> bool {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::GetVolumePathNameW;
    let disk = |path: &Path| {
        let mut volume = [0u16; 1024];
        // SAFETY: both texts live until the call returns, and the length of the second is given.
        unsafe { GetVolumePathNameW(&HSTRING::from(path), &mut volume) }.ok()?;
        Some(String::from_utf16_lossy(&volume).to_lowercase())
    };
    disk(a).is_some() && disk(a) == disk(b)
}

/// Copies a file with its dates and what the system knows about it, then waits until it is on the
/// disk. The protection of an original is not copied: Verso must be able to move its copy later.
pub fn copy(original: &Path, copy: &Path) -> io::Result<()> {
    fs::copy(original, copy)?;
    unlock(copy)?;
    crate::safe_file::keep_creation_date(&fs::metadata(original)?, copy);
    File::options().write(true).open(copy)?.sync_all()
}

#[cfg(unix)]
fn unlock(copy: &Path) -> io::Result<()> {
    use std::os::unix::fs::PermissionsExt;
    #[cfg(target_os = "macos")]
    {
        use std::os::macos::fs::MetadataExt;
        use std::os::unix::ffi::OsStrExt;
        let flags = fs::metadata(copy)?.st_flags();
        if flags & libc::UF_IMMUTABLE != 0 {
            let path = std::ffi::CString::new(copy.as_os_str().as_bytes())?;
            // SAFETY: the path is a NUL-terminated text that lives until the call returns.
            if unsafe { libc::chflags(path.as_ptr(), flags & !libc::UF_IMMUTABLE) } != 0 {
                return Err(io::Error::last_os_error());
            }
        }
    }
    let mode = fs::metadata(copy)?.permissions().mode();
    if mode & 0o600 == 0o600 {
        return Ok(());
    }
    fs::set_permissions(copy, fs::Permissions::from_mode(mode | 0o600))
}

#[cfg(windows)]
fn unlock(copy: &Path) -> io::Result<()> {
    let mut permissions = fs::metadata(copy)?.permissions();
    if !permissions.readonly() {
        return Ok(());
    }
    permissions.set_readonly(false);
    fs::set_permissions(copy, permissions)
}
