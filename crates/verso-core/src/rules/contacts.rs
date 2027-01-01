//! The names that the person brought from another service, and the birth years of the contacts.

use super::{Problem, RuleBook};
use crate::contacts::{birth_choices, BirthChoice, Contact, Relation};
use crate::metadata::MediaMetadataDTO;
use crate::photo_index::people_in;
use serde::{Deserialize, Serialize};
use std::cmp::Reverse;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContactList {
    pub count: usize,
    /// How many say when they were born.
    pub birth_year_count: usize,
    /// How many the last file added. Absent when no file was read.
    pub added_count: Option<usize>,
}

/// The people whose birth is wanted, and what the system itself knows.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(super) struct BirthYearsRequest {
    /// An album or a watched folder: everyone in its photos.
    #[serde(rename = "ruleID")]
    pub rule_id: Option<String>,
    pub relative_subfolder_path: Option<String>,
    /// Or only these people.
    names: Vec<String>,
    /// The contacts of the Mac, with the family of the person who uses it. They are not kept.
    contacts: Vec<Contact>,
    relations: Vec<Relation>,
    /// Verso cannot read the contacts of the Mac yet.
    can_ask: bool,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct BirthYears {
    people: Vec<BirthProposal>,
    /// The others, whose birth no contact tells. Those on the most photos come first.
    unknown: Vec<String>,
    /// More could be found if the person let Verso read the contacts of the system.
    can_ask: bool,
}

impl BirthYears {
    /// Everyone without a birth year, in lowercase.
    pub(super) fn names(&self) -> HashSet<String> {
        let found = self.people.iter().map(|person| &person.name);
        found.chain(&self.unknown).map(|name| name.to_lowercase()).collect()
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
struct BirthProposal {
    name: String,
    /// More than one when several contacts have this name.
    choices: Vec<BirthChoice>,
    /// The year of the oldest photo of this person, when it is before one of these births.
    photo_year: Option<i32>,
}

/// Everyone in the photos, by lowercase name, with the year of their oldest dated photo.
fn oldest_years(photos: &[MediaMetadataDTO]) -> BTreeMap<String, (String, Option<i32>)> {
    let mut people: BTreeMap<String, (String, Option<i32>)> = BTreeMap::new();
    for photo in photos {
        let date = photo.capture_date_raw.as_deref().map(str::trim);
        let year = date.and_then(|date| date.get(..4)?.parse::<i32>().ok());
        for (key, name) in people_in(photo) {
            let (_, oldest) = people.entry(key).or_insert((name, None));
            *oldest = [*oldest, year].into_iter().flatten().min();
        }
    }
    people
}

impl RuleBook {
    /// The birth years that the contacts give to people who have none. Nothing is saved.
    pub(super) fn find_birth_years(
        &self,
        request: BirthYearsRequest,
        photos: &[MediaMetadataDTO],
    ) -> Result<BirthYears, String> {
        let mut contacts = request.contacts;
        contacts.extend(self.contacts.all());
        let mut wanted = oldest_years(photos);
        let named = request.names.iter().map(|name| name.trim());
        wanted.extend(named.map(|name| (name.to_lowercase(), (name.to_string(), None))));

        let dismissed = self.library.index.dismissed()?;
        let lives = self.read(|state| state.lives());
        // The person can still see the year of someone they look at.
        let is_refused =
            |key: &String| request.names.is_empty() && dismissed.contains(&format!("birth:{key}"));
        wanted.retain(|key, _| !lives.births.contains_key(key) && !is_refused(key));
        let can_ask = request.can_ask && !wanted.is_empty();
        let mut counts: HashMap<String, usize> = HashMap::new();
        photos.iter().flat_map(people_in).for_each(|(key, _)| *counts.entry(key).or_default() += 1);
        let (mut people, mut unknown) = (Vec::new(), Vec::new());
        for (key, (name, oldest)) in wanted {
            let mut choices = birth_choices(&name, &contacts, &request.relations);
            choices.retain(|choice| lives.deaths.get(&key).is_none_or(|&death| choice.year <= death));
            let photo_year = oldest.filter(|&year| choices.iter().any(|choice| year < choice.year));
            match choices.is_empty() {
                true => unknown.push((counts.get(&key).copied(), name)),
                false => people.push(BirthProposal { name, choices, photo_year }),
            }
        }
        unknown.sort_by_key(|(count, _)| Reverse(*count));
        let unknown = unknown.into_iter().map(|(_, name)| name).collect();
        Ok(BirthYears { people, unknown, can_ask })
    }

    pub fn contact_list(&self) -> ContactList {
        ContactList {
            count: self.contacts.count(),
            birth_year_count: self.contacts.birth_year_count(),
            added_count: None,
        }
    }

    pub fn import_contacts(&self, file: &Path) -> Result<ContactList, String> {
        let added = self.contacts.import(file).map_err(|problem| self.in_language(&problem))?;
        Ok(ContactList { added_count: Some(added), ..self.contact_list() })
    }

    pub(super) fn clear_contacts(&self) -> Result<ContactList, String> {
        self.contacts.clear().map_err(|problem| self.in_language(&problem))?;
        Ok(self.contact_list())
    }

    pub fn search_contacts(&self, text: &str) -> Vec<String> {
        self.contacts.search(text)
    }

    pub(super) fn in_language(&self, problem: &Problem) -> String {
        self.read(|state| problem.message(&state.ui_language))
    }
}
