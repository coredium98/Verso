//! Tells the shared core what changed in the watched folders. The Mac app does it with FSEvents.

use notify::event::ModifyKind;
use notify::{recommended_watcher, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};
use verso_core::daemon::VersoDaemon;
use verso_core::rules::DiskChange;

/// Copying a folder reports hundreds of changes: they are sorted together.
const GATHERING_TIME: Duration = Duration::from_millis(500);

enum Message {
    Folders(Vec<PathBuf>),
    Disk(notify::Result<Event>),
}

pub struct FolderWatcher {
    messages: Sender<Message>,
}

impl FolderWatcher {
    /// `on_sorted` runs after each time the core looked at the folders that changed.
    pub fn start(
        daemon: Arc<VersoDaemon>,
        on_sorted: impl Fn() + Send + 'static,
    ) -> notify::Result<Self> {
        let (messages, received) = channel();
        let changes = messages.clone();
        let watcher = recommended_watcher(move |change| {
            let _ = changes.send(Message::Disk(change));
        })?;
        let watching = Watching::new(daemon, watcher);
        thread::Builder::new()
            .name("verso-folder-watcher".into())
            .spawn(move || watching.run(&received, on_sorted))?;
        Ok(Self { messages })
    }

    /// Replaces the folders to watch. A folder that could not be watched before is tried again, such
    /// as one on a disk that was unplugged.
    pub fn watch(&self, folders: Vec<PathBuf>) {
        let _ = self.messages.send(Message::Folders(folders));
    }
}

struct Watching {
    daemon: Arc<VersoDaemon>,
    watcher: RecommendedWatcher,
    folders: Vec<PathBuf>,
    /// Folders to watch that are not there, for example on a disk that is unplugged.
    absent: Vec<PathBuf>,
    /// What changed, and whether everything below it may have changed too.
    changes: BTreeMap<PathBuf, bool>,
}

impl Watching {
    fn new(daemon: Arc<VersoDaemon>, watcher: RecommendedWatcher) -> Self {
        let (folders, absent) = (Vec::new(), Vec::new());
        Self { daemon, watcher, folders, absent, changes: BTreeMap::new() }
    }

