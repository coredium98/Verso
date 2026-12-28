//! Numbered series already present in a folder, and how to rename or join them.

use super::sequence::{positive_number, visible, Numbering, PlannedRename, SequenceReader, TakenNames};
use super::text::{name_key, natural_key, same_name, same_text, sanitize_prefix, sanitize_separator, split_extension};
use super::{CounterScope, MediaFilterMode};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

/// Names given by cameras and screenshots, which are not a choice of the person.
const DEVICE_PREFIXES: &[&str] = &[
    "img", "dsc", "dscn", "dscf", "pxl", "dji", "mvi", "mov", "vid", "scan", "gopr", "gx",
    "screenshot", "cleanshot", "capture d'écran", "capture d’écran", "photo",
];

pub const SEPARATORS: &[&str] = &[" - ", "-", "_", ".", " "];
const MAX_DIGITS: usize = 6;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedSeries {
    pub prefix: String,
    pub separator: String,
    pub zero_pad_digits: usize,
    pub file_count: usize,
    pub min_number: u64,
    pub max_number: u64,
}

/// Splits `text` before its last digits. `None` without digits, or with too many to be a number
/// given by a person.
pub fn split_trailing_digits(text: &str) -> Option<(&str, &str)> {
    let before = text.trim_end_matches(|c: char| c.is_ascii_digit());
    let digits = &text[before.len()..];
    (!digits.is_empty() && digits.len() <= MAX_DIGITS).then_some((before, digits))
}

/// Finds the numbered series of a folder, the largest first.
pub fn detect_series(
    filenames: &[String],
    folder_name: &str,
    media_filter: MediaFilterMode,
) -> Vec<DetectedSeries> {
    let folder_key = name_key(folder_name);
    let mut found: HashMap<(String, &str), DetectedSeries> = HashMap::new();
    for filename in filenames.iter().filter(|name| media_filter.accepts(name)) {
        let Some((before, digits)) = split_trailing_digits(split_extension(filename).0) else {
            continue;
        };
        let Some(number) = positive_number(digits) else {
            continue;
        };
        let split = SEPARATORS.iter().find_map(|separator| {
            let prefix = sanitize_prefix(before.strip_suffix(separator)?);
            (!prefix.is_empty()).then_some((prefix, *separator))
        });
        let Some((prefix, separator)) = split else {
            continue;
        };
        let key = name_key(&prefix);
        if DEVICE_PREFIXES.contains(&key.as_str()) && key != folder_key {
            continue;
        }
        let padding = if digits.starts_with('0') { digits.len() } else { 1 };
        let series = found.entry((key, separator)).or_insert_with(|| DetectedSeries {
            prefix,
            separator: separator.to_string(),
            zero_pad_digits: 1,
            file_count: 0,
            min_number: number,
            max_number: number,
        });
        series.file_count += 1;
        series.min_number = series.min_number.min(number);
        series.max_number = series.max_number.max(number);
        series.zero_pad_digits = series.zero_pad_digits.max(padding);
    }

    // One file is only a series when it has the name of the folder.
    let mut series: Vec<DetectedSeries> = found
        .into_iter()
        .filter(|((key, _), series)| series.file_count >= 2 || *key == folder_key)
        .map(|(_, series)| series)
        .collect();
    series.sort_by_cached_key(|series| {
        let rank = SEPARATORS.iter().position(|s| *s == series.separator);
        (
            std::cmp::Reverse((series.file_count, series.max_number)),
            natural_key(&series.prefix),
            rank,
        )
    });
    series
}

/// The name a series is given.
pub struct SeriesTarget(Numbering);

impl SeriesTarget {
    /// `None` when nothing is left of the prefix once it is made safe.
    pub fn new(
        prefix: &str,
        separator: &str,
        zero_pad_digits: usize,
        lowercase_extension: bool,
    ) -> Option<Self> {
        let prefix = sanitize_prefix(prefix);
        (!prefix.is_empty()).then(|| {
            Self(Numbering {
                prefix,
                separator: sanitize_separator(separator),
                zero_pad_digits,
                counter_scope: CounterScope::PerPrefix,
                known_prefixes: Vec::new(),
                media_filter: MediaFilterMode::AllFiles,
                lowercase_extension,
            })
        })
    }

    pub fn prefix(&self) -> &str {
        &self.0.prefix
    }

    fn highest(&self, filenames: &[String]) -> u64 {
        SequenceReader::new([self.prefix()], &self.0.separator).highest(filenames)
    }
}

fn numbered_files(filenames: &[String], prefix: &str, separator: &str) -> Vec<(u64, String)> {
    let reader = SequenceReader::new([prefix], separator);
    let mut files: Vec<(u64, String)> = visible(filenames)
        .filter_map(|name| Some((reader.number_of(name)?, name.clone())))
        .collect();
    files.sort_by_cached_key(|(number, name)| (*number, natural_key(name)));
    files
}

/// Renames one series. It keeps its numbers, unless it joins a series that already exists.
pub fn plan_rename_series(
    filenames: &[String],
    source_prefix: &str,
    source_separator: &str,
    target: &SeriesTarget,
) -> Vec<PlannedRename> {
    if same_text(source_prefix, target.prefix()) && source_separator == target.0.separator {
        return Vec::new();
    }
    let highest = target.highest(filenames);
    let joins = highest > 0 && !same_name(source_prefix, target.prefix());
    let mut taken = TakenNames::new(filenames);
    let mut next = highest + 1;
    let mut plan = Vec::new();
    for (current, original) in numbered_files(filenames, source_prefix, source_separator) {
        let mut number = if joins { next } else { current };
        let mut name = target.0.filename(number, &original);
        while !same_name(&name, &original) && taken.contains(&name) {
            number = (number + 1).max(next);
            name = target.0.filename(number, &original);
        }
        if same_text(&name, &original) {
            continue;
        }
        taken.add(&name);
        next = next.max(number + 1);
        plan.push(PlannedRename {
            original_filename: original,
            new_filename: name,
            prefix: target.prefix().to_string(),
            sequence_number: number,
        });
    }
    plan
}

/// Joins every series of the folder under one name. Files that already have it do not change.
pub fn plan_combine_series(
    filenames: &[String],
    folder_name: &str,
    media_filter: MediaFilterMode,
    target: &SeriesTarget,
) -> Vec<PlannedRename> {
    let mut taken = TakenNames::new(filenames);
    let mut number = target.highest(filenames);
    let mut seen = HashSet::new();
    let mut plan = Vec::new();
    for series in detect_series(filenames, folder_name, media_filter) {
        if same_name(&series.prefix, target.prefix()) && series.separator == target.0.separator {
            continue;
        }
        for (_, original) in numbered_files(filenames, &series.prefix, &series.separator) {
            if !seen.insert(original.clone()) {
                continue;
            }
            let new_filename = loop {
                number += 1;
                let candidate = target.0.filename(number, &original);
                if !taken.contains(&candidate) {
                    break candidate;
                }
            };
            taken.add(&new_filename);
            plan.push(PlannedRename {
                original_filename: original,
                new_filename,
                prefix: target.prefix().to_string(),
                sequence_number: number,
            });
        }
    }
    plan
}
