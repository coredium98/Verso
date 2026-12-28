//! Durable storage of the application state in one JSON file.

use crate::safe_file::write_atomically;
use serde::{de::DeserializeOwned, Serialize};
use std::fs;
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub struct StateStore {
    file: PathBuf,
}

impl StateStore {
    pub fn new(file: PathBuf) -> Self {
        Self { file }
    }

    /// Loads the state. An unreadable file is set aside, never overwritten, and the copy made at
    /// the last successful start is used instead.
    pub fn load<T: DeserializeOwned>(&self) -> Option<T> {
        match fs::read(&self.file) {
            Ok(bytes) => {
                if let Ok(state) = serde_json::from_slice(&bytes) {
                    let _ = write_atomically(&self.sibling("backup"), &bytes);
                    return Some(state);
                }
            }
            Err(e) if e.kind() == ErrorKind::NotFound => return self.load_backup(),
            Err(_) => {}
        }
        let seconds = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |d| d.as_secs());
        let _ = fs::rename(&self.file, self.sibling(&format!("damaged-{seconds}")));
        self.load_backup()
    }

    pub fn save<T: Serialize>(&self, state: &T) -> Result<(), String> {
        let bytes = serde_json::to_vec_pretty(state).map_err(|e| e.to_string())?;
        write_atomically(&self.file, &bytes).map_err(|e| e.to_string())
    }

    fn load_backup<T: DeserializeOwned>(&self) -> Option<T> {
        serde_json::from_slice(&fs::read(self.sibling("backup")).ok()?).ok()
    }

    fn sibling(&self, label: &str) -> PathBuf {
        let stem = Path::new(&self.file)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("state");
        self.file.with_file_name(format!("{stem}.{label}.json"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_damaged_file_is_kept_aside_and_the_last_good_state_is_used() {
        let dir = std::env::temp_dir().join(format!("verso-state-{}", std::process::id()));
        let file = dir.join("state.json");
        let store = StateStore::new(file.clone());
        assert_eq!(store.load::<Vec<u8>>(), None);
        store.save(&vec![1u8, 2]).unwrap();
        assert_eq!(store.load::<Vec<u8>>(), Some(vec![1, 2]));

        fs::write(&file, b"[1, 2").unwrap();
        assert_eq!(store.load::<Vec<u8>>(), Some(vec![1, 2]));
        let damaged = fs::read_dir(&dir)
            .unwrap()
            .flatten()
            .find(|e| e.file_name().to_string_lossy().contains("damaged"))
            .expect("the damaged file is kept");
        assert_eq!(fs::read(damaged.path()).unwrap(), b"[1, 2");
        fs::remove_dir_all(&dir).unwrap();
    }
}
