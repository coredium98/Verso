//! How much room a disk still has.

use std::path::Path;

/// What macOS can free by itself counts, as in the Finder.
#[cfg(target_os = "macos")]
pub fn available(folder: &Path) -> Option<u64> {
    use objc2_core_foundation::{kCFURLVolumeAvailableCapacityForImportantUsageKey, CFNumber, CFRetained, CFURL};
    use std::ptr::{null_mut, NonNull};
    let url = CFURL::from_directory_path(folder)?;
    let mut number: *mut CFNumber = null_mut();
    // SAFETY: the value of this key is a number, which belongs to the caller.
    let found = unsafe {
        let key = kCFURLVolumeAvailableCapacityForImportantUsageKey;
        let is_found = url.resource_property_for_key(key, (&raw mut number).cast(), null_mut());
        NonNull::new(number).filter(|_| is_found).map(|number| CFRetained::from_raw(number))
    };
    found?.as_i64().and_then(|bytes| u64::try_from(bytes).ok())
}

#[cfg(windows)]
pub fn available(folder: &Path) -> Option<u64> {
    use windows::core::HSTRING;
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    let mut bytes = 0;
    // SAFETY: the path and the number live until the call returns.
    unsafe { GetDiskFreeSpaceExW(&HSTRING::from(folder), Some(&mut bytes), None, None) }.ok()?;
    Some(bytes)
}

#[cfg(not(any(target_os = "macos", windows)))]
pub fn available(_folder: &Path) -> Option<u64> {
    None
}
