//! Reads a date the way a person writes it, in French or in English.

use crate::calendar::{day_label, is_day, month_label, month_named};
use crate::naming::search_key;
use crate::printed_date::find_printed_date;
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
const AROUND: [&str; 13] = [
    "autour de", "autour", "environ", "around", "about", "circa", "vers", "env.", "env", "ca.", "ca", "c.", "c",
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

/// Only for a typed date: in the name of a folder, `Début` says something else.
const PARTS_OF_YEAR: [Season; 2] = [
    Season { names: &["debut", "early"], month: 1, labels: ["Début", "Early"] },
    Season { names: &["fin", "late"], month: 12, labels: ["Fin", "Late"] },
];

/// The year of the decade that is written, and the words.
const PARTS_OF_DECADE: [(&[&str], i32, [&str; 2]); 3] = [
    (&["debut", "early"], 2, ["Début", "Early"]),
    (&["milieu", "mid"], 5, ["Milieu", "Mid"]),
    (&["fin", "late"], 8, ["Fin", "Late"]),
];

pub(super) struct Holiday {
    names: &'static [&'static str],
    pub month: u32,
    /// `None` when the day changes each year.
    pub day: Option<u32>,
    labels: [&'static str; 2],
    /// How sure the date is when only the name of a file says it.
    pub confidence: u32,
}

const HOLIDAYS: [Holiday; 6] = [
    Holiday { names: &["noel", "christmas", "xmas"], month: 12, day: Some(25), labels: ["Noël", "Christmas"], confidence: 92 },
    Holiday { names: &["nouvel an", "jour de l an", "new year"], month: 1, day: Some(1), labels: ["Nouvel An", "New Year"], confidence: 91 },
    Holiday { names: &["halloween"], month: 10, day: Some(31), labels: ["Halloween", "Halloween"], confidence: 91 },
    Holiday { names: &["saint jean", "st jean"], month: 6, day: Some(24), labels: ["Saint-Jean", "Saint-Jean"], confidence: 91 },
    Holiday { names: &["paques", "easter"], month: 4, day: None, labels: ["Pâques", "Easter"], confidence: 85 },
    Holiday { names: &["action de grace", "thanksgiving"], month: 10, day: None, labels: ["Action de grâce", "Thanksgiving"], confidence: 85 },
];

impl Holiday {
    /// `words` have no accents, no capitals and no signs between them.
    pub fn said_in(words: &str) -> Option<&'static Self> {
        let sentence = format!(" {words} ");
        let says = |name: &&str| sentence.contains(&format!(" {name} "));
        HOLIDAYS.iter().find(|holiday| holiday.names.iter().any(says))
    }

    /// `Noël 1985`, which can be read again.
    pub fn in_year(&self, year: i32, language: &str) -> TypedDate {
        let label = format!("{} {year}", self.labels[usize::from(language == "en")]);
        let precision = if self.day.is_some() { DatePrecision::Exact } else { DatePrecision::MonthYear };
        TypedDate::new(precision, (year, self.month, self.day.unwrap_or(1)), label)
    }
}

/// They say nothing that the date does not say.
const BEFORE_A_DAY: [&str; 25] = [
    "le", "la", "les", "de", "du", "des", "en", "au", "the", "in", "on", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche", "monday", "tuesday",
    "wednesday", "thursday", "friday", "saturday", "sunday",
];

/// Two dates further apart say almost nothing.
const MOST_YEARS_BETWEEN: i32 = 30;

fn number(text: &str) -> Option<u32> {
    text.bytes().all(|byte| byte.is_ascii_digit()).then(|| text.parse().ok())?
}

fn year(text: &str) -> Option<i32> {
    let year = number(text).filter(|_| text.len() == 4)? as i32;
    (1800..=2099).contains(&year).then_some(year)
}

