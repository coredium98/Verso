//! What the model is asked, and which of its answers can be proposed.

use super::engine::Question;
use crate::metadata::MediaMetadataDTO;
use crate::naming::search_key;
use crate::suggestions::capitalized;
use std::collections::HashSet;

/// What the photo already says, or what the person just wrote about it.
///
/// The date has its own field. The name of the folder is left out on purpose: told that an empty
/// dining room was in "Famille Tremblay", the model saw a family in it.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Facts {
    pub people: Vec<String>,
    /// The people are in the order of their faces, from left to right.
    pub is_left_to_right: bool,
    pub place: Option<String>,
}

impl Facts {
    /// What the person typed replaces what the photo says.
    pub fn of(photo: &MediaMetadataDTO, people: &[String], place: &str) -> Self {
        let mut people = filled(people);
        if people.is_empty() {
            people = photo.everyone();
        }
        let position = |name: &String| {
            let mut faces = photo.face_regions.iter();
            faces.find(|face| search_key(face.name.trim()) == search_key(name)).map(|face| face.x)
        };
        let positions: Option<Vec<f64>> = people.iter().map(position).collect();
        let is_left_to_right = people.len() > 1 && positions.is_some();
        if let (true, Some(positions)) = (is_left_to_right, positions) {
            let mut placed: Vec<(f64, String)> = positions.into_iter().zip(people).collect();
            placed.sort_by(|a, b| a.0.total_cmp(&b.0));
            people = placed.into_iter().map(|(_, name)| name).collect();
        }
        let written = photo.place_names().into_iter().take(2).collect::<Vec<_>>().join(", ");
        let place = [place.trim(), &written].into_iter().find(|place| !place.is_empty()).map(str::to_string);
        Self { people, is_left_to_right, place }
    }

    /// The rules are in English whatever the language of the caption: the model follows them better.
    pub(super) fn question(&self, language: &str, refused: &[String]) -> Question {
        let is_english = language == "en";
        let (wanted, mut request) = if is_english {
            ("English", "Describe this photo.".to_string())
        } else {
            ("Canadian French", "Décris cette photo.".to_string())
        };
        let (people, place) = if is_english {
            (if self.is_left_to_right { "People, from left to right" } else { "People" }, "Place")
        } else {
            (if self.is_left_to_right { "Personnes, de gauche à droite" } else { "Personnes" }, "Lieu")
        };
        let names = Some(self.people.join(", ")).filter(|names| !names.is_empty());
        let colon = if is_english { ":" } else { " :" };
        let details = [(people, names), (place, self.place.clone())];
        let mut has_details = false;
        for (label, detail) in details {
            if let Some(detail) = detail {
                has_details = true;
                request.push_str(&format!(" {label}{colon} {detail}."));
            }
        }
        let task = "You describe family photos for their captions.";
        let content = if has_details {
            "Say what is visible: what people do, the setting and clear objects. When first names or a place are \
             given, put them in the sentence, exactly as given. Never mention people who are not visible. Never \
             add a name, a place or a date that is not given."
        } else {
            "Say only what is visible: who is there (baby, child, woman, man, and how many), what they do, the \
             setting and clear objects. Never guess names, family ties, feelings, the year or the town."
        };
        let mut rules = format!(
            "{task} {content} One sentence of at most 25 words, in {wanted}. Start with what the photo shows, \
             never with \"this photo\"."
        );
        if !refused.is_empty() {
            rules.push_str(&format!(" Never write these words: {}.", refused.join(", ")));
        }
        Question { rules, request }
    }

    /// The names, the numbers and the family ties of a caption that nobody told the model.
    pub(super) fn unknown_words(&self, caption: &str) -> Vec<String> {
        let told = self.people.iter().chain(&self.place);
        let told: HashSet<String> = told.flat_map(|detail| words(detail)).map(|(word, _)| search_key(word)).collect();
        let mut unknown: Vec<String> = Vec::new();
        for (word, starts_sentence) in words(caption) {
            let key = search_key(word);
            if !told.contains(&key) && is_invented(word, &key, starts_sentence) && !unknown.iter().any(|known| known == word) {
                unknown.push(word.to_string());
            }
        }
        unknown
    }
}

fn filled(names: &[String]) -> Vec<String> {
    names.iter().map(|name| name.trim()).filter(|name| !name.is_empty()).map(str::to_string).collect()
}

