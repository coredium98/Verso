//! File operations that never leave a half-written or overwritten file behind.

use crate::naming::name_key;
use std::fs::{self, File};
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

static COUNTER: AtomicU64 = AtomicU64::new(0);
const UNFINISHED_AGE: Duration = Duration::from_secs(10 * 60);

/// How the unfinished copies start. The photo itself is never under such a name.
const UNFINISHED: &str = ".verso-copy-";

/// Hidden sibling path. Folder watching ignores names that start with a dot.
pub fn temporary_sibling(path: &Path) -> PathBuf {
    hidden_sibling(path, ".verso-")
}

fn hidden_sibling(path: &Path, start: &str) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let unique = COUNTER.fetch_add(1, Ordering::Relaxed);
    let mut name = format!("{start}{}-{nanos:x}-{unique:x}", std::process::id());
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

/// Windows refuses to move or replace a file while another program reads it, such as an antivirus
/// or the Explorer. They let it go in a moment.
#[cfg(windows)]
fn once_released<T>(file: &Path, act: impl Fn() -> io::Result<T>) -> io::Result<T> {
    use windows::Win32::Foundation::{ERROR_ACCESS_DENIED, ERROR_SHARING_VIOLATION};
    const LONGEST_WAIT: Duration = Duration::from_secs(2);
    let start = std::time::Instant::now();
    loop {
        let done = act();
        let code = done.as_ref().err().and_then(io::Error::raw_os_error).map(|code| code as u32);
        let is_refused = code == Some(ERROR_SHARING_VIOLATION.0) || code == Some(ERROR_ACCESS_DENIED.0);
        if !is_refused || start.elapsed() > LONGEST_WAIT {
            return done;
        }
        // A folder that forbids the change would refuse it again.
        if code == Some(ERROR_ACCESS_DENIED.0) && !is_open_elsewhere(file) {
            return act();
        }
        std::thread::sleep(Duration::from_millis(25));
    }
}

#[cfg(windows)]
fn is_open_elsewhere(file: &Path) -> bool {
    use std::os::windows::fs::OpenOptionsExt;
    use windows::Win32::Foundation::ERROR_SHARING_VIOLATION;
    let opened = File::options().read(true).share_mode(0).open(file);
    opened.is_err_and(|error| error.raw_os_error() == Some(ERROR_SHARING_VIOLATION.0 as i32))
}

/// Other systems move a file at any time.
#[cfg(not(windows))]
fn once_released<T>(_file: &Path, act: impl Fn() -> io::Result<T>) -> io::Result<T> {
    act()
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
    let name = |path: &Path| path.file_name().map(|name| name_key(&name.to_string_lossy()));
    if from.parent() != to.parent() || name(from) != name(to) {
        return rename_to_free_name(from, to);
    }
    let hop = temporary_sibling(from);
    once_released(from, || fs::rename(from, &hop))?;
    // Once the file has left, a file that is still there is another one.
    rename_to_free_name(&hop, to).map_err(|error| match fs::rename(&hop, from) {
        Ok(()) => error,
        Err(_) => io::Error::other(format!("{error} (now named {})", hop.display())),
    })
}

/// The system refuses in one step: another program can take the name at any moment.
fn rename_to_free_name(from: &Path, to: &Path) -> io::Result<()> {
    if to.symlink_metadata().is_ok() {
        return Err(io::Error::new(io::ErrorKind::AlreadyExists, "this name is already used"));
    }
    match once_released(from, || rename_exclusively(from, to)) {
        // Some network disks cannot do it in one step.
        Err(error) if error.kind() == io::ErrorKind::Unsupported => fs::rename(from, to),
        renamed => renamed,
    }
}

#[cfg(target_os = "macos")]
fn rename_exclusively(from: &Path, to: &Path) -> io::Result<()> {
    use std::os::unix::ffi::OsStrExt;
    let text = |path: &Path| std::ffi::CString::new(path.as_os_str().as_bytes());
    let (from, to) = (text(from)?, text(to)?);
    // SAFETY: both texts end with a zero and live until the end of the call.
    if unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), libc::RENAME_EXCL) } == 0 {
        return Ok(());
    }
    let error = io::Error::last_os_error();
    let is_unsupported = error.raw_os_error() == Some(libc::ENOTSUP);
    Err(if is_unsupported { io::ErrorKind::Unsupported.into() } else { error })
}

#[cfg(windows)]
fn rename_exclusively(from: &Path, to: &Path) -> io::Result<()> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::{ERROR_FILENAME_EXCED_RANGE, ERROR_PATH_NOT_FOUND};
    use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVE_FILE_FLAGS};
    // SAFETY: both texts live until the end of the call. Without a flag, nothing is replaced.
    let moved = unsafe { MoveFileExW(&HSTRING::from(from), &HSTRING::from(to), MOVE_FILE_FLAGS(0)) };
    moved.map_err(|error| {
        let code = (error.code().0 & 0xFFFF) as u32;
        // Only the standard library also accepts very long paths.
        if [ERROR_PATH_NOT_FOUND.0, ERROR_FILENAME_EXCED_RANGE.0].contains(&code) {
            return io::ErrorKind::Unsupported.into();
        }
        io::Error::from_raw_os_error(code as i32)
    })
}

#[cfg(not(any(target_os = "macos", windows)))]
fn rename_exclusively(_from: &Path, _to: &Path) -> io::Result<()> {
    Err(io::ErrorKind::Unsupported.into())
}

