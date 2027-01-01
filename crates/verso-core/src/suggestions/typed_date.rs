//! Reads a date the way a person writes it, in French or in English.

use crate::calendar::{day_label, is_day, month_label, month_named};
use crate::naming::search_key;
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DatePrecision {
    Exact,
    MonthYear,
    Year,
    /// Around a year, in a season or in a decade.
    Circa,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TypedDate {
    pub precision: DatePrecision,
    /// What is written in the photo. A part that is not known is 01.
    pub exif_date_string: String,
    /// `12 septembre 1978`, `Vers 1978`.
    pub display_label: String,
}

/// How people say that they are not sure. The longest come first.
const AROUND: [&str; 12] = [
    "autour de", "environ", "around", "about", "circa", "vers", "env.", "env", "ca.", "ca", "c.", "c",
];

pub(super) struct Season {
    names: &'static [&'static str],
    month: u32,
    labels: [&'static str; 2],
}

const SEASONS: [Season; 4] = [
    Season { names: &["hiver", "winter"], month: 1, labels: ["Hiver", "Winter"] },
    Season { names: &["printemps", "spring"], month: 4, labels: ["Printemps", "Spring"] },
    Season { names: &["ete", "summer"], month: 7, labels: ["Été", "Summer"] },
    Season { names: &["automne", "autumn", "fall"], month: 10, labels: ["Automne", "Autumn"] },
];

impl Season {
    /// `key` has no accents and no capitals.
    pub fn named(key: &str) -> Option<&'static Self> {
        SEASONS.iter().find(|season| season.names.contains(&key))
    }

    /// `Été 1978`, which can be read again.
    pub fn label(&self, year: i32, language: &str) -> String {
        format!("{} {year}", self.labels[usize::from(language == "en")])
    }
}

fn number(text: &str) -> Option<u32> {
    text.bytes().all(|byte| byte.is_ascii_digit()).then(|| text.parse().ok())?
}

fn year(text: &str) -> Option<i32> {
    let year = number(text).filter(|_| text.len() == 4)? as i32;
    (1800..=2099).contains(&year).then_some(year)
}

/// `12`, `1er`, `3rd`.
fn day_number(text: &str) -> Option<u32> {
    let digits = text.trim_end_matches(|letter: char| letter.is_ascii_lowercase());
    let suffix = &text[digits.len()..];
    let is_ordinal = matches!(suffix, "" | "er" | "e" | "st" | "nd" | "rd" | "th");
    number(digits).filter(|_| is_ordinal && matches!(digits.len(), 1 | 2))
}

impl TypedDate {
    pub(super) fn new(precision: DatePrecision, (year, month, day): (i32, u32, u32), display_label: String) -> Self {
        let exif_date_string = format!("{year:04}:{month:02}:{day:02} 12:00:00");
        Self { precision, exif_date_string, display_label }
    }

    fn day(year: i32, month: u32, day: u32, language: &str) -> Option<Self> {
        let label = || day_label(year, month, day, language);
        is_day(year, month, day).then(|| Self::new(DatePrecision::Exact, (year, month, day), label()))
    }

    fn month(year: i32, month: u32, language: &str) -> Option<Self> {
        let label = || month_label(year, month, language);
        is_day(year, month, 1).then(|| Self::new(DatePrecision::MonthYear, (year, month, 1), label()))
    }

    /// Nothing for what Verso does not understand.
    pub fn read(text: &str, language: &str) -> Option<Self> {
        let key = search_key(text).replace(',', " ");
        let words: Vec<&str> = key.split_whitespace().collect();
        let text = words.join(" ");
        Self::around(&text, language)
            .or_else(|| Self::decade(&text, language))
            .or_else(|| Self::in_numbers(&text, language))
            .or_else(|| Self::in_words(&words, language))
    }

    /// `vers 1978`, `~1978`, `ca. 1978`.
    fn around(text: &str, language: &str) -> Option<Self> {
        let rest = text.strip_prefix('~').or_else(|| AROUND.iter().find_map(|word| text.strip_prefix(word)))?;
        let year = year(rest.trim_start())?;
        let label = if language == "en" { format!("Circa {year}") } else { format!("Vers {year}") };
        Some(Self::new(DatePrecision::Circa, (year, 1, 1), label))
    }

    /// `années 1970`, `années 70`, `1970s`. The middle of the decade is written.
    fn decade(text: &str, language: &str) -> Option<Self> {
        let named = text.strip_prefix("annees ").or_else(|| text.strip_prefix("annee "));
        let plural = named.unwrap_or(text).strip_suffix('s');
        let digits = plural.or(named)?;
        let first = match digits.len() {
            // Nobody says "les années 10" for a family photo of 1910.
            2 => number(digits).filter(|short| *short >= 20).map(|short| 1900 + short as i32),
            _ => year(digits),
        };
        let first = first.filter(|year| year % 10 == 0)?;
        let label = if language == "en" { format!("{first}s") } else { format!("Années {first}") };
        Some(Self::new(DatePrecision::Circa, (first + 5, 1, 1), label))
    }

    /// `1978`, `1978-09-12`, `1978-09`, `12/09/1978`, `09/1978`.
    fn in_numbers(text: &str, language: &str) -> Option<Self> {
        let parts: Vec<&str> = text.split(['-', '/', '.']).collect();
        let short = |text: &str| number(text).filter(|_| matches!(text.len(), 1 | 2));
        match parts[..] {
            [only] => year(only).map(|year| Self::new(DatePrecision::Year, (year, 1, 1), year.to_string())),
            [first, second] => match year(first) {
                Some(year) => Self::month(year, short(second)?, language),
                None => Self::month(year(second)?, short(first)?, language),
            },
            [first, second, third] => match year(first) {
                Some(year) => Self::day(year, short(second)?, short(third)?, language),
                None => {
                    let (year, first, second) = (year(third)?, short(first)?, short(second)?);
                    // The day comes first, unless it can only be the month.
                    let (day, month) = if second > 12 && first <= 12 { (second, first) } else { (first, second) };
                    Self::day(year, month, day, language)
                }
            },
            _ => None,
        }
    }

