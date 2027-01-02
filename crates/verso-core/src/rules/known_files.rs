//! Where each file and folder was, to recognize the ones that a person renames in the Finder.
//!
//! A new name does not change the file itself: the system gives it an identity that stays.

use crate::metadata::as_the_host_writes;
use crate::photo_index::follow_paths;
use crate::safe_file::{file_identity, same_place};
use rusqlite::{params, Connection, OptionalExtension};
use std::fs;
use std::path::PathBuf;
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

const TABLE: &str = "CREATE TABLE IF NOT EXISTS known_files (
    identity TEXT PRIMARY KEY,
    path TEXT NOT NULL UNIQUE
) WITHOUT ROWID;";

/// Losing this list only means that a file with a new name looks like a new file.
pub struct KnownFiles {
    /// `None` keeps the list in memory.
    file: Option<PathBuf>,
    connection: Mutex<Option<Connection>>,
}

impl KnownFiles {
    pub fn new(file: Option<PathBuf>) -> Self {
        Self { file, connection: Mutex::new(None) }
    }

    /// Learns where these files are now. Answers the ones that were at another place before, which
    /// nothing else took since.
    pub fn look_at(&self, paths: &[PathBuf]) -> Vec<(PathBuf, PathBuf)> {
        let found: Vec<(String, &PathBuf)> =
            paths.iter().filter_map(|path| Some((file_identity(path)?, path))).collect();
        self.run(|connection| {
            let transaction = connection.transaction()?;
            let mut moves = Vec::new();
            {
                let mut know = transaction.prepare("SELECT path FROM known_files WHERE identity = ?1")?;
                let mut replace = transaction
                    .prepare("INSERT OR REPLACE INTO known_files (identity, path) VALUES (?1, ?2)")?;
                for (identity, path) in found {
                    let path = &as_the_host_writes(path);
                    let text = path.to_string_lossy();
                    let known: Option<String> =
                        know.query_row([&identity], |row| row.get(0)).optional()?;
                    if known.as_deref() == Some(&*text) {
                        continue;
                    }
                    let before = known.map(PathBuf::from);
                    // Two names can lead to one file: it did not leave the first one.
                    let has_left = |before: &PathBuf| {
                        same_place(before, path) || file_identity(before).as_ref() != Some(&identity)
                    };
                    moves.extend(before.filter(has_left).map(|before| (before, path.clone())));
                    replace.execute(params![identity, text])?;
                }
            }
            transaction.commit()?;
            Ok(moves)
        })
        .unwrap_or_default()
    }

    /// Follows what Verso renames itself, in order.
    pub fn follow(&self, renames: &[(PathBuf, PathBuf)]) {
        self.run(|connection| {
            let transaction = connection.transaction()?;
            follow_paths(&transaction, &["known_files"], renames)?;
            transaction.commit()
        });
    }

    fn run<T>(&self, work: impl FnOnce(&mut Connection) -> rusqlite::Result<T>) -> Option<T> {
        let mut connection = self.connection.lock().unwrap_or_else(PoisonError::into_inner);
        if connection.is_none() {
            *connection = self.open();
        }
        connection.as_mut().and_then(|connection| work(connection).ok())
    }

    fn open(&self) -> Option<Connection> {
        let Some(file) = &self.file else {
            return prepare(Connection::open_in_memory());
        };
        fs::create_dir_all(file.parent()?).ok()?;
        prepare(Connection::open(file)).or_else(|| {
            // A damaged list is only built again.
            fs::remove_file(file).ok()?;
            prepare(Connection::open(file))
        })
    }
}

fn prepare(connection: rusqlite::Result<Connection>) -> Option<Connection> {
    let connection = connection.ok()?;
    connection.busy_timeout(Duration::from_secs(5)).ok()?;
    let settings = "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;";
    connection.execute_batch(&format!("{settings}{TABLE}")).ok()?;
    Some(connection)
}

