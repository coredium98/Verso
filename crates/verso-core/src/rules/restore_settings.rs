//! Brings the albums, the settings and the history back from the backup, even on another computer.
//!
//! Only what is missing is added. What the person changed since the backup stays as it is.

use super::albums::Album;
use super::backup::BackupReport;
use super::model::{
    sort_latest_first, AppState, FolderRule, RecordKind, RenameRecord, SubfolderOverride,
};
use super::{lock, Problem, RuleBook};
use crate::backup::{RestoredSettings, Saved};
use crate::naming::same_name;
use crate::photo_index::LifeYears;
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
            let known = self.read(|state| state.recent_activity.clone());
            let history = missing_history(&known, std::mem::take(&mut state.recent_activity), &places);
            self.update(|current| {
                restored.has_preferences |= complete_preferences(current, &state);
                restored.rename_count += current.remember_earlier(history);
                for place in &places {
                    if current.rule_mut(&place.rule_id).is_some_and(|rule| complete(rule, place)) {
                        completed.insert(place.rule_id.clone());
                    }
                }
                restored.album_count += add_albums(&mut current.albums, state.albums, &places);
                restored.birth_year_count += add_years(&mut current.birth_years, state.birth_years);
                restored.death_year_count += add_years(&mut current.death_years, state.death_years);
                for (key, known) in state.contact_years {
                    current.contact_years.entry(key).or_insert(known);
                }
                for (key, contact) in state.contact_names {
                    current.contact_names.entry(key).or_insert(contact);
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
                for (path, stars) in state.earlier_stars {
                    if is_here(&path) {
                        current.earlier_stars.entry(path).or_insert(stars);
                    }
                }
            });
        }
        restored.folder_count = completed.len();
        self.backup.tell_restored(restored);
        Ok(self.backup_report())
    }
}

/// Takes the choices that the person has not made here. The language and opening with the session
/// belong to each computer.
fn complete_preferences(current: &mut AppState, saved: &AppState) -> bool {
    fn complete<T: PartialEq + Copy>(current: &mut T, saved: T, first: T) -> bool {
        let is_missing = *current == first && saved != first;
        if is_missing {
            *current = saved;
        }
        is_missing
    }
    let first = AppState::default();
    let (kept, chosen, usual) = (&mut current.preferences, &saved.preferences, &first.preferences);
    [
        complete(&mut kept.appearance, chosen.appearance, usual.appearance),
        complete(&mut kept.accent_color, chosen.accent_color, usual.accent_color),
        complete(&mut kept.text_scale, chosen.text_scale, usual.text_scale),
        complete(&mut kept.high_contrast, chosen.high_contrast, usual.high_contrast),
        complete(&mut kept.checks_for_updates, chosen.checks_for_updates, usual.checks_for_updates),
        complete(&mut current.show_menu_bar_extra, saved.show_menu_bar_extra, first.show_menu_bar_extra),
        complete(&mut current.master_files_locked, saved.master_files_locked, first.master_files_locked),
    ]
    .contains(&true)
}

/// The renames that are not in the history here, with the photos where they are now. Those that were
/// undone since, or whose photo is not here, stay out: undoing them could not work.
fn missing_history(
    known: &[RenameRecord],
    saved: Vec<RenameRecord>,
    places: &[Place],
) -> Vec<RenameRecord> {
    let ids: HashSet<&str> = known.iter().map(|record| record.id.as_str()).collect();
    // The trash of another computer is not here.
    let is_missing = |record: &RenameRecord| {
        !matches!(record.kind, RecordKind::Trash | RecordKind::Folder) && !ids.contains(record.id.as_str())
    };
    let followed = saved.into_iter().filter(is_missing).filter_map(|record| follow_record(record, places));
    let mut history: Vec<RenameRecord> = known.iter().cloned().chain(followed).collect();
    sort_latest_first(&mut history);
    // From the latest: a name that is not there anymore can have changed again since.
    let mut names: HashSet<PathBuf> = HashSet::new();
    history.retain(|record| {
        let is_known = ids.contains(record.id.as_str());
        let current = record.current_path();
        let is_kept = is_known || names.contains(&current) || current.is_file();
        if is_kept {
            names.insert(record.original_path());
        }
        is_kept && !is_known
    });
    history
}

fn follow_record(mut record: RenameRecord, places: &[Place]) -> Option<RenameRecord> {
    let follow = |folder: &str, name: &str| {
        let path = join(folder.trim_end_matches(['/', '\\']), name);
        let found = places.iter().find_map(|place| Some((place, place.follow(&path)?)));
        let (place, path) = found?;
        Some((place, Path::new(&path).parent()?.to_string_lossy().into_owned()))
    };
    let (place, folder) = follow(&record.directory_path, &record.new_filename)?;
    if let Some(original) = &mut record.original_directory {
        *original = follow(original, &record.original_filename)?.1;
    }
    record.rule_id.clone_from(&place.rule_id);
    record.directory_path = folder;
    Some(record)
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
        // The top of the saved folder is not the top of this one.
        if target.is_empty() && !place.inside.is_empty() {
            continue;
        }
        let target = join(&place.inside, target);
        rule.saved_inbox_routes.entry(prefix.clone()).or_insert(target);
    }
    for (relative, choice) in &saved.printed_dates {
        let relative = join(&place.inside, relative);
        if rule.folder(&relative).is_dir() {
            rule.printed_dates.entry(relative).or_insert_with(|| choice.clone());
        }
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

/// Adds the years that are not known yet, and tells how many.
fn add_years(known: &mut LifeYears, saved: LifeYears) -> usize {
    let before = known.len();
    for (name, year) in saved {
        known.entry(name).or_insert(year);
    }
    known.len() - before
}

pub(super) fn describe(restored: &RestoredSettings, is_english: bool) -> String {
    let RestoredSettings {
        album_count,
        folder_count,
        birth_year_count,
        death_year_count,
        rename_count,
        has_preferences,
        missing_folders,
    } = restored;
    let mut parts = Vec::new();
    for (count, english, french) in [
        (album_count, "albums", "albums"),
        (folder_count, "folders with their settings", "dossiers avec leurs réglages"),
        (birth_year_count, "birth years", "années de naissance"),
        (death_year_count, "death years", "années de décès"),
        (rename_count, "renamed photos in the history", "photos renommées dans l'historique"),
    ] {
        if *count > 0 {
            parts.push(if is_english { format!("{english}: {count}") } else { format!("{french} : {count}") });
        }
    }
    if *has_preferences {
        parts.push(if is_english { "your preferences" } else { "vos préférences" }.to_string());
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
