use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum CounterScope {
    PerPrefix,
    PerFolder,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RuleTargetMode {
    Subfolders,
    DirectFolder,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MediaFilterMode {
    PhotosAndVideos,
    PhotosOnly,
    VideosOnly,
    AllFiles,
}

impl MediaFilterMode {
    pub fn matches(self, kind: MediaKind) -> bool {
        match self {
            MediaFilterMode::PhotosAndVideos => kind == MediaKind::Photo || kind == MediaKind::Video,
            MediaFilterMode::PhotosOnly => kind == MediaKind::Photo,
            MediaFilterMode::VideosOnly => kind == MediaKind::Video,
            MediaFilterMode::AllFiles => true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum MediaKind {
    Photo,
    Video,
    Other,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WhitespaceIssueKind {
    Leading,
    Trailing,
    DoubleSpaces,
}

impl WhitespaceIssueKind {
    pub fn all() -> HashSet<WhitespaceIssueKind> {
        HashSet::from([
            WhitespaceIssueKind::Leading,
            WhitespaceIssueKind::Trailing,
            WhitespaceIssueKind::DoubleSpaces,
        ])
    }

    pub fn from_name(raw: &str) -> Option<WhitespaceIssueKind> {
        match raw {
            "leading" => Some(WhitespaceIssueKind::Leading),
            "trailing" => Some(WhitespaceIssueKind::Trailing),
            "doubleSpaces" => Some(WhitespaceIssueKind::DoubleSpaces),
            _ => None,
        }
    }
}

const PHOTO_EXTENSIONS: &[&str] = &[
    "jpg", "jpeg", "png", "heic", "heif", "webp", "gif", "tif", "tiff", "bmp", "raw", "dng",
    "cr2", "cr3", "nef", "arw",
];

const VIDEO_EXTENSIONS: &[&str] = &["mp4", "mov", "m4v", "avi", "mkv", "webm", "mts", "3gp"];

const IGNORED_DEVICE_PREFIXES: &[&str] = &[
    "img",
    "dsc",
    "dscn",
    "dscf",
    "pxl",
    "dji",
    "mvi",
    "mov",
    "vid",
    "scan",
    "gopr",
    "gx",
    "screenshot",
    "cleanshot",
    "capture d'écran",
    "capture d’écran",
    "photo",
];

const CANDIDATE_SEPARATORS: &[&str] = &[" - ", "-", "_", ".", " "];

const DEFAULT_NOISE_PREFIXES: &[&str] = &[
    "imageye___-_",
    "imageye__-_",
    "imageye_-_",
    "imageye_-",
    "imageye_",
    "imageye-",
    "imageye ",
];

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

pub fn sanitize_prefix(raw: &str) -> String {
    let forbidden = ['/', '\\', ':', '*', '?', '"', '<', '>', '|', '\0'];
    let filtered: String = raw
        .chars()
        .filter(|c| !forbidden.contains(c) && !c.is_control())
        .collect();
    filtered.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn sanitize_separator(raw: &str) -> String {
    if raw.is_empty() {
        return "-".to_string();
    }
    let forbidden = ['/', '\\', ':', '*', '?', '"', '<', '>', '|', '\0'];
    let filtered: String = raw
        .chars()
        .filter(|c| !forbidden.contains(c) && !c.is_control())
        .collect();
    if filtered.is_empty() {
        "-".to_string()
    } else {
        filtered
    }
}

/// Parses a filename matching `<prefix><separator><positive_int>` case-insensitively.
pub fn parse_sequence_number(filename: &str, prefix: &str, separator: &str) -> Option<u32> {
    if prefix.is_empty() {
        return None;
    }
    let (stem, _) = split_stem_and_ext(filename);
    let expected = format!("{}{}", prefix, separator);
    let stem_lower = stem.to_lowercase();
    let expected_lower = expected.to_lowercase();
    if !stem_lower.starts_with(&expected_lower) {
        return None;
    }
    let prefix_char_len = expected.chars().count();
    let tail: String = stem.chars().skip(prefix_char_len).collect();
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

pub fn normalize_folder_name(name: &str) -> String {
    if is_hidden_or_temp(name) {
        return name.to_string();
    }
    let lower_trimmed = name.trim().to_lowercase();
    if lower_trimmed.is_empty()
        || lower_trimmed.starts_with("untitled folder")
        || lower_trimmed.starts_with("dossier sans titre")
        || lower_trimmed.starts_with("new folder")
        || lower_trimmed.starts_with("nouveau dossier")
    {
        return name.to_string();
    }
    let collapsed = name.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        name.to_string()
    } else {
        capitalize_first_letter(&collapsed)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedSeries {
    pub prefix: String,
    pub separator: String,
    pub zero_pad_digits: usize,
    pub file_count: usize,
    pub min_number: u32,
    pub max_number: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DetectedFolderPattern {
    pub prefix: String,
    pub separator: String,
    pub zero_pad_digits: usize,
    pub highest_number: u32,
    pub match_count: usize,
    pub all_detected_prefixes: Vec<String>,
    pub detected_series: Vec<DetectedSeries>,
}

struct CandidateMatch {
    prefix: String,
    separator: String,
    number: u32,
    digit_count: usize,
    has_leading_zero: bool,
}

fn extract_trailing_sequence(filename: &str) -> Option<CandidateMatch> {
    let (stem, _) = split_stem_and_ext(filename);
    if stem.is_empty() {
        return None;
    }
    let chars: Vec<char> = stem.chars().collect();
    let mut digit_count = 0usize;
    let mut idx = chars.len();
    while idx > 0 && chars[idx - 1].is_ascii_digit() {
        idx -= 1;
        digit_count += 1;
        if digit_count > 6 {
            return None;
        }
    }
    if digit_count == 0 || idx == 0 {
        return None;
    }
    let digit_str: String = chars[idx..].iter().collect();
    let number = digit_str.parse::<u32>().ok()?;
    if number == 0 {
        return None;
    }
    let before: String = chars[..idx].iter().collect();
    for sep in CANDIDATE_SEPARATORS {
        if let Some(raw_prefix) = before.strip_suffix(sep) {
            let clean = sanitize_prefix(raw_prefix);
            if clean.is_empty() {
                continue;
            }
            return Some(CandidateMatch {
                prefix: clean,
                separator: (*sep).to_string(),
                number,
                digit_count,
                has_leading_zero: digit_count > 1 && digit_str.starts_with('0'),
            });
        }
    }
    None
}

pub fn detect_folder_pattern(
    filenames: &[String],
    folder_name: &str,
    media_filter: MediaFilterMode,
) -> Option<DetectedFolderPattern> {
    let lower_folder = folder_name.to_lowercase();

    #[derive(Clone)]
    struct GroupStats {
        canonical_prefix: String,
        separator: String,
        match_count: usize,
        lowest_number: u32,
        highest_number: u32,
        zero_pad_width: usize,
    }

    let mut groups: HashMap<(String, String), GroupStats> = HashMap::new();

    for filename in filenames {
        if is_hidden_or_temp(filename) || !media_filter.matches(classify_media(filename)) {
            continue;
        }
        let Some(m) = extract_trailing_sequence(filename) else {
            continue;
        };
        let lower_prefix = m.prefix.to_lowercase();
        if IGNORED_DEVICE_PREFIXES.contains(&lower_prefix.as_str()) && lower_prefix != lower_folder
        {
            continue;
        }
        let pad_width = if m.has_leading_zero { m.digit_count } else { 1 };
        let key = (lower_prefix, m.separator.clone());
        groups
            .entry(key)
            .and_modify(|g| {
                g.match_count += 1;
                g.lowest_number = g.lowest_number.min(m.number);
                g.highest_number = g.highest_number.max(m.number);
                g.zero_pad_width = g.zero_pad_width.max(pad_width);
            })
            .or_insert(GroupStats {
                canonical_prefix: m.prefix,
                separator: m.separator,
                match_count: 1,
                lowest_number: m.number,
                highest_number: m.number,
                zero_pad_width: pad_width,
            });
    }

    let mut qualifying: Vec<GroupStats> = groups
        .into_values()
        .filter(|g| g.match_count >= 2 || g.canonical_prefix.to_lowercase() == lower_folder)
        .collect();

    qualifying.sort_by(|a, b| {
        b.match_count
            .cmp(&a.match_count)
            .then_with(|| b.highest_number.cmp(&a.highest_number))
            .then_with(|| a.canonical_prefix.cmp(&b.canonical_prefix))
    });

    let winner = qualifying.first()?.clone();
    let detected_series: Vec<DetectedSeries> = qualifying
        .iter()
        .map(|g| DetectedSeries {
            prefix: g.canonical_prefix.clone(),
            separator: g.separator.clone(),
            zero_pad_digits: g.zero_pad_width.clamp(1, 6),
            file_count: g.match_count,
            min_number: g.lowest_number,
            max_number: g.highest_number,
        })
        .collect();

    let mut all_prefixes: Vec<String> = Vec::new();
    for s in &detected_series {
        if !all_prefixes
            .iter()
            .any(|p| p.eq_ignore_ascii_case(&s.prefix))
        {
            all_prefixes.push(s.prefix.clone());
        }
    }

    Some(DetectedFolderPattern {
        prefix: winner.canonical_prefix,
        separator: winner.separator,
        zero_pad_digits: winner.zero_pad_width.clamp(1, 6),
        highest_number: winner.highest_number,
        match_count: winner.match_count,
        all_detected_prefixes: all_prefixes,
        detected_series,
    })
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WhitespaceCleanupItem {
    pub directory_path: String,
    pub original_filename: String,
    pub cleaned_filename: String,
    pub kinds: HashSet<WhitespaceIssueKind>,
}

pub fn analyze_whitespace(
    filename: &str,
    allowed_kinds: &HashSet<WhitespaceIssueKind>,
) -> (String, HashSet<WhitespaceIssueKind>) {
    if is_hidden_or_temp(filename) {
        return (filename.to_string(), HashSet::new());
    }
    let (raw_stem, raw_ext) = split_stem_and_ext(filename);
    let trimmed_ext = raw_ext.trim();
    let fully_trimmed_stem = raw_stem.trim();
    if fully_trimmed_stem.is_empty() {
        return (filename.to_string(), HashSet::new());
    }

    let mut detected = HashSet::new();
    let leading_prefix: String = raw_stem.chars().take_while(|c| c.is_whitespace()).collect();
    if !leading_prefix.is_empty() {
        detected.insert(WhitespaceIssueKind::Leading);
    }

    let trailing_chars: Vec<char> = raw_stem
        .chars()
        .rev()
        .take_while(|c| c.is_whitespace())
        .collect();
    let trailing_suffix: String = trailing_chars.into_iter().rev().collect();
    if !trailing_suffix.is_empty() || raw_ext != trimmed_ext {
        detected.insert(WhitespaceIssueKind::Trailing);
    }

    let mut core_collapsed = String::with_capacity(fully_trimmed_stem.len());
    let mut prev_space = false;
    let mut found_double = false;
    for ch in fully_trimmed_stem.chars() {
        if ch == ' ' || ch == '\t' {
            if ch == '\t' || prev_space {
                found_double = true;
            }
            if !prev_space {
                core_collapsed.push(' ');
                prev_space = true;
            }
        } else {
            core_collapsed.push(ch);
            prev_space = false;
        }
    }
    if found_double {
        detected.insert(WhitespaceIssueKind::DoubleSpaces);
    }

    let kept_leading = if allowed_kinds.contains(&WhitespaceIssueKind::Leading) {
        ""
    } else {
        &leading_prefix
    };
    let kept_trailing = if allowed_kinds.contains(&WhitespaceIssueKind::Trailing) {
        ""
    } else {
        &trailing_suffix
    };
    let kept_core = if allowed_kinds.contains(&WhitespaceIssueKind::DoubleSpaces) {
        &core_collapsed
    } else {
        fully_trimmed_stem
    };
    let kept_ext = if allowed_kinds.contains(&WhitespaceIssueKind::Trailing) {
        trimmed_ext
    } else {
        raw_ext
    };

    let rebuilt_stem = format!("{}{}{}", kept_leading, kept_core, kept_trailing);
    if rebuilt_stem.trim().is_empty() {
        return (filename.to_string(), HashSet::new());
    }
    let rebuilt = if kept_ext.is_empty() {
        rebuilt_stem
    } else {
        format!("{}.{}", rebuilt_stem, kept_ext)
    };
    if rebuilt == filename {
        (filename.to_string(), HashSet::new())
    } else {
        let applied: HashSet<WhitespaceIssueKind> =
            detected.intersection(allowed_kinds).copied().collect();
        (rebuilt, applied)
    }
}

pub fn plan_whitespace_cleanup(
    directory_path: &str,
    filenames: &[String],
    allowed_kinds: &HashSet<WhitespaceIssueKind>,
) -> Vec<WhitespaceCleanupItem> {
    if allowed_kinds.is_empty() {
        return Vec::new();
    }
    let mut occupied_lower: HashSet<String> = filenames.iter().map(|f| f.to_lowercase()).collect();
    let mut sorted = filenames.to_vec();
    sorted.sort();
    let mut planned = Vec::new();

    for name in sorted {
        let (cleaned, kinds) = analyze_whitespace(&name, allowed_kinds);
        if cleaned == name {
            continue;
        }
        let old_lower = name.to_lowercase();
        let new_lower = cleaned.to_lowercase();
        if old_lower != new_lower && occupied_lower.contains(&new_lower) {
            continue;
        }
        occupied_lower.remove(&old_lower);
        occupied_lower.insert(new_lower);
        planned.push(WhitespaceCleanupItem {
            directory_path: directory_path.to_string(),
            original_filename: name,
            cleaned_filename: cleaned,
            kinds,
        });
    }
    planned
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlannedRename {
    pub original_filename: String,
    pub new_filename: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PlannedSeriesRename {
    pub directory_path: String,
    pub original_filename: String,
    pub new_filename: String,
    pub applied_prefix: String,
    pub sequence_number: u32,
}

/// Plans sequential renames for newly added media files while preserving baseline and already-numbered files.
#[allow(clippy::too_many_arguments)]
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
        .map(|f| f.to_lowercase())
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
            if !occupied_lower.contains(&candidate_name.to_lowercase()) {
                occupied_lower.insert(candidate_name.to_lowercase());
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

#[allow(clippy::too_many_arguments)]
pub fn plan_rename_series(
    directory_path: &str,
    filenames: &[String],
    source_prefix: &str,
    source_separator: &str,
    target_prefix: &str,
    target_separator: &str,
    zero_pad_digits: usize,
    lowercase_extension: bool,
) -> Vec<PlannedSeriesRename> {
    let clean_target = sanitize_prefix(target_prefix);
    let clean_sep = sanitize_separator(target_separator);
    if clean_target.is_empty() || (source_prefix == clean_target && source_separator == clean_sep) {
        return Vec::new();
    }

    let mut reserved: HashSet<String> = filenames.iter().map(|f| f.to_lowercase()).collect();
    let mut target_existing_max = 0u32;
    for file in filenames {
        if let Some(seq) = parse_sequence_number(file, &clean_target, &clean_sep) {
            target_existing_max = target_existing_max.max(seq);
        }
    }

    let mut matches: Vec<(String, u32)> = filenames
        .iter()
        .filter(|f| !is_hidden_or_temp(f))
        .filter_map(|f| {
            parse_sequence_number(f, source_prefix, source_separator).map(|seq| (f.clone(), seq))
        })
        .collect();
    matches.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)));

    if matches.is_empty() {
        return Vec::new();
    }

    let merging =
        target_existing_max > 0 && source_prefix.to_lowercase() != clean_target.to_lowercase();
    let mut next_cursor = target_existing_max + 1;
    let mut plans = Vec::new();

    for (orig, orig_seq) in matches {
        let (_, raw_ext) = split_stem_and_ext(&orig);
        let ext = if lowercase_extension {
            raw_ext.to_ascii_lowercase()
        } else {
            raw_ext.to_string()
        };
        let mut seq = if merging { next_cursor } else { orig_seq };
        let build = |n: u32| -> String {
            let num_str = format_sequence(n, zero_pad_digits);
            if ext.is_empty() {
                format!("{}{}{}", clean_target, clean_sep, num_str)
            } else {
                format!("{}{}{}.{}", clean_target, clean_sep, num_str, ext)
            }
        };
        let mut candidate = build(seq);
        let same_ci = candidate.to_lowercase() == orig.to_lowercase();
        while !same_ci && reserved.contains(&candidate.to_lowercase()) {
            seq = (seq + 1).max(next_cursor);
            candidate = build(seq);
        }
        if candidate == orig {
            continue;
        }
        reserved.insert(candidate.to_lowercase());
        next_cursor = next_cursor.max(seq + 1);
        plans.push(PlannedSeriesRename {
            directory_path: directory_path.to_string(),
            original_filename: orig,
            new_filename: candidate,
            applied_prefix: clean_target.clone(),
            sequence_number: seq,
        });
    }
    plans
}

#[allow(clippy::too_many_arguments)]
pub fn plan_combine_all_series(
    directory_path: &str,
    filenames: &[String],
    folder_name: &str,
    media_filter: MediaFilterMode,
    target_prefix: &str,
    target_separator: &str,
    zero_pad_digits: usize,
    lowercase_extension: bool,
) -> Vec<PlannedSeriesRename> {
    let clean_target = sanitize_prefix(target_prefix);
    let clean_sep = sanitize_separator(target_separator);
    if clean_target.is_empty() {
        return Vec::new();
    }
    let Some(detected) = detect_folder_pattern(filenames, folder_name, media_filter) else {
        return Vec::new();
    };

    let mut reserved: HashSet<String> = filenames.iter().map(|f| f.to_lowercase()).collect();
    let mut target_max = 0u32;
    for file in filenames {
        if let Some(seq) = parse_sequence_number(file, &clean_target, &clean_sep) {
            target_max = target_max.max(seq);
        }
    }

    let mut to_move: Vec<(usize, u32, String)> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();

    for (idx, series) in detected.detected_series.iter().enumerate() {
        if series.prefix.to_lowercase() == clean_target.to_lowercase()
            && series.separator == clean_sep
        {
            continue;
        }
        for file in filenames {
            if seen.contains(file) || is_hidden_or_temp(file) {
                continue;
            }
            if let Some(seq) = parse_sequence_number(file, &series.prefix, &series.separator) {
                seen.insert(file.clone());
                to_move.push((idx, seq, file.clone()));
            }
        }
    }

    to_move.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)).then_with(|| a.2.cmp(&b.2)));

    let mut next_cursor = target_max + 1;
    let mut plans = Vec::new();

    for (_, _, orig) in to_move {
        let (_, raw_ext) = split_stem_and_ext(&orig);
        let ext = if lowercase_extension {
            raw_ext.to_ascii_lowercase()
        } else {
            raw_ext.to_string()
        };
        let mut seq = next_cursor;
        let build = |n: u32| -> String {
            let num_str = format_sequence(n, zero_pad_digits);
            if ext.is_empty() {
                format!("{}{}{}", clean_target, clean_sep, num_str)
            } else {
                format!("{}{}{}.{}", clean_target, clean_sep, num_str, ext)
            }
        };
        let mut candidate = build(seq);
        while reserved.contains(&candidate.to_lowercase()) {
            seq += 1;
            candidate = build(seq);
        }
        reserved.insert(candidate.to_lowercase());
        next_cursor = seq + 1;
        plans.push(PlannedSeriesRename {
            directory_path: directory_path.to_string(),
            original_filename: orig,
            new_filename: candidate,
            applied_prefix: clean_target.clone(),
            sequence_number: seq,
        });
    }
    plans
}

pub fn normalize_for_matching(value: &str) -> String {
    value
        .chars()
        .filter(|c| c.is_alphanumeric())
        .flat_map(|c| c.to_lowercase())
        .collect()
}

fn strip_trailing_copy_markers(text: &str) -> String {
    let mut current = text.trim().to_string();
    while current.ends_with(')') {
        let Some(open_idx) = current.rfind('(') else {
            break;
        };
        let inside = &current[open_idx + 1..current.len() - 1];
        if !inside.is_empty() && inside.chars().all(|c| c.is_ascii_digit()) {
            current = current[..open_idx].trim().to_string();
        } else {
            break;
        }
    }
    current
}

fn strip_trailing_sequence_number(text: &str) -> String {
    let chars: Vec<char> = text.chars().collect();
    let mut idx = chars.len();
    let mut digits = 0usize;
    while idx > 0 && chars[idx - 1].is_ascii_digit() {
        idx -= 1;
        digits += 1;
        if digits > 6 {
            return text.to_string();
        }
    }
    if digits == 0 || idx == 0 {
        return text.to_string();
    }
    let before: String = chars[..idx].iter().collect();
    for sep in CANDIDATE_SEPARATORS {
        if let Some(candidate) = before.strip_suffix(sep) {
            let trimmed = candidate.trim();
            if trimmed.chars().count() >= 2 {
                return trimmed.to_string();
            }
        }
    }
    text.to_string()
}

pub fn extract_display_keyword(filename: &str, custom_noise_prefixes: &[String]) -> String {
    let (raw_stem, _) = split_stem_and_ext(filename);
    let stem = raw_stem.trim();
    if stem.is_empty() {
        return String::new();
    }

    let mut all_noise: Vec<String> = custom_noise_prefixes
        .iter()
        .cloned()
        .chain(DEFAULT_NOISE_PREFIXES.iter().map(|s| (*s).to_string()))
        .filter(|s| !s.is_empty())
        .collect();
    all_noise.sort_by_key(|b| std::cmp::Reverse(b.len()));

    let mut working = stem.to_string();
    let lower = working.to_lowercase();
    for noise in &all_noise {
        if lower.starts_with(&noise.to_lowercase()) {
            working = working.chars().skip(noise.chars().count()).collect();
            break;
        }
    }

    working = strip_trailing_copy_markers(&working);
    working = strip_trailing_sequence_number(&working);
    let trimmed = working.trim_matches(|c: char| matches!(c, ' ' | '-' | '_' | '.' | '\t'));
    let clean = sanitize_prefix(trimmed);
    if clean.is_empty() {
        sanitize_prefix(stem)
    } else {
        clean
    }
}

pub fn match_existing_subfolder(
    normalized_keyword: &str,
    raw_filename: &str,
    existing_subfolders: &[String],
) -> Option<String> {
    if normalized_keyword.is_empty() {
        return None;
    }
    let leaf_of = |rel: &str| -> String {
        rel.rsplit('/').next().unwrap_or(rel).to_string()
    };

    let exact: Vec<&String> = existing_subfolders
        .iter()
        .filter(|rel| normalize_for_matching(&leaf_of(rel)) == normalized_keyword)
        .collect();
    if exact.len() == 1 {
        return Some(exact[0].clone());
    }

    if !raw_filename.is_empty() {
        let (raw_stem, _) = split_stem_and_ext(raw_filename);
        let stem = strip_trailing_sequence_number(&strip_trailing_copy_markers(raw_stem.trim()));
        let norm_stem = normalize_for_matching(&stem);
        let tokens: Vec<String> = stem
            .split(|c: char| matches!(c, ' ' | '_' | '-' | '.' | '/' | '(' | ')' | '[' | ']'))
            .map(normalize_for_matching)
            .filter(|t| t.len() >= 4)
            .collect();

        let generic: Vec<&String> = existing_subfolders
            .iter()
            .filter(|rel| {
                let ln = normalize_for_matching(&leaf_of(rel));
                ln.len() >= 4 && (tokens.contains(&ln) || norm_stem.ends_with(&ln))
            })
            .collect();
        if generic.len() == 1 {
            return Some(generic[0].clone());
        }
    }

    if normalized_keyword.len() >= 4 {
        let fuzzy: Vec<&String> = existing_subfolders
            .iter()
            .filter(|rel| {
                let ln = normalize_for_matching(&leaf_of(rel));
                !ln.is_empty() && (ln.contains(normalized_keyword) || normalized_keyword.contains(&ln))
            })
            .collect();
        if fuzzy.len() == 1 {
            return Some(fuzzy[0].clone());
        }
    }

    None
}

pub fn detect_suggested_noise_prefix(
    root_filenames: &[String],
    custom_noise_prefixes: &[String],
    media_filter: MediaFilterMode,
) -> Option<String> {
    let all_known: Vec<String> = custom_noise_prefixes
        .iter()
        .map(|s| s.to_lowercase())
        .chain(DEFAULT_NOISE_PREFIXES.iter().map(|s| s.to_lowercase()))
        .collect();

    let mut unique_stems: Vec<String> = Vec::new();
    for file in root_filenames {
        if is_hidden_or_temp(file) || !media_filter.matches(classify_media(file)) {
            continue;
        }
        let (raw_stem, _) = split_stem_and_ext(file);
        let stem = raw_stem.trim();
        if stem.is_empty() {
            continue;
        }
        let lower = stem.to_lowercase();
        if all_known.iter().any(|k| lower.starts_with(k)) {
            continue;
        }
        let cleaned = strip_trailing_copy_markers(stem);
        if !unique_stems.contains(&cleaned) {
            unique_stems.push(cleaned);
        }
    }

    let compound_delimiters = ["___-_", "__-_", "_-_", "__", "--", " - "];
    for stem in &unique_stems {
        for delim in compound_delimiters {
            if let Some(pos) = stem.find(delim) {
                let end = pos + delim.len();
                let candidate = &stem[..end];
                let remainder = stem[end..].trim();
                if candidate.chars().count() >= 4 && remainder.chars().count() >= 2 {
                    return Some(candidate.to_string());
                }
            }
        }
    }

    None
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
        assert_eq!(normalize_folder_name("  vacances   été "), "Vacances été");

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

    #[test]
    fn detects_existing_series_and_routes_inbox_keywords() {
        let files = vec![
            "Vacance - 001.tif".to_string(),
            "Vacance - 002.tif".to_string(),
            "Autre-1.jpg".to_string(),
            "Autre-2.jpg".to_string(),
            "Autre-3.jpg".to_string(),
        ];
        let pattern =
            detect_folder_pattern(&files, "Vacance", MediaFilterMode::PhotosAndVideos).unwrap();
        assert_eq!(pattern.prefix, "Autre");
        assert_eq!(pattern.detected_series.len(), 2);

        let kw = extract_display_keyword("imageye___-_benjibachman (1).jpg", &[]);
        assert_eq!(kw, "benjibachman");
        let matched = match_existing_subfolder(
            &normalize_for_matching(&kw),
            "imageye___-_benjibachman (1).jpg",
            &["Benjibachman".to_string(), "Other".to_string()],
        );
        assert_eq!(matched.as_deref(), Some("Benjibachman"));
    }
}
