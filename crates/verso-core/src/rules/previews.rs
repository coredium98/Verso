//! What an action would do, shown before it is confirmed.

use super::actions::{FolderPlan, SeriesRequest};
use super::RuleBook;
use crate::naming::{clean_spaces, natural_key, PlannedRename, SpaceCleanup, SpaceIssue, SpaceIssues};
use serde::Serialize;

const SAMPLES: usize = 6;
const CAPITAL_SAMPLES: usize = 5;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameSample {
    original_filename: String,
    new_filename: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceSample {
    original_filename: String,
    cleaned_filename: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpaceCategory {
    kind: SpaceIssue,
    file_count: usize,
    sample: SpaceSample,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpacePreview {
    total_files: usize,
    affected_directories: usize,
    categories: Vec<SpaceCategory>,
    samples: Vec<SpaceSample>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SeriesPreview {
    total_files: usize,
    samples: Vec<RenameSample>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NumberPreview {
    total_files: usize,
    affected_directories: usize,
    samples: Vec<RenameSample>,
}

#[derive(Debug, Serialize)]
pub struct CapitalSample {
    original: String,
    capitalized: String,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CapitalPreview {
    total_folders: usize,
    total_files: usize,
    folder_samples: Vec<CapitalSample>,
    file_samples: Vec<CapitalSample>,
}

pub(super) fn rename_samples<'a>(renames: impl Iterator<Item = &'a PlannedRename>) -> Vec<RenameSample> {
    let samples = renames.take(SAMPLES).map(|rename| RenameSample {
        original_filename: rename.original_filename.clone(),
        new_filename: rename.new_filename.clone(),
    });
    samples.collect()
}

fn capital_samples<'a>(names: impl Iterator<Item = (&'a String, &'a String)>) -> Vec<CapitalSample> {
    let samples = names.take(CAPITAL_SAMPLES).map(|(original, capitalized)| CapitalSample {
        original: original.clone(),
        capitalized: capitalized.clone(),
    });
    samples.collect()
}

fn count<T>(plans: &[FolderPlan<T>]) -> usize {
    plans.iter().map(|plan| plan.items.len()).sum()
}

/// The clearest example: a short name with this issue only.
fn space_category(kind: SpaceIssue, items: &[&SpaceCleanup]) -> Option<SpaceCategory> {
    let matching: Vec<_> = items.iter().filter(|item| item.issues.contains(&kind)).collect();
    let best = matching.iter().min_by_key(|item| {
        let name = &item.original_filename;
        (item.issues.len() > 1, name.chars().count(), natural_key(name))
    })?;
    Some(SpaceCategory {
        kind,
        file_count: matching.len(),
        sample: SpaceSample {
            cleaned_filename: clean_spaces(&best.original_filename, &SpaceIssues::from([kind])).0,
            original_filename: best.original_filename.clone(),
        },
    })
}

impl RuleBook {
    pub fn preview_spaces(
        &self,
        rule_id: &str,
        only: Option<&str>,
        issues: &SpaceIssues,
    ) -> SpacePreview {
        let Some(rule) = self.rule(rule_id) else {
            return SpacePreview::default();
        };
        let plans = self.plan_spaces(&rule, only, issues);
        let items: Vec<&SpaceCleanup> = plans.iter().flat_map(|plan| &plan.items).collect();
        let samples = items.iter().take(SAMPLES).map(|item| SpaceSample {
            original_filename: item.original_filename.clone(),
            cleaned_filename: item.cleaned_filename.clone(),
        });
        SpacePreview {
            total_files: items.len(),
            affected_directories: plans.len(),
            categories: SpaceIssue::ALL.iter().filter_map(|k| space_category(*k, &items)).collect(),
            samples: samples.collect(),
        }
    }

    pub fn preview_series(&self, request: &SeriesRequest) -> SeriesPreview {
        let Some(rule) = self.rule(&request.rule_id) else {
            return SeriesPreview::default();
        };
        let plan = self.plan_series(&rule, request);
        SeriesPreview { total_files: plan.len(), samples: rename_samples(plan.iter()) }
    }

    pub fn preview_numbers(&self, rule_id: &str, only: Option<&str>, only_camera_names: bool) -> NumberPreview {
        let Some(rule) = self.rule(rule_id) else {
            return NumberPreview::default();
        };
        let plans = self.plan_numbers(&rule, only, only_camera_names);
        NumberPreview {
            total_files: count(&plans),
            affected_directories: plans.len(),
            samples: rename_samples(plans.iter().flat_map(|plan| &plan.items)),
        }
    }

    pub fn preview_capitals(&self, rule_id: &str) -> CapitalPreview {
        let Some(rule) = self.rule(rule_id) else {
            return CapitalPreview::default();
        };
        let mut plans = self.plan_capitals(&rule);
        plans.sort_by_cached_key(|plan| natural_key(&plan.relative));
        let folders = || plans.iter().filter(|plan| plan.renames_folder());
        CapitalPreview {
            total_folders: folders().count(),
            total_files: plans.iter().map(|plan| plan.files.len()).sum(),
            folder_samples: capital_samples(folders().map(|plan| (&plan.name, &plan.new_name))),
            file_samples: capital_samples(
                plans.iter().flat_map(|plan| &plan.files).map(|(old, new)| (old, new)),
            ),
        }
    }
}