/// `1978`, or `78` and `'78` after a month. `12` could also be a day, or 2012.
fn year_after_month(text: &str) -> Option<i32> {
    let text = text.trim_start_matches(['\'', '’']);
    let short = number(text).filter(|short| text.len() == 2 && *short > 31);
    year(text).or(short.map(|short| 1900 + short as i32))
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

    /// What a person typed. Nothing for `12/07/1978`, which has two readings: only they can tell.
    pub fn typed(text: &str, language: &str) -> Option<Self> {
        let date = Self::read(text, language)?;
        (Self::readings(text, language).len() < 2).then_some(date)
    }

    /// Nothing for what Verso does not understand.
    pub fn read(text: &str, language: &str) -> Option<Self> {
        let key = search_key(text).replace(',', " ").replace('’', "'");
        let key = key.trim();
        // `1978 ?` and `1978 environ` say the same as `vers 1978`.
        let sure = key.strip_suffix('?').or_else(|| {
            let (rest, last) = key.rsplit_once(' ')?;
            AROUND.contains(&last).then_some(rest)
        });
        if let Some(rest) = sure {
            return Self::guess(rest, language);
        }
        let words = key.split_whitespace().skip_while(|word| BEFORE_A_DAY.contains(word)).enumerate();
        // `l'été de 1978`, `summer of 1978`.
        let words = words.map(|(at, word)| if at == 0 { word.strip_prefix("l'").unwrap_or(word) } else { word });
        let words: Vec<&str> = words.collect();
        // `jour de l'an` keeps its words.
        let links = |at: usize| {
            let next = words.get(at + 1).is_some_and(|next| next.starts_with("annee") || next.starts_with(|c: char| c.is_ascii_digit()));
            next && matches!(words[at], "of" | "de" | "des" | "the")
        };
        let words: Vec<&str> = (0..words.len()).filter(|at| !links(*at)).map(|at| words[at]).collect();
        let text = words.join(" ");
        Self::around(&text, language)
            .or_else(|| Self::between(&words, language))
            .or_else(|| Self::decade(&text, language))
            .or_else(|| Self::part_of_decade(&words, language))
            .or_else(|| Self::in_numbers(&text, language))
            .or_else(|| Self::in_words(&words, language))
    }

    /// The dates that `5 7 94` can be, when only the person can tell.
    pub fn readings(text: &str, language: &str) -> Vec<Self> {
        let Some(printed) = find_printed_date(&[text.to_string()]) else { return Vec::new() };
        let mut dates: Vec<Self> = printed.readings().filter_map(|day| Self::read(day, language)).collect();
        dates.dedup();
        dates
    }

    /// `vers 1978`, `~1978`, `ca. 1978`.
    fn around(text: &str, language: &str) -> Option<Self> {
        let rest = text.strip_prefix('~').or_else(|| {
            AROUND.iter().find_map(|word| {
                let rest = text.strip_prefix(word)?;
                // `c1978`, but `calme` is a word.
                rest.starts_with([' ', '.', '\'', '1', '2']).then_some(rest)
            })
        })?;
        Self::guess(rest, language)
    }

    /// `1978`, `78`, `juillet 1978` or `été 1978`, when the person is not sure.
    fn guess(text: &str, language: &str) -> Option<Self> {
        let text = text.trim();
        let mut date = match year_after_month(text) {
            Some(year) => Self::new(DatePrecision::Year, (year, 1, 1), year.to_string()),
            None => Self::read(text, language)?,
        };
        if date.precision == DatePrecision::Circa {
            return Some(date);
        }
        let label = &date.display_label;
        date.display_label = match (language, label.split_once(' ')) {
            ("en", _) => format!("Circa {label}"),
            (_, Some((month, year))) if month_named(&search_key(month)).is_some() => {
                format!("Vers {} {year}", month.to_lowercase())
            }
            (_, Some((day, _))) if day.starts_with(|first: char| first.is_ascii_digit()) => format!("Vers le {label}"),
            _ => format!("Vers {label}"),
        };
        date.precision = DatePrecision::Circa;
        Some(date)
    }

    /// `entre 1970 et 1975`, `1970-1975`. The year in the middle is written.
    fn between(words: &[&str], language: &str) -> Option<Self> {
        let (first, last) = match words {
            ["entre", first, "et", last] | ["between", first, "and", last] | [first, "ou" | "or", last] => (*first, *last),
            [only] => only.split_once('-')?,
            _ => return None,
        };
        let (first, last) = (year(first)?, year(last)?);
        let is_close = (1..=MOST_YEARS_BETWEEN).contains(&(last - first));
        let label = if language == "en" { format!("Between {first} and {last}") } else { format!("Entre {first} et {last}") };
        is_close.then(|| Self::new(DatePrecision::Circa, ((first + last) / 2, 1, 1), label))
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

    /// `début des années 1970`, `late 1970s`.
    fn part_of_decade(words: &[&str], language: &str) -> Option<Self> {
        let (part, rest) = words.split_first()?;
        let part = PARTS_OF_DECADE.iter().find(|(names, ..)| names.contains(part));
        let (_, year, labels) = part?;
        let decade = Self::decade(&rest.join(" "), language)?;
        let first: i32 = decade.exif_date_string.get(..3)?.parse().ok()?;
        let label = if language == "en" {
            format!("{} {first}0s", labels[1])
        } else {
            format!("{} des années {first}0", labels[0])
        };
        Some(Self::new(DatePrecision::Circa, (first * 10 + year, 1, 1), label))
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

    /// `12 septembre 1978`, `1er mai 65`, `September 12, 1978`, `juil. 1978`, `été 1978`, `Noël 1978`.
    fn in_words(words: &[&str], language: &str) -> Option<Self> {
        let month = |word: &str| month_named(word.strip_suffix('.').unwrap_or(word));
        let (last, before) = words.split_last()?;
        let holiday = before.join(" ").replace(['-', '\'', '’'], " ");
        if let Some(holiday) = HOLIDAYS.iter().find(|known| known.names.contains(&holiday.as_str())) {
            return year_after_month(last).map(|year| holiday.in_year(year, language));
        }
        match words {
            [season_or_month, last] => {
                let year = year_after_month(last)?;
                let part = PARTS_OF_YEAR.iter().find(|part| part.names.contains(season_or_month));
                if let Some(season) = Season::named(season_or_month).or(part) {
                    let label = season.label(year, language);
                    return Some(Self::new(DatePrecision::Circa, (year, season.month, 1), label));
                }
                Self::month(year, month(season_or_month)?, language)
            }
            [first, second, last] => {
                let (day, month) = match month(first) {
                    Some(month) => (day_number(second)?, month),
                    None => (day_number(first)?, month(second)?),
                };
                Self::day(year_after_month(last)?, month, day, language)
            }
            _ => None,
        }
    }

    /// An approximate date is written as a day. These words keep that it is only a guess.
    pub fn note(&self) -> Option<&str> {
        (self.precision == DatePrecision::Circa).then_some(self.display_label.as_str())
    }

    /// True for the note that Verso left with this date, in one language or the other.
    pub fn is_note_of(line: &str, exif_date: &str) -> bool {
        ["fr", "en"].iter().filter_map(|language| Self::read(line, language)).any(|date| {
            date.note() == Some(line) && date.exif_date_string == exif_date
        })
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
            ("dimanche le 12 juillet 1978", Exact, "1978:07:12", "12 juillet 1978"),
            ("le dimanche 12/07/1978", Exact, "1978:07:12", "12 juillet 1978"),
            ("12 juillet 78", Exact, "1978:07:12", "12 juillet 1978"),
            ("juillet '78", MonthYear, "1978:07:01", "Juillet 1978"),
            ("Noël 1985", Exact, "1985:12:25", "Noël 1985"),
            ("Saint-Jean 1976", Exact, "1976:06:24", "Saint-Jean 1976"),
            ("jour de l'an 1980", Exact, "1980:01:01", "Nouvel An 1980"),
            ("Pâques 1976", MonthYear, "1976:04:01", "Pâques 1976"),
            ("début 1970", Circa, "1970:01:01", "Début 1970"),
            ("fin 1970", Circa, "1970:12:01", "Fin 1970"),
            ("entre 1970 et 1975", Circa, "1972:01:01", "Entre 1970 et 1975"),
            ("1970-1975", Circa, "1972:01:01", "Entre 1970 et 1975"),
            ("1978 ou 1979", Circa, "1978:01:01", "Entre 1978 et 1979"),
            ("en 1978", Year, "1978:01:01", "1978"),
            ("en juillet 1978", MonthYear, "1978:07:01", "Juillet 1978"),
            ("l'été 1978", Circa, "1978:07:01", "Été 1978"),
            ("l’été de 1978", Circa, "1978:07:01", "Été 1978"),
            ("in the summer of 1978", Circa, "1978:07:01", "Été 1978"),
            ("vers l'été 1978", Circa, "1978:07:01", "Été 1978"),
            ("vers 78", Circa, "1978:01:01", "Vers 1978"),
            ("1978 ?", Circa, "1978:01:01", "Vers 1978"),
            ("1978 environ", Circa, "1978:01:01", "Vers 1978"),
            ("vers juillet 1978", Circa, "1978:07:01", "Vers juillet 1978"),
            ("vers Noël 1978", Circa, "1978:12:25", "Vers Noël 1978"),
            ("12 juillet 1978?", Circa, "1978:07:12", "Vers le 12 juillet 1978"),
            ("les années 70", Circa, "1975:01:01", "Années 1970"),
            ("début des années 70", Circa, "1972:01:01", "Début des années 1970"),
            ("late 1970s", Circa, "1978:01:01", "Fin des années 1970"),
        ] {
            let expected = Some((precision, day.to_string(), label.to_string()));
            assert_eq!(read(text), expected, "{text}");
        }
    }

    #[test]
    fn an_unclear_date_gives_its_readings() {
        let labels = |text| TypedDate::readings(text, "fr").into_iter().map(|date| date.display_label).collect::<Vec<_>>();
        assert_eq!(labels("5 7 94"), ["5 juillet 1994", "7 mai 1994"]);
        assert!(labels("l'année du verglas").is_empty());
        let typed = |text| TypedDate::typed(text, "fr").map(|date| date.display_label);
        assert_eq!(typed("12/07/1978"), None);
        assert_eq!(labels("12/07/1978"), ["12 juillet 1978", "7 décembre 1978"]);
        assert_eq!(typed("07/07/1978").as_deref(), Some("7 juillet 1978"));
        assert_eq!(typed("23/07/1978").as_deref(), Some("23 juillet 1978"));
        assert_eq!(typed("1978-07-12").as_deref(), Some("12 juillet 1978"));
    }

    #[test]
    fn refuses_what_is_no_date() {
        for text in [
            "", "hier", "1978 1979", "31/02/1978", "32 mai 1978", "12 1978 mai", "1975s", "années 10",
            "1799", "2100", "13/13/1978", "juillet", "12 foo 1978", "19780912", "1978-07-12-04", "vers juillet",
            "é", "l'année du verglas", "12 juillet 12", "5 7 94", "Noël", "entre 1975 et 1970", "1900-1990", "dimanche",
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
            for text in ["12 mai 1978", "mai 1978", "1978", "vers 1978", "hiver 1978", "années 1970", "Noël 1978", "jour de l'an 1978", "début 1978", "1970-1975", "vers juillet 1978", "vers Noël 1978", "12 mai 1978 ?", "fin des années 70"] {
                let date = TypedDate::read(text, language).unwrap();
                assert_eq!(TypedDate::read(&date.display_label, language).as_ref(), Some(&date), "{text}");
            }
        }
    }
}
