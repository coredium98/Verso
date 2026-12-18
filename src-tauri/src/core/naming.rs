use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CounterScope {
    PerPrefix,
    PerFolder,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MediaKind {
    Photo,
    Video,
    Other,
}

const PHOTO_EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "png", "heic", "heif", "webp", "gif", "tif", "tiff", "bmp", "raw", "dng",
    "cr2", "cr3", "nef", "arw",
];

const VIDEO_EXTENSIONS: &[&str] = &["mp4", "mov", "m4v", "avi", "mkv", "webm", "mts", "3gp"];

pub fn classify_media(filename: &str) -> MediaKind {
    let ext = Path::new(filename)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if PHOTO_EXTENSIONS.contains(&ext.as_str()) {
        MediaKind::Photo
    } else if VIDEO_EXTENSIONS.contains(&ext.as_str()) {
        MediaKind::Video
    } else {
        MediaKind::Other
    }
}

pub fn is_hidden_or_temp(filename: &str) -> bool {
    let lower = filename.to_ascii_lowercase();
    filename.starts_with('.')
        || lower.ends_with(".tmp")
        || lower.ends_with(".part")
        || lower.ends_with(".crdownload")
        || lower.ends_with(".download")
        || lower == "thumbs.db"
        || lower == "desktop.ini"
}

pub fn split_stem_and_ext(filename: &str) -> (&str, &str) {
    match filename.rfind('.') {
        Some(idx) if idx > 0 => (&filename[..idx], &filename[idx + 1..]),
        _ => (filename, ""),
    }
}

/// Parses a filename matching `<prefix><separator><positive_int>` case-insensitively.
pub fn parse_sequence_number(filename: &str, prefix: &str, separator: &str) -> Option<u32> {
    if prefix.is_empty() {
        return None;
    }
    let (stem, _) = split_stem_and_ext(filename);
    let expected = format!("{}{}", prefix, separator);
    let stem_lower = stem.to_ascii_lowercase();
    let expected_lower = expected.to_ascii_lowercase();
    if !stem_lower.starts_with(&expected_lower) {
        return None;
    }
    let tail = &stem[expected.len()..];
    if tail.is_empty() || !tail.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let num = tail.parse::<u32>().ok()?;
    if num == 0 {
        None
    } else {
        Some(num)
    }
}

pub fn format_sequence(number: u32, zero_pad_digits: usize) -> String {
    if zero_pad_digits > 1 {
        format!("{:0width$}", number, width = zero_pad_digits)
    } else {
        number.to_string()
    }
}

/// Collapses leading, trailing, and repeated internal spaces on the stem without altering extension.
pub fn clean_stray_spaces(filename: &str) -> String {
    let (stem, ext) = split_stem_and_ext(filename);
    let cleaned_stem = stem.split_whitespace().collect::<Vec<_>>().join(" ");
    if ext.is_empty() {
        cleaned_stem
    } else {
        format!("{}.{}", cleaned_stem, ext)
    }
}

