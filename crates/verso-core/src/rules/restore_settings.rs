//! Brings the albums and the settings of the folders back from the backup, even on another computer.
//!
//! Only what is missing is added. What the person changed since the backup stays as it is.

use super::albums::Album;
use super::backup::BackupReport;
use super::model::{AppState, FolderRule, SubfolderOverride};
use super::{lock, Problem, RuleBook};
use crate::backup::{RestoredSettings, Saved};
use crate::naming::same_name;
use crate::safe_file::stays_inside;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

/// Where a folder of the backup is now.
struct Place {
    saved: FolderRule,
    /// The watched folder, and the path inside it.
    rule_id: String,
    inside: String,
    folder: PathBuf,
}

/// The part of a path inside a folder, with `/`. The path can come from another system.
fn inside_of(path: &str, folder: &str) -> Option<String> {
    let is_windows = folder.contains(":\\") || folder.starts_with("\\\\");
    let plain = |text: &str| if is_windows { text.replace('\\', "/") } else { text.to_string() };
    let (path, folder) = (plain(path), plain(folder));
    let inside = path.strip_prefix(folder.trim_end_matches('/'))?.strip_prefix('/')?;
    stays_inside(inside).then(|| inside.to_string())
}

/// The name of a folder, whichever system wrote its path.
fn name_of(folder: &str) -> &str {
    let is_end = |letter| letter == '/' || letter == '\\';
    folder.trim_end_matches(is_end).rsplit(is_end).next().unwrap_or(folder)
}

fn join(folder: &str, inside: &str) -> String {
    match (folder, inside) {
        ("", path) | (path, "") => path.to_string(),
        _ => format!("{folder}/{inside}"),
    }
}

impl Place {
    /// Where a photo of this folder is now.
    fn follow(&self, path: &str) -> Option<String> {
        let inside = inside_of(path, &self.saved.folder_path)?;
        let now = inside.split('/').fold(self.folder.clone(), |path, part| path.join(part));
        Some(now.to_string_lossy().into_owned())
    }

    fn has_moved(&self) -> bool {
        self.folder != Path::new(&self.saved.folder_path)
    }
}

impl RuleBook {
    pub(super) fn restore_settings(&self) -> Result<BackupReport, String> {
        let saved = self.backup.read_settings().map_err(|problem| self.in_language(&problem))?;
        let states = saved.states.iter().filter_map(|state| serde_json::from_slice(state).ok());
        let states: Vec<AppState> = states.collect();
        if states.is_empty() {
            return Err(self.in_language(&Problem::NoSavedSettings));
        }
        let _action = lock(&self.actions);
        let mut restored = RestoredSettings::default();
        let mut completed = HashSet::new();
        for mut state in states {
            state.upgrade();
            let rules = self.read(|state| state.rules.clone());
            let mut places = Vec::new();
            for rule in std::mem::take(&mut state.rules) {
                let name = name_of(&rule.folder_path).to_string();
                match find_place(rule, &rules, &saved) {
                    Some(place) => places.push(place),
                    None if restored.missing_folders.contains(&name) => {}
                    None => restored.missing_folders.push(name),
                }
            }
            // When folders contain each other, the deepest one knows best.
            places.sort_by_key(|place| std::cmp::Reverse(place.saved.folder_path.len()));
            self.update(|current| {
                for place in &places {
                    if current.rule_mut(&place.rule_id).is_some_and(|rule| complete(rule, place)) {
                        completed.insert(place.rule_id.clone());
                    }
                }
                restored.album_count += add_albums(&mut current.albums, state.albums, &places);
                for (name, year) in state.birth_years {
                    if !current.birth_years.contains_key(&name) {
                        current.birth_years.insert(name, year);
                        restored.birth_year_count += 1;
                    }
                }
                // Photos of another computer are not in the Apple Photos of this one.
                let is_here = |path: &Path| {
                    let mut kept = places.iter().filter(|place| !place.has_moved());
                    kept.any(|place| path.starts_with(&place.folder))
                };
                for (path, identifier) in state.apple_photos {
                    if is_here(&path) {
                        current.apple_photos.entry(path).or_insert(identifier);
                    }
                }
            });
        }
        restored.folder_count = completed.len();
        self.backup.tell_restored(restored);
        Ok(self.backup_report())
    }
}

/// The same folder, or the one that has its files now: on a new computer, everything was copied to
/// another place.
fn find_place(saved: FolderRule, rules: &[FolderRule], backup: &Saved) -> Option<Place> {
    let is_same = |rule: &&FolderRule| {
        rule.id == saved.id || same_name(&rule.folder_path, &saved.folder_path)
    };
    if let Some(rule) = rules.iter().find(is_same) {
        let (rule_id, folder) = (rule.id.clone(), rule.root().to_path_buf());
        return Some(Place { saved, rule_id, inside: String::new(), folder });
    }
    let kept = backup.name_of(&saved.id)?;
    let names = [kept, name_of(&saved.folder_path)];
    let (rule, folder) = rules.iter().find_map(|rule| {
        let root = rule.root();
        let is_named = names.iter().any(|name| same_name(&rule.folder_name(), name));
        let subfolders = std::fs::read_dir(root).into_iter().flatten().flatten();
        let parents = std::iter::once(root.to_path_buf()).chain(subfolders.map(|entry| entry.path()));
        let nested = parents.flat_map(|parent| names.map(|name| parent.join(name)));
        let folders = is_named.then(|| root.to_path_buf()).into_iter().chain(nested);
        let mut folders = folders.filter(|folder| folder.is_dir());
        folders.find(|folder| backup.is_copied_in(kept, folder)).map(|folder| (rule, folder))
    })?;
    let (rule_id, inside) = (rule.id.clone(), rule.relative_path(&folder)?);
    Some(Place { saved, rule_id, inside, folder })
}