/// True when only the case or the accents of a name differ.
pub fn same_place(a: &Path, b: &Path) -> bool {
    let name = |path: &Path| path.file_name().map(|name| name_key(&name.to_string_lossy()));
    a.parent() == b.parent() && name(a) == name(b)
}

/// What stays the same when a file or a folder gets another name or another place on its disk. The
/// creation date tells apart two files that use one number, on disks that give it again.
#[cfg(unix)]
pub fn file_identity(path: &Path) -> Option<String> {
    use std::os::unix::fs::MetadataExt;
    let metadata = path.symlink_metadata().ok()?;
    let created = metadata.created().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?;
    Some(format!("{:x}-{:x}", metadata.ino(), created.as_nanos()))
}

/// Opening a file this way does not read it: a photo that is only in the cloud stays there.
#[cfg(windows)]
pub fn file_identity(path: &Path) -> Option<String> {
    use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        GetFileInformationByHandle, BY_HANDLE_FILE_INFORMATION, FILE_FLAG_BACKUP_SEMANTICS,
        FILE_FLAG_OPEN_REPARSE_POINT,
    };
    let flags = FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0;
    let file = File::options().access_mode(0).custom_flags(flags).open(path).ok()?;
    let mut found = BY_HANDLE_FILE_INFORMATION::default();
    // SAFETY: the file stays open during the call, which only fills `found`.
    unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut found) }.ok()?;
    let join = |high: u32, low: u32| u64::from(high) << 32 | u64::from(low);
    let created = join(found.ftCreationTime.dwHighDateTime, found.ftCreationTime.dwLowDateTime);
    Some(format!("{:x}-{created:x}", join(found.nFileIndexHigh, found.nFileIndexLow)))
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
            path: hidden_sibling(target, UNFINISHED),
            kept: false,
        }
    }

    pub fn path(&self) -> &Path {
        &self.path
    }

    /// Flushes the file to disk, then puts it in place of `target`.
    pub fn replace(mut self, target: &Path) -> io::Result<()> {
        once_released(&self.path, || File::options().write(true).open(&self.path))?.sync_all()?;
        once_released(target, || fs::rename(&self.path, target))?;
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

/// Removes the copies that Verso was writing in this folder when it was stopped. Recent ones may be
/// the work of another program of Verso.
pub fn remove_unfinished_copies(folder: &Path) {
    let is_old = |entry: &fs::DirEntry| {
        let modified = entry.metadata().and_then(|metadata| metadata.modified());
        modified.is_ok_and(|date| date.elapsed().is_ok_and(|age| age > UNFINISHED_AGE))
    };
    for entry in fs::read_dir(folder).into_iter().flatten().flatten() {
        if entry.file_name().to_string_lossy().starts_with(UNFINISHED) && is_old(&entry) {
            let _ = fs::remove_file(entry.path());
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
    fn only_old_unfinished_copies_are_removed() {
        let dir = temporary_sibling(&std::env::temp_dir().join("unfinished"));
        fs::create_dir_all(&dir).unwrap();
        let hour_ago = std::time::SystemTime::now() - Duration::from_secs(3600);
        for (name, is_old) in
            [(".verso-copy-1.jpg", true), (".verso-copy-2.jpg", false), (".verso-3.jpg", true), ("a.jpg", true)]
        {
            let file = File::create(dir.join(name)).unwrap();
            if is_old {
                file.set_modified(hour_ago).unwrap();
            }
        }
        remove_unfinished_copies(&dir);
        let mut names: Vec<_> = fs::read_dir(&dir).unwrap().flatten().map(|entry| entry.file_name()).collect();
        names.sort();
        assert_eq!(names, [".verso-3.jpg", ".verso-copy-2.jpg", "a.jpg"]);
        fs::remove_dir_all(&dir).unwrap();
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
        // Even when the name was free a moment before.
        #[cfg(any(target_os = "macos", windows))]
        assert!(rename_exclusively(&dir.join("A.jpg"), &dir.join("b.jpg")).is_err());
        assert_eq!(fs::read(dir.join("b.jpg")).unwrap(), b"b");
        assert!(rename_without_replacing(&dir.join("absent.jpg"), &dir.join("Absent.jpg")).is_err());
        assert_eq!(free_path(&dir, "b", "jpg"), dir.join("b (2).jpg"));
        assert_eq!(fs::read(dir.join("b.jpg")).unwrap(), b"b");
        fs::remove_dir_all(&dir).unwrap();
    }

    /// Another program reads the photo, without letting anyone move it, and closes it a moment later.
    #[cfg(windows)]
    #[test]
    fn a_file_that_another_program_reads_is_changed_once_it_is_closed() {
        use std::os::windows::fs::OpenOptionsExt;
        use windows::Win32::Storage::FileSystem::FILE_SHARE_READ;
        let dir = temporary_sibling(&std::env::temp_dir().join("held"));
        let (photo, renamed) = (dir.join("a.jpg"), dir.join("b.jpg"));
        write_atomically(&photo, b"one").unwrap();
        let hold = |path: &Path| {
            let reader = File::options().read(true).share_mode(FILE_SHARE_READ.0).open(path).unwrap();
            assert!(fs::rename(path, dir.join("moved.jpg")).is_err());
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(300));
                drop(reader);
            })
        };
        hold(&photo);
        write_atomically(&photo, b"two").unwrap();
        hold(&photo);
        rename_without_replacing(&photo, &renamed).unwrap();
        assert_eq!(fs::read(&renamed).unwrap(), b"two");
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