    /// `12 septembre 1978`, `le 1er mai 1965`, `September 12, 1978`, `juil. 1978`, `été 1978`.
    fn in_words(words: &[&str], language: &str) -> Option<Self> {
        let month = |word: &str| month_named(word.strip_suffix('.').unwrap_or(word));
        match words {
            [season_or_month, last] => {
                let year = year(last)?;
                if let Some(season) = Season::named(season_or_month) {
                    let label = season.label(year, language);
                    return Some(Self::new(DatePrecision::Circa, (year, season.month, 1), label));
                }
                Self::month(year, month(season_or_month)?, language)
            }
            [first, second, last] | ["le", first, second, last] => {
                let (day, month) = match month(first) {
                    Some(month) => (day_number(second)?, month),
                    None => (day_number(first)?, month(second)?),
                };
                Self::day(year(last)?, month, day, language)
            }
            _ => None,
        }
    }

    /// An approximate date is written as a day. These words keep that it is only a guess.
    pub fn note(&self) -> Option<&str> {
        (self.precision == DatePrecision::Circa).then_some(self.display_label.as_str())
    }
}

#[cfg(test)]
mod tests {
    use super::DatePrecision::{Circa, Exact, MonthYear, Year};
    use super::*;

    fn read(text: &str) -> Option<(DatePrecision, String, String)> {
        let date = TypedDate::read(text, "fr")?;
        let day = date.exif_date_string.strip_suffix(" 12:00:00").unwrap();
        Some((date.precision, day.to_string(), date.display_label))
    }

    #[test]
    fn reads_what_people_write() {
        for (text, precision, day, label) in [
            ("12 septembre 1978", Exact, "1978:09:12", "12 septembre 1978"),
            ("le 12 sept. 1978", Exact, "1978:09:12", "12 septembre 1978"),
            ("1er mai 1954", Exact, "1954:05:01", "1er mai 1954"),
            ("September 12, 1978", Exact, "1978:09:12", "12 septembre 1978"),
            ("Sep. 3rd 1978", Exact, "1978:09:03", "3 septembre 1978"),
            ("1978-09-12", Exact, "1978:09:12", "12 septembre 1978"),
            ("1978.9.2", Exact, "1978:09:02", "2 septembre 1978"),
            ("12/09/1978", Exact, "1978:09:12", "12 septembre 1978"),
            ("09/23/1978", Exact, "1978:09:23", "23 septembre 1978"),
            ("juillet 1978", MonthYear, "1978:07:01", "Juillet 1978"),
            ("JUIL. 1978", MonthYear, "1978:07:01", "Juillet 1978"),
            ("07/1978", MonthYear, "1978:07:01", "Juillet 1978"),
            ("1978-07", MonthYear, "1978:07:01", "Juillet 1978"),
            (" 1967 ", Year, "1967:01:01", "1967"),
            ("vers 1962", Circa, "1962:01:01", "Vers 1962"),
            ("~1962", Circa, "1962:01:01", "Vers 1962"),
            ("ca. 1962", Circa, "1962:01:01", "Vers 1962"),
            ("autour de 1962", Circa, "1962:01:01", "Vers 1962"),
            ("été 1976", Circa, "1976:07:01", "Été 1976"),
            ("Fall 1976", Circa, "1976:10:01", "Automne 1976"),
            ("années 1970", Circa, "1975:01:01", "Années 1970"),
            ("années 70", Circa, "1975:01:01", "Années 1970"),
            ("1970s", Circa, "1975:01:01", "Années 1970"),
        ] {
            let expected = Some((precision, day.to_string(), label.to_string()));
            assert_eq!(read(text), expected, "{text}");
        }
    }

    #[test]
    fn refuses_what_is_no_date() {
        for text in [
            "", "hier", "1978 1979", "31/02/1978", "32 mai 1978", "12 1978 mai", "1975s", "années 10",
            "1799", "2100", "13/13/1978", "juillet", "12 foo 1978", "19780912", "1978-07-12-04", "vers juillet",
            "é", "l'année du verglas",
        ] {
            assert_eq!(read(text), None, "{text}");
        }
    }

    #[test]
    fn answers_in_the_language_of_the_app() {
        let label = |text: &str| TypedDate::read(text, "en").unwrap().display_label;
        assert_eq!(label("12 septembre 1978"), "September 12, 1978");
        assert_eq!(label("été 1978"), "Summer 1978");
        assert_eq!(label("vers 1978"), "Circa 1978");
        assert_eq!(label("années 1970"), "1970s");
    }

    #[test]
    fn only_a_guess_leaves_a_note() {
        assert_eq!(TypedDate::read("vers 1962", "fr").unwrap().note(), Some("Vers 1962"));
        assert_eq!(TypedDate::read("juillet 1962", "fr").unwrap().note(), None);
    }

    /// The labels are also typed in the field again.
    #[test]
    fn reads_its_own_labels() {
        for language in ["fr", "en"] {
            for text in ["12 mai 1978", "mai 1978", "1978", "vers 1978", "hiver 1978", "années 1970"] {
                let date = TypedDate::read(text, language).unwrap();
                assert_eq!(TypedDate::read(&date.display_label, language).as_ref(), Some(&date), "{text}");
            }
        }
    }
}
