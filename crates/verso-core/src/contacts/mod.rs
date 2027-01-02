//! Names from the contacts of Google, Outlook or another service, read in the file it exports.
//!
//! Only the names and the birth years are kept, on this computer. The names are suggested when the
//! person says who is in a photo, beside those that the system itself offers. The years help to date
//! photos.

mod births;
mod csv;
mod vcard;

pub use births::{find_birth, BirthChoice, FoundBirth, Relation};

use crate::naming::search_key;
use crate::rules::Problem;
use crate::state_store::StateStore;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};

const MAX_FILE_SIZE: u64 = 100 * 1024 * 1024;
const MAX_SUGGESTIONS: usize = 12;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Contact {
    pub name: String,
    pub nickname: String,
    /// The day is not kept: only the year helps to date photos.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub birth_year: Option<i32>,
}

impl Contact {
    /// None without any name: a card can only hold an address.
    fn new(full: &str, parts: [&str; 3], nickname: &str, birth_year: Option<i32>) -> Option<Self> {
        let clean = |text: &str| text.split_whitespace().collect::<Vec<_>>().join(" ");
        let name = match clean(full) {
            name if name.is_empty() => clean(&parts.join(" ")),
            name => name,
        };
        let nickname = clean(nickname);
        (!name.is_empty() || !nickname.is_empty()).then_some(Self { name, nickname, birth_year })
    }

    /// `name` is a search key.
    fn is_called(&self, name: &str) -> bool {
        let mut names = std::iter::once(self.name.as_str()).chain(self.nickname.split(','));
        names.any(|known| search_key(known.trim()) == name) || search_key(&self.nickname) == name
    }

    fn key(&self) -> String {
        search_key(&format!("{}\n{}", self.name, self.nickname))
    }
}

pub struct Contacts {
    store: Option<StateStore>,
    all: Mutex<Vec<Contact>>,
}

impl Contacts {
    pub fn new(file: Option<PathBuf>) -> Self {
        let store = file.map(StateStore::new);
        let all = store.as_ref().and_then(StateStore::load).unwrap_or_default();
        Self { store, all: Mutex::new(all) }
    }

    pub fn count(&self) -> usize {
        self.lock().len()
    }

    pub fn birth_year_count(&self) -> usize {
        self.lock().iter().filter(|contact| contact.birth_year.is_some()).count()
    }

    pub fn all(&self) -> Vec<Contact> {
        self.lock().clone()
    }

    /// Adds the names of a file to those already there. Returns how many were new.
    pub fn import(&self, file: &Path) -> Result<usize, Problem> {
        let name = file.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let unreadable = |detail: String| Problem::NotRead { name: name.clone(), detail };
        let size = fs::metadata(file).map_err(|error| unreadable(error.to_string()))?.len();
        if size > MAX_FILE_SIZE {
            return Err(Problem::NoContacts { name });
        }
        let bytes = fs::read(file).map_err(|error| unreadable(error.to_string()))?;
        let text = decode(&bytes);
        let found = if text.to_ascii_uppercase().contains("BEGIN:VCARD") {
            vcard::read(&text)
        } else {
            csv::read(&text)
        };
        if found.is_empty() {
            return Err(Problem::NoContacts { name });
        }
        let mut all = self.lock();
        let before = all.len();
        let mut next = all.clone();
        add(&mut next, found);
        self.save(&next)?;
        *all = next;
        Ok(all.len() - before)
    }

    pub fn clear(&self) -> Result<(), Problem> {
        let mut all = self.lock();
        self.save(&Vec::new())?;
        // Loading also replaces the spare copy, which still has the names.
        let _: Option<Vec<Contact>> = self.store.as_ref().and_then(StateStore::load);
        all.clear();
        Ok(())
    }

    /// Names and nicknames of the contacts that contain the text.
    pub fn search(&self, text: &str) -> Vec<String> {
        let wanted = search_key(text.trim());
        if wanted.is_empty() {
            return Vec::new();
        }
        let all = self.lock();
        let found = all.iter().filter(|contact| contact.key().contains(&wanted));
        let mut seen = HashSet::new();
        let names = found.flat_map(|contact| [&contact.name, &contact.nickname]);
        let names = names.filter(|name| !name.is_empty() && seen.insert(search_key(name)));
        names.take(MAX_SUGGESTIONS).cloned().collect()
    }

    fn lock(&self) -> MutexGuard<'_, Vec<Contact>> {
        self.all.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn save(&self, all: &Vec<Contact>) -> Result<(), Problem> {
        let saved = self.store.as_ref().map_or(Ok(()), |store| store.save(all));
        saved.map_err(|detail| Problem::NotSaved { detail })
    }
}

/// A contact that is already there only receives the birth year that it misses. With another year, it
/// is someone else who has the same name.
fn add(all: &mut Vec<Contact>, found: Vec<Contact>) {
    let mut places: HashMap<String, Vec<usize>> = HashMap::new();
    for (place, contact) in all.iter().enumerate() {
        places.entry(contact.key()).or_default().push(place);
    }
    for contact in found {
        let same = places.entry(contact.key()).or_default();
        let is_known = !same.is_empty()
            && (contact.birth_year.is_none()
                || same.iter().any(|&place| all[place].birth_year == contact.birth_year));
        if is_known {
            continue;
        }
        match same.iter().find(|&&place| all[place].birth_year.is_none()) {
            Some(&place) => all[place].birth_year = contact.birth_year,
            None => {
                same.push(all.len());
                all.push(contact);
            }
        }
    }
}

/// UTF-8, UTF-16 with its mark, or the older encoding of Windows that Excel still writes.
pub(crate) fn decode(bytes: &[u8]) -> String {
    let utf16 = |bytes: &[u8], unit: fn([u8; 2]) -> u16| {
        let units: Vec<u16> = bytes.chunks_exact(2).map(|pair| unit([pair[0], pair[1]])).collect();
        String::from_utf16_lossy(&units)
    };
    match bytes {
        [0xFF, 0xFE, rest @ ..] => utf16(rest, u16::from_le_bytes),
        [0xFE, 0xFF, rest @ ..] => utf16(rest, u16::from_be_bytes),
        [0xEF, 0xBB, 0xBF, rest @ ..] => String::from_utf8_lossy(rest).into_owned(),
        _ => match std::str::from_utf8(bytes) {
            Ok(text) => text.to_string(),
            Err(_) => from_windows(bytes),
        },
    }
}

/// Windows-1252. Only the letters that names use differ from Latin-1.
fn from_windows(bytes: &[u8]) -> String {
    let letter = |byte: &u8| match byte {
        0x8A => 'Š',
        0x8C => 'Œ',
        0x8E => 'Ž',
        0x91 => '‘',
        0x92 => '’',
        0x96 => '–',
        0x9A => 'š',
        0x9C => 'œ',
        0x9E => 'ž',
        0x9F => 'Ÿ',
        other => char::from(*other),
    };
    bytes.iter().map(letter).collect()
}

#[cfg(test)]
mod tests;
