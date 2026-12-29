//! File operations that never leave a half-written or overwritten file behind.

use crate::naming::name_key;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

static COUNTER: AtomicU64 = AtomicU64::new(0);

/// Hidden sibling path. Folder watching ignores names that start with a dot.
pub fn temporary_sibling(path: &Path) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let unique = COUNTER.fetch_add(1, Ordering::Relaxed);
    let mut name = format!(".verso-{}-{nanos:x}-{unique:x}", std::process::id());
    if let Some(extension) = path.extension().and_then(|e| e.to_str()) {
        name.push('.');
        name.push_str(extension);
    }
    path.with_file_name(name)
}

/// True while another program can still write in this file. ExifTool cannot read it then.
#[cfg(windows)]
pub fn is_held_by_a_writer(path: &Path) -> bool {
    use std::os::windows::fs::OpenOptionsExt;
    use windows::Win32::Foundation::ERROR_SHARING_VIOLATION;
    use windows::Win32::Storage::FileSystem::FILE_SHARE_READ;
    let opened = File::options().read(true).share_mode(FILE_SHARE_READ.0).open(path);
    opened.is_err_and(|error| error.raw_os_error() == Some(ERROR_SHARING_VIOLATION.0 as i32))
}

/// Other systems let every program read a file at any time.
#[cfg(not(windows))]
pub fn is_held_by_a_writer(_path: &Path) -> bool {
    false
}

/// True when a relative path, once joined to a folder, cannot leave that folder.
pub fn stays_inside(relative: &str) -> bool {
    let mut parts = Path::new(relative).components().peekable();
    parts.peek().is_some() && parts.all(|part| matches!(part, Component::Normal(_)))
}

/// First free name in a folder: `photo.jpg`, then `photo (2).jpg`.
pub fn free_path(folder: &Path, stem: &str, extension: &str) -> PathBuf {
    first_path(folder, stem, extension, |path| path.symlink_metadata().is_err())
}

/// First of these names that is suitable.
pub fn first_path(
    folder: &Path,
    stem: &str,
    extension: &str,
    is_suitable: impl Fn(&Path) -> bool,
) -> PathBuf {
    let suffix = if extension.is_empty() { String::new() } else { format!(".{extension}") };
    let mut candidate = folder.join(format!("{stem}{suffix}"));
    let mut number = 2;
    while !is_suitable(&candidate) {
        candidate = folder.join(format!("{stem} ({number}){suffix}"));
        number += 1;
    }
    candidate
}

/// Renames a file or a folder without ever replacing another one. Also changes only the case or
/// the accents of a name, on disks that see both names as the same.
pub fn rename_without_replacing(from: &Path, to: &Path) -> io::Result<()> {
    if from == to {
        return Ok(());
    }
    let taken = || io::Error::new(io::ErrorKind::AlreadyExists, "this name is already used");
    let name = |path: &Path| path.file_name().map(|name| name_key(&name.to_string_lossy()));
    if from.parent() != to.parent() || name(from) != name(to) {
        if to.symlink_metadata().is_ok() {
            return Err(taken());
        }
        return fs::rename(from, to);
    }
    let hop = temporary_sibling(from);
    fs::rename(from, &hop)?;
    // Once the file has left, a file that is still there is another one.
    let renamed = if to.symlink_metadata().is_ok() { Err(taken()) } else { fs::rename(&hop, to) };
    renamed.map_err(|error| match fs::rename(&hop, from) {
        Ok(()) => error,
        Err(_) => io::Error::other(format!("{error} (now named {})", hop.display())),
    })
}

/// Resolves links, without the `\\?\` form that many Windows programs do not understand.
pub fn canonical(path: &Path) -> io::Result<PathBuf> {
    let resolved = fs::canonicalize(path)?;
    Ok(resolved
        .to_str()
        .map(|text| PathBuf::from(without_verbatim_prefix(text)))
        .unwrap_or(resolved))
}

/// `\\?\C:\Photos` becomes `C:\Photos`, and `\\?\UNC\nas\Photos` becomes `\\nas\Photos`.
pub fn without_verbatim_prefix(path: &str) -> String {
    if let Some(share) = path.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{share}");
    }
    path.strip_prefix(r"\\?\").unwrap_or(path).to_string()
}

