//! What the names of the files and of the folders say: the roll of film, the event and its date.

use super::typed_date::{DatePrecision, Season, TypedDate};
use crate::calendar::month_named;
use crate::naming::{search_key, split_extension};
use crate::rules::timestamp::this_year;
use regex::Regex;

/// Names that a camera, a scanner or a computer gives. They say nothing about the photo.
const MACHINE_NAMES: [&str; 18] = [
    "img", "dsc", "dscn", "dscf", "dcim", "scan", "pict", "photo", "image", "file", "frame", "copy", "copie",
    "untitled", "sans titre", "numerisation", "pxl", "mvimg",
];

struct Holiday {
    names: &'static [&'static str],
    month: u32,
    /// `None` when the day changes each year.
    day: Option<u32>,
    labels: [&'static str; 2],
    confidence: u32,
}

const HOLIDAYS: [Holiday; 6] = [
    Holiday { names: &["noel", "christmas", "xmas"], month: 12, day: Some(25), labels: ["Noël", "Christmas"], confidence: 92 },
    Holiday { names: &["nouvel an", "jour de l an", "new year"], month: 1, day: Some(1), labels: ["Nouvel An", "New Year"], confidence: 91 },
    Holiday { names: &["halloween"], month: 10, day: Some(31), labels: ["Halloween", "Halloween"], confidence: 91 },
    Holiday { names: &["saint jean", "st jean"], month: 6, day: Some(24), labels: ["Saint-Jean", "Saint-Jean"], confidence: 91 },
    Holiday { names: &["paques", "easter"], month: 4, day: None, labels: ["Pâques", "Easter"], confidence: 85 },
    Holiday { names: &["action de grace", "thanksgiving"], month: 10, day: None, labels: ["Action de grâce", "Thanksgiving"], confidence: 85 },
];

/// Builds a pattern that is part of the program.
macro_rules! pattern {
    ($text:expr) => {{
        static PATTERN: std::sync::LazyLock<regex::Regex> =
            std::sync::LazyLock::new(|| regex::Regex::new($text).expect("a valid pattern"));
        &*PATTERN
    }};
}
pub(super) use pattern;

fn is_machine_name(text: &str) -> bool {
    MACHINE_NAMES.contains(&search_key(text).as_str())
}

/// The roll of film, or the envelope of the lab: `596295` for `596295-004.tif`, `Vacances - 1985`
/// for `Vacances - 1985 - 004.tif`. The photos of one roll were taken around the same time.
pub(super) fn roll_of(filename: &str) -> Option<&str> {
    let stem = split_extension(filename).0.trim();
    let first = |pattern: &Regex| pattern.captures(stem).and_then(|found| found.get(1)).map(|found| found.as_str());
    // A number of four digits is more likely a year.
    if let Some(number) = first(pattern!(r"^(\d{5,8})(?:[\s_-]|$)")) {
        return Some(number);
    }
    let lab = first(pattern!(r"^([A-Z][A-Z0-9]{4,14})\s*[-_]"));
    if let Some(lab) = lab.filter(|lab| !is_machine_name(lab)) {
        return Some(lab);
    }
    let series = first(pattern!(r"^(.+?)\s*[-_]\s*\d{2,4}(?:\s*\(\d+\))?$"))?.trim();
    let first_word = series.split(|c: char| c.is_whitespace() || matches!(c, '-' | '_')).next()?;
    (series.chars().count() >= 4 && !is_machine_name(first_word)).then_some(series)
}

/// The closest folder that is not only a decade: `1996 - 30 ans Papa` in `1990s/1996 - 30 ans Papa`.
fn event_folder(relative_folder: &str) -> Option<&str> {
    let folders = relative_folder.split('/').map(str::trim);
    folders.filter(|folder| !folder.is_empty() && !pattern!(r"^(?:18|19|20)\d0[sS]$").is_match(folder)).next_back()
}

/// The event, in words: `30 ans Papa` for the folder `1996 - 30 ans Papa`, `Noel 1997` for
/// `675757 - Noel 1997 - 004.tif`.
pub(super) fn event_title(filename: &str, relative_folder: &str) -> Option<String> {
    let names = event_folder(relative_folder).into_iter().chain([split_extension(filename).0]);
    names.map(without_numbers).find(|title| {
        let is_number = title.bytes().all(|byte| byte.is_ascii_digit());
        title.chars().count() >= 3 && !is_number && !is_machine_name(title)
    })
}

