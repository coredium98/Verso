//! The names that the person brought from another service, and the birth years of the contacts.

use super::{Problem, RuleBook};
use crate::contacts::{find_birth, BirthChoice, Contact, FoundBirth, Relation};
use crate::metadata::MediaMetadataDTO;
use crate::naming::search_key;
use crate::photo_index::{people_in, PersonLife};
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
    /// The birth years that Verso took from the contacts.
    pub years: Vec<ContactYear>,
    /// How many of them are new.
    pub new_year_count: usize,
}

/// A birth year that a contact gave. The person can change it or erase it: it does not come back.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ContactYear {
    /// As it is written on the photos.
    pub name: String,
    pub year: i32,
    pub contact: String,
}

/// "Maman" of the photos is "Louise Tremblay" in the contacts.
#[derive(Debug, Deserialize)]
pub(super) struct ContactLink {
    name: String,
    contact: String,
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
    pub names: Vec<String>,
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
    /// Among them, those whose contact does not say the year.
    without_year: Vec<ContactWithoutYear>,
    /// What was just taken from the contacts, because nothing was in doubt.
    taken: Vec<ContactYear>,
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

#[derive(Debug, PartialEq, Serialize)]
pub(super) struct KnownPerson {
    #[serde(flatten)]
    life: PersonLife,
    /// Who it is in the contacts, when the person said so.
    contact: Option<String>,
}

#[derive(Debug, PartialEq, Eq, Serialize)]
struct ContactWithoutYear {
    name: String,
    contact: String,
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

fn copy_entry<T: Clone>(known: &mut BTreeMap<String, T>, from: &str, to: &str) {
    if let Some(value) = known.get(from).cloned() {
        known.entry(to.to_string()).or_insert(value);
    }
}

impl RuleBook {
    /// The birth years that the contacts give to people who have none. One that leaves no doubt is
    /// saved, and the others are proposed.
    pub(super) fn find_birth_years(
        &self,
        request: BirthYearsRequest,
        photos: &[MediaMetadataDTO],
    ) -> Result<BirthYears, String> {
        let mut contacts = request.contacts;
        contacts.extend(self.contacts.all());
        let links = self.read(|state| state.contact_names.clone());
        let find = |key: &String, name: &str| {
            find_birth(links.get(key).map_or(name, String::as_str), &contacts, &request.relations)
        };
        let mut wanted = oldest_years(photos);
        let named = request.names.iter().map(|name| name.trim());
        wanted.extend(named.map(|name| (name.to_lowercase(), (name.to_string(), None))));

        self.follow_spelling(wanted.keys());
        let dismissed = self.library.index.dismissed()?;
        let is_refused = |key: &String| dismissed.contains(&format!("birth:{key}"));
        // "I do not know" is not a refusal: the contacts can know it later.
        let is_answered = |key: &String| is_refused(key) || dismissed.contains(&format!("birth_unknown:{key}"));
        let is_free = |key: &String| links.contains_key(key) || !is_refused(key);
        let taken = self.take_birth_years(&wanted, find, is_free);
        let lives = self.read(|state| state.lives());
        // The person can still see the year of someone they look at.
        wanted.retain(|key, _| {
            !lives.births.contains_key(key) && (!request.names.is_empty() || !is_answered(key))
        });
        let can_ask = request.can_ask && !wanted.is_empty();
        let mut counts: HashMap<String, usize> = HashMap::new();
        photos.iter().flat_map(people_in).for_each(|(key, _)| *counts.entry(key).or_default() += 1);
        let (mut people, mut unknown, mut without_year) = (Vec::new(), Vec::new(), Vec::new());
        for (key, (name, oldest)) in wanted {
            let mut found = find(&key, &name);
            let death = lives.deaths.get(&key);
            found.choices.retain(|choice| death.is_none_or(|&death| choice.year <= death));
            let photo_year = oldest.filter(|&year| found.choices.iter().any(|choice| year < choice.year));
            if let Some(contact) = found.without_year {
                without_year.push(ContactWithoutYear { name: name.clone(), contact });
            }
            match found.choices.is_empty() {
                true => unknown.push((counts.get(&key).copied(), name)),
                false => people.push(BirthProposal { name, choices: found.choices, photo_year }),
            }
        }
        unknown.sort_by_key(|(count, _)| Reverse(*count));
        let unknown = unknown.into_iter().map(|(_, name)| name).collect();
        Ok(BirthYears { people, unknown, without_year, taken, can_ask })
    }

