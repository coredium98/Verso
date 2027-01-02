//! Undo history for metadata writes, stored on disk so it survives a restart.
//!
//! Each user action is one JSON Lines file. An entry is appended before its photo is modified, so
//! an interrupted batch can still be undone.

use super::error::{EditError, ErrorCode};
use super::tags::TagMap;
use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Older actions are discarded. Entries hold a few tags each, never picture data.
const MAX_GROUPS: usize = 200;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct JournalEntry {
    pub path: PathBuf,
    /// The change is in the sidecar of the photo.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub in_sidecar: bool,
    pub before: TagMap,
    pub after: TagMap,
}

#[derive(Debug, Clone)]
pub struct JournalGroup {
    file: PathBuf,
    pub entries: Vec<JournalEntry>,
}

#[derive(Debug)]
pub struct UndoJournal {
    directory: PathBuf,
}

/// What can be undone, and what was undone since.
pub struct History {
    pub done: UndoJournal,
    /// Forgotten when the app starts, as in the other apps.
    pub undone: UndoJournal,
}

impl History {
    pub fn new(directory: PathBuf) -> Self {
        let undone = directory.join("undone");
        let _ = fs::remove_dir_all(&undone);
        Self { done: UndoJournal::new(directory), undone: UndoJournal::new(undone) }
    }

    pub fn follow_renames(&self, renames: &[(PathBuf, PathBuf)]) {
        self.done.follow_renames(renames);
        self.undone.follow_renames(renames);
    }

    /// Keeps an action that was just undone.
    pub fn remember_undone(&self, group: &JournalGroup, entries: &[JournalEntry]) -> Result<(), EditError> {
        self.undone.forget(|started_at| started_at < group.started_at());
        self.undone.add(group, entries)
    }

    /// The action to do again, unless something else was changed inside photos since.
    pub fn next_undone(&self) -> Option<JournalGroup> {
        let group = self.undone.earliest_group()?;
        (Some(group.started_at()) >= self.done.latest_started_at()).then_some(group)
    }
}

impl JournalGroup {
    /// In Unix milliseconds.
    pub fn started_at(&self) -> u64 {
        started_at(&self.file)
    }

    pub fn name(&self) -> &str {
        group_name(&self.file)
    }
}

impl UndoJournal {
    pub fn new(directory: PathBuf) -> Self {
        Self { directory }
    }

    pub fn is_empty(&self) -> bool {
        self.group_files().is_empty()
    }

