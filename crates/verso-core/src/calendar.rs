//! The days and the months, and how people write them in French and in English.

use crate::naming::search_key;

/// The names of the months, French then English, and how people shorten them.
const MONTHS: [([&str; 2], &[&str]); 12] = [
    (["Janvier", "January"], &["janv", "jan"]),
    (["Février", "February"], &["fevr", "fev", "feb"]),
    (["Mars", "March"], &["mar"]),
    (["Avril", "April"], &["avr", "apr"]),
    (["Mai", "May"], &[]),
    (["Juin", "June"], &["jun"]),
    (["Juillet", "July"], &["juill", "juil", "jul"]),
    (["Août", "August"], &["aou", "aug"]),
    (["Septembre", "September"], &["sept", "sep"]),
    (["Octobre", "October"], &["oct"]),
    (["Novembre", "November"], &["nov"]),
    (["Décembre", "December"], &["dec"]),
];

/// `Juillet` or `July`. `month` goes from 1 to 12.
pub fn month_name(month: u32, language: &str) -> &'static str {
    let [french, english] = MONTHS[month as usize - 1].0;
    if language == "en" { english } else { french }
}

/// The full and short names of a month in both languages, without accents or case.
pub fn month_names(month: u32) -> impl Iterator<Item = String> {
    let (names, short) = MONTHS[month as usize - 1];
    names.into_iter().chain(short.iter().copied()).map(search_key)
}

/// The month with exactly this name, full or short. `key` has no accents and no capitals.
pub fn month_named(key: &str) -> Option<u32> {
    (1..=12).find(|month| month_names(*month).any(|name| name == key))
}

/// The 31st of February is no day.
pub fn is_day(year: i32, month: u32, day: u32) -> bool {
    let is_leap = (year % 4 == 0 && year % 100 != 0) || year % 400 == 0;
    let last = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => 28 + u32::from(is_leap),
        _ => 0,
    };
    (1..=last).contains(&day)
}

/// `12 juillet 1978` or `July 12, 1978`.
pub fn day_label(year: i32, month: u32, day: u32, language: &str) -> String {
    let name = month_name(month, language);
    match (language, day) {
        ("en", _) => format!("{name} {day}, {year}"),
        (_, 1) => format!("1er {} {year}", name.to_lowercase()),
        _ => format!("{day} {} {year}", name.to_lowercase()),
    }
}

/// `Juillet 1978` or `July 1978`.
pub fn month_label(year: i32, month: u32, language: &str) -> String {
    format!("{} {year}", month_name(month, language))
}

/// The year, the month and the day that a photo gives. Some files only have a year, or a year and
/// a month: the rest is 1. `None` for what is no date.
pub fn parts_of(raw: &str) -> Option<(i32, u32, u32)> {
    let raw = raw.trim();
    let number = |from: usize, to: usize| {
        raw.get(from..to).filter(|part| part.bytes().all(|byte| byte.is_ascii_digit()))?.parse::<u32>().ok()
    };
    let has_part = |at: usize| raw.as_bytes().get(at).is_some_and(|byte| matches!(byte, b':' | b'-' | b'/'));
    let year = number(0, 4)?;
    let month = if has_part(4) { number(5, 7) } else { None };
    let day = if month.is_some() && has_part(7) { number(8, 10) } else { None };
    Some((year as i32, month.unwrap_or(1), day.unwrap_or(1)))
}

/// The date of a photo as a person would type it: `1978-07-21`, or `1978-07` and `1978` when Verso
/// wrote it without the day or the month. `None` for what is no day.
pub fn known_day(raw: &str) -> Option<String> {
    let raw = raw.trim();
    let (year, month, day) = parts_of(raw).filter(|(year, month, day)| is_day(*year, *month, *day))?;
    let is_vague = raw.len() < 10 || raw.ends_with("01 12:00:00");
    Some(match (is_vague, month, day) {
        (true, 1, 1) => format!("{year:04}"),
        (true, _, 1) => format!("{year:04}-{month:02}"),
        _ => format!("{year:04}-{month:02}-{day:02}"),
    })
}

/// The same as a person reads it: `14 juillet 1978`, `Juillet 1978` or `1978`.
pub fn known_day_label(raw: &str, language: &str) -> Option<String> {
    let day = known_day(raw)?;
    let (year, month, number) = parts_of(&day)?;
    Some(match day.len() {
        4 => day,
        7 => month_label(year, month, language),
        _ => day_label(year, month, number, language),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_days_the_way_people_do() {
        assert_eq!(day_label(1954, 6, 15, "fr"), "15 juin 1954");
        assert_eq!(day_label(1954, 6, 1, "fr"), "1er juin 1954");
        assert_eq!(day_label(1954, 6, 15, "en"), "June 15, 1954");
        assert_eq!(month_label(1978, 8, "fr"), "Août 1978");
    }

    #[test]
    fn knows_the_days_of_each_month() {
        assert!(is_day(2000, 2, 29) && is_day(1996, 2, 29) && is_day(1995, 12, 31));
        assert!(!is_day(1900, 2, 29) && !is_day(1995, 2, 29) && !is_day(1995, 4, 31));
        assert!(!is_day(1995, 13, 1) && !is_day(1995, 1, 0));
    }

    #[test]
    fn reads_the_date_of_a_photo() {
        assert_eq!(parts_of("1978:07:12 10:00:00"), Some((1978, 7, 12)));
        assert_eq!(parts_of(" 1978-07-12"), Some((1978, 7, 12)));
        assert_eq!(parts_of("1978:07"), Some((1978, 7, 1)));
        assert_eq!(parts_of("1978"), Some((1978, 1, 1)));
        assert_eq!((parts_of("été"), parts_of("19"), parts_of("")), (None, None, None));
    }

    #[test]
    fn a_day_that_nobody_gave_is_not_shown() {
        for (raw, known) in [
            ("1985:01:01 12:00:00", "1985"),
            ("1985:07:01 12:00:00", "1985-07"),
            ("1985:07:14 12:00:00", "1985-07-14"),
            // A camera wrote this one.
            ("1985:01:01 09:30:00", "1985-01-01"),
            ("1985-01-01", "1985-01-01"),
            ("1985:07", "1985-07"),
        ] {
            assert_eq!(known_day(raw).as_deref(), Some(known), "{raw}");
        }
        let label = |raw: &str| known_day_label(raw, "fr").unwrap();
        assert_eq!(label("1985:01:01 12:00:00"), "1985");
        assert_eq!(label("1985:07:01 12:00:00"), "Juillet 1985");
        assert_eq!(label("1985:07:14 12:00:00"), "14 juillet 1985");
        assert_eq!((known_day("1985:02:31 12:00:00"), known_day("été 1985")), (None, None));
    }
}
