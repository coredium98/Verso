//! What a person types to find photos, in French or in English.

use super::concepts::shows;
use super::PhotoFilter;
use crate::metadata::MediaMetadataDTO;
use crate::naming::{natural_key, search_key};
use crate::photo_index::ScanInsight;
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;
use std::collections::{BTreeMap, HashSet};

const MOST_SUGGESTIONS: usize = 8;

/// The names of the months, French then English, and how people shorten them.
const MONTHS: [([&str; 2], &[&str]); 12] = [
    (["Janvier", "January"], &["janv", "jan"]),
    (["Février", "February"], &["fevr", "fev", "feb"]),
    (["Mars", "March"], &["mar"]),
    (["Avril", "April"], &["avr", "apr"]),
    (["Mai", "May"], &[]),
    (["Juin", "June"], &["jun"]),
    (["Juillet", "July"], &["juil", "jul"]),
    (["Août", "August"], &["aug"]),
    (["Septembre", "September"], &["sept", "sep"]),
    (["Octobre", "October"], &["oct"]),
    (["Novembre", "November"], &["nov"]),
    (["Décembre", "December"], &["dec"]),
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TokenKind {
    Person,
    Place,
    Year,
    Month,
}

/// A detail chosen in the suggestions.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SearchToken {
    pub kind: TokenKind,
    /// `1984`, `07`, `Montréal` or `Papa`.
    pub value: String,
}

/// What a person looks for. An album can keep it.
#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(default)]
pub struct PhotoSearch {
    pub text: String,
    pub tokens: Vec<SearchToken>,
    pub filter: PhotoFilter,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SearchSuggestion {
    pub kind: TokenKind,
    pub value: String,
    pub label: String,
    /// The photos of the folder that have it.
    pub count: usize,
}

/// The year and the month of a date such as `1984:07:14 15:30:00`.
fn year_and_month(photo: &MediaMetadataDTO) -> (Option<&str>, Option<usize>) {
    let date = photo.capture_date_raw.as_deref().unwrap_or("").trim();
    let digits = |range| date.get(range).filter(|part: &&str| part.bytes().all(|b| b.is_ascii_digit()));
    let year = digits(0..4);
    let has_month = matches!(date.as_bytes().get(4), Some(b':' | b'-' | b'/'));
    let month = digits(5..7).filter(|_| year.is_some() && has_month);
    let month = month.and_then(|month| month.parse().ok());
    (year, month.filter(|month| (1..=12).contains(month)))
}

fn month_names(month: usize) -> impl Iterator<Item = String> {
    let (names, short) = MONTHS[month - 1];
    names.into_iter().chain(short.iter().copied()).map(search_key)
}

/// `juil`, `July` or `août`. The first letters are enough, from three.
fn month_named(word: &str) -> Option<usize> {
    let begins = |name: &str| name == word || (word.chars().count() >= 3 && name.starts_with(word));
    (1..=12).find(|month| month_names(*month).any(|name| begins(&name)))
}

/// `1984-07` or `7/1984`.
fn month_of_year(word: &str) -> Option<(&str, usize)> {
    let (first, second) = word.split_once(['-', '/'])?;
    let is_number = |text: &str| !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit());
    if !is_number(first) || !is_number(second) {
        return None;
    }
    let (year, month) = if first.len() == 4 { (first, second) } else { (second, first) };
    (year.len() == 4 && month.len() <= 2).then_some(())?;
    Some((year, month.parse().ok()?))
}

/// The search, ready to be compared with many photos. Every word and every token must be found.
pub(super) struct Query {
    words: Vec<String>,
    tokens: Vec<(TokenKind, String)>,
}

impl Query {
    pub fn new(search: &PhotoSearch) -> Self {
        let words = search.text.split_whitespace().map(search_key);
        let tokens = search.tokens.iter().map(|token| (token.kind, search_key(token.value.trim())));
        Self { words: words.filter(|word| !word.is_empty()).collect(), tokens: tokens.collect() }
    }