/// Without the number of the roll, the number of the photo, the year and the marks of a copy.
fn without_numbers(name: &str) -> String {
    let mut title = name.to_string();
    for useless in [
        pattern!(r"^\d{5,8}\s*[-_]\s*"),
        pattern!(r"^[A-Z]{5,14}\s*[-_]\s*"),
        pattern!(r"(?i-u)(?:[-_ ]+(?:verso|back|dos|restored|crop_\d+))+$"),
        pattern!(r"\s*[-_]\s*\d{1,4}(?:\s*\(\d+\))?$"),
        pattern!(r"^(?:18|19|20)\d{2}\s*[-_]\s*"),
        pattern!(r"\s*[-_]\s*(?:18|19|20)\d{2}$"),
    ] {
        title = useless.replace(&title, "").into_owned();
    }
    capitalized(&title.replace('_', " "))
}

/// With one space between the words and a capital first.
pub(super) fn capitalized(text: &str) -> String {
    let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut letters = text.chars();
    letters.next().map_or_else(String::new, |first| first.to_uppercase().chain(letters).collect())
}

/// A date that a name tells, and how sure it is, out of 100.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct NamedDate {
    /// What a person would type for it.
    pub text: String,
    pub date: TypedDate,
    pub confidence: u32,
}

/// The date in the name of a file or of a folder: `1985-07-14`, `Noel 1997`, `Juillet 1985`,
/// `1995 - Été`, `Vacances 1985`, or else `1980s`.
pub(super) fn date_in(name: &str, is_filename: bool, language: &str) -> Option<NamedDate> {
    let key = search_key(name);
    let read = |text: String, confidence: u32| {
        TypedDate::read(&text, language).map(|date| NamedDate { text, date, confidence })
    };
    // The name of the file was written for this photo only.
    let sure = |filename: u32, folder: u32| if is_filename { filename } else { folder };

    if let Some(day) = pattern!(r"(?:^|\D)((?:18|19|20)\d{2})[-/.](\d{1,2})[-/.](\d{1,2})(?:\D|$)").captures(&key) {
        let number = |part: usize| day[part].parse::<u32>().unwrap_or_default();
        let found = read(format!("{}-{:02}-{:02}", &day[1], number(2), number(3)), sure(94, 92));
        if found.is_some() {
            return found;
        }
    }

    let words: Vec<&str> = key.split(|c: char| !c.is_alphanumeric()).filter(|word| !word.is_empty()).collect();
    let Some(year) = year_among(&key) else {
        // A decade is only worth something when nothing is closer.
        let decade = pattern!(r"((?:18|19|20)\d0)s\b").captures(&key)?;
        let is_past = decade[1].parse::<i32>().is_ok_and(is_photo_year);
        return read(format!("{}s", &decade[1]), 70).filter(|_| is_past);
    };
    let sentence = format!(" {} ", words.join(" "));
    let says = |names: &[&str]| names.iter().any(|name| sentence.contains(&format!(" {name} ")));
    if let Some(holiday) = HOLIDAYS.iter().find(|holiday| says(holiday.names)) {
        let Holiday { month, day, .. } = *holiday;
        let text = day.map_or(format!("{year}-{month:02}"), |day| format!("{year}-{month:02}-{day:02}"));
        let label = format!("{} {year}", holiday.labels[usize::from(language == "en")]);
        let precision = if day.is_some() { DatePrecision::Exact } else { DatePrecision::MonthYear };
        let date = TypedDate::new(precision, (year, month, day.unwrap_or(1)), label);
        return Some(NamedDate { text, date, confidence: holiday.confidence });
    }
    if let Some(month) = words.iter().find_map(|word| month_named(word)) {
        return read(format!("{year}-{month:02}"), sure(91, 90));
    }
    if let Some(season) = words.iter().find_map(|word| Season::named(word)) {
        return read(season.label(year, language), sure(89, 88));
    }
    read(year.to_string(), sure(90, 88))
}