/// Each word, and whether it starts a sentence.
fn words(text: &str) -> impl Iterator<Item = (&str, bool)> {
    let mut rest = text;
    let mut starts = true;
    std::iter::from_fn(move || {
        let start = rest.find(char::is_alphanumeric)?;
        // `3.5` and `M. Roy` are rare enough in a caption.
        starts |= rest[..start].contains(['.', '!', '?', '…']);
        rest = &rest[start..];
        let end = rest.find(|letter: char| !letter.is_alphanumeric()).unwrap_or(rest.len());
        let (word, after) = rest.split_at(end);
        rest = after;
        Some((word, std::mem::replace(&mut starts, false)))
    })
}

fn is_invented(word: &str, key: &str, starts_sentence: bool) -> bool {
    if !word.chars().all(is_latin) || FAMILY.contains(&key) {
        return true;
    }
    if word.chars().any(char::is_numeric) {
        // A few people can be counted. A year or an age cannot be seen.
        return word.len() > 1;
    }
    let has_capital = word.chars().next().is_some_and(char::is_uppercase);
    let is_ordinary = word.chars().count() == 1 || ORDINARY_CAPITALS.contains(&key);
    has_capital && !is_ordinary && !(starts_sentence && STARTS.contains(&key))
}

fn is_latin(letter: char) -> bool {
    matches!(letter, '\0'..='\u{24F}' | '\u{300}'..='\u{36F}' | '\u{1E00}'..='\u{1EFF}')
}

/// A photo does not say who is whose mother. `son` is missing: in French, it means `his`.
const FAMILY: [&str; 45] = [
    "mere", "meres", "pere", "peres", "maman", "papa", "mamie", "papi", "parents", "frere", "freres", "soeur",
    "soeurs", "sœur", "sœurs", "fils", "oncle", "tante", "cousin", "cousine", "cousins", "cousines", "mari",
    "epoux", "epouse", "mother", "father", "mom", "dad", "grandmother", "grandfather", "grandma", "grandpa",
    "grandparents", "grandson", "granddaughter", "brother", "brothers", "sister", "sisters", "daughter",
    "uncle", "aunt", "husband", "wife",
];

/// Words that have a capital without being the name of someone or of a town.
const ORDINARY_CAPITALS: [&str; 10] =
    ["noel", "paques", "halloween", "christmas", "easter", "santa", "claus", "tv", "polaroid", "jeep"];

/// How a description starts. Any other first word could be a name.
const STARTS: [&str; 133] = [
    "un", "une", "des", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "plusieurs",
    "quelques", "le", "la", "les", "l", "ce", "cette", "ces", "il", "elle", "ils", "elles", "on", "dans", "sur",
    "sous", "devant", "derriere", "pres", "autour", "au", "aux", "a", "en", "avec", "pendant", "lors", "vue",
    "portrait", "groupe", "photo", "gros", "plan", "couple", "jeune", "jeunes", "petit", "petite", "grand",
    "grande", "vieille", "vieux", "ancien", "ancienne", "femme", "femmes", "homme", "hommes", "enfant",
    "enfants", "bebe", "garcon", "garcons", "fille", "filles", "fete", "assis", "assise", "assises", "debout",
    "vetu", "vetue", "vetus", "vetues", "installe", "installee", "installes", "installees", "entoure",
    "entouree", "entoures", "the", "an", "two", "three", "four", "five", "seven", "eight", "nine", "ten",
    "several", "some", "many", "people", "children", "child", "baby", "woman", "women", "man", "men", "boy",
    "boys", "girl", "girls", "young", "old", "at", "under", "near", "behind", "beside", "inside", "outside",
    "with", "during", "around", "group", "view", "sitting", "standing", "smiling", "playing", "walking",
    "holding", "wearing", "dressed", "seated", "in",
];

/// The sentence in an answer: without the thoughts of the model, and never cut in the middle.
pub(super) fn read(answer: &str) -> Option<String> {
    let sentence = answer.rsplit("</think>").next().unwrap_or_default();
    let sentence = sentence.split_whitespace().collect::<Vec<_>>().join(" ");
    let quotes = ['"', '«', '»', '“', '”', '*', '\u{a0}', ' '];
    let sentence = sentence.trim_matches(quotes);
    let end = sentence.rfind(['.', '!', '?', '…']);
    let end = end.map(|at| at + sentence[at..].chars().next().map_or(0, char::len_utf8))?;
    let caption = capitalized(&sentence[..end]);
    (caption.chars().count() > 3).then_some(caption)
}
