//! What is on the disk in a watched folder.

use super::folder_cache::FolderCache;
use crate::naming::{sort_naturally, split_extension};
use crate::sidecar::without_companions;
use std::collections::HashSet;
use std::fs::{self, File, Metadata};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};
use std::{env, io, thread};

/// More folders than this would make every list too slow to read.
const MAX_SUBFOLDERS: usize = 10_000;

const TOOL_FOLDERS: &[&str] = &["node_modules", "DerivedData", "__pycache__"];

/// Folders that belong to one program. Renaming what they contain would damage them.
const LIBRARY_EXTENSIONS: &[&str] = &[
    "photoslibrary", "photolibrary", "migratedphotolibrary", "aplibrary", "lrdata", "lrlibrary",
    "lrcat-data", "cocatalog", "cosessiondb", "imovielibrary", "fcpbundle", "tvlibrary",
    "musiclibrary", "theater", "app", "bundle", "framework", "pkg", "rtfd", "xcodeproj",
];

/// Names of the files directly inside a folder, without those that follow a photo.
/// Fails when the folder cannot be read.
pub fn read_folder(folder: &Path) -> io::Result<Vec<String>> {
    let files = fs::read_dir(folder)?
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()));
    let mut names: Vec<String> =
        files.filter_map(|entry| entry.file_name().into_string().ok()).collect();
    names.sort_unstable();
    Ok(without_companions(names))
}

/// Folders that Verso never opens: hidden ones, those of tools, and the libraries of other programs.
pub fn is_skipped_folder(name: &str, metadata: Option<Metadata>) -> bool {
    #[cfg(target_os = "macos")]
    let has_hidden_flag = metadata.is_some_and(|metadata| {
        use std::os::macos::fs::MetadataExt;
        const UF_HIDDEN: u32 = 0x8000;
        metadata.st_flags() & UF_HIDDEN != 0
    });
    #[cfg(windows)]
    let has_hidden_flag = metadata.is_some_and(|metadata| {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_HIDDEN: u32 = 0x2;
        metadata.file_attributes() & FILE_ATTRIBUTE_HIDDEN != 0
    });
    #[cfg(not(any(target_os = "macos", windows)))]
    let has_hidden_flag = {
        let _ = metadata;
        false
    };
    let extension = split_extension(name).1.to_ascii_lowercase();
    name.starts_with('.')
        || has_hidden_flag
        || TOOL_FOLDERS.contains(&name)
        || LIBRARY_EXTENSIONS.contains(&extension.as_str())
}

pub fn child_folders(folder: &Path) -> Vec<String> {
    let Ok(entries) = fs::read_dir(folder) else {
        return Vec::new();
    };
    let folders = entries.flatten().filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_dir()));
    let mut names: Vec<String> = folders
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            (!is_skipped_folder(&name, entry.metadata().ok())).then_some(name)
        })
        .collect();
    sort_naturally(&mut names);
    names
}

/// Only folders that changed are listed again, so a large library costs one check per folder.
pub fn subfolders(
    root: &Path,
    include_nested: bool,
    cache: &FolderCache<(), Vec<String>>,
) -> Vec<String> {
    let mut found: Vec<String> = Vec::new();
    let mut pending = vec![String::new()];
    while let Some(parent) = pending.pop() {
        let folder = root.join(&parent);
        let names = cache.get(&folder, (), || child_folders(&folder));
        let paths = names.into_iter().map(|name| {
            if parent.is_empty() { name } else { format!("{parent}/{name}") }
        });
        let paths: Vec<String> = paths.take(MAX_SUBFOLDERS - found.len()).collect();
        found.extend(paths.iter().cloned());
        if !include_nested || found.len() >= MAX_SUBFOLDERS {
            break;
        }
        pending.extend(paths.into_iter().rev());
    }
    sort_naturally(&mut found);
    found
}

/// A folder and everything inside it, without a limit.
pub fn tree(root: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut pending = vec![root.to_path_buf()];
    while let Some(folder) = pending.pop() {
        pending.extend(child_folders(&folder).into_iter().map(|name| folder.join(name)));
        found.push(folder);
    }
    found
}

/// True for folders of the system and for the whole personal folder.
pub fn is_restricted_folder(folder: &Path) -> bool {
    let mut restricted: Vec<PathBuf> = Vec::new();
    if cfg!(windows) {
        let folders = ["windir", "ProgramFiles", "ProgramFiles(x86)", "ProgramData"];
        restricted.extend(folders.iter().filter_map(env::var_os).map(PathBuf::from));
        if let Ok(drive) = env::var("SystemDrive") {
            let drive = PathBuf::from(format!(r"{drive}\"));
            restricted.extend([drive.join("Users"), drive]);
        }
    } else {
        let folders = ["/", "/System", "/Applications", "/Library", "/Users", "/Volumes", "/private"];
        restricted.extend(folders.iter().map(PathBuf::from));
    }
    if let Some(home) = dirs::home_dir() {
        restricted.extend([home.join("Library"), home.join("AppData"), home]);
    }
    let key = |path: &Path| crate::naming::name_key(&path.to_string_lossy());
    let folder = key(folder);
    restricted.iter().any(|path| key(path) == folder)
}

const SETTLE_TIME: Duration = Duration::from_millis(220);

/// Size and date of a file that has content and that no other program keeps for itself.
fn probe(path: &Path) -> Option<(u64, SystemTime)> {
    let metadata = File::open(path).ok()?.metadata().ok()?;
    (metadata.is_file() && metadata.len() > 0).then_some((metadata.len(), metadata.modified().ok()?))
}

/// The files that are complete: they do not change while this waits once for all of them.
pub fn settled(files: Vec<PathBuf>) -> HashSet<PathBuf> {
    let before: Vec<_> = files.into_iter().filter_map(|file| Some((probe(&file)?, file))).collect();
    if !before.is_empty() {
        thread::sleep(SETTLE_TIME);
    }
    let unchanged = before.into_iter().filter(|(state, file)| probe(file).as_ref() == Some(state));
    unchanged.map(|(_, file)| file).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::sync::atomic::{AtomicBool, Ordering};

    #[test]
    fn a_file_that_another_program_still_writes_is_not_ready() {
        let folder = crate::safe_file::temporary_sibling(&env::temp_dir().join("settled"));
        fs::create_dir_all(&folder).unwrap();
        let [done, copying, empty] = ["done.jpg", "copying.jpg", "empty.jpg"].map(|n| folder.join(n));
        fs::write(&done, "photo").unwrap();
        fs::write(&copying, "start").unwrap();
        fs::write(&empty, "").unwrap();
        let stop = AtomicBool::new(false);
        let mut file = File::options().append(true).open(&copying).unwrap();
        let ready = thread::scope(|scope| {
            scope.spawn(|| {
                while !stop.load(Ordering::Relaxed) {
                    file.write_all(b"more").unwrap();
                    thread::sleep(Duration::from_millis(10));
                }
            });
            let ready = settled(vec![done.clone(), copying, empty]);
            stop.store(true, Ordering::Relaxed);
            ready
        });
        assert_eq!(ready, HashSet::from([done]));
        fs::remove_dir_all(&folder).unwrap();
    }
}
