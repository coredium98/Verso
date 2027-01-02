//! What Undo does next: the latest action, whether it changed names, photos, albums or the list of
//! watched folders.

use super::model::{AppState, FolderRule, RecordKind};
use super::timestamp::now;
use super::{iso_timestamp, lock, Album, RuleBook};
use crate::metadata_engine::FileOutcome;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

const MAX_LIST_CHANGES: usize = 100;

/// What an action did, for the menu that offers to undo it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ActionLabel {
    Rename,
    Move,
    Trash,
    Merge,
    Details,
    Rotate,
    CreateAlbum,
    RenameAlbum,
    RemoveAlbum,
    AddToAlbum,
    RemoveFromAlbum,
    StopWatching,
}

/// The next step back and the next step forward.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize)]
pub struct Steps {
    pub undo: Option<ActionLabel>,
    pub redo: Option<ActionLabel>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    Names,
    Photos,
    Lists,
}

/// What undoing or redoing did.
pub enum Replayed {
    Nothing,
    /// Names, places or lists changed: the whole state is read again.
    State,
    Photos(Result<Vec<FileOutcome>, String>),
}

/// An album or a watched folder before and after an action. `None` when it was not in the list.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Change<T> {
    position: usize,
    before: Option<T>,
    after: Option<T>,
}

