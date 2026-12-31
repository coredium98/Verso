//! Business cards (`.vcf`), as phones, Google and Apple write them: RFC 6350 and older versions.

use super::births::birth_year;
use super::Contact;

pub fn read(text: &str) -> Vec<Contact> {
    let mut contacts = Vec::new();
    let mut card = Card::default();
    for line in lines(text) {
        let Some((property, value)) = line.split_once(':') else { continue };
        let mut parts = property.split(';');
        // `item1.FN` belongs to a group that says nothing about the name.
        let name = parts.next().unwrap_or_default();
        let name = name.rsplit('.').next().unwrap_or_default().to_ascii_uppercase();
        let is_quoted = parts.any(is_quoted_printable);
        let value = if is_quoted { from_quoted_printable(value) } else { value.to_string() };
        match name.as_str() {
            "BEGIN" => card = Card::default(),
            "FN" => card.full = unescape(&value),
            "N" => card.parts = split_parts(&value).iter().map(|part| unescape(part)).collect(),
            // `X-APPLE-OMIT-YEAR=1604` comes with a year that no one alive has: it is refused too.
            "BDAY" => card.birth_year = birth_year(&unescape(&value)),
            "NICKNAME" => card.nickname = unescape(&value),
            "END" => contacts.extend(std::mem::take(&mut card).into_contact()),
            _ => {}
        }
    }
    contacts
}

#[derive(Default)]
struct Card {
    full: String,
    /// Family name, given name, then additional names.
    parts: Vec<String>,
    nickname: String,
    birth_year: Option<i32>,
}

impl Card {
    fn into_contact(self) -> Option<Contact> {
        let part = |index: usize| self.parts.get(index).map_or("", String::as_str);
        Contact::new(&self.full, [part(1), part(2), part(0)], &self.nickname, self.birth_year)
    }
}

fn is_quoted_printable(parameter: &str) -> bool {
    let value = parameter.rsplit('=').next().unwrap_or_default();
    value.eq_ignore_ascii_case("QUOTED-PRINTABLE")
}

/// Joins the lines that were cut: the next one starts with a space, or this one ends with `=`.
fn lines(text: &str) -> Vec<String> {
    let mut lines: Vec<String> = Vec::new();
    for line in text.split('\n').map(|line| line.trim_end_matches('\r')) {
        let previous = lines.last_mut();
        match (line.strip_prefix([' ', '\t']), previous) {
            (Some(rest), Some(previous)) => previous.push_str(rest),
            (_, Some(previous)) if continues(previous) => {
                previous.pop();
                previous.push_str(line);
            }
            _ => lines.push(line.to_string()),
        }
    }
    lines
}

/// A picture can also end with `=`.
fn continues(line: &str) -> bool {
    let property = line.split(':').next().unwrap_or_default();
    line.ends_with('=') && property.split(';').skip(1).any(is_quoted_printable)
}

fn from_quoted_printable(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut decoded = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        let code = (bytes[index] == b'=').then(|| bytes.get(index + 1..index + 3)).flatten();
        let code = code.and_then(|code| std::str::from_utf8(code).ok());
        if let Some(byte) = code.and_then(|code| u8::from_str_radix(code, 16).ok()) {
            decoded.push(byte);
            index += 3;
        } else {
            decoded.push(bytes[index]);
            index += 1;
        }
    }
    super::decode(&decoded)
}

/// Splits at each `;` that is not escaped.
fn split_parts(value: &str) -> Vec<String> {
    let mut parts = vec![String::new()];
    let mut is_escaped = false;
    for letter in value.chars() {
        if letter == ';' && !is_escaped {
            parts.push(String::new());
            continue;
        }
        is_escaped = letter == '\\' && !is_escaped;
        if let Some(part) = parts.last_mut() {
            part.push(letter);
        }
    }
    parts
}

fn unescape(value: &str) -> String {
    let mut text = String::with_capacity(value.len());
    let mut letters = value.chars();
    while let Some(letter) = letters.next() {
        match letter {
            '\\' => match letters.next() {
                Some('n' | 'N') => text.push(' '),
                Some(other) => text.push(other),
                None => {}
            },
            other => text.push(other),
        }
    }
    text
}
