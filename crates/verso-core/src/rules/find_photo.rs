//! Finds photos that Verso did not follow: on another computer, or after another program moved or
//! renamed them.

use super::albums::everything;
use super::RuleBook;
use crate::ai_engine::compute_dhash64_image;
use crate::metadata::is_only_in_cloud;
use crate::naming::name_key;
use crate::photo_index::DUPLICATE_MAX_DISTANCE;
use crate::thumbnails::open_upright;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

/// Enough for a photo that has the right name. Both systems do not reduce pictures the same way.
const NAMED_MAX_DISTANCE: u32 = 10;

/// What stays the same in a photo when its place or its details change.
pub struct Wanted {
    pub name: String,
    pub taken: Option<String>,
    pub look: Option<u64>,
}

impl RuleBook {
    /// Where these photos are in the watched folders, in the same order. `None` when none, or more
    /// than one, can be the right one.
    pub(super) fn find_photos(&self, wanted: &[Wanted]) -> Result<Vec<Option<PathBuf>>, String> {
        if wanted.is_empty() {
            return Ok(Vec::new());
        }
        let rules = self.read(|state| state.rules.clone());
        let files: Vec<PathBuf> = everything(&rules).into_iter().map(|(path, _)| path).collect();
        let index = &self.library.index;
        let texts: Vec<_> = files.iter().map(|path| path.to_string_lossy()).collect();
        let texts: Vec<&str> = texts.iter().map(AsRef::as_ref).collect();
        let looks = index.hashes(&texts)?;
        let look_in_index = |path: &Path| looks.get(path.to_string_lossy().as_ref()).copied().flatten();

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
        let dates: HashMap<PathBuf, String> = known
            .filter_map(|item| Some((PathBuf::from(item.file_path), item.capture_date_raw?)))
            .collect();

        let find = |photo: &Wanted| {
            let taken = photo.taken.as_ref().filter(|date| is_exact(date));
            let has_date = |path: &Path| taken.is_some() && dates.get(path) == taken;
            let distance = |look: Option<u64>| Some((look? ^ photo.look?).count_ones());
            let looks_right = |path: &Path| {
                let look = look_in_index(path).or_else(|| look_of(path));
                distance(look).is_some_and(|bits| bits <= NAMED_MAX_DISTANCE)
            };
            let same_name = || named.get(&name_key(&photo.name)).into_iter().flatten();
            let by_look = same_name().find(|path| looks_right(path));
            if let Some(found) = by_look.or_else(|| same_name().find(|path| has_date(path))) {
                return Some(found.clone());
            }
            let is_close = |path: &&PathBuf| {
                distance(look_in_index(path)).is_some_and(|bits| bits <= DUPLICATE_MAX_DISTANCE)
            };
            let close: Vec<&PathBuf> = files.iter().filter(is_close).collect();
            let dated: Vec<&PathBuf> = close.iter().copied().filter(|path| has_date(path)).collect();
            // Photos of one burst look the same. A wrong answer is worse than none.
            match (close.as_slice(), dated.as_slice()) {
                ([only], _) | (_, [only]) => Some(only.to_path_buf()),
                _ => None,
            }
        };
        Ok(wanted.iter().map(find).collect())
    }
}

/// False for a date that a person gave to a whole set of scans: Verso writes noon when it does not
/// know the time.
fn is_exact(date: &str) -> bool {
    !date.ends_with("12:00:00") && !date.ends_with("00:00:00")
}

/// Opening a photo that is only in the cloud would download it.
fn look_of(path: &Path) -> Option<u64> {
    let picture = if is_only_in_cloud(path) { None } else { open_upright(path) };
    picture.as_ref().map(compute_dhash64_image)
}
