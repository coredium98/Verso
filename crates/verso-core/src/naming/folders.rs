//! Names of folders, and files that start with the name of their folder.

use super::spaces::collapse_spaces;
use super::text::{name_key, sanitize_prefix, sort_naturally};
use super::is_hidden_or_temp;

/// Names the system gives to a folder before the person types one.
const DEFAULT_FOLDER_NAMES: &[&str] = &[
    "untitled folder", "dossier sans titre", "new folder", "nouveau dossier",
];

pub fn capitalize_first_letter(name: &str) -> String {
    let mut letters = name.chars();
    match letters.next() {
        Some(first) if first.is_lowercase() => {
            first.to_uppercase().chain(letters).collect()
        }
        _ => name.to_string(),
    }
}

/// Removes stray spaces and capitalizes the first letter.
pub fn normalize_folder_name(name: &str) -> String {
    let trimmed = name.trim();
    let key = name_key(trimmed);
    if trimmed.is_empty()
        || is_hidden_or_temp(name)
        || DEFAULT_FOLDER_NAMES.iter().any(|default| key.starts_with(default))
    {
        return name.to_string();
    }
    capitalize_first_letter(&collapse_spaces(trimmed))
}

/// Names that Windows keeps for devices, even when an extension follows.
fn is_reserved_on_windows(name: &str) -> bool {
    let base = name.split('.').next().unwrap_or_default().trim_end().to_ascii_uppercase();
    let numbered = base.strip_prefix("COM").or_else(|| base.strip_prefix("LPT"));
    let mut number = numbered.unwrap_or_default().chars();
    matches!(base.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || matches!((number.next(), number.next()), (Some('1'..='9' | '¹' | '²' | '³'), None))
}

/// The name of a folder to create, from what a person typed. Empty when nothing usable is left.
pub fn new_folder_name(typed: &str, normalize: bool) -> String {
    let clean = sanitize_prefix(typed);
    // Windows drops the dots at the end of a folder name.
    let clean = if cfg!(windows) { clean.trim_end_matches(['.', ' ']) } else { &clean };
    if cfg!(windows) && is_reserved_on_windows(clean) {
        String::new()
    } else if normalize {
        normalize_folder_name(clean)
    } else {
        clean.to_string()
    }
}

/// Files that start with the name of their folder get its new spelling: `noël-1.jpg` becomes
/// `Noël-1.jpg`. Returns the old and the new names.
pub fn plan_matching_capitals(
    filenames: &[String],
    folder_name: &str,
    new_folder_name: &str,
) -> Vec<(String, String)> {
    let folder_key = name_key(folder_name);
    let mut names: Vec<&String> = filenames.iter().filter(|name| !is_hidden_or_temp(name)).collect();
    sort_naturally(&mut names);
    names
        .into_iter()
        .filter_map(|name| {
            // The name of the folder must be a whole word at the start.
            let ends = name.match_indices(['-', '_', '.', ' ']).map(|(at, _)| at);
            let mut ends = ends.chain([name.len()]);
            let end = ends.find(|end| name_key(&name[..*end]) == folder_key)?;
            let updated = format!("{new_folder_name}{}", &name[end..]);
            (!super::same_text(&updated, name)).then(|| (name.clone(), updated))
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_of_windows_devices_are_recognized() {
        for reserved in ["con", "NUL.photos", "com1", "LPT³", "aux "] {
            assert!(is_reserved_on_windows(reserved), "{reserved}");
        }
        for allowed in ["Concert", "COM", "com10", "Aux chutes", "1964"] {
            assert!(!is_reserved_on_windows(allowed), "{allowed}");
        }
        assert_eq!(new_folder_name("nul", false).is_empty(), cfg!(windows));
    }
}