    fn run(mut self, received: &Receiver<Message>, on_sorted: impl Fn()) {
        // Names can have changed while Verso was closed.
        self.daemon.rules().catch_up();
        on_sorted();
        let mut sort_at: Option<Instant> = None;
        // Some files were still being copied.
        let mut look_at: Option<Instant> = None;
        loop {
            let message = match [sort_at, look_at].into_iter().flatten().min() {
                Some(at) => received.recv_timeout(at.saturating_duration_since(Instant::now())),
                None => received.recv().map_err(|_| RecvTimeoutError::Disconnected),
            };
            match message {
                Ok(Message::Folders(folders)) => {
                    if self.watch(folders) {
                        // Names can have changed on another computer.
                        self.daemon.rules().catch_up();
                        on_sorted();
                    }
                }
                Ok(Message::Disk(change)) => {
                    self.remember(change);
                    if !self.changes.is_empty() {
                        sort_at.get_or_insert_with(|| Instant::now() + GATHERING_TIME);
                    }
                }
                Err(RecvTimeoutError::Timeout) => {
                    let rules = self.daemon.rules();
                    let wait = if sort_at.take_if(|at| *at <= Instant::now()).is_some() {
                        let changes = std::mem::take(&mut self.changes).into_iter();
                        let changes: Vec<DiskChange> = changes
                            .map(|(path, includes_subfolders)| DiskChange { path, includes_subfolders })
                            .collect();
                        rules.disk_changed(&changes)
                    } else {
                        rules.look_again()
                    };
                    look_at = wait.map(|wait| Instant::now() + wait);
                    on_sorted();
                }
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
    }

    /// Answers whether a folder came back.
    fn watch(&mut self, wanted: Vec<PathBuf>) -> bool {
        // The system forgets a folder that was deleted or unplugged, and does not find it again.
        let (wanted, absent): (Vec<_>, Vec<_>) =
            wanted.into_iter().partition(|folder| folder.is_dir());
        let is_back = self.absent.iter().any(|folder| wanted.contains(folder));
        self.absent = absent;
        for folder in self.folders.iter().filter(|folder| !wanted.contains(folder)) {
            let _ = self.watcher.unwatch(folder);
        }
        self.folders.retain(|folder| wanted.contains(folder));
        for folder in wanted {
            if self.folders.contains(&folder) {
                continue;
            }
            match self.watcher.watch(&folder, RecursiveMode::Recursive) {
                Ok(()) => self.folders.push(folder),
                Err(error) => eprintln!("A folder cannot be watched: {error}"),
            }
        }
        is_back
    }

    /// A disk can leave and come back between two calls of `watch`.
    fn notice_absent(&mut self) {
        let folders = std::mem::take(&mut self.folders);
        let (present, absent): (Vec<_>, Vec<_>) =
            folders.into_iter().partition(|folder| folder.is_dir());
        for folder in &absent {
            let _ = self.watcher.unwatch(folder);
        }
        self.folders = present;
        self.absent.extend(absent);
    }

    fn remember(&mut self, change: notify::Result<Event>) {
        let event = match change {
            Ok(event) => event,
            Err(error) => {
                eprintln!("Folder watching: {error}");
                return self.notice_absent();
            }
        };
        if event.kind.is_remove() && event.paths.iter().any(|path| self.folders.contains(path)) {
            self.notice_absent();
        }
        if event.need_rescan() {
            // The system lost some changes, and does not always say where.
            let lost = if event.paths.is_empty() { self.folders.clone() } else { event.paths };
            self.changes.extend(lost.into_iter().map(|path| (path, true)));
        } else if !matches!(event.kind, EventKind::Access(_)) {
            // A folder that was moved here is reported once, without what it contains.
            let may_be_new = matches!(
                event.kind,
                EventKind::Any | EventKind::Create(_) | EventKind::Modify(ModifyKind::Name(_))
            );
            for path in event.paths {
                let is_new_folder = may_be_new && path.is_dir();
                *self.changes.entry(path).or_default() |= is_new_folder;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::fs;
    use verso_core::safe_file::{canonical, temporary_sibling};

    fn wait_until(what: &str, is_true: impl Fn() -> bool) {
        let limit = Instant::now() + Duration::from_secs(20);
        while !is_true() {
            assert!(Instant::now() < limit, "{what}");
            thread::sleep(Duration::from_millis(50));
        }
    }

    #[test]
    fn a_folder_on_a_disk_that_was_unplugged_is_watched_again_once_it_is_back() {
        let home = temporary_sibling(&canonical(&std::env::temp_dir()).unwrap().join("disk"));
        let (root, unplugged) = (home.join("Photos"), home.join("Unplugged"));
        fs::create_dir_all(&root).unwrap();
        let daemon = VersoDaemon::new(Some(home.join("state.json")), home.join("index.sqlite"));
        let mut watching =
            Watching::new(Arc::new(daemon), recommended_watcher(|_: notify::Result<Event>| {}).unwrap());

        let mut look = || (watching.watch(vec![root.clone()]), watching.folders.clone());
        assert_eq!(look(), (false, vec![root.clone()]));
        fs::rename(&root, &unplugged).unwrap();
        assert_eq!(look(), (false, vec![]));
        fs::rename(&unplugged, &root).unwrap();
        assert_eq!(look(), (true, vec![root.clone()]));
        // It is only looked at once.
        assert_eq!(look(), (false, vec![root.clone()]));
        let _ = fs::remove_dir_all(&home);
    }

    #[test]
    fn photos_that_arrive_are_numbered_until_the_folder_is_no_longer_watched() {
        let temporary = canonical(&std::env::temp_dir()).unwrap();
        let home = temporary_sibling(&temporary.join("watcher"));
        // The watched folder must not be hidden, unlike `home`.
        let root = home.join("Photos");
        fs::create_dir_all(root.join("Noel")).unwrap();
        let daemon = VersoDaemon::new(Some(home.join("state.json")), home.join("index.sqlite"));
        let daemon = Arc::new(daemon);
        let folder = json!({ "path": root, "targetMode": "subfolders" });
        let rule_id = daemon.rules().call_from_host("addFolder", &folder).unwrap().unwrap();
        // A new folder keeps its names until the person asks for the numbers.
        let numbered = json!({ "ruleID": rule_id, "isEnabled": true });
        daemon.rules().call("updateRule", &numbered).unwrap().unwrap();

        let (sorted, sortings) = channel();
        let watcher = FolderWatcher::start(Arc::clone(&daemon), move || {
            let _ = sorted.send(());
        });
        let watcher = watcher.unwrap();
        // First it learns the names given while the app was closed.
        sortings.recv_timeout(Duration::from_secs(20)).unwrap();
        watcher.watch(daemon.watched_folders());
        // The system needs a moment before it reports changes, longer on a busy computer.
        wait_until("the folder is watched", || {
            fs::write(root.join("notes.txt"), "a change").unwrap();
            sortings.recv_timeout(GATHERING_TIME * 2).is_ok()
        });

        fs::write(root.join("Noel").join("IMG_0001.jpg"), "photo").unwrap();
        wait_until("the photo is numbered", || !root.join("Noel").join("IMG_0001.jpg").exists());
        assert_eq!(fs::read_dir(root.join("Noel")).unwrap().count(), 1);

        fs::create_dir_all(home.join("Travel/Rome")).unwrap();
        fs::write(home.join("Travel/Rome/IMG_0002.jpg"), "photo").unwrap();
        fs::rename(home.join("Travel"), root.join("Travel")).unwrap();
        wait_until("a folder that arrives is sorted", || sortings.recv_timeout(GATHERING_TIME).is_err());

        watcher.watch(Vec::new());
        thread::sleep(Duration::from_millis(500));
        fs::write(root.join("Noel").join("IMG_0003.jpg"), "photo").unwrap();
        thread::sleep(GATHERING_TIME * 3);
        assert!(root.join("Noel").join("IMG_0003.jpg").exists());
        let _ = fs::remove_dir_all(&home);
    }
}
