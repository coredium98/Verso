//! Finds photos that Verso did not follow: on another computer, or after another program moved or
//! renamed them.

use super::albums::everything;
use super::RuleBook;
use crate::metadata::{capture_date, is_only_in_cloud};
use crate::naming::name_key;
use crate::parallel;
use crate::photo_index::DUPLICATE_MAX_DISTANCE;
use crate::same_picture::{is_exact, look_of, MAX_DISTANCE};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

const READERS: usize = 4;

/// What stays the same in a photo when its place or its details change.
#[derive(Default)]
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

/// Reads the photo itself. A photo that is only in the cloud would be downloaded.
fn exact_date(path: &Path) -> Option<String> {
    let date = if is_only_in_cloud(path) { None } else { capture_date(path) };
    date.filter(|date| is_exact(date))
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

    /// For a person who will compare them: the photos of the watched folders that these files could
    /// be. A photo taken in the same second is enough.
    pub(super) fn find_resembling(&self, files: &[PathBuf]) -> Result<Vec<Option<PathBuf>>, String> {
        if files.is_empty() {
            return Ok(Vec::new());
        }
        let read = |file: &PathBuf| Wanted {
            name: file.file_name().unwrap_or_default().to_string_lossy().into_owned(),
            taken: exact_date(file),
            look: None,
        };
        let mut wanted = parallel::map(files, READERS, read);
        let around = self.look_around(&wanted)?;
        let mut taken: HashMap<&str, &PathBuf> = HashMap::new();
        for (path, _) in &around.files {
            if let Some(date) = around.dates.get(path).filter(|date| is_exact(date)) {
                taken.entry(date).or_insert(path);
            }
        }
        let same_date = |photo: &Wanted| Some(taken.get(photo.taken.as_deref()?)?.to_path_buf());
        let mut found: Vec<Option<PathBuf>> = wanted.iter().map(same_date).collect();

        // The index only knows the dates of the folders that were opened. Pictures take longer.
        let others: Vec<usize> = (0..files.len()).filter(|index| found[*index].is_none()).collect();
        let looks = parallel::map(&others, READERS, |index| look_of(&files[*index]));
        for (index, look) in others.into_iter().zip(looks) {
            let photo = &mut wanted[index];
            photo.look = look;
            // Two photos of one burst look the same, and each one has its date.
            let is_another = |path: &PathBuf| {
                photo.taken.is_some() && exact_date(path).is_some_and(|date| Some(date) != photo.taken)
            };
            found[index] = around.find(photo).filter(|path| !is_another(path));
        }
        Ok(found)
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
