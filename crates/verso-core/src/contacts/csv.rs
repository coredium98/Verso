//! A table of contacts, such as those of Google Contacts and Outlook.

use super::births::birth_year;
use super::Contact;
use crate::naming::search_key;

/// Google documents its English names. Outlook writes them in its own language, so the usual ones
/// are recognized in English and in French, whatever their case, accents and spaces.
const FULL: &[&str] = &["name", "fullname", "displayname", "nomcomplet", "nomaffiche"];
const GIVEN: &[&str] = &["firstname", "givenname", "prenom"];
const MIDDLE: &[&str] = &["middlename", "additionalname", "deuxiemeprenom"];
const FAMILY: &[&str] = &["lastname", "familyname", "surname", "nom", "nomdefamille"];
const NICKNAME: &[&str] = &["nickname", "surnom"];
/// In English, "Anniversary" is the day of a wedding: it is not here.
const BIRTH: &[&str] = &[
    "birthday",
    "birthdate",
    "dateofbirth",
    "birthyear",
    "anniversaire",
    "naissance",
    "datedenaissance",
    "anneedenaissance",
];

pub fn read(text: &str) -> Vec<Contact> {
    let first_line = text.lines().next().unwrap_or_default();
    let count = |separator: char| first_line.matches(separator).count();
    // Excel writes the separator of its country.
    let separator = [',', ';', '\t'].into_iter().max_by_key(|separator| count(*separator));
    let mut rows = rows(text, separator.unwrap_or(',')).into_iter();
    let headers: Vec<String> = rows.next().unwrap_or_default().iter().map(|h| simple(h)).collect();
    let column = |names: &[&str]| headers.iter().position(|header| names.contains(&header.as_str()));
    let [full, given, middle, family, nickname, birth] =
        [FULL, GIVEN, MIDDLE, FAMILY, NICKNAME, BIRTH].map(column);
    // "Nom" alone is the whole name.
    let (full, family) = if given.is_none() { (full.or(family), None) } else { (full, family) };
    let read_row = |row: Vec<String>| {
        let cell = |column: Option<usize>| {
            column.and_then(|column| row.get(column)).map_or("", String::as_str)
        };
        let names = [given, middle, family].map(cell);
        Contact::new(cell(full), names, cell(nickname), birth_year(cell(birth)))
    };
    rows.filter_map(read_row).collect()
}

fn simple(header: &str) -> String {
    search_key(header).chars().filter(|letter| letter.is_alphanumeric()).collect()
}

/// A cell between quotes can hold separators, line ends and doubled quotes.
fn rows(text: &str, separator: char) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    let mut row = Vec::new();
    let mut cell = String::new();
    let mut is_quoted = false;
    let mut letters = text.chars().peekable();
    while let Some(letter) = letters.next() {
        match letter {
            '"' if is_quoted && letters.peek() == Some(&'"') => {
                cell.push('"');
                letters.next();
            }
            '"' if is_quoted => is_quoted = false,
            '"' if cell.is_empty() => is_quoted = true,
            _ if is_quoted => cell.push(letter),
            '\r' => {}
            '\n' => {
                row.push(std::mem::take(&mut cell));
                rows.push(std::mem::take(&mut row));
            }
            _ if letter == separator => row.push(std::mem::take(&mut cell)),
            _ => cell.push(letter),
        }
    }
    if !cell.is_empty() || !row.is_empty() {
        row.push(cell);
        rows.push(row);
    }
    rows
}