/// Gives a watched folder the names, the protected files and the choices that it does not have.
fn complete(rule: &mut FolderRule, place: &Place) -> bool {
    let (saved, before) = (&place.saved, rule.clone());
    let root = SubfolderOverride {
        custom_prefix: saved.custom_prefix.clone(),
        known_prefixes: saved.known_prefixes.clone(),
        baseline_filenames: saved.baseline_filenames.clone(),
        ..SubfolderOverride::default()
    };
    let settings = saved.subfolder_overrides.iter().map(|(path, settings)| (path.as_str(), settings));
    for (relative, settings) in std::iter::once(("", &root)).chain(settings) {
        let is_empty = SubfolderOverride { relative_path: String::new(), ..settings.clone() }
            == SubfolderOverride::default();
        let relative = join(&place.inside, relative);
        if is_empty || !rule.folder(&relative).is_dir() {
            continue;
        }
        let known = rule.override_for(&relative).map(SubfolderOverride::without_protected_files);
        let is_untouched = known.is_none_or(|known| {
            known.custom_prefix.is_empty() && known.known_prefixes.is_empty() && !known.is_paused
        });
        rule.protect(&relative, settings.baseline_filenames.iter().cloned());
        let (prefix, prefixes) = rule.prefixes_mut(&relative);
        if prefix.is_empty() {
            prefix.clone_from(&settings.custom_prefix);
        }
        prefixes.extend(settings.known_prefixes.iter().cloned());
        if !relative.is_empty() {
            let current = rule.override_mut(&relative);
            current.is_paused |= is_untouched && settings.is_paused;
            current.counter_scope_override =
                current.counter_scope_override.or(settings.counter_scope_override);
        }
    }
    for (prefix, target) in &saved.saved_inbox_routes {
        let target = join(&place.inside, target);
        rule.saved_inbox_routes.entry(prefix.clone()).or_insert(target);
    }
    *rule != before
}

/// Adds the albums that are not there, with the photos where they are now. An album whose folders
/// are not in Verso waits for them.
fn add_albums(albums: &mut Vec<Album>, saved: Vec<Album>, places: &[Place]) -> usize {
    let follow = |path: &String| places.iter().find_map(|place| place.follow(path));
    let mut count = 0;
    for mut album in saved {
        if let Some(known) = albums.iter_mut().find(|known| known.id == album.id) {
            // Photos of a folder that was added since the album came back.
            for path in &mut known.photos {
                let place = places.iter().filter(|place| place.has_moved());
                if let Some(now) = place.into_iter().find_map(|place| place.follow(path)) {
                    *path = now;
                }
            }
            continue;
        }
        let followed: Vec<Option<String>> = album.photos.iter().map(follow).collect();
        if !album.photos.is_empty() && followed.iter().all(Option::is_none) {
            continue;
        }
        for (path, now) in album.photos.iter_mut().zip(followed) {
            if let Some(now) = now {
                *path = now;
            }
        }
        albums.push(album);
        count += 1;
    }
    count
}

pub(super) fn describe(restored: &RestoredSettings, is_english: bool) -> String {
    let RestoredSettings { album_count, folder_count, birth_year_count, missing_folders } = restored;
    let mut parts = Vec::new();
    for (count, english, french) in [
        (album_count, "albums", "albums"),
        (folder_count, "folders with their settings", "dossiers avec leurs réglages"),
        (birth_year_count, "birth years", "années de naissance"),
    ] {
        if *count > 0 {
            parts.push(if is_english { format!("{english}: {count}") } else { format!("{french} : {count}") });
        }
    }
    let mut text = match (parts.is_empty(), is_english) {
        (true, true) => "Verso already has these albums and settings.".to_string(),
        (true, false) => "Verso a déjà ces albums et ces réglages.".to_string(),
        (false, true) => format!("Brought back — {}.", parts.join(", ")),
        (false, false) => format!("Repris — {}.", parts.join(", ")),
    };
    if !missing_folders.is_empty() {
        let names = missing_folders.join(", ");
        text += &if is_english {
            format!(" Some are waiting for these folders: {names}. Add them to Verso, then start again.")
        } else {
            format!(" D'autres attendent ces dossiers : {names}. Ajoutez-les à Verso, puis recommencez.")
        };
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_of_another_system_are_understood() {
        assert_eq!(inside_of(r"C:\Photos\Lac\a.jpg", r"C:\Photos").as_deref(), Some("Lac/a.jpg"));
        assert_eq!(inside_of("/Photos/Lac/a.jpg", "/Photos/").as_deref(), Some("Lac/a.jpg"));
        assert_eq!(inside_of("/Photos 2/a.jpg", "/Photos"), None);
        assert_eq!(inside_of("/Photos/../a.jpg", "/Photos"), None);
        assert_eq!((name_of(r"C:\Photos\Famille"), name_of("/Users/x/Famille/")), ("Famille", "Famille"));
    }
}