fn is_photo_year(year: i32) -> bool {
    (1880..=this_year()).contains(&year)
}

/// The first year of a name. `1980s` is no year, and `19801` neither.
fn year_among(key: &str) -> Option<i32> {
    let numbers = pattern!(r"\d+").find_iter(key).filter(|number| number.len() == 4);
    let years = numbers.filter(|number| {
        let mut next = key[number.end()..].chars();
        let is_decade = next.next() == Some('s') && !next.next().is_some_and(char::is_alphanumeric);
        !is_decade
    });
    years.filter_map(|number| number.as_str().parse().ok()).find(|year| is_photo_year(*year))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_the_roll_of_a_photo() {
        for (name, roll) in [
            ("596295-004.tif", Some("596295")),
            ("675757 - Noel 1997 - 01.tif", Some("675757")),
            ("ZDIRECTFILM - 20 Ans - 03.tif", Some("ZDIRECTFILM")),
            ("Vacances - 1985 - 004.tif", Some("Vacances - 1985")),
            ("Chalet_012 (2).jpg", Some("Chalet")),
            ("IMG_0042.jpg", None),
            ("SCAN_0042.jpg", None),
            ("Photo - 012.jpg", None),
            ("1995-012.jpg", Some("1995")),
            ("Papa.jpg", None),
            (".jpg", None),
        ] {
            assert_eq!(roll_of(name), roll, "{name}");
        }
    }

    #[test]
    fn finds_the_event_in_the_names() {
        for (name, folder, title) in [
            ("596295-004.tif", "1990s/1996 - 30 ans Papa", Some("30 ans Papa")),
            ("675757 - Noel 1997 - 004.tif", "", Some("Noel 1997")),
            ("675757 - Noel 1997 - 004.tif", "1990s", Some("Noel 1997")),
            ("mariage_de_rose_verso.jpg", "", Some("Mariage de rose")),
            ("IMG_0042.jpg", "", None),
            ("596295-004.tif", "", None),
            ("éric - 1985.jpg", "", Some("Éric")),
        ] {
            assert_eq!(event_title(name, folder).as_deref(), title, "{name} in {folder}");
        }
    }

    #[test]
    fn finds_the_date_in_a_name() {
        for (name, text, day, label, confidence) in [
            ("Chalet 1985-7-14", "1985-07-14", "1985:07:14", "14 juillet 1985", 94),
            ("675757 - Noel 1997 - 01", "1997-12-25", "1997:12:25", "Noël 1997", 92),
            ("Jour de l'an 1980", "1980-01-01", "1980:01:01", "Nouvel An 1980", 91),
            ("St-Jean 1976", "1976-06-24", "1976:06:24", "Saint-Jean 1976", 91),
            ("Pâques 1976", "1976-04", "1976:04:01", "Pâques 1976", 85),
            ("Juillet 1985", "1985-07", "1985:07:01", "Juillet 1985", 91),
            ("1995 - Été", "Été 1995", "1995:07:01", "Été 1995", 89),
            ("Vacances - 1985 - 004", "1985", "1985:01:01", "1985", 90),
            ("1980s - Vacances 1985", "1985", "1985:01:01", "1985", 90),
            ("1980s", "1980s", "1985:01:01", "Années 1980", 70),
            ("Années 1970s", "1970s", "1975:01:01", "Années 1970", 70),
        ] {
            let found = date_in(name, true, "fr").unwrap_or_else(|| panic!("{name}"));
            let wanted = (text, format!("{day} 12:00:00"), label, confidence);
            let NamedDate { text, date, confidence } = &found;
            assert_eq!((text.as_str(), date.exif_date_string.clone(), date.display_label.as_str(), *confidence), wanted, "{name}");
        }
        for name in ["596295-004", "IMG_0042", "Papa", "1780", "2099", "19855", "Noel", ""] {
            assert_eq!(date_in(name, true, "fr"), None, "{name}");
        }
        assert_eq!(date_in("Vacances 1985", false, "fr").unwrap().confidence, 88);
        assert_eq!(date_in("1995 - Été", false, "en").unwrap().text, "Summer 1995");
    }
}
