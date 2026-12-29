//! How names are compared, sorted, split and cleaned.

use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;

/// Two names with the same key are one file on a disk that ignores case. `é` has the same key
/// whether it is stored as one character or two, as disks and programs use both.
pub fn name_key(text: &str) -> String {
    if text.is_ascii() {
        text.to_ascii_lowercase()
    } else {
        text.nfc().collect::<String>().to_lowercase()
    }
}

/// Without accents and case, to find what a person types.
pub fn search_key(text: &str) -> String {
    text.nfd().filter(|letter| !is_combining_mark(*letter)).collect::<String>().to_lowercase()
}

pub fn same_name(a: &str, b: &str) -> bool {
    a == b || name_key(a) == name_key(b)
}

/// Same text, even when accents are stored differently. Case counts.
pub fn same_text(a: &str, b: &str) -> bool {
    a == b || a.nfc().eq(b.nfc())
}

/// Stem and extension, without the dot. An "extension" with a space is part of the name, as in
/// `Mr. Smith`.
pub fn split_extension(filename: &str) -> (&str, &str) {
    match filename.rsplit_once('.') {
        Some((stem, extension))
            if !stem.is_empty() && !extension.is_empty() && !extension.contains([' ', '/']) =>
        {
            (stem, extension)
        }
        _ => (filename, ""),
    }
}

pub fn with_extension(stem: &str, extension: &str) -> String {
    if extension.is_empty() {
        stem.to_string()
    } else {
        format!("{stem}.{extension}")
    }
}

fn is_forbidden(c: char) -> bool {
    matches!(c, '/' | '\\' | ':' | '\0' | '\n' | '\r' | '\t')
        || cfg!(windows) && (c.is_control() || matches!(c, '*' | '?' | '"' | '<' | '>' | '|'))
}

/// Makes a text safe as the start of a file name, or as a folder name.
pub fn sanitize_prefix(raw: &str) -> String {
    let allowed: String = raw.trim().chars().filter(|c| !is_forbidden(*c)).collect();
    // A leading dot would hide the file.
    let visible = allowed.replace("..", "");
    let visible = visible.trim_start_matches(|c: char| c == '.' || c.is_whitespace());
    visible.trim_end().to_string()
}

pub fn sanitize_separator(raw: &str) -> String {
    let allowed: String = raw.chars().filter(|c| !is_forbidden(*c)).collect();
    if allowed.is_empty() {
        "-".to_string()
    } else {
        allowed
    }
}

/// Order of the symbols in the Finder and in the Unicode root collation.
const SYMBOLS: &str = "_-,;:!?.'\"()[]{}@*/\\&#%`^+<=>|~$";

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
enum Unit {
    Space,
    Symbol(usize, char),
    /// Without leading zeros. A longer number is a larger one.
    Number(usize, String),
    Letter(char),
}

/// Sorts names the way the Finder does: `photo 2` comes before `photo 10`, and accents and case
/// only decide between names that are otherwise the same.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord)]
pub struct NaturalKey {
    units: Vec<Unit>,
    accents: Vec<Vec<char>>,
    capitals: Vec<u8>,
    leading_zeros: Vec<usize>,
    text: String,
}

pub fn natural_key(text: &str) -> NaturalKey {
    let mut key = NaturalKey {
        units: Vec::new(),
        accents: Vec::new(),
        capitals: Vec::new(),
        leading_zeros: Vec::new(),
        text: text.to_string(),
    };
    let mut push = |unit: Unit, capital: u8| {
        key.units.push(unit);
        key.accents.push(Vec::new());
        key.capitals.push(capital);
        key.accents.len()
    };
    let mut accents: Vec<(usize, char)> = Vec::new();
    let mut length = 0;
    let mut letters = text.nfd().peekable();
    while let Some(c) = letters.next() {
        if c.is_ascii_digit() {
            let mut digits = String::from(c);
            while let Some(digit) = letters.next_if(char::is_ascii_digit) {
                digits.push(digit);
            }
            let number = digits.trim_start_matches('0');
            key.leading_zeros.push(digits.len() - number.len());
            length = push(Unit::Number(number.len(), number.to_string()), 0);
        } else if is_combining_mark(c) {
            accents.push((length, c));
        } else if c.is_whitespace() {
            length = push(Unit::Space, 0);
        } else if c.is_alphanumeric() {
            let capital = u8::from(c.is_uppercase());
            let joined = match c {
                'œ' | 'Œ' => Some(['o', 'e']),
                'æ' | 'Æ' => Some(['a', 'e']),
                'ß' => Some(['s', 's']),
                _ => None,
            };
            match joined {
                // After the same name written with two letters.
                Some(pair) => {
                    for letter in pair {
                        length = push(Unit::Letter(letter), 2 + capital);
                    }
                }
                None => {
                    for letter in c.to_lowercase() {
                        length = push(Unit::Letter(letter), capital);
                    }
                }
            }
        } else {
            let rank = SYMBOLS.find(c).unwrap_or(SYMBOLS.len());
            length = push(Unit::Symbol(rank, c), 0);
        }
    }
    for (length, accent) in accents {
        if let Some(marks) = length.checked_sub(1).and_then(|at| key.accents.get_mut(at)) {
            marks.push(accent);
        }
    }
    key
}

pub fn sort_naturally<T: AsRef<str>>(names: &mut [T]) {
    names.sort_by_cached_key(|name| natural_key(name.as_ref()));
}

/// The text after `prefix`, ignoring case.
pub fn strip_prefix_ignoring_case<'a>(text: &'a str, prefix: &str) -> Option<&'a str> {
    let wanted = name_key(prefix);
    if !name_key(text).starts_with(&wanted) {
        return None;
    }
    let ends = text.char_indices().map(|(at, _)| at).chain([text.len()]);
    let end = ends.rev().find(|end| name_key(&text[..*end]) == wanted)?;
    Some(&text[end..])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefixes_never_hide_a_file_or_leave_the_folder() {
        for (raw, clean) in [(". .a", "a"), ("../../etc", "etc"), ("  a/b ", "ab"), ("..", "")] {
            assert_eq!(sanitize_prefix(raw), clean);
        }
        #[cfg(windows)]
        assert_eq!(sanitize_prefix("Qui est-ce ?"), "Qui est-ce");
        #[cfg(not(windows))]
        assert_eq!(sanitize_prefix("Qui est-ce ?"), "Qui est-ce ?");
    }

    #[test]
    fn both_ways_to_store_an_accent_are_the_same_name() {
        assert!(same_name("NOËL-1.jpg", "noe\u{308}l-1.jpg"));
        assert!(same_text("Noël", "Noe\u{308}l") && !same_text("Noël", "noël"));
        assert_eq!(strip_prefix_ignoring_case("NOE\u{308}L_1", "noël"), Some("_1"));
        assert_eq!(strip_prefix_ignoring_case("Noe\u{308}l", "noe"), None);
    }

    #[test]
    fn very_long_numbers_are_sorted_too() {
        let mut names = ["a99999999999999999999999.jpg", "a100000000000000000000000.jpg", "a3.jpg"];
        sort_naturally(&mut names);
        assert_eq!(names[0], "a3.jpg");
        assert_eq!(names[2], "a100000000000000000000000.jpg");
    }
}