    /// Saves the years that leave no doubt: the contacts with this name agree, and no photo of this person is
    /// older. What the person wrote, erased or refused stays as it is. A year that is corrected in the
    /// contacts is corrected here. It is not an action of the person, so Undo does not stop at it.
    fn take_birth_years(
        &self,
        wanted: &BTreeMap<String, (String, Option<i32>)>,
        find: impl Fn(&String, &str) -> FoundBirth,
        is_free: impl Fn(&String) -> bool,
    ) -> Vec<ContactYear> {
        let (lives, earlier) = self.read(|state| (state.lives(), state.contact_years.clone()));
        let is_open = |key: &String| match earlier.get(key) {
            Some(known) => lives.births.get(key) == Some(&known.year),
            None => !lives.births.contains_key(key) && is_free(key),
        };
        let names = wanted.iter().map(|(key, (name, _))| (key, name));
        let names: BTreeMap<&String, &String> =
            names.chain(earlier.iter().map(|(key, known)| (key, &known.name))).collect();
        let sure = names.into_iter().filter(|(key, _)| is_open(key)).filter_map(|(key, name)| {
            let found = find(key, name);
            let BirthChoice { year, contact } = found.choices.into_iter().next().filter(|_| found.is_sure)?;
            let is_alive = lives.deaths.get(key).is_none_or(|&death| year <= death);
            let is_news = lives.births.get(key) != Some(&year);
            (is_alive && is_news).then(|| (key.clone(), ContactYear { name: name.clone(), year, contact }))
        });
        let mut sure: Vec<(String, ContactYear)> = sure.collect();
        if sure.is_empty() {
            return Vec::new();
        }
        let oldest = oldest_years(&self.photos_of_every_folder());
        sure.retain(|(key, found)| {
            let photo = oldest.get(key).and_then(|(_, year)| *year);
            photo.is_none_or(|year| year >= found.year)
        });
        if !sure.is_empty() {
            self.update(|state| {
                for (key, found) in &sure {
                    state.birth_years.insert(key.clone(), found.year);
                    state.contact_years.insert(key.clone(), found.clone());
                }
            });
        }
        sure.into_iter().map(|(_, found)| found).collect()
    }

    /// What was already read in every watched folder.
    pub fn photos_of_every_folder(&self) -> Vec<MediaMetadataDTO> {
        let rules: Vec<String> = self.read(|state| state.rules.iter().map(|rule| rule.id.clone()).collect());
        rules.iter().flat_map(|rule| self.known_photos(rule, None)).collect()
    }

    /// Everyone who is named in the watched folders, in the order of the alphabet.
    pub(super) fn known_people(&self) -> Vec<String> {
        let people = oldest_years(&self.photos_of_every_folder());
        let mut names: Vec<String> = people.into_values().map(|(name, _)| name).collect();
        names.sort_by_cached_key(|name| search_key(name));
        names
    }

    /// "Helene Roy" and "Hélène Roy" are one person: a corrected name keeps its years.
    fn follow_spelling<'a>(&self, names: impl Iterator<Item = &'a String>) {
        let corrected: Vec<(String, String)> = self.read(|state| {
            let known = || state.birth_years.keys().chain(state.death_years.keys());
            let is_new = |name: &&String| !known().any(|other| other == *name);
            let same = |name: &String| {
                let key = search_key(name);
                known().find(|other| search_key(other) == key).cloned()
            };
            names.filter(is_new).filter_map(|name| Some((same(name)?, name.clone()))).collect()
        });
        if corrected.is_empty() {
            return;
        }
        self.update(|state| {
            for (from, to) in &corrected {
                copy_entry(&mut state.birth_years, from, to);
                copy_entry(&mut state.death_years, from, to);
                copy_entry(&mut state.contact_years, from, to);
                copy_entry(&mut state.contact_names, from, to);
            }
        });
    }

    /// Everyone in every folder, once the contacts can be read or when they changed.
    pub(super) fn use_contacts(&self, request: BirthYearsRequest) -> Result<ContactList, String> {
        let photos = self.photos_of_every_folder();
        let new_year_count = self.find_birth_years(request, &photos)?.taken.len();
        Ok(ContactList { new_year_count, ..self.contact_list() })
    }

    /// The person says who someone is in the contacts. The year of this contact is then used, also in
    /// place of one that was refused before.
    pub(super) fn link_contact(&self, link: ContactLink) {
        let key = link.name.trim().to_lowercase();
        self.update(|state| {
            // The year of someone else leaves. One that the person wrote stays.
            let is_from_contact = state.years_of_contacts().any(|(name, _)| *name == key);
            state.change_years(|state| {
                if is_from_contact {
                    state.birth_years.remove(&key);
                }
            });
            state.contact_years.remove(&key);
            state.contact_names.insert(key, link.contact);
        });
    }

    /// What Verso knows of someone, to correct it.
    pub(super) fn known_person(&self, name: &str) -> KnownPerson {
        let key = name.trim().to_lowercase();
        let (lives, contact) = self.read(|state| (state.lives(), state.contact_names.get(&key).cloned()));
        KnownPerson { life: lives.of(name.trim(), &key), contact }
    }

    pub fn contact_list(&self) -> ContactList {
        ContactList {
            count: self.contacts.count(),
            birth_year_count: self.contacts.birth_year_count(),
            added_count: None,
            years: self.read(|state| state.years_of_contacts().map(|(_, known)| known.clone()).collect()),
            new_year_count: 0,
        }
    }

    pub fn import_contacts(&self, file: &Path) -> Result<ContactList, String> {
        let added = self.contacts.import(file).map_err(|problem| self.in_language(&problem))?;
        Ok(ContactList { added_count: Some(added), ..self.use_contacts(BirthYearsRequest::default())? })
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
