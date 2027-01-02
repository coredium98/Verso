//! Checks the answers recorded from the first macOS engine, which people already rely on.

use super::*;
use crate::rules::FolderRule;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::Path;

fn list(value: &Value) -> Vec<String> {
    serde_json::from_value(value.clone()).unwrap_or_default()
}

fn pairs(plan: Vec<PlannedRename>) -> Value {
    json!(plan.iter().map(|r| [&r.original_filename, &r.new_filename]).collect::<Vec<_>>())
}

fn answer(kind: &str, input: &Value) -> Value {
    let names = list(&input["names"]);
    let text = |key: &str| input[key].as_str().unwrap_or_default();
    let filter = serde_json::from_value(input["mediaFilter"].clone());
    let filter: MediaFilterMode = filter.unwrap_or(MediaFilterMode::PhotosAndVideos);
    let ignored = list(&input["ignoredPrefixes"]);
    let target = || {
        let digits = input["zeroPadDigits"].as_u64().unwrap() as usize;
        let lowercase = input["lowercaseExtension"].as_bool().unwrap();
        SeriesTarget::new(text("targetPrefix"), text("separator"), digits, lowercase)
    };
    match kind {
        "order" => {
            let mut names = names;
            sort_naturally(&mut names);
            json!(names)
        }
        "classify" => names
            .iter()
            .map(|name| {
                if is_hidden_or_temp(name) { json!("hidden") } else { json!(classify_media(name)) }
            })
            .collect(),
        "cleanPrefix" => names.iter().map(|name| sanitize_prefix(name)).collect(),
        "cleanSeparator" => names.iter().map(|name| sanitize_separator(name)).collect(),
        "parse" => {
            let prefixes = list(&input["prefixes"]);
            let reader = SequenceReader::new(prefixes.iter().map(String::as_str), text("separator"));
            names.iter().map(|name| reader.number_of(name).unwrap_or(0)).collect()
        }
        "detect" => json!(detect_series(&names, text("folderName"), filter)),
        "number" => {
            let rule: FolderRule = serde_json::from_value(input["rule"].clone()).unwrap();
            let relative = rule.relative_path(Path::new(text("directory")));
            let Some(relative) = relative.filter(|relative| rule.numbers(relative)) else {
                return json!([]);
            };
            let protected = rule.protected_files(&relative);
            let protected = protected.filter(|_| input["includeBaseline"] == false);
            let numbering = rule.numbering(&relative, &names).numbering;
            pairs(numbering.plan(&names, protected.into_iter().flatten()))
        }
        "renameSeries" => pairs(target().map_or_else(Vec::new, |target| {
            plan_rename_series(&names, text("sourcePrefix"), text("sourceSeparator"), &target)
        })),
        "combineSeries" => pairs(target().map_or_else(Vec::new, |target| {
            plan_combine_series(&names, text("folderName"), filter, &target)
        })),
        "spaces" => {
            let issues = serde_json::from_value(input["kinds"].clone()).unwrap();
            let plan = plan_space_cleanup(&names, &issues);
            let rows = plan.iter().map(|item| {
                let mut issues: Vec<Value> = item.issues.iter().map(|issue| json!(issue)).collect();
                issues.sort_by_key(|issue| issue.as_str().map(str::to_string));
                let names = [json!(item.original_filename), json!(item.cleaned_filename)];
                names.into_iter().chain(issues).collect::<Value>()
            });
            rows.collect()
        }
        "folderNames" => names.iter().map(|name| normalize_folder_name(name)).collect(),
        "capitals" => {
            let folder = text("folderName");
            json!(plan_matching_capitals(&names, folder, &capitalize_first_letter(folder)))
        }
        "inbox" => {
            let routes: BTreeMap<String, String> =
                serde_json::from_value(input["savedRoutes"].clone()).unwrap();
            let plan = plan_inbox(&names, &list(&input["subfolders"]), &routes, &ignored, filter, false, |_| false);
            let mut groups = json!(plan.groups);
            for group in groups.as_array_mut().unwrap() {
                if group["suggestedExistingSubfolder"].is_null() {
                    group["suggestedExistingSubfolder"] = json!("");
                }
            }
            json!({ "routes": plan.routes, "groups": groups })
        }
        "noisePrefix" => json!(suggest_ignored_prefix(&names, &ignored, filter).unwrap_or_default()),
        _ => panic!("unknown kind {kind}"),
    }
}

#[test]
fn gives_the_answers_of_the_mac_app() {
    let file = include_str!("../../../../shared/fixtures/naming-reference.json");
    let cases: Vec<Value> = serde_json::from_str(file).unwrap();
    let mut differences = Vec::new();
    for case in &cases {
        let kind = case["kind"].as_str().unwrap();
        let found = answer(kind, &case["input"]);
        if found != case["expected"] {
            let input = &case["input"];
            let expected = &case["expected"];
            differences.push(format!("{kind} {input}\n  expected {expected}\n  found    {found}"));
        }
    }
    let count = differences.len();
    assert!(count == 0, "{count} of {} differ:\n{}", cases.len(), differences.join("\n"));
}
