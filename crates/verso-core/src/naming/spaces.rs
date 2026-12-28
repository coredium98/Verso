//! Stray spaces in file names.

use super::sequence::TakenNames;
use super::text::{same_name, sort_naturally, split_extension, with_extension};
use super::is_hidden_or_temp;
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SpaceIssue {
    Leading,
    Trailing,
    DoubleSpaces,
}

pub type SpaceIssues = BTreeSet<SpaceIssue>;

impl SpaceIssue {
    pub const ALL: [SpaceIssue; 3] = [Self::Leading, Self::Trailing, Self::DoubleSpaces];
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SpaceCleanup {
    pub original_filename: String,
    pub cleaned_filename: String,
    pub issues: SpaceIssues,
}

/// Replaces every run of spaces and tabs with one space.
pub fn collapse_spaces(text: &str) -> String {
    let mut collapsed = String::with_capacity(text.len());
    for c in text.chars() {
        let is_space = matches!(c, ' ' | '\t');
        if !is_space {
            collapsed.push(c);
        } else if !collapsed.ends_with(' ') {
            collapsed.push(' ');
        }
    }
    collapsed
}

/// Corrects the `wanted` issues of a name. Returns the new name and what was corrected.
pub fn clean_spaces(filename: &str, wanted: &SpaceIssues) -> (String, SpaceIssues) {
    let unchanged = || (filename.to_string(), SpaceIssues::new());
    let (stem, extension) = split_extension(filename);
    let core = stem.trim();
    if is_hidden_or_temp(filename) || core.is_empty() {
        return unchanged();
    }
    let start = &stem[..stem.len() - stem.trim_start().len()];
    let end = &stem[stem.trim_end().len()..];
    let collapsed = collapse_spaces(core);

    let mut found = SpaceIssues::new();
    if !start.is_empty() {
        found.insert(SpaceIssue::Leading);
    }
    if !end.is_empty() || extension != extension.trim() {
        found.insert(SpaceIssue::Trailing);
    }
    if collapsed != core {
        found.insert(SpaceIssue::DoubleSpaces);
    }
    let corrected: SpaceIssues = found.intersection(wanted).copied().collect();
    if corrected.is_empty() {
        return unchanged();
    }
    let keep = |issue: SpaceIssue| !corrected.contains(&issue);
    let keeps_end = keep(SpaceIssue::Trailing);
    let stem = [
        if keep(SpaceIssue::Leading) { start } else { "" },
        if keep(SpaceIssue::DoubleSpaces) { core } else { &collapsed },
        if keeps_end { end } else { "" },
    ]
    .concat();
    let extension = if keeps_end { extension } else { extension.trim() };
    (with_extension(&stem, extension), corrected)
}

/// Cleans the names of a folder, except when the clean name is already used.
pub fn plan_space_cleanup(filenames: &[String], wanted: &SpaceIssues) -> Vec<SpaceCleanup> {
    let mut taken = TakenNames::new(filenames);
    let mut names: Vec<&String> = filenames.iter().collect();
    sort_naturally(&mut names);
    let mut plan = Vec::new();
    for name in names {
        let (cleaned, issues) = clean_spaces(name, wanted);
        if issues.is_empty() || (!same_name(name, &cleaned) && taken.contains(&cleaned)) {
            continue;
        }
        taken.remove(name);
        taken.add(&cleaned);
        plan.push(SpaceCleanup {
            original_filename: name.clone(),
            cleaned_filename: cleaned,
            issues,
        });
    }
    plan
}
