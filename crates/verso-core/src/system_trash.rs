//! The Trash of the Mac and the Recycle Bin of Windows.

use std::path::{Path, PathBuf};

/// Puts a file in the trash. Answers where it is now, when the system lets us know.
#[cfg(target_os = "macos")]
pub fn put(file: &Path) -> Result<Option<PathBuf>, String> {
    use objc2_foundation::{NSFileManager, NSURL};
    let url = NSURL::from_file_path(file).ok_or("this path cannot be used")?;
    let mut trashed = None;
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, Some(&mut trashed))
        .map_err(|error| error.localizedDescription().to_string())?;
    Ok(trashed.and_then(|url| url.to_file_path()))
}

#[cfg(windows)]
pub fn put(file: &Path) -> Result<Option<PathBuf>, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::UI::Shell::{
        SHFileOperationW, FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_SILENT,
        FOF_WANTNUKEWARNING, FO_DELETE, SHFILEOPSTRUCTW,
    };
    // Windows remembers `C:\A\1.jpg`, even for a file given as `C:\A/1.jpg`. Only the folder is
    // resolved: a link must go to the Recycle Bin itself, not the file that it leads to.
    let name = file.file_name().ok_or("this path cannot be used")?;
    let folder = file.parent().ok_or("this path cannot be used")?;
    let file = &crate::safe_file::canonical(folder).map_err(|error| error.to_string())?.join(name);
    // A list of paths, which ends with an empty one.
    let paths: Vec<u16> = file.as_os_str().encode_wide().chain([0, 0]).collect();
    // Windows still asks before it deletes for good, on a disk without a Recycle Bin.
    let flags = FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_NOERRORUI | FOF_SILENT | FOF_WANTNUKEWARNING;
    let mut operation = SHFILEOPSTRUCTW {
        wFunc: FO_DELETE,
        pFrom: PCWSTR(paths.as_ptr()),
        fFlags: flags.0 as u16,
        ..Default::default()
    };
    // SAFETY: `paths` ends with two zeros and lives until the call returns.
    let code = unsafe { SHFileOperationW(&mut operation) };
    if code != 0 {
        return Err(format!("Windows error {code:#x}"));
    }
    if file.symlink_metadata().is_ok() {
        return Err("the file is still there".into());
    }
    Ok(recycle_bin::find(file))
}

#[cfg(not(any(target_os = "macos", windows)))]
pub fn put(_: &Path) -> Result<Option<PathBuf>, String> {
    Err("this system has no known trash".into())
}

/// Removes what the system wrote about a file that left the trash.
pub fn forget(trashed: &Path) {
    #[cfg(windows)]
    if let Some(note) = recycle_bin::note_of(trashed) {
        let _ = std::fs::remove_file(note);
    }
    #[cfg(not(windows))]
    let _ = trashed;
}

/// Each deleted file is kept as `$R…`, with a note `$I…` that holds its previous path.
#[cfg(any(windows, test))]
mod recycle_bin {
    use super::{Path, PathBuf};
    use std::fs;

    /// The note: a version, the size and the date in 8 bytes each, then the length of the path and
    /// the path. The first version has no length.
    pub fn previous_path(note: &[u8]) -> Option<String> {
        let version = u64::from_le_bytes(note.get(..8)?.try_into().ok()?);
        let text = match version {
            1 => note.get(24..)?,
            2 => note.get(28..)?,
            _ => return None,
        };
        let units = text.chunks_exact(2).map(|pair| u16::from_le_bytes([pair[0], pair[1]]));
        let units: Vec<u16> = units.take_while(|unit| *unit != 0).collect();
        String::from_utf16(&units).ok()
    }

    pub fn note_of(trashed: &Path) -> Option<PathBuf> {
        let name = trashed.file_name()?.to_str()?;
        Some(trashed.with_file_name(format!("$I{}", name.strip_prefix("$R")?)))
    }

    /// The latest file of the Recycle Bin that had this path.
    #[cfg(windows)]
    pub fn find(file: &Path) -> Option<PathBuf> {
        let disk = file.ancestors().last()?;
        // Each person has a folder there, and can only read their own.
        let folders = fs::read_dir(disk.join("$Recycle.Bin")).ok()?.flatten();
        folders.filter_map(|folder| find_in(&folder.path(), file)).max().map(|(_, found)| found)
    }

    pub fn find_in(folder: &Path, file: &Path) -> Option<(std::time::SystemTime, PathBuf)> {
        let wanted = file.to_str()?;
        let notes = fs::read_dir(folder).ok()?.flatten().filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let trashed = entry.path().with_file_name(format!("$R{}", name.strip_prefix("$I")?));
            let path = previous_path(&fs::read(entry.path()).ok()?)?;
            let date = entry.metadata().ok()?.modified().ok()?;
            (crate::naming::same_name(&path, wanted) && trashed.is_file()).then_some((date, trashed))
        });
        notes.max()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn a_file_of_the_recycle_bin_is_found_with_its_previous_path() {
        let folder = crate::safe_file::temporary_sibling(&std::env::temp_dir().join("bin"));
        fs::create_dir_all(&folder).unwrap();
        let path = r"C:\Photos\Été 1.jpg";
        let units: Vec<u16> = path.encode_utf16().chain([0]).collect();
        let mut note = 2u64.to_le_bytes().to_vec();
        note.extend([0; 16]);
        note.extend((units.len() as u32).to_le_bytes());
        note.extend(units.iter().flat_map(|unit| unit.to_le_bytes()));
        fs::write(folder.join("$IAB12.jpg"), &note).unwrap();
        assert!(recycle_bin::find_in(&folder, Path::new(path)).is_none());
        let trashed = folder.join("$RAB12.jpg");
        fs::write(&trashed, "photo").unwrap();
        assert_eq!(recycle_bin::find_in(&folder, Path::new(path)).unwrap().1, trashed);
        assert!(recycle_bin::find_in(&folder, Path::new(r"C:\Photos\2.jpg")).is_none());
        assert_eq!(recycle_bin::note_of(&trashed), Some(folder.join("$IAB12.jpg")));
        assert_eq!(recycle_bin::previous_path(&note[..20]), None);
        fs::remove_dir_all(&folder).unwrap();
    }
}
