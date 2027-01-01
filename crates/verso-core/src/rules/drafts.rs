//! What the person typed for photos and did not save yet. It waits there, also after the app closes,
//! and goes with the photos that are renamed, moved, or put back.

use super::{albums, lock, RuleBook};
use crate::places::PlaceSuggestionDTO;
use crate::state_store::StateStore;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The oldest are forgotten after that.
const MAX_DRAFTS: usize = 300;

/// The app can be late by a few renames, never by that many.
const MAX_MOVES: usize = 1000;

/// A place of the list, or what the person typed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DraftPlace {
    query: String,
    #[serde(default)]
    chosen: Option<PlaceSuggestionDTO>,
}

/// A field that is absent was not touched. An empty caption erases the one of the photo.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct DraftFields {
    #[serde(skip_serializing_if = "Option::is_none")]
    date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    place: Option<DraftPlace>,
    #[serde(skip_serializing_if = "Option::is_none")]
    people: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    caption: Option<String>,
}

/// The text typed for one photo, or for several photos chosen together.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Draft {
    file_paths: Vec<PathBuf>,
    /// Without any field, there is nothing to keep.
    fields: DraftFields,
}

impl Draft {
    fn is_about(&self, photos: &BTreeSet<&PathBuf>) -> bool {
        self.file_paths.iter().collect::<BTreeSet<_>>() == *photos
    }
}

/// The latest comes last.
pub(super) struct Drafts {
    store: Option<StateStore>,
    all: Mutex<Vec<Draft>>,
    /// The latest renames, moves and undos, in their order. The app can still use the names before them.
    moves: Mutex<Vec<(PathBuf, PathBuf)>>,
}

impl Drafts {
    pub fn new(file: Option<PathBuf>) -> Self {
        let store = file.map(StateStore::new);
        let all = store.as_ref().and_then(StateStore::load).unwrap_or_default();
        Self { store, all: Mutex::new(all), moves: Mutex::default() }
    }

    fn change(&self, change: impl FnOnce(&mut Vec<Draft>)) -> Result<(), String> {
        let mut all = lock(&self.all);
        let before = all.clone();
        change(&mut all);
        match &self.store {
            Some(store) if *all != before => store.save(&*all),
            _ => Ok(()),
        }
    }

    /// Verso can rename a photo, or undo that, while the person types.
    fn place_now(&self, photo: &Path) -> PathBuf {
        let mut place = photo.to_path_buf();
        if photo.exists() {
            return place;
        }
        let moves = lock(&self.moves);
        // Another photo can have had this name before.
        let last = moves.iter().rposition(|(from, _)| place.starts_with(from));
        for (from, to) in last.map_or(&[][..], |last| &moves[last..]) {
            if let Ok(inside) = place.strip_prefix(from) {
                place = if inside.as_os_str().is_empty() { to.clone() } else { to.join(inside) };
            }
        }
        place
    }

    pub fn follow(&self, moves: &[(PathBuf, PathBuf)]) {
        let mut latest = lock(&self.moves);
        latest.extend_from_slice(moves);
        let too_many = latest.len().saturating_sub(MAX_MOVES);
        latest.drain(..too_many);
        drop(latest);
        // The text is still right in memory, and is written again with the next one.
        let _ = self.change(|all| {
            let mut paths: Vec<_> = all.iter().flat_map(|draft| draft.file_paths.clone()).collect();
            albums::follow(&mut paths, moves);
            for (path, new) in all.iter_mut().flat_map(|draft| &mut draft.file_paths).zip(paths) {
                *path = new;
            }
        });
    }
}

impl RuleBook {
    pub(super) fn drafts(&self) -> Vec<Draft> {
        lock(&self.drafts.all).clone()
    }

    /// Takes the place of what was typed before for exactly these photos.
    pub(super) fn save_draft(&self, mut draft: Draft) -> Result<(), String> {
        // In the middle of a rename, nothing says yet where the photo is: the text would stay behind.
        let _action = lock(&self.actions);
        for path in &mut draft.file_paths {
            *path = self.drafts.place_now(path);
        }
        self.drafts.change(|all| {
            let photos = draft.file_paths.iter().collect();
            all.retain(|other| !other.is_about(&photos));
            if !draft.file_paths.is_empty() && draft.fields != DraftFields::default() {
                all.push(draft);
            }
            all.drain(..all.len().saturating_sub(MAX_DRAFTS));
        })
    }
}