    pub fn finds(&self, photo: &MediaMetadataDTO, insight: Option<&ScanInsight>) -> bool {
        self.tokens.iter().all(|(kind, value)| has_token(photo, *kind, value))
            && self.words.iter().all(|word| has_word(photo, insight, word))
    }
}

fn has_token(photo: &MediaMetadataDTO, kind: TokenKind, value: &str) -> bool {
    match kind {
        TokenKind::Person => photo.everyone().iter().any(|name| search_key(name).contains(value)),
        TokenKind::Place => search_key(&photo.place_names().join(" ")).contains(value),
        TokenKind::Year => year_and_month(photo).0 == Some(value),
        TokenKind::Month => {
            let month = year_and_month(photo).1;
            month.is_some() && month == value.parse().ok()
        }
    }
}

fn has_word(photo: &MediaMetadataDTO, insight: Option<&ScanInsight>, word: &str) -> bool {
    let (year, month) = year_and_month(photo);
    if let Some(wanted) = month_of_year(word) {
        return year == Some(wanted.0) && month == Some(wanted.1);
    }
    let says = |text: &str| search_key(text).contains(word);
    year == Some(word)
        || (month.is_some() && month == month_named(word))
        || photo.everyone().iter().any(|name| says(name))
        || photo.place_names().into_iter().any(says)
        || says(&photo.filename)
        || says(&photo.relative_folder)
        || photo.caption.as_deref().is_some_and(says)
        || insight.is_some_and(|insight| shows(insight, word))
}

/// The people, places, years and months of these photos that go with what is typed. The ones that
/// begin with it come first, then the most frequent.
pub(super) fn suggest(
    photos: &[MediaMetadataDTO],
    search: &PhotoSearch,
    language: &str,
) -> Vec<SearchSuggestion> {
    let typed = search_key(search.text.trim());
    let chosen: HashSet<(TokenKind, String)> =
        search.tokens.iter().map(|token| (token.kind, search_key(token.value.trim()))).collect();
    let mut people = BTreeMap::new();
    let mut places = BTreeMap::new();
    let mut years = BTreeMap::new();
    let mut months = BTreeMap::new();
    for photo in photos {
        let add = |found: &mut BTreeMap<String, (String, usize)>, label: &str| {
            found.entry(search_key(label)).or_insert_with(|| (label.to_string(), 0)).1 += 1;
        };
        photo.everyone().iter().for_each(|name| add(&mut people, name));
        // A province alone is too wide to look for.
        let closest = [&photo.sublocation, &photo.city, &photo.country].into_iter().flatten();
        if let Some(place) = closest.map(|name| name.trim()).find(|name| !name.is_empty()) {
            add(&mut places, place);
        }
        let (year, month) = year_and_month(photo);
        if let Some(year) = year {
            add(&mut years, year);
        }
        if let Some(month) = month {
            add(&mut months, &format!("{month:02}"));
        }
    }

    let named = [(TokenKind::Person, people), (TokenKind::Place, places), (TokenKind::Year, years)];
    let named = named.into_iter().flat_map(|(kind, found)| {
        let typed = &typed;
        found
            .into_iter()
            .filter(move |(key, _)| key.contains(typed.as_str()))
            .map(move |(_, (value, count))| SearchSuggestion { kind, label: value.clone(), value, count })
    });
    let months = months.into_values().filter_map(|(value, count)| {
        let month: usize = value.parse().ok()?;
        month_names(month).any(|name| name.starts_with(typed.as_str())).then_some(())?;
        let [french, english] = MONTHS[month - 1].0;
        let label = if language == "en" { english } else { french }.to_string();
        Some(SearchSuggestion { kind: TokenKind::Month, value, label, count })
    });
    let is_new = |found: &SearchSuggestion| !chosen.contains(&(found.kind, search_key(&found.value)));
    let mut found: Vec<SearchSuggestion> = named.chain(months).filter(is_new).collect();
    found.sort_by_cached_key(|found| {
        let begins = search_key(&found.label).starts_with(&typed);
        (Reverse(begins), Reverse(found.count), natural_key(&found.label))
    });
    found.truncate(MOST_SUGGESTIONS);
    found
}
