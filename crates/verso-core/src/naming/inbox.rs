//! Photos dropped at the root of a watched folder: which subfolder each one belongs to.

use super::folders::normalize_folder_name;
use super::series::{split_trailing_digits, SEPARATORS};
use super::text::{name_key, sanitize_prefix, sort_naturally, split_extension, strip_prefix_ignoring_case};
use super::{is_camera_name, MediaFilterMode};
use serde::Serialize;
use std::collections::BTreeMap;
use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;

/// Added by a browser extension to every picture it saves.
const DOWNLOADER_PREFIXES: &[&str] = &[
    "imageye___-_", "imageye__-_", "imageye_-_", "imageye_-", "imageye_", "imageye-", "imageye ",
];

const COMPOUND_DELIMITERS: &[&str] = &["___-_", "__-_", "_-_", "__", "--", " - "];
const SHORTEST_WORD: usize = 4;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InboxGroup {
    pub normalized_keyword: String,
    pub display_keyword: String,
    pub filenames: Vec<String>,
    pub suggested_existing_subfolder: Option<String>,
    /// Empty for the names of a camera, which say nothing about the photos.
    pub suggested_new_folder_name: String,
    /// The person leaves these photos at the top of the folder: nothing asks about them any more.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub stays_here: bool,
}

/// The saved place of the photos that the person leaves at the top of the folder.
pub const TOP_OF_FOLDER: &str = "";

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct InboxPlan {
    /// File name and subfolder, for the files whose place is certain.
    pub routes: Vec<(String, String)>,
    /// The others, for the person to decide.
    pub groups: Vec<InboxGroup>,
}

/// Letters and digits only, without accents or case, to compare loosely written names.
fn loose_key(text: &str) -> String {
    text.nfd()
        .filter(|c| !is_combining_mark(*c) && c.is_alphanumeric())
        .flat_map(char::to_lowercase)
        .collect::<String>()
        .replace('ß', "ss")
}

fn is_long_enough(word: &str) -> bool {
    word.chars().count() >= SHORTEST_WORD
}

/// `photo (1) (2)` becomes `photo`.
fn without_copy_marks(text: &str) -> &str {
    let mut text = text.trim();
    while let Some((before, number)) = text.strip_suffix(')').and_then(|t| t.rsplit_once('(')) {
        if number.is_empty() || !number.chars().all(char::is_numeric) {
            break;
        }
        text = before.trim();
    }
    text
}

/// `noël-12` becomes `noël`.
fn without_number(text: &str) -> &str {
    let Some((before, _)) = split_trailing_digits(text) else {
        return text;
    };
    SEPARATORS
        .iter()
        .filter_map(|separator| before.strip_suffix(separator).map(str::trim))
        .find(|name| name.chars().nth(1).is_some())
        .unwrap_or(text)
}

fn stem_of(filename: &str) -> &str {
    split_extension(filename).0.trim()
}

/// The words that say what the photo is about.
fn keyword(filename: &str, ignored_prefixes: &[String]) -> String {
    let stem = stem_of(filename);
    let known = ignored_prefixes.iter().map(String::as_str);
    let rest = known
        .chain(DOWNLOADER_PREFIXES.iter().copied())
        .filter(|prefix| !prefix.is_empty())
        .filter_map(|prefix| strip_prefix_ignoring_case(stem, prefix))
        .min_by_key(|rest| rest.len())
        .unwrap_or(stem);
    let words = without_number(without_copy_marks(rest));
    let clean = sanitize_prefix(words.trim_matches([' ', '-', '_', '.', '\t']));
    if clean.is_empty() {
        sanitize_prefix(stem)
    } else {
        clean
    }
}

struct Subfolders<'a>(Vec<(&'a String, String)>);

impl<'a> Subfolders<'a> {
    fn new(paths: &'a [String]) -> Self {
        let key = |path: &'a String| loose_key(path.rsplit('/').next().unwrap_or(path));
        Self(paths.iter().map(|path| (path, key(path))).collect())
    }

    /// The only subfolder accepted by `test`. Two possible places are not a certain one.
    fn only(&self, test: impl Fn(&str) -> bool) -> Option<String> {
        let mut found = self.0.iter().filter(|(_, key)| test(key));
        let (path, _) = found.next()?;
        found.next().is_none().then(|| path.to_string())
    }

    fn certain(&self, keyword: &str, filename: &str) -> Option<String> {
        if let Some(path) = self.only(|key| key == keyword) {
            return Some(path);
        }
        let stem = without_number(without_copy_marks(stem_of(filename)));
        let whole = loose_key(stem);
        let words: Vec<String> = stem.split([' ', '_', '-', '.', '/', '(', ')', '[', ']']).map(loose_key).collect();
        self.only(|key| is_long_enough(key) && (whole.ends_with(key) || words.iter().any(|w| w == key)))
    }

