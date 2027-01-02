//! Numbers at the end of file names, such as `Vacances-012.jpg`.

use super::text::{name_key, sort_naturally, split_extension, with_extension};
use super::{
    classify_media, is_hidden_or_temp, CounterScope, MediaFilterMode, MediaKind, CAMERA_RAW_EXTENSIONS,
};
use std::collections::HashSet;

/// Reads the number of files named `<prefix><separator><number>`.
pub struct SequenceReader {
    heads: Vec<String>,
}

impl SequenceReader {
    pub fn new<'a>(prefixes: impl IntoIterator<Item = &'a str>, separator: &str) -> Self {
        let prefixes = prefixes.into_iter().filter(|prefix| !prefix.is_empty());
        let heads = prefixes.map(|prefix| name_key(&format!("{prefix}{separator}")));
        Self {
            heads: if separator.is_empty() { Vec::new() } else { heads.collect() },
        }
    }

    pub fn number_of(&self, filename: &str) -> Option<u64> {
        // Stray spaces around the name do not hide its number.
        let stem = name_key(split_extension(filename).0.trim());
        self.heads
            .iter()
            .filter_map(|head| positive_number(stem.strip_prefix(head.as_str())?))
            .max()
    }

    pub fn highest<'a>(&self, filenames: impl IntoIterator<Item = &'a String>) -> u64 {
        let numbers = filenames.into_iter().filter_map(|name| self.number_of(name));
        numbers.max().unwrap_or(0)
    }
}

pub fn positive_number(digits: &str) -> Option<u64> {
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    digits.parse().ok().filter(|number| (1..u64::MAX).contains(number))
}

pub fn format_sequence(number: u64, zero_pad_digits: usize) -> String {
    format!("{number:0zero_pad_digits$}")
}

/// Names already used in a folder, so a new name never replaces a file.
pub struct TakenNames(HashSet<String>);

impl TakenNames {
    pub fn new(filenames: &[String]) -> Self {
        Self(filenames.iter().map(|name| name_key(name)).collect())
    }

    pub fn contains(&self, name: &str) -> bool {
        self.0.contains(&name_key(name))
    }

    pub fn add(&mut self, name: &str) {
        self.0.insert(name_key(name));
    }

    pub fn remove(&mut self, name: &str) {
        self.0.remove(&name_key(name));
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlannedRename {
    pub original_filename: String,
    pub new_filename: String,
    pub prefix: String,
    pub sequence_number: u64,
}

/// How the files of one folder are numbered.
#[derive(Debug, Clone)]
pub struct Numbering {
    pub prefix: String,
    pub separator: String,
    pub zero_pad_digits: usize,
    pub counter_scope: CounterScope,
    /// Every prefix used in this folder, now or before. Files that have one keep their name.
    pub known_prefixes: Vec<String>,
    pub media_filter: MediaFilterMode,
    pub lowercase_extension: bool,
}

impl Numbering {
    pub fn filename(&self, number: u64, original_filename: &str) -> String {
        let (_, extension) = split_extension(original_filename);
        let number = format_sequence(number, self.zero_pad_digits);
        let stem = format!("{}{}{number}", self.prefix, self.separator);
        if self.lowercase_extension {
            with_extension(&stem, &extension.to_lowercase())
        } else {
            with_extension(&stem, extension)
        }
    }

    fn any_prefix(&self) -> SequenceReader {
        let known = self.known_prefixes.iter().map(String::as_str);
        SequenceReader::new(known.chain([self.prefix.as_str()]), &self.separator)
    }

    fn highest_number(&self, filenames: &[String]) -> u64 {
        match self.counter_scope {
            CounterScope::PerFolder => self.any_prefix().highest(filenames),
            CounterScope::PerPrefix => {
                SequenceReader::new([self.prefix.as_str()], &self.separator).highest(filenames)
            }
        }
    }

    /// The name the next photo will get, without its extension.
    pub fn next_name(&self, filenames: &[String]) -> String {
        self.filename(self.highest_number(filenames) + 1, "")
    }

    /// Files that have no number yet, except those in `protected`.
    pub fn unnumbered<'a>(
        &self,
        filenames: &'a [String],
        protected: impl IntoIterator<Item = &'a String>,
    ) -> Vec<&'a String> {
        let numbered = self.any_prefix();
        let protected: HashSet<String> = protected.into_iter().map(|name| name_key(name)).collect();
        let files = filenames.iter().filter(|name| {
            self.media_filter.accepts(name)
                && numbered.number_of(name).is_none()
                && !protected.contains(&name_key(name))
        });
        files.collect()
    }

    /// Numbers the files that have no number yet, except those in `protected`.
    pub fn plan<'a>(
        &self,
        filenames: &'a [String],
        protected: impl IntoIterator<Item = &'a String>,
    ) -> Vec<PlannedRename> {
        self.plan_beside(filenames, protected, |_| None)
    }

    /// `partner_number` knows the number of a file of the same shot that came a moment before.
    pub fn plan_beside<'a>(
        &self,
        filenames: &'a [String],
        protected: impl IntoIterator<Item = &'a String>,
        partner_number: impl Fn(&str) -> Option<u64>,
    ) -> Vec<PlannedRename> {
        let mut candidates = self.unnumbered(filenames, protected);
        sort_naturally(&mut candidates);

        let mut taken = TakenNames::new(filenames);
        let mut number = self.highest_number(filenames);
        let mut plan = Vec::with_capacity(candidates.len());
        for shot in candidates.chunk_by(|a, b| is_same_shot(a, b)) {
            let mut partner = shot.iter().find_map(|name| partner_number(name));
            let (used, new_names) = loop {
                let used = partner.take().unwrap_or_else(|| {
                    number += 1;
                    number
                });
                let names: Vec<String> = shot.iter().map(|name| self.filename(used, name)).collect();
                if !names.iter().any(|name| taken.contains(name)) {
                    break (used, names);
                }
            };
            for (original, new_filename) in shot.iter().zip(new_names) {
                taken.add(&new_filename);
                plan.push(PlannedRename {
                    original_filename: original.to_string(),
                    new_filename,
                    prefix: self.prefix.clone(),
                    sequence_number: used,
                });
            }
        }
        plan
    }
}

/// True for the files that a camera makes at once: a RAW photo and its JPEG, or a Live Photo and its
/// film. They keep one name, which is how other programs find them together.
pub fn is_same_shot(a: &str, b: &str) -> bool {
    let (first, second) = (split_extension(a), split_extension(b));
    let (a, b) = (classify_media(a), classify_media(b));
    let is_raw = |extension: &str| CAMERA_RAW_EXTENSIONS.contains(&extension.to_lowercase().as_str());
    let is_pair = a != b || is_raw(first.1) != is_raw(second.1);
    let is_picture = a == MediaKind::Photo || b == MediaKind::Photo;
    is_pair && is_picture && name_key(first.0) == name_key(second.0)
}

/// Visible, finished files.
pub fn visible(filenames: &[String]) -> impl Iterator<Item = &String> {
    filenames.iter().filter(|name| !is_hidden_or_temp(name))
}
