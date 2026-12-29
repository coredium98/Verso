//! "Who is it?": asks the family about photos, on a page to fill or in a PDF, and reads the
//! answers.
//!
//! Verso remembers which photo and which face each number means, so the answers still find their
//! photos after these were renamed or moved.

mod answers;
mod labels;
mod page;
mod pdf;

pub use answers::{Answers, PhotoAnswer};
pub use labels::Labels;

use crate::metadata::FaceRegion;
use crate::souvenir_pdf::load_jpeg;
use crate::state_store::StateStore;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::thread;

/// More would make a file that most mail services refuse.
pub const MAX_PHOTOS: usize = 50;
/// More would not leave space for the photo on its printed page.
pub const MAX_FACES: usize = 32;
const MAX_KEPT: usize = 100;
const PICTURE_SIDE: u32 = 1400;
const DECODERS: usize = 4;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Questionnaire {
    /// Written on every page, and in the answers.
    pub code: String,
    pub created_at: String,
    /// In the order of their numbers.
    pub photos: Vec<Question>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Question {
    pub path: PathBuf,
    /// Those without a name, in the order of their numbers.
    pub faces: Vec<FaceRegion>,
}

/// Everything that the page and the PDF show.
pub struct Sheet {
    pub labels: &'static Labels,
    pub code: String,
    pub photos: Vec<SheetPhoto>,
}

pub struct SheetPhoto {
    pub picture: Picture,
    pub faces: Vec<FaceRegion>,
    pub known_people: Vec<String>,
}

pub struct Picture {
    pub jpeg: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

impl Sheet {
    pub fn page(&self) -> String {
        page::write(self)
    }

    pub fn pdf(&self) -> Result<Vec<u8>, String> {
        pdf::write(self)
    }
}

/// Smaller copies without any metadata, in the same order. `None` for a file that does not open.
pub fn pictures(files: &[PathBuf]) -> Vec<Option<Picture>> {
    let open = |file: &PathBuf| {
        let (jpeg, width, height) = load_jpeg(file, PICTURE_SIDE)?;
        Some(Picture { jpeg, width, height })
    };
    thread::scope(|scope| {
        let parts = files.chunks(files.len().div_ceil(DECODERS).max(1));
        let started: Vec<_> = parts
            .map(|part| scope.spawn(move || part.iter().map(open).collect::<Vec<_>>()))
            .collect();
        let finished = started.into_iter().map(|part| part.join().unwrap_or_default());
        finished.flatten().collect()
    })
}

/// The questionnaires that were made, the latest first.
pub struct Questionnaires {
    store: Option<StateStore>,
    all: Mutex<Vec<Questionnaire>>,
}

impl Questionnaires {
    pub fn new(file: Option<PathBuf>) -> Self {
        let store = file.map(StateStore::new);
        let all = store.as_ref().and_then(StateStore::load).unwrap_or_default();
        Self { store, all: Mutex::new(all) }
    }

    pub fn all(&self) -> Vec<Questionnaire> {
        self.lock().clone()
    }

    pub fn find(&self, code: &str) -> Option<Questionnaire> {
        self.lock().iter().find(|questionnaire| questionnaire.code == code).cloned()
    }

    /// A code that no other questionnaire has, from the time in milliseconds.
    pub fn new_code(&self, now_ms: i64) -> String {
        let all = self.lock();
        let mut codes = (now_ms.unsigned_abs()..).map(code_of);
        let is_free = |code: &String| all.iter().all(|other| other.code != *code);
        codes.find(is_free).unwrap_or_default()
    }

    pub fn add(&self, questionnaire: Questionnaire) -> Result<(), String> {
        self.change(|all| {
            all.insert(0, questionnaire);
            all.truncate(MAX_KEPT);
        })
    }

    /// Lets `follow` change the paths of the photos, when there are some.
    pub fn move_photos(&self, follow: impl FnOnce(&mut [PathBuf])) {
        if self.lock().is_empty() {
            return;
        }
        // A photo that cannot be followed is only missing from the answers.
        let _ = self.change(|all| {
            let photos = || all.iter().flat_map(|questionnaire| &questionnaire.photos);
            let mut paths: Vec<PathBuf> = photos().map(|photo| photo.path.clone()).collect();
            follow(&mut paths);
            let photos = all.iter_mut().flat_map(|questionnaire| &mut questionnaire.photos);
            photos.zip(paths).for_each(|(photo, path)| photo.path = path);
        });
    }

    fn change(&self, change: impl FnOnce(&mut Vec<Questionnaire>)) -> Result<(), String> {
        let mut all = self.lock();
        let mut next = all.clone();
        change(&mut next);
        if next != *all {
            self.store.as_ref().map_or(Ok(()), |store| store.save(&next))?;
            *all = next;
        }
        Ok(())
    }

    fn lock(&self) -> MutexGuard<'_, Vec<Questionnaire>> {
        self.all.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Without the letters and digits that look the same on paper.
fn code_of(mut number: u64) -> String {
    const LETTERS: &[u8] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    let mut code = Vec::new();
    while number > 0 {
        code.push(LETTERS[(number % LETTERS.len() as u64) as usize]);
        number /= LETTERS.len() as u64;
    }
    code.reverse();
    String::from_utf8_lossy(&code).into_owned()
}

/// Reads a file of answers.
pub fn read_answers(file: &Path) -> std::io::Result<Answers> {
    const LARGEST: u64 = 200 * 1024 * 1024;
    if std::fs::metadata(file)?.len() > LARGEST {
        return Ok(Answers::default());
    }
    Ok(Answers::read(&std::fs::read(file)?))
}

#[cfg(test)]
mod tests;
