//! Remembers what was computed from a folder until its content changes.

use super::lock;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, SystemTime};

const LIMIT: usize = 5_000;

/// Some disks give the same time to two changes made this close to each other.
const SETTLED_AFTER: Duration = Duration::from_secs(3);

/// Adding, removing or renaming a file changes the date of its folder.
///
/// Not on Windows: FAT and exFAT disks keep the date of the folder there, so an old value could be
/// taken for the current one.
fn settled_date(folder: &Path) -> Option<SystemTime> {
    if cfg!(windows) {
        return None;
    }
    let modified = folder.symlink_metadata().ok()?.modified().ok()?;
    let age = SystemTime::now().duration_since(modified).ok()?;
    (age > SETTLED_AFTER).then_some(modified)
}

/// `Context` holds everything else the value depends on.
pub struct FolderCache<Context, Value> {
    entries: Mutex<HashMap<PathBuf, (SystemTime, Context, Value)>>,
}

impl<Context, Value> Default for FolderCache<Context, Value> {
    fn default() -> Self {
        Self { entries: Mutex::default() }
    }
}

impl<Context: PartialEq, Value: Clone> FolderCache<Context, Value> {
    pub fn get(&self, folder: &Path, context: Context, compute: impl FnOnce() -> Value) -> Value {
        // Read before computing: a change made during the work is then seen as new content.
        let Some(date) = settled_date(folder) else {
            return compute();
        };
        if let Some((known_date, known_context, value)) = lock(&self.entries).get(folder) {
            if *known_date == date && *known_context == context {
                return value.clone();
            }
        }
        let value = compute();
        let mut entries = lock(&self.entries);
        if entries.len() >= LIMIT {
            entries.clear();
        }
        entries.insert(folder.to_path_buf(), (date, context, value.clone()));
        value
    }
}

#[cfg(all(test, not(windows)))]
mod tests {
    use super::*;
    use std::fs::{self, File};

    #[test]
    fn a_folder_is_read_again_only_when_it_or_the_context_changed() {
        let folder = crate::safe_file::temporary_sibling(&std::env::temp_dir().join("cache"));
        fs::create_dir_all(&folder).unwrap();
        let set_age = |seconds| {
            let date = SystemTime::now() - Duration::from_secs(seconds);
            File::open(&folder).unwrap().set_modified(date).unwrap();
        };
        let cache = FolderCache::default();
        let mut reads = 0;
        let mut read = |context: u8| {
            cache.get(&folder, context, || {
                reads += 1;
                reads
            })
        };
        set_age(60);
        assert_eq!([read(0), read(0), read(1), read(1)], [1, 1, 2, 2]);
        set_age(30);
        assert_eq!([read(1), read(1)], [3, 3]);
        set_age(0);
        assert_eq!([read(1), read(1)], [4, 5]);
        fs::remove_dir_all(&folder).unwrap();
    }
}