/// True for read-only files and, on macOS, for files locked in the Finder.
pub fn is_locked(metadata: &fs::Metadata) -> bool {
    #[cfg(target_os = "macos")]
    {
        use std::os::macos::fs::MetadataExt;
        const USER_AND_SYSTEM_IMMUTABLE: u32 = 0x0002_0002;
        if metadata.st_flags() & USER_AND_SYSTEM_IMMUTABLE != 0 {
            return true;
        }
    }
    metadata.permissions().readonly()
}

/// Gives `copy` the creation date of the original. Copying already does it on macOS.
pub fn keep_creation_date(original: &fs::Metadata, copy: &Path) {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::fs::FileTimesExt;
        if let (Ok(created), Ok(file)) =
            (original.created(), File::options().write(true).open(copy))
        {
            let _ = file.set_times(fs::FileTimes::new().set_created(created));
        }
    }
    #[cfg(not(target_os = "windows"))]
    let _ = (original, copy);
}

/// Removes its file unless the caller kept it.
pub struct TemporaryFile {
    path: PathBuf,
    kept: bool,
}

impl TemporaryFile {
    pub fn beside(target: &Path) -> Self {
        Self {
            path: temporary_sibling(target),
            kept: false,
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Flushes the file to disk, then puts it in place of `target`.
    pub fn replace(mut self, target: &Path) -> io::Result<()> {
        File::options().write(true).open(&self.path)?.sync_all()?;
        fs::rename(&self.path, target)?;
        self.kept = true;
        Ok(())
    }
}

impl Drop for TemporaryFile {
    fn drop(&mut self) {
        if !self.kept {
            let _ = fs::remove_file(&self.path);
        }
    }
}

pub fn write_atomically(path: &Path, bytes: &[u8]) -> io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    let temporary = TemporaryFile::beside(path);
    let mut file = File::create(temporary.path())?;
    file.write_all(bytes)?;
    drop(file);
    temporary.replace(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_paths_that_stay_in_the_folder_are_accepted() {
        assert!(stays_inside("1964/Noël"));
        for refused in ["", "..", "a/../../b", "/etc"] {
            assert!(!stays_inside(refused), "{refused}");
        }
    }

    #[test]
    fn verbatim_windows_paths_are_simplified() {
        for (verbatim, simple) in [
            (r"\\?\C:\Photos\a.jpg", r"C:\Photos\a.jpg"),
            (r"\\?\UNC\nas\Photos", r"\\nas\Photos"),
            ("/Users/x/Photos", "/Users/x/Photos"),
        ] {
            assert_eq!(without_verbatim_prefix(verbatim), simple);
        }
    }

    #[test]
    fn renaming_never_replaces_a_file_but_can_change_only_the_case() {
        let dir = temporary_sibling(&std::env::temp_dir().join("rename"));
        fs::create_dir_all(&dir).unwrap();
        let names = || {
            let mut names: Vec<_> = fs::read_dir(&dir).unwrap().flatten().map(|e| e.file_name()).collect();
            names.sort();
            names
        };
        fs::write(dir.join("a.jpg"), "a").unwrap();
        fs::write(dir.join("b.jpg"), "b").unwrap();
        assert!(rename_without_replacing(&dir.join("a.jpg"), &dir.join("b.jpg")).is_err());
        rename_without_replacing(&dir.join("a.jpg"), &dir.join("A.jpg")).unwrap();
        assert_eq!(names(), ["A.jpg", "b.jpg"]);
        assert!(rename_without_replacing(&dir.join("absent.jpg"), &dir.join("Absent.jpg")).is_err());
        assert_eq!(free_path(&dir, "b", "jpg"), dir.join("b (2).jpg"));
        assert_eq!(fs::read(dir.join("b.jpg")).unwrap(), b"b");
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn atomic_write_replaces_content_and_leaves_no_temporary_file() {
        let dir = std::env::temp_dir().join(format!("verso-safe-{}", std::process::id()));
        let target = dir.join("state.json");
        write_atomically(&target, b"one").unwrap();
        write_atomically(&target, b"two").unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"two");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        fs::remove_dir_all(&dir).unwrap();
    }
}