    fn likely(&self, keyword: &str) -> Option<String> {
        self.only(|key| key == keyword).or_else(|| {
            let related = |key: &str| !key.is_empty() && (key.contains(keyword) || keyword.contains(key));
            is_long_enough(keyword).then(|| self.only(related)).flatten()
        })
    }
}

/// `stays` tells the files that only the person moves. With `only_saved`, a file moves by itself when
/// the person asked for it, and not because its name looks like a folder.
pub fn plan_inbox(
    filenames: &[String],
    subfolders: &[String],
    saved_routes: &BTreeMap<String, String>,
    ignored_prefixes: &[String],
    media_filter: MediaFilterMode,
    only_saved: bool,
    stays: impl Fn(&str) -> bool,
) -> InboxPlan {
    let places = Subfolders::new(subfolders);
    let existing: Vec<String> = subfolders.iter().map(|path| name_key(path)).collect();
    let mut names: Vec<&String> = filenames.iter().filter(|name| media_filter.accepts(name)).collect();
    sort_naturally(&mut names);

    let mut plan = InboxPlan::default();
    for name in names {
        let display = keyword(name, ignored_prefixes);
        let key = loose_key(&display);
        if key.is_empty() {
            continue;
        }
        let saved = saved_routes.get(&key);
        let stays_here = saved.is_some_and(|path| path == TOP_OF_FOLDER);
        let saved = saved.filter(|path| existing.contains(&name_key(path)));
        let is_certain = saved.is_some() || !only_saved;
        let place = saved.cloned().or_else(|| places.certain(&key, name));
        if let Some(path) = place.clone().filter(|_| is_certain && !stays_here && !stays(name)) {
            plan.routes.push((name.clone(), path));
        } else if let Some(group) = plan.groups.iter_mut().find(|g| g.normalized_keyword == key) {
            group.filenames.push(name.clone());
        } else {
            plan.groups.push(InboxGroup {
                suggested_existing_subfolder: place.or_else(|| places.likely(&key)),
                suggested_new_folder_name: if is_camera_name(name) || is_camera_name(&display) { String::new() } else { normalize_folder_name(&display) },
                normalized_keyword: key,
                display_keyword: display,
                filenames: vec![name.clone()],
                stays_here,
            });
        }
    }
    plan
}

fn common_prefix_length(a: &str, b: &str) -> usize {
    let same = |(x, y): &((usize, char), char)| x.1.to_lowercase().eq(y.to_lowercase());
    let shared = a.char_indices().zip(b.chars()).take_while(same).last();
    shared.map_or(0, |((at, c), _)| at + c.len_utf8())
}

/// Finds text that a downloader seems to add to every name, to offer removing it.
pub fn suggest_ignored_prefix(
    filenames: &[String],
    ignored_prefixes: &[String],
    media_filter: MediaFilterMode,
) -> Option<String> {
    let known = ignored_prefixes.iter().map(String::as_str);
    let known: Vec<String> = known.chain(DOWNLOADER_PREFIXES.iter().copied()).map(name_key).collect();
    let mut stems: Vec<&str> = Vec::new();
    for name in filenames.iter().filter(|name| media_filter.accepts(name)) {
        let stem = stem_of(name);
        let key = name_key(stem);
        let stem = without_copy_marks(stem);
        if !known.iter().any(|prefix| key.starts_with(prefix)) && !stems.contains(&stem) {
            stems.push(stem);
        }
    }

    let length = |text: &str| text.chars().count();
    if let [first, others @ ..] = stems.as_slice() {
        let shared = others.iter().map(|other| common_prefix_length(first, other)).min();
        let shared = &first[..shared.unwrap_or(0)];
        if let Some(end) = shared.rfind(['_', '-', ' ', '.']) {
            let prefix = &shared[..=end];
            let size = length(prefix);
            if size >= 3 && stems.iter().all(|stem| length(stem) > size + 1) {
                return Some(prefix.to_string());
            }
        }
    }
    stems.iter().find_map(|stem| {
        COMPOUND_DELIMITERS.iter().find_map(|delimiter| {
            let end = stem.find(delimiter)? + delimiter.len();
            let (prefix, rest) = stem.split_at(end);
            (length(prefix) >= 4 && length(rest.trim()) >= 2).then(|| prefix.to_string())
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_shared_start_is_found_whatever_the_case() {
        let names = ["Site_un.jpg", "site_deux.jpg", "SITE_trois.png"].map(String::from);
        let found = suggest_ignored_prefix(&names, &[], MediaFilterMode::PhotosAndVideos);
        assert_eq!(found.as_deref(), Some("Site_"));
    }
}