impl<T: Clone> Change<T> {
    fn replay(&self, list: &mut Vec<T>, is_undo: bool, id: impl Fn(&T) -> &str) {
        let (from, to) = if is_undo { (&self.after, &self.before) } else { (&self.before, &self.after) };
        let position = |item: &Option<T>| {
            let item = item.as_ref()?;
            list.iter().position(|other| id(other) == id(item))
        };
        let current = position(from).or_else(|| position(to));
        if let Some(current) = current {
            list.remove(current);
        }
        if let Some(item) = to {
            list.insert(current.unwrap_or(self.position).min(list.len()), item.clone());
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Changed {
    Album(Change<Album>),
    Folder(Box<Change<FolderRule>>),
}

/// An action on the albums, or on the list of watched folders.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ListChange {
    pub timestamp: String,
    pub label: ActionLabel,
    pub changed: Changed,
}

impl ListChange {
    pub(super) fn albums_mut(&mut self) -> impl Iterator<Item = &mut Album> {
        let albums = match &mut self.changed {
            Changed::Album(change) => [change.before.as_mut(), change.after.as_mut()],
            Changed::Folder(_) => [None, None],
        };
        albums.into_iter().flatten()
    }

    pub(super) fn folders_mut(&mut self) -> impl Iterator<Item = &mut FolderRule> {
        let folders = match &mut self.changed {
            Changed::Folder(change) => [change.before.as_mut(), change.after.as_mut()],
            Changed::Album(_) => [None, None],
        };
        folders.into_iter().flatten()
    }
}

impl AppState {
    fn remember_change(&mut self, label: ActionLabel, changed: Changed) {
        self.undone_lists.clear();
        self.list_changes.push(ListChange { timestamp: now(), label, changed });
        let extra = self.list_changes.len().saturating_sub(MAX_LIST_CHANGES);
        self.list_changes.drain(..extra);
    }

    /// Changes one album, or adds or removes it, in a way that can be undone.
    pub(super) fn change_album(
        &mut self,
        id: &str,
        label: ActionLabel,
        change: impl FnOnce(Option<Album>) -> Option<Album>,
    ) {
        let found = self.albums.iter().position(|album| album.id == id);
        let position = found.unwrap_or(self.albums.len());
        let before = found.map(|position| self.albums[position].clone());
        let after = change(before.clone());
        if before == after {
            return;
        }
        let change = Change { position, before, after };
        change.replay(&mut self.albums, false, |album| &album.id);
        self.remember_change(label, Changed::Album(change));
    }

    pub(super) fn stop_watching(&mut self, id: &str) {
        let Some(position) = self.rules.iter().position(|rule| rule.id == id) else { return };
        let before = Some(self.rules.remove(position));
        let change = Box::new(Change { position, before, after: None });
        self.remember_change(ActionLabel::StopWatching, Changed::Folder(change));
    }

    fn replay_list(&mut self, is_undo: bool) {
        let source = if is_undo { &mut self.list_changes } else { &mut self.undone_lists };
        let Some(action) = source.pop() else { return };
        match &action.changed {
            Changed::Album(change) => change.replay(&mut self.albums, is_undo, |album| &album.id),
            Changed::Folder(change) => change.replay(&mut self.rules, is_undo, |rule| &rule.id),
        }
        if is_undo { &mut self.undone_lists } else { &mut self.list_changes }.push(action);
    }
}

impl RuleBook {
    /// What Undo and Redo would do now.
    pub fn steps(&self) -> Steps {
        Steps {
            undo: self.next_undo().map(|kind| self.label(kind, true)),
            redo: self.next_redo().map(|kind| self.label(kind, false)),
        }
    }

    /// Reverts the most recent action. Two requests are answered one after the other, so each of them
    /// reverts one action, in the right order.
    pub fn undo_latest(&self) -> Replayed {
        let _turn = lock(&self.replays);
        match self.next_undo() {
            None => Replayed::Nothing,
            Some(Kind::Names) => {
                self.undo_latest_action();
                Replayed::State
            }
            Some(Kind::Photos) => Replayed::Photos(self.undo_metadata()),
            Some(Kind::Lists) => {
                self.report(None);
                let latest = |state: &AppState| state.list_changes.last().map(|c| c.timestamp.clone());
                if let Some(timestamp) = self.read(latest) {
                    self.library.forget_undone(|at| iso_timestamp(at as i64) < timestamp);
                    self.update(|state| {
                        state.forget_undone_before(&timestamp);
                        state.replay_list(true);
                    });
                }
                Replayed::State
            }
        }
    }

    /// Does again the action that was undone last.
    pub fn redo_latest(&self) -> Replayed {
        let _turn = lock(&self.replays);
        match self.next_redo() {
            None => Replayed::Nothing,
            Some(Kind::Names) => {
                self.redo_latest_rename();
                Replayed::State
            }
            Some(Kind::Photos) => Replayed::Photos(self.redo_metadata()),
            Some(Kind::Lists) => {
                self.report(None);
                self.update(|state| state.replay_list(false));
                Replayed::State
            }
        }
    }

    fn next_undo(&self) -> Option<Kind> {
        let edited = self.library.latest_action_at().map(|at| (iso_timestamp(at as i64), Kind::Photos));
        let (name, renamed, listed) = self.read(|state| {
            let record = state.recent_activity.first();
            (
                record.and_then(|record| record.batch_id.clone()),
                record.map(|record| (record.timestamp.clone(), Kind::Names)),
                state.list_changes.last().map(|change| (change.timestamp.clone(), Kind::Lists)),
            )
        });
        // The details that copies left in the photo that stayed are undone with their departure.
        let edited = edited.filter(|_| !self.library.is_latest_action(name.as_deref()));
        let actions = renamed.into_iter().chain(listed).chain(edited);
        actions.max_by(|a, b| a.0.cmp(&b.0)).map(|(_, kind)| kind)
    }

    /// The action undone last, unless another one came since.
    fn next_redo(&self) -> Option<Kind> {
        let date = |millis: u64| iso_timestamp(millis as i64);
        let (name, renamed, listed, latest) = self.read(|state| {
            let record = state.undone.last().and_then(|action| action.first());
            let latest = state.recent_activity.first().map(|record| record.timestamp.clone());
            (
                record.and_then(|record| record.batch_id.clone()),
                record.map(|record| (record.timestamp.clone(), Kind::Names)),
                state.undone_lists.last().map(|change| (change.timestamp.clone(), Kind::Lists)),
                latest.max(state.list_changes.last().map(|change| change.timestamp.clone())),
            )
        });
        let latest = self.library.latest_action_at().map(date).max(latest);
        let is_merge = self.library.is_undone_action(name.as_deref());
        let kind = if is_merge { Kind::Names } else { Kind::Photos };
        let edited = self.library.undone_at().map(|at| (date(at), kind));
        // The latest one is undone first, so the earliest one was undone last.
        let undone = edited.into_iter().chain(renamed).chain(listed);
        let (at, kind) = undone.min_by(|a, b| a.0.cmp(&b.0))?;
        (Some(at) >= latest).then_some(kind)
    }

    fn label(&self, kind: Kind, is_undo: bool) -> ActionLabel {
        match kind {
            Kind::Photos if self.library.is_rotation(is_undo) => ActionLabel::Rotate,
            Kind::Photos => ActionLabel::Details,
            Kind::Lists => self.read(|state| {
                let changes = if is_undo { &state.list_changes } else { &state.undone_lists };
                changes.last().map_or(ActionLabel::AddToAlbum, |change| change.label)
            }),
            Kind::Names => self.read(|state| {
                let undone = || state.undone.last().and_then(|action| action.first());
                let record = if is_undo { state.recent_activity.first() } else { undone() };
                match record {
                    Some(record) if record.replaced_by.is_some() => ActionLabel::Merge,
                    Some(record) if record.kind == RecordKind::Trash => ActionLabel::Trash,
                    Some(record) if record.kind == RecordKind::Move => ActionLabel::Move,
                    _ => ActionLabel::Rename,
                }
            }),
        }
    }

    /// Forgets what was undone before an action that cannot come before it.
    pub(super) fn forget_undone_lists_before(&self, timestamp: &str) {
        self.update(|state| state.undone_lists.retain(|change| change.timestamp.as_str() >= timestamp));
    }

    /// False for a photo that is gone, and true when its whole folder is away with its disk.
    pub(super) fn is_away(&self, file: &Path) -> bool {
        let roots: Vec<PathBuf> =
            self.read(|state| state.rules.iter().map(|rule| rule.root().to_path_buf()).collect());
        roots.iter().any(|root| file.starts_with(root) && !root.is_dir())
    }
}
