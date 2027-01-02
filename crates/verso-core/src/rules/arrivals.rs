//! Photos that arrive in watched folders. The host reports what changed on the disk, and this
//! module decides which folders to sort and when to look again at those still receiving files.

use super::model::moved;
use super::{lock, RuleBook};
use crate::safe_file::canonical;
use crate::sidecar;
use serde::Deserialize;
use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::time::{Duration, Instant};

const FIRST_WAIT: Duration = Duration::from_millis(750);

/// A copy normally ends within seconds. A forgotten `.part` file never does.
const MAX_LOOKS: u32 = 10;

/// One change reported by the system.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiskChange {
    pub path: PathBuf,
    /// The system lost the details: anything below may have changed.
    #[serde(default)]
    pub includes_subfolders: bool,
}

/// Folders with unfinished files. Each wait is longer than the previous one, then they stop.
#[derive(Default)]
pub struct Waiting {
    folders: HashMap<PathBuf, Look>,
}

struct Look {
    number: u32,
    at: Instant,
}

impl Waiting {
    /// Plans the look that comes after `done` others.
    fn plan(&mut self, folder: PathBuf, done: u32, now: Instant) {
        if done < MAX_LOOKS {
            let at = now + FIRST_WAIT * 2u32.pow(done);
            self.folders.insert(folder, Look { number: done + 1, at });
        }
    }

    /// The folders to look at now, with the number of this look.
    fn take_due(&mut self, now: Instant) -> BTreeMap<PathBuf, u32> {
        let due = |look: &Look| look.at <= now;
        let folders = self.folders.iter().filter(|(_, look)| due(look));
        let folders = folders.map(|(folder, look)| (folder.clone(), look.number)).collect();
        self.folders.retain(|_, look| !due(look));
        folders
    }

    fn next_look(&self, now: Instant) -> Option<Duration> {
        let next = self.folders.values().map(|look| look.at).min()?;
        Some(next.saturating_duration_since(now))
    }
}

impl RuleBook {
    /// Sorts and numbers the photos of the folders that changed. Answers how long to wait before
    /// calling `look_again`, when some files are not complete yet.
    pub fn disk_changed(&self, changes: &[DiskChange]) -> Option<Duration> {
        let changes = &self.without_links(changes);
        if self.is_edited_elsewhere(changes) {
            self.edits_elsewhere.fetch_add(1, Ordering::Relaxed);
        }
        let folders = self.changed_folders(changes);
        self.look(folders.into_iter().map(|folder| (folder, 0)).collect())
    }

    /// Looks again at the folders that were still receiving files.
    pub fn look_again(&self) -> Option<Duration> {
        let due = lock(&self.waiting).take_due(Instant::now());
        self.look(due)
    }

    fn look(&self, folders: BTreeMap<PathBuf, u32>) -> Option<Duration> {
        let unfinished = {
            let _action = lock(&self.actions);
            let folders: Vec<PathBuf> = folders.keys().cloned().collect();
            self.follow_names_given_elsewhere(&folders);
            if folders.is_empty() || self.read(|s| s.is_globally_paused || s.master_files_locked) {
                Vec::new()
            } else {
                self.sort_and_number(folders)
            }
        };
        let mut waiting = lock(&self.waiting);
        let now = Instant::now();
        waiting.folders.retain(|folder, _| !folders.contains_key(folder));
        for folder in unfinished {
            let done = folders.get(&folder).copied().unwrap_or(0);
            waiting.plan(folder, done, now);
        }
        waiting.next_look(now)
    }

    /// The system reports real paths. A watched folder can be reached through a link.
    fn without_links(&self, changes: &[DiskChange]) -> Vec<DiskChange> {
        let links: Vec<(PathBuf, PathBuf)> = self.read(|state| {
            let roots = state.rules.iter().map(|rule| rule.root().to_path_buf());
            roots.filter_map(|root| Some((canonical(&root).ok()?, root))).collect()
        });
        let change = |DiskChange { path, includes_subfolders }: &DiskChange| DiskChange {
            path: moved(path, &links),
            includes_subfolders: *includes_subfolders,
        };
        changes.iter().map(change).collect()
    }

    /// True when another program changed photos, or their sidecars, that Verso already read.
    fn is_edited_elsewhere(&self, changes: &[DiskChange]) -> bool {
        let photos = changes.iter().flat_map(|change| {
            let mut photos = sidecar::photos_of(&change.path);
            photos.push(change.path.clone());
            photos
        });
        let photos: Vec<PathBuf> = photos.collect();
        changes.iter().any(|change| change.includes_subfolders)
            || self.library.index.has_outdated_metadata(&photos).unwrap_or(false)
    }

    fn changed_folders(&self, changes: &[DiskChange]) -> Vec<PathBuf> {
        let mut folders = Vec::new();
        for DiskChange { path, includes_subfolders } in changes {
            let folder = if path.is_dir() { Some(path.as_path()) } else { path.parent() };
            let Some(folder) = folder.filter(|folder| folder.is_dir()) else {
                continue;
            };
            if *includes_subfolders {
                let inside = self.subfolders_of(folder, true);
                folders.extend(inside.iter().map(|relative| folder.join(relative)));
            }
            folders.push(folder.to_path_buf());
        }
        folders.sort_unstable();
        folders.dedup();
        folders
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_leftover_unfinished_file_stops_being_checked() {
        let mut waiting = Waiting::default();
        let mut now = Instant::now();
        let folder = PathBuf::from("scans");
        let mut waits = Vec::new();
        waiting.plan(folder.clone(), 0, now);
        while let Some(wait) = waiting.next_look(now) {
            assert!(waiting.take_due(now).is_empty());
            waits.push(wait.as_millis());
            now += wait;
            let looks = waiting.take_due(now);
            waiting.plan(folder.clone(), looks[&folder], now);
        }
        assert_eq!(waits.len(), MAX_LOOKS as usize);
        assert_eq!(waits[..3], [750, 1500, 3000]);
    }
}
