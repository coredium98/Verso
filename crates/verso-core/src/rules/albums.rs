//! Albums: photos chosen one by one, or a saved search in every watched folder.
//!
//! The photos stay in their folders. An album only knows their paths, and follows them when Verso
//! renames, moves or restores them.

use super::history::{ActionLabel, ListChange};
use super::model::{rule_for_folder, AppState, FolderRule};
use super::timestamp::unique_id;
use super::RuleBook;
use crate::metadata::{as_the_host_writes, list_media};
use crate::safe_file::stays_inside;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::hash_map::DefaultHasher;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};

/// Albums are listed with the same commands as watched folders.
const ID_KIND: &str = "album";

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Album {
    pub id: String,
    pub name: String,
    /// Paths of the chosen photos, in the order in which they were added.
    pub photos: Vec<String>,
    /// What a smart album looks for. The interface writes it and runs it.
    pub search: Option<Value>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AlbumSnapshot {
    pub id: String,
    pub name: String,
    /// `None` for a smart album, whose photos are only known once it is open.
    pub photo_count: Option<usize>,
    pub search: Option<Value>,
    /// Changes with the photos of the album, so the interface lists them again.
    pub files_key: String,
}

impl Album {
    pub fn describe(&self, rules: &[FolderRule]) -> AlbumSnapshot {
        // A photo in the trash comes back to its albums with an undo. Until then, it does not count.
        let is_shown = |path: &&String| {
            let path = Path::new(path);
            rules.iter().any(|rule| path.starts_with(rule.root())) && path.is_file()
        };
        let shown: Vec<&String> = self.photos.iter().filter(is_shown).collect();
        let mut hasher = DefaultHasher::new();
        shown.hash(&mut hasher);
        AlbumSnapshot {
            id: self.id.clone(),
            name: self.name.clone(),
            photo_count: self.search.is_none().then(|| shown.len()),
            search: self.search.clone(),
            files_key: format!("{:x}", hasher.finish()),
        }
    }

    fn add(&mut self, paths: Vec<String>) {
        // Compared as paths: on Windows, the same one can be written with `/` or `\`.
        let mut known: HashSet<PathBuf> = self.photos.iter().map(PathBuf::from).collect();
        self.photos.extend(paths.into_iter().filter(|path| known.insert(PathBuf::from(path))));
    }
}

/// Changes the paths of photos that were renamed, or that are in a renamed folder, in the order of
/// `moves`.
fn follow_keys<T>(details: &mut BTreeMap<PathBuf, T>, moves: &[(PathBuf, PathBuf)]) {
    let (mut paths, values): (Vec<_>, Vec<_>) = std::mem::take(details).into_iter().unzip();
    follow(&mut paths, moves);
    *details = paths.into_iter().zip(values).collect();
}

/// The disk can write accents in another way than the lists of photos. Both lead to the new path.
fn in_each_writing(moves: &[(PathBuf, PathBuf)]) -> Vec<(PathBuf, PathBuf)> {
    let mut all = Vec::with_capacity(moves.len());
    for (from, to) in moves {
        let (listed, to) = (as_the_host_writes(from), as_the_host_writes(to));
        if listed != *from {
            all.push((from.clone(), to.clone()));
        }
        all.push((listed, to));
    }
    all
}

pub(super) fn follow(paths: &mut [PathBuf], moves: &[(PathBuf, PathBuf)]) {
    let mut places: HashMap<PathBuf, Vec<&mut PathBuf>> = HashMap::new();
    for path in paths {
        places.entry(path.clone()).or_default().push(path);
    }
    for (from, to) in moves {
        let touched: Vec<PathBuf> = if to.is_dir() {
            places.keys().filter(|path| path.starts_with(from)).cloned().collect()
        } else {
            vec![from.clone()]
        };
        for path in touched {
            let Some(mut found) = places.remove(&path) else { continue };
            let inside = path.strip_prefix(from).unwrap_or(Path::new(""));
            let new_path = if inside.as_os_str().is_empty() { to.clone() } else { to.join(inside) };
            for place in &mut found {
                **place = new_path.clone();
            }
            places.entry(new_path).or_default().extend(found);
        }
    }
}

/// Every photo of the watched folders, once each. The folder starts with the name of the watched one.
pub(super) fn everything(rules: &[FolderRule]) -> Vec<(PathBuf, String)> {
    let mut seen = HashSet::new();
    let files = rules.iter().flat_map(|rule| {
        let files = list_media(rule.root(), rule.root(), true).into_iter();
        files.map(|(path, relative)| (path, folder_label(rule, &relative)))
    });
    files.filter(|(path, _)| seen.insert(path.clone())).collect()
}

fn folder_label(rule: &FolderRule, relative: &str) -> String {
    let name = rule.folder_name();
    if relative.is_empty() { name } else { format!("{name}/{relative}") }
}

impl RuleBook {
    /// Photos and videos of an album, of a watched folder or of one of its subfolders, each with
    /// the folder to show.
    pub fn list_media(
        &self,
        id: &str,
        subfolder: Option<&str>,
        recursive: bool,
    ) -> Vec<(PathBuf, String)> {
        let (album, rules) = self.read(|state| {
            let album = state.albums.iter().find(|album| album.id == id);
            (album.cloned(), state.rules.clone())
        });
        if let Some(album) = album {
            if album.search.is_some() {
                return everything(&rules);
            }
            let photos = album.photos.into_iter().map(PathBuf::from);
            return photos
                .filter(|path| path.is_file())
                .filter_map(|path| {
                    let (rule, relative) = rule_for_folder(&rules, path.parent()?)?;
                    let label = folder_label(rule, &relative);
                    Some((path, label))
                })
                .collect();
        }
        let Some(rule) = rules.iter().find(|rule| rule.id == id) else {
            return Vec::new();
        };
        let folder = match subfolder.filter(|relative| !relative.is_empty()) {
            Some(relative) if stays_inside(relative) => rule.folder(relative),
            Some(_) => return Vec::new(),
            None => rule.root().to_path_buf(),
        };
        list_media(rule.root(), &folder, recursive)
    }

    pub(super) fn create_album(&self, name: &str, photos: Vec<String>, search: Option<Value>, completes_last: bool) {
        let name = name.trim();
        if name.is_empty() {
            return;
        }
        let id = unique_id(ID_KIND);
        let mut album = Album { id: id.clone(), name: name.to_string(), search, ..Album::default() };
        album.add(photos);
        self.update(|state| {
            state.change_album(&id, ActionLabel::CreateAlbum, |_| Some(album));
            if let Some(change) = state.list_changes.last_mut().filter(|_| completes_last) {
                change.completes_last = true;
            }
        });
    }

    pub(super) fn rename_album(&self, id: &str, name: &str) {
        let name = name.trim();
        if !name.is_empty() {
            self.update_album(id, ActionLabel::RenameAlbum, |album| album.name = name.to_string());
        }
    }

    /// Nothing for an album whose photos were chosen one by one.
    pub(super) fn change_album_search(&self, id: &str, search: Value) {
        self.update_album(id, ActionLabel::ChangeAlbumSearch, |album| {
            if album.search.is_some() {
                album.search = Some(search);
            }
        });
    }

    pub(super) fn remove_album(&self, id: &str) {
        self.update(|state| state.change_album(id, ActionLabel::RemoveAlbum, |_| None));
    }

    pub(super) fn add_to_album(&self, id: &str, photos: Vec<String>) {
        self.update_album(id, ActionLabel::AddToAlbum, |album| album.add(photos));
    }

    pub(super) fn remove_from_album(&self, id: &str, photos: &[String]) {
        let removed: HashSet<&Path> = photos.iter().map(Path::new).collect();
        let is_kept = |path: &String| !removed.contains(Path::new(path));
        self.update_album(id, ActionLabel::RemoveFromAlbum, |album| album.photos.retain(is_kept));
    }

    fn update_album(&self, id: &str, label: ActionLabel, change: impl FnOnce(&mut Album)) {
        self.update(|state| {
            state.change_album(id, label, |album| {
                let mut album = album?;
                change(&mut album);
                Some(album)
            });
        });
    }

    /// Everything Verso knows about renamed files and folders moves to their new paths.
    pub(super) fn follow_renames(&self, moves: &[(PathBuf, PathBuf)]) {
        let moves = &in_each_writing(moves)[..];
        self.library.follow_renames(moves);
        self.known_files.follow(moves);
        if !moves.is_empty() {
            self.questionnaires.move_photos(|paths| follow(paths, moves));
            self.drafts.follow(moves);
        }
        let knows_paths = |state: &AppState| {
            !state.apple_photos.is_empty()
                || !state.earlier_stars.is_empty()
                || state.albums.iter().any(|album| !album.photos.is_empty())
                || !state.list_changes.is_empty()
                || !state.undone_lists.is_empty()
        };
        if !moves.is_empty() && self.read(knows_paths) {
            self.update(|state| {
                // An album that comes back with an undo shows the photos where they are now.
                let mut changes: Vec<_> = state.list_changes.iter_mut().chain(&mut state.undone_lists).collect();
                changes.iter_mut().filter_map(|change| change.answers_mut()).for_each(|answers| answers.follow(moves));
                let albums = state.albums.iter_mut().chain(changes.into_iter().flat_map(ListChange::albums_mut));
                let mut photos: Vec<&mut String> = albums.flat_map(|album| &mut album.photos).collect();
                let mut paths: Vec<PathBuf> = photos.iter().map(PathBuf::from).collect();
                follow(&mut paths, moves);
                for (photo, path) in photos.iter_mut().zip(paths) {
                    **photo = path.to_string_lossy().to_string();
                }
                follow_keys(&mut state.apple_photos, moves);
                follow_keys(&mut state.earlier_stars, moves);
            });
        }
    }

    /// The identifiers that Apple Photos gave to those of these photos that it received.
    pub(super) fn sent_to_apple_photos(&self, paths: &[String]) -> HashMap<String, String> {
        self.read(|state| {
            let id = |path: &String| state.apple_photos.get(Path::new(path)).cloned();
            paths.iter().filter_map(|path| Some((path.clone(), id(path)?))).collect()
        })
    }

    pub(super) fn remember_apple_photo(&self, path: PathBuf, id: String) {
        self.update(|state| {
            state.apple_photos.insert(path, id);
        });
    }
}
