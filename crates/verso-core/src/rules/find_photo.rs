//! Finds photos that Verso did not follow: on another computer, or after another program moved or
//! renamed them.

use super::albums::everything;
use super::RuleBook;
use crate::naming::name_key;
use crate::photo_index::DUPLICATE_MAX_DISTANCE;
use crate::same_picture::{is_exact, look_of, MAX_DISTANCE};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

/// What stays the same in a photo when its place or its details change.
pub struct Wanted {
    pub name: String,
    pub taken: Option<String>,
    pub look: Option<u64>,
}

/// The photos of the watched folders, ready to be compared.
struct Around {
    files: Vec<(PathBuf, Option<u64>)>,
    /// Photos with one of the wanted names.
    named: HashMap<String, Vec<PathBuf>>,
    /// What the index knows, and the dates of the photos above.
    dates: HashMap<PathBuf, String>,
}

fn distance(look: Option<u64>, other: Option<u64>) -> Option<u32> {
    Some((look? ^ other?).count_ones())
}

impl Around {
    fn has_date(&self, photo: &Wanted, path: &Path) -> bool {
        let taken = photo.taken.as_ref().filter(|date| is_exact(date));
        taken.is_some() && self.dates.get(path) == taken
    }

    /// `None` when none, or more than one, can be the right one.
    fn find(&self, photo: &Wanted) -> Option<PathBuf> {
        let looks_right = |path: &Path| {
            photo.look.is_some() && {
                let known = self.files.iter().find(|(file, _)| file == path);
                let look = known.and_then(|(_, look)| *look).or_else(|| look_of(path));
                distance(look, photo.look).is_some_and(|bits| bits <= MAX_DISTANCE)
            }
        };
        let same_name = || self.named.get(&name_key(&photo.name)).into_iter().flatten();
        let by_look = same_name().find(|path| looks_right(path));
        if let Some(found) = by_look.or_else(|| same_name().find(|path| self.has_date(photo, path))) {
            return Some(found.clone());
        }
        photo.look?;
        let is_close = |(_, look): &&(PathBuf, Option<u64>)| {
            distance(*look, photo.look).is_some_and(|bits| bits <= DUPLICATE_MAX_DISTANCE)
        };
        let close: Vec<&PathBuf> = self.files.iter().filter(is_close).map(|(path, _)| path).collect();
        let dated: Vec<&PathBuf> =
            close.iter().copied().filter(|path| self.has_date(photo, path)).collect();
        // Photos of one burst look the same. A wrong answer is worse than none.
        match (close.as_slice(), dated.as_slice()) {
            ([only], _) | (_, [only]) => Some(only.to_path_buf()),
            _ => None,
        }
    }
}

impl RuleBook {
    /// Where these photos are in the watched folders, in the same order. `None` when none, or more
    /// than one, can be the right one.
    pub(super) fn find_photos(&self, wanted: &[Wanted]) -> Result<Vec<Option<PathBuf>>, String> {
        if wanted.is_empty() {
            return Ok(Vec::new());
        }
        let around = self.look_around(wanted)?;
        Ok(wanted.iter().map(|photo| around.find(photo)).collect())
    }

    /// The same, for a person who will compare them: a photo taken in the same second is enough.
    pub(super) fn find_resembling(&self, wanted: &[Wanted]) -> Result<Vec<Option<PathBuf>>, String> {
        if wanted.is_empty() {
            return Ok(Vec::new());
        }
        let around = self.look_around(wanted)?;
        let mut taken: HashMap<&str, &PathBuf> = HashMap::new();
        for (path, _) in &around.files {
            if let Some(date) = around.dates.get(path).filter(|date| is_exact(date)) {
                taken.entry(date).or_insert(path);
            }
        }
        let same_date = |photo: &Wanted| Some(taken.get(photo.taken.as_deref()?)?.to_path_buf());
        Ok(wanted.iter().map(|photo| around.find(photo).or_else(|| same_date(photo))).collect())
    }

    fn look_around(&self, wanted: &[Wanted]) -> Result<Around, String> {
        let rules = self.read(|state| state.rules.clone());
        let files: Vec<PathBuf> = everything(&rules).into_iter().map(|(path, _)| path).collect();
        let index = &self.library.index;
        let texts: Vec<_> = files.iter().map(|path| path.to_string_lossy()).collect();
        let texts: Vec<&str> = texts.iter().map(AsRef::as_ref).collect();
        let looks = index.hashes(&texts)?;
        let looks: Vec<Option<u64>> =
            texts.iter().map(|path| looks.get(*path).copied().flatten()).collect();

        let names: HashSet<String> = wanted.iter().map(|photo| name_key(&photo.name)).collect();
        let mut named: HashMap<String, Vec<PathBuf>> = HashMap::new();
        for path in &files {
            let key = name_key(&path.file_name().unwrap_or_default().to_string_lossy());
            if names.contains(&key) {
                named.entry(key).or_default().push(path.clone());
            }
        }
        let same_names: Vec<PathBuf> = named.values().flatten().cloned().collect();
        let roots: Vec<&Path> = rules.iter().map(|rule| rule.root()).collect();
        // Opening every photo to know its date would take hours: only those that can be right.
        let known = index.known_metadata(&roots)?.into_iter().chain(self.read_photos(&same_names));
        let dates = known
            .filter_map(|item| Some((PathBuf::from(item.file_path), item.capture_date_raw?)))
            .collect();
        Ok(Around { files: files.into_iter().zip(looks).collect(), named, dates })
    }
}
