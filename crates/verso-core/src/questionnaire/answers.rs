//! What someone answered, read from a filled PDF or from the text that the page writes.

use super::labels::Labels;
use super::{page, pdf};
use crate::contacts::decode;
use crate::naming::search_key;
use std::collections::BTreeMap;

#[derive(Debug, Default, PartialEq, Eq)]
pub struct Answers {
    pub code: String,
    /// What another computer needs to recognize the photos. Empty in a message.
    pub key: String,
    pub from: String,
    /// By number, as printed: the first photo is 1.
    pub photos: BTreeMap<usize, PhotoAnswer>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct PhotoAnswer {
    pub faces: BTreeMap<usize, String>,
    pub others: String,
    pub when: String,
    pub place: String,
    pub story: String,
}

/// One line of a questionnaire.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Field {
    Code,
    Key,
    From,
    Face(usize, usize),
    Others(usize),
    When(usize),
    Place(usize),
    Story(usize),
}

impl PhotoAnswer {
    fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

impl Answers {
    pub fn read(bytes: &[u8]) -> Self {
        if bytes.starts_with(b"%PDF") {
            return pdf::read(bytes);
        }
        let text = decode(bytes);
        page::read(&text).unwrap_or_else(|| Self::from_text(&text))
    }

    pub fn is_empty(&self) -> bool {
        self.photos.is_empty()
    }

    pub(super) fn collect(fields: impl IntoIterator<Item = (Field, String)>) -> Self {
        let mut answers = Self::default();
        for (field, text) in fields {
            let text = text.trim().to_string();
            match field {
                Field::Code => answers.code = text.to_uppercase(),
                // An email can cut a long line.
                Field::Key => answers.key = text.split_whitespace().collect(),
                Field::From => answers.from = text,
                Field::Face(photo, face) => {
                    if !text.is_empty() {
                        answers.photo(photo).faces.insert(face, text);
                    }
                }
                Field::Others(photo) => answers.photo(photo).others = text,
                Field::When(photo) => answers.photo(photo).when = text,
                Field::Place(photo) => answers.photo(photo).place = text,
                Field::Story(photo) => answers.photo(photo).story = text,
            }
        }
        answers.photos.retain(|_, answer| !answer.is_empty());
        answers
    }

    fn photo(&mut self, number: usize) -> &mut PhotoAnswer {
        self.photos.entry(number).or_default()
    }

    /// Reads "Label: text" lines in any language of Verso. Everything around them, such as the
    /// greeting and the signature of an email, is ignored.
    pub fn from_text(text: &str) -> Self {
        let mut fields: Vec<(Field, String)> = Vec::new();
        let mut photo = 0;
        let mut is_open = false;
        for line in text.lines() {
            // An answer to an email quotes the lines.
            let line = line.trim_start_matches(['>', '\u{feff}']);
            let line = line.strip_prefix(' ').filter(|rest| !rest.starts_with(' ')).unwrap_or(line);
            let continues = line.starts_with([' ', '\t']);
            if !continues {
                if let Some(number) = photo_number(line) {
                    photo = number;
                    is_open = false;
                    continue;
                }
                if let Some((field, text)) = labelled(line, photo) {
                    is_open = field != Field::Code;
                    fields.push((field, text.to_string()));
                    continue;
                }
            }
            if let Some((_, text)) = fields.last_mut().filter(|_| is_open) {
                text.push('\n');
                text.push_str(line.trim());
            }
        }
        Self::collect(fields)
    }
}

/// "Photo 3" alone on its line.
fn photo_number(line: &str) -> Option<usize> {
    let line = search_key(line.trim());
    let mut words = line.split_whitespace();
    let is_photo = words.next().is_some_and(|word| {
        Labels::ALL.iter().any(|labels| word == search_key(labels.photo))
    });
    let number = words.next()?.trim_end_matches(':').parse().ok()?;
    (is_photo && words.next().is_none()).then_some(number)
}

fn labelled(line: &str, photo: usize) -> Option<(Field, &str)> {
    let (label, text) = line.split_once(':')?;
    let label = search_key(label.trim());
    let is = |wanted: fn(&Labels) -> &'static str| {
        Labels::ALL.iter().any(|labels| label == search_key(wanted(labels)))
    };
    let field = if is(|l| l.code) {
        Field::Code
    } else if is(|l| l.key) {
        Field::Key
    } else if is(|l| l.from) {
        Field::From
    } else if photo == 0 {
        return None;
    } else if is(|l| l.others) {
        Field::Others(photo)
    } else if is(|l| l.when) {
        Field::When(photo)
    } else if is(|l| l.place) {
        Field::Place(photo)
    } else if is(|l| l.story) {
        Field::Story(photo)
    } else {
        let (word, number) = label.split_once(char::is_whitespace)?;
        let is_face = Labels::ALL.iter().any(|labels| word == search_key(labels.face));
        Field::Face(photo, number.trim().parse().ok().filter(|_| is_face)?)
    };
    Some((field, text))
}