/// Uppercases only the first character of a folder or prefix name, preserving inner casing.
pub fn capitalize_first_letter(name: &str) -> String {
    let trimmed = name.trim();
    let mut chars = trimmed.chars();
    match chars.next() {
        Some(first) => format!("{}{}", first.to_uppercase(), chars.as_str()),
        None => String::new(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlannedRename {
    pub original_filename: String,
    pub new_filename: String,
}

/// Plans sequential renames for newly added media files while preserving baseline and already-numbered files.
pub fn plan_directory_renames(
    existing_filenames: &[String],
    active_prefix: &str,
    separator: &str,
    zero_pad_digits: usize,
    counter_scope: CounterScope,
    known_prefixes: &[String],
    baseline_filenames: &HashSet<String>,
    lowercase_extension: bool,
) -> Vec<PlannedRename> {
    if active_prefix.is_empty() {
        return Vec::new();
    }

    let mut max_seq: u32 = 0;
    let mut occupied_lower: HashSet<String> = existing_filenames
        .iter()
        .map(|f| f.to_ascii_lowercase())
        .collect();

    for name in existing_filenames {
        match counter_scope {
            CounterScope::PerPrefix => {
                if let Some(n) = parse_sequence_number(name, active_prefix, separator) {
                    max_seq = max_seq.max(n);
                }
            }
            CounterScope::PerFolder => {
                for p in known_prefixes {
                    if let Some(n) = parse_sequence_number(name, p, separator) {
                        max_seq = max_seq.max(n);
                    }
                }
                if let Some(n) = parse_sequence_number(name, active_prefix, separator) {
                    max_seq = max_seq.max(n);
                }
            }
        }
    }

    let mut candidates: Vec<&String> = existing_filenames
        .iter()
        .filter(|name| {
            if is_hidden_or_temp(name) {
                return false;
            }
            if classify_media(name) == MediaKind::Other {
                return false;
            }
            if baseline_filenames.contains(*name) {
                return false;
            }
            if parse_sequence_number(name, active_prefix, separator).is_some() {
                return false;
            }
            if known_prefixes
                .iter()
                .any(|p| parse_sequence_number(name, p, separator).is_some())
            {
                return false;
            }
            true
        })
        .collect();

    candidates.sort();

    let mut plan = Vec::new();
    let mut next_seq = max_seq + 1;

    for orig in candidates {
        let (_, raw_ext) = split_stem_and_ext(orig);
        let ext = if lowercase_extension {
            raw_ext.to_ascii_lowercase()
        } else {
            raw_ext.to_string()
        };

        let mut candidate_name;
        loop {
            let num_str = format_sequence(next_seq, zero_pad_digits);
            candidate_name = if ext.is_empty() {
                format!("{}{}{}", active_prefix, separator, num_str)
            } else {
                format!("{}{}{}.{}", active_prefix, separator, num_str, ext)
            };
            next_seq += 1;
            if !occupied_lower.contains(&candidate_name.to_ascii_lowercase()) {
                occupied_lower.insert(candidate_name.to_ascii_lowercase());
                break;
            }
        }

        plan.push(PlannedRename {
            original_filename: orig.clone(),
            new_filename: candidate_name,
        });
    }

    plan
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn continues_counter_per_prefix_and_per_folder() {
        let files = vec![
            "XYZ-1.jpg".to_string(),
            "XYZ-2.jpg".to_string(),
            "IMG_9999.JPG".to_string(),
        ];
        let known = vec!["XYZ".to_string(), "CDE".to_string()];
        let baseline = HashSet::new();

        let per_prefix = plan_directory_renames(
            &files,
            "CDE",
            "-",
            0,
            CounterScope::PerPrefix,
            &known,
            &baseline,
            true,
        );
        assert_eq!(per_prefix.len(), 1);
        assert_eq!(per_prefix[0].new_filename, "CDE-1.jpg");

        let per_folder = plan_directory_renames(
            &files,
            "CDE",
            "-",
            0,
            CounterScope::PerFolder,
            &known,
            &baseline,
            true,
        );
        assert_eq!(per_folder.len(), 1);
        assert_eq!(per_folder[0].new_filename, "CDE-3.jpg");
    }

    #[test]
    fn protects_baseline_and_cleans_spaces_and_capitalizes() {
        assert_eq!(clean_stray_spaces("  photo   01 .jpg"), "photo 01.jpg");
        assert_eq!(capitalize_first_letter("  voyage 1978"), "Voyage 1978");

        let files = vec!["old_scan.jpg".to_string(), "new_drop.png".to_string()];
        let mut baseline = HashSet::new();
        baseline.insert("old_scan.jpg".to_string());

        let plan = plan_directory_renames(
            &files,
            "Album",
            "-",
            3,
            CounterScope::PerPrefix,
            &[],
            &baseline,
            true,
        );
        assert_eq!(plan.len(), 1);
        assert_eq!(plan[0].original_filename, "new_drop.png");
        assert_eq!(plan[0].new_filename, "Album-001.png");
    }
}