    /// Opens the group named `group_id`. Reusing the latest group's name extends that action.
    pub fn open_group(&self, group_id: &str) -> Result<GroupWriter, EditError> {
        fs::create_dir_all(&self.directory).map_err(unavailable)?;
        let files = self.group_files();
        let name: String = group_id
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
            .take(80)
            .collect();
        if let Some(latest) = files.last() {
            if !name.is_empty() && group_name(latest) == name {
                return GroupWriter::open(latest.clone());
            }
        }
        // The start time also orders the groups, even when the clock goes back.
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |elapsed| elapsed.as_millis() as u64);
        let next = files
            .last()
            .map_or(now, |latest| now.max(started_at(latest) + 1));
        for stale in files.iter().rev().skip(MAX_GROUPS - 1) {
            let _ = fs::remove_file(stale);
        }
        GroupWriter::open(self.directory.join(format!("{next:013}_{name}.jsonl")))
    }

    /// When the latest action started, in Unix milliseconds.
    pub fn latest_started_at(&self) -> Option<u64> {
        self.group_files().last().map(|file| started_at(file))
    }

    pub fn latest_group(&self) -> Option<JournalGroup> {
        self.group_files().pop().and_then(Self::read)
    }

    fn earliest_group(&self) -> Option<JournalGroup> {
        self.group_files().into_iter().next().and_then(Self::read)
    }

    /// Drops some actions. Their start is in Unix milliseconds.
    pub fn forget(&self, is_old: impl Fn(u64) -> bool) {
        for file in self.group_files().iter().filter(|file| is_old(started_at(file))) {
            let _ = fs::remove_file(file);
        }
    }

    /// Adds entries of a group of another journal, at the same date.
    pub fn add(&self, group: &JournalGroup, entries: &[JournalEntry]) -> Result<(), EditError> {
        if entries.is_empty() {
            return Ok(());
        }
        fs::create_dir_all(&self.directory).map_err(unavailable)?;
        let name = group.file.file_name().unwrap_or_default();
        let mut writer = GroupWriter::open(self.directory.join(name))?;
        entries.iter().try_for_each(|entry| writer.record(entry))
    }

    fn read(file: PathBuf) -> Option<JournalGroup> {
        let reader = BufReader::new(File::open(&file).ok()?);
        let entries = reader
            .lines()
            .map_while(Result::ok)
            // A crash can truncate the last line. That photo was not modified yet.
            .filter_map(|line| serde_json::from_str(&line).ok())
            .collect();
        Some(JournalGroup { file, entries })
    }

    /// Drops the entries that were undone. Failed ones stay available for another attempt.
    pub fn finish(
        &self,
        group: &JournalGroup,
        remaining: &[JournalEntry],
    ) -> Result<(), EditError> {
        if remaining.is_empty() {
            return match fs::remove_file(&group.file) {
                Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(unavailable(e)),
                _ => Ok(()),
            };
        }
        rewrite(&group.file, remaining)
    }

    /// Follows files and folders that Verso renamed or moved.
    pub fn follow_renames(&self, renames: &[(PathBuf, PathBuf)]) {
        if renames.is_empty() {
            return;
        }
        for file in self.group_files() {
            let Ok(content) = fs::read_to_string(&file) else {
                continue;
            };
            let mut changed = false;
            let entries: Vec<JournalEntry> = content
                .lines()
                .filter_map(|line| serde_json::from_str::<JournalEntry>(line).ok())
                .map(|mut entry| {
                    // Renames are applied in order: one file can be renamed several times.
                    for (from, to) in renames {
                        if let Ok(inside) = entry.path.strip_prefix(from) {
                            entry.path = if inside.as_os_str().is_empty() {
                                to.clone()
                            } else {
                                to.join(inside)
                            };
                            changed = true;
                        }
                    }
                    entry
                })
                .collect();
            if changed {
                let _ = rewrite(&file, &entries);
            }
        }
    }

    fn group_files(&self) -> Vec<PathBuf> {
        let mut files: Vec<PathBuf> = fs::read_dir(&self.directory)
            .into_iter()
            .flatten()
            .flatten()
            .map(|entry| entry.path())
            .filter(|path| path.extension().is_some_and(|ext| ext == "jsonl"))
            .collect();
        files.sort();
        files
    }
}

pub struct GroupWriter {
    path: PathBuf,
    file: File,
}

impl GroupWriter {
    fn open(path: PathBuf) -> Result<Self, EditError> {
        let file = OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
            .map_err(unavailable)?;
        Ok(Self { path, file })
    }

    pub fn record(&mut self, entry: &JournalEntry) -> Result<(), EditError> {
        let mut line = serde_json::to_vec(entry).map_err(unavailable)?;
        line.push(b'\n');
        self.file
            .write_all(&line)
            .and_then(|_| self.file.sync_data())
            .map_err(unavailable)
    }

    /// Removes a group that recorded nothing, so undo never offers an empty action.
    pub fn discard_if_empty(self) {
        if self.file.metadata().is_ok_and(|meta| meta.len() == 0) {
            let _ = fs::remove_file(&self.path);
        }
    }
}

fn unavailable(error: impl std::fmt::Display) -> EditError {
    EditError::new(ErrorCode::HistoryUnavailable, error.to_string())
}

fn rewrite(path: &Path, entries: &[JournalEntry]) -> Result<(), EditError> {
    let mut content = String::new();
    for entry in entries {
        content.push_str(&serde_json::to_string(entry).map_err(unavailable)?);
        content.push('\n');
    }
    crate::safe_file::write_atomically(path, content.as_bytes()).map_err(unavailable)
}

fn started_at(path: &Path) -> u64 {
    stem(path)
        .split_once('_')
        .and_then(|(time, _)| time.parse().ok())
        .unwrap_or(0)
}

fn group_name(path: &Path) -> &str {
    stem(path).split_once('_').map_or("", |(_, name)| name)
}

fn stem(path: &Path) -> &str {
    path.file_stem().and_then(|s| s.to_str()).unwrap_or("")
}
