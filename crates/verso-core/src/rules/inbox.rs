//! Photos at the root of a watched folder that wait for a subfolder.

use super::batch::RenameBatch;
use super::files::read_folder;
use super::model::{FolderRule, RecordKind};
use super::problem::Problem;
use super::RuleBook;
use crate::naming::{
    is_hidden_or_temp, new_folder_name, same_name, suggest_ignored_prefix,
    InboxGroup, RuleTargetMode, TOP_OF_FOLDER,
};
use crate::safe_file::stays_inside;
use crate::sidecar::{free_path, rename_photo};
use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::fs;

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InboxPreview {
    total_files: usize,
    groups: Vec<InboxGroup>,
    available_subfolders: Vec<String>,
    suggested_noise_prefix: Option<String>,
    ignored_root_prefixes: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum InboxMode {
    MoveToExisting,
    CreateAndMove,
    Skip,
}

/// Where the person wants one group of photos.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InboxDecision {
    #[serde(default)]
    normalized_keyword: String,
    filenames: Vec<String>,
    mode: InboxMode,
    #[serde(default)]
    target_subfolder: String,
    #[serde(default)]
    remember_route: bool,
}

impl InboxDecision {
    /// Path of the chosen subfolder. It can never be outside the watched folder.
    fn target(&self) -> Option<String> {
        let target = match self.mode {
            InboxMode::Skip => return None,
            InboxMode::CreateAndMove => new_folder_name(&self.target_subfolder, true),
            InboxMode::MoveToExisting => self.target_subfolder.trim_matches(['/', ' ']).to_string(),
        };
        stays_inside(&target).then_some(target)
    }
}

impl RuleBook {
    pub(super) fn inbox_preview(&self, rule_id: &str) -> InboxPreview {
        let rule = self.rule(rule_id);
        let Some(rule) = rule.filter(|rule| rule.target_mode == RuleTargetMode::Subfolders) else {
            return InboxPreview::default();
        };
        let names = read_folder(rule.root()).unwrap_or_default();
        let groups = self.plan_inbox(&rule, &names).groups;
        InboxPreview {
            total_files: groups.iter().map(|group| group.filenames.len()).sum(),
            groups,
            available_subfolders: self.subfolders_of(rule.root(), rule.include_nested_subfolders),
            suggested_noise_prefix: suggest_ignored_prefix(
                &names,
                &rule.ignored_root_prefixes,
                rule.media_filter,
            ),
            ignored_root_prefixes: rule.ignored_root_prefixes,
        }
    }

    pub(super) fn ignore_prefix(&self, rule_id: &str, prefix: &str) {
        let prefix = prefix.trim_matches(['\n', '\r']);
        self.update_rule(rule_id, |rule| {
            let known = rule.ignored_root_prefixes.iter().any(|known| same_name(known, prefix));
            if !prefix.is_empty() && !known {
                rule.ignored_root_prefixes.push(prefix.to_string());
            }
        });
    }

    pub(super) fn stop_ignoring_prefix(&self, rule_id: &str, prefix: &str) {
        self.update_rule(rule_id, |rule| {
            rule.ignored_root_prefixes.retain(|known| !same_name(known, prefix));
        });
    }

    /// The next photos with this name wait for the person again.
    pub(super) fn forget_inbox_route(&self, rule_id: &str, keyword: &str) {
        self.update_rule(rule_id, |rule| drop(rule.saved_inbox_routes.remove(keyword)));
    }

    /// Moves the photos where the person decided, then numbers them there.
    pub fn sort_inbox(&self, rule_id: &str, decisions: &[InboxDecision]) {
        self.act(rule_id, |rule| {
            let mut problem = None;
            let mut routes = Vec::new();
            let mut folders = BTreeSet::new();
            let mut batch = RenameBatch::new();
            for decision in decisions {
                let key = &decision.normalized_keyword;
                let Some(target) = decision.target() else {
                    if decision.mode == InboxMode::Skip {
                        routes.push((key.clone(), decision.remember_route.then(|| TOP_OF_FOLDER.to_string())));
                    }
                    continue;
                };
                match move_to_subfolder(&mut batch, rule, &decision.filenames, &target) {
                    Err(found) => {
                        problem.get_or_insert(found);
                        continue;
                    }
                    Ok((moved, found)) => {
                        if moved {
                            folders.insert(rule.folder(&target));
                        }
                        if let Some(found) = found {
                            problem.get_or_insert(found);
                        }
                    }
                }
                routes.push((key.clone(), decision.remember_route.then_some(target)));
            }
            self.report_any(problem);
            let saved = &rule.saved_inbox_routes;
            // An unchecked box forgets what was remembered before.
            let is_new = |(key, place): &(String, Option<String>)| match place {
                Some(_) => !key.is_empty() && saved.get(key) != place.as_ref(),
                None => saved.contains_key(key),
            };
            routes.retain(is_new);
            if !routes.is_empty() {
                self.update_rule(rule_id, |rule| {
                    for (key, place) in routes {
                        match place {
                            Some(place) => rule.saved_inbox_routes.insert(key, place),
                            None => rule.saved_inbox_routes.remove(&key),
                        };
                    }
                });
            }
            self.sort_and_number_with(batch, folders.into_iter().collect());
        });
    }
}

/// Says whether files were moved, and the first one that could not be. Fails without the folder.
fn move_to_subfolder(
    batch: &mut RenameBatch,
    rule: &FolderRule,
    filenames: &[String],
    target: &str,
) -> Result<(bool, Option<Problem>), Problem> {
    let folder = rule.folder(target);
    fs::create_dir_all(&folder).map_err(|error| Problem::FolderNotCreated {
        name: target.to_string(),
        detail: error.to_string(),
    })?;
    let mut problem = None;
    let before = batch.records.len();
    for name in filenames {
        let from = rule.root().join(name);
        let is_direct = !name.contains(['/', '\\']) && !is_hidden_or_temp(name);
        if !is_direct || !from.is_file() {
            continue;
        }
        let to = free_path(&folder, name);
        match rename_photo(&from, &to) {
            Ok(()) => {
                batch.remember(rule, &from, &to, RecordKind::Move);
            }
            Err(error) => {
                let detail = error.to_string();
                problem.get_or_insert(Problem::NotMoved { name: name.clone(), detail });
            }
        }
    }
    Ok((batch.records.len() > before, problem))
}
