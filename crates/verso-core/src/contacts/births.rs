//! Finds the birth year of the people of the photos in the contacts. It only proposes: the person
//! may have two contacts with the same name.

use super::Contact;
use crate::naming::search_key;
use crate::rules::timestamp::this_year;
use serde::{Deserialize, Serialize};

const OLDEST_BIRTH_YEAR: i32 = 1800;

/// Words for the same person of the family, as they are written on photos and in contacts.
const FAMILY: &[&[&str]] = &[
    &["mere", "maman", "mother", "mom", "mommy", "mum", "mummy", "mam"],
    &["pere", "papa", "father", "dad", "daddy"],
    &["grandmere", "grandmaman", "mamie", "meme", "memere", "grandmother", "grandma", "granny", "nana"],
    &["grandpere", "grandpapa", "papi", "papy", "pepe", "pepere", "grandfather", "grandpa", "grandad"],
];

/// Someone of the family, on the card of the person who uses the computer.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Relation {
    /// "Mother" and "mère": the word of the address book, and the one it shows.
    pub words: Vec<String>,
    pub name: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BirthChoice {
    pub year: i32,
    /// The contact that says it.
    pub contact: String,
}

/// The birth years of the contacts who have this name, this nickname or this place in the family.
/// Each year is there once.
pub fn birth_choices(name: &str, contacts: &[Contact], relations: &[Relation]) -> Vec<BirthChoice> {
    let key = search_key(name.trim());
    if key.is_empty() {
        return Vec::new();
    }
    let is_word = |word: &String| is_same_word(word, name);
    let mut names: Vec<String> = relations
        .iter()
        .filter(|relation| relation.words.iter().any(is_word))
        .map(|relation| search_key(relation.name.trim()))
        .filter(|name| !name.is_empty())
        .collect();
    names.push(key);

    let mut choices: Vec<BirthChoice> = Vec::new();
    for contact in contacts.iter().filter(|contact| names.iter().any(|name| contact.is_called(name))) {
        let Some(year) = contact.birth_year else { continue };
        if is_possible(year) && choices.iter().all(|choice| choice.year != year) {
            let shown = if contact.name.is_empty() { &contact.nickname } else { &contact.name };
            choices.push(BirthChoice { year, contact: shown.clone() });
        }
    }
    choices.sort_by_key(|choice| choice.year);
    choices
}

fn is_same_word(a: &str, b: &str) -> bool {
    let letters = |text: &str| -> String {
        search_key(text).chars().filter(|letter| letter.is_alphanumeric()).collect()
    };
    let (a, b) = (letters(a), letters(b));
    !a.is_empty() && (a == b || FAMILY.iter().any(|same| same.contains(&&*a) && same.contains(&&*b)))
}

fn is_possible(year: i32) -> bool {
    (OLDEST_BIRTH_YEAR..=this_year()).contains(&year)
}

/// The year of a birthday: `1952-04-15`, `19520415`, `1952-04-15T00:00:00Z`, `15/04/1952` or
/// `15 avril 1952`. None for `--04-15`, or for a year of two digits, which can be of two centuries.
pub(super) fn birth_year(text: &str) -> Option<i32> {
    let text = text.trim();
    let numbers = || text.split(|c: char| !c.is_ascii_digit()).filter(|number| !number.is_empty());
    let is_compact = numbers().next().is_some_and(|first| first.len() == 8 && text.starts_with(first));
    if is_compact {
        return text[..4].parse().ok().filter(|&year| is_possible(year));
    }
    let date = text.split('T').next().unwrap_or_default();
    let mut years = date.split(|c: char| !c.is_ascii_digit()).filter(|number| number.len() == 4);
    let year = years.next()?.parse().ok()?;
    (years.next().is_none() && !text.starts_with("--") && is_possible(year)).then_some(year)
}
