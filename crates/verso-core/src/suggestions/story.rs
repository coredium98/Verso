//! What a person says about a photo, sorted into a date, a place, people and the story itself.
//!
//! Everything happens on this computer, and the person checks each field before it is saved.

use super::clues::{capitalized, pattern};
use super::typed_date::TypedDate;
use crate::known_places::town_named;
use crate::naming::search_key;
use crate::places::PlaceSuggestionDTO;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SpokenStory {
    pub story_text: String,
    pub date_text: Option<String>,
    /// The place that was said, when Verso knows its town.
    pub place: Option<PlaceSuggestionDTO>,
    pub place_text: Option<String>,
    /// Who was named. With people that the photo already had, those come first: saving replaces the list.
    pub people: Vec<String>,
    /// The caption that the photo already had, with what the story adds to it.
    pub completed_caption: Option<String>,
}

/// What a photo already says, before its story is told.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct KnownDetails {
    pub people: Vec<String>,
    pub caption: String,
}

/// A word with a capital, as in a name.
macro_rules! name {
    () => {
        r"[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'-]*"
    };
}

impl SpokenStory {
    /// `known_people` are found anywhere. Someone new is only found after "avec" or "with".
    pub fn read(transcript: &str, known_people: &[String], language: &str) -> Self {
        let story_text = capitalized(transcript);
        if story_text.is_empty() {
            return Self::default();
        }
        let people = people_in(&story_text, known_people);
        let (place, place_text) = place_in(&story_text, &people);
        let date_text = date_in(&story_text, language);
        Self { date_text, place, place_text, people, story_text, completed_caption: None }
    }

    /// Keeps what the photo already says, and adds the story to it.
    pub fn completing(mut self, known: &KnownDetails) -> Self {
        if self.story_text.is_empty() {
            return self;
        }
        if !self.people.is_empty() {
            let mut seen = HashSet::new();
            let everyone = known.people.iter().cloned().chain(self.people).filter(|name| !name.trim().is_empty());
            self.people = everyone.filter(|name| seen.insert(search_key(name.trim()))).collect();
        }
        self.completed_caption = completed(known.caption.trim(), &self.story_text);
        self
    }
}

/// A caption with what a story adds to it. `None` when the story says all that the caption said.
pub(crate) fn completed(caption: &str, story: &str) -> Option<String> {
    let known = words(caption);
    if caption.is_empty() || words(story).contains(&known) {
        return None;
    }
    let sentences = pattern!(r"[^.!?…]+(?:[.!?…]+|$)").find_iter(story).map(|sentence| sentence.as_str().trim());
    let new: Vec<&str> = sentences.filter(|sentence| !known.contains(&words(sentence))).collect();
    if new.is_empty() {
        return Some(caption.to_string());
    }
    let end = if caption.ends_with(['.', '!', '?', '…', '»', '"']) { "" } else { "." };
    Some(format!("{caption}{end} {}", new.join(" ")))
}

/// The most precise date comes first.
fn date_in(story: &str, language: &str) -> Option<String> {
    // The accents stay out, so one pattern is enough for "été" and "ete".
    let key = search_key(story);
    let spoken = [
        pattern!(r"\b(\d{1,2}(?:er)?\s+[a-z]+\s+\d{4})\b"),
        pattern!(r"\b([a-z]+\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})\b"),
        pattern!(r"\b(autour de\s+\d{4})\b"),
        pattern!(r"\b([a-z]+\s+\d{4})\b"),
        pattern!(r"\b([a-z]+)\s+(?:de|of)\s+(\d{4})\b"),
        pattern!(r"\b(annees\s+\d{2,4})\b"),
        pattern!(r"\b(\d{4}s?)\b"),
    ];
    spoken.iter().find_map(|pattern| {
        pattern.captures_iter(&key).find_map(|found| {
            let parts: Vec<&str> = found.iter().skip(1).flatten().map(|part| part.as_str()).collect();
            TypedDate::read(&parts.join(" "), language).map(|date| date.display_label)
        })
    })
}

/// The plain words between spaces, so a name or a sentence is only found whole.
fn words(text: &str) -> String {
    let key = search_key(text);
    let words: Vec<&str> = key.split(|c: char| !c.is_alphanumeric()).filter(|word| !word.is_empty()).collect();
    format!(" {} ", words.join(" "))
}

fn people_in(story: &str, known_people: &[String]) -> Vec<String> {
    let said = words(story);
    let known = known_people.iter().map(|name| name.trim());
    let known = known.filter(|name| name.chars().count() >= 2 && said.contains(&words(name)));

    let introduced = pattern!(concat!(
        r"\b(?:avec|with)\s+(", name!(), r"(?:(?:\s+|\s*,\s*|\s+(?:et|and)\s+)", name!(), ")*)"
    ));
    let introduced = introduced.captures(story).and_then(|found| found.get(1)).map_or("", |names| names.as_str());
    let introduced = pattern!(r"\s*(?:,|\b(?:et|and)\b)\s*").split(introduced).map(str::trim);
    let is_name = |name: &&str| {
        let key = search_key(name);
        name.chars().count() >= 2
            && !matches!(key.as_str(), "le" | "la" | "les" | "mon" | "ma" | "mes" | "notre" | "nos" | "the" | "my" | "our")
    };

    let mut seen = HashSet::new();
    let everyone = known.chain(introduced.filter(is_name));
    everyone.filter(|name| seen.insert(search_key(name))).map(str::to_string).collect()
}

/// The places after words such as "à" or "devant le".
fn places_said(story: &str) -> Vec<&str> {
    let pattern = pattern!(concat!(
        r"(?:^|\s)(?:devant\s+l[ea]|dans\s+l[ea]|aux?|à|a|À|chez|in|at|near)\s+",
        r"([A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'’\- ]{2,48}?)",
        r"(?:\s+(?:à|a|aux?|avec|with|en|in|at|pendant|durant|le|on)(?:\s|$)|[,.!?]|$)"
    ));
    let mut found = Vec::new();
    let mut from = 0;
    while let Some(place) = pattern.captures_at(story, from).and_then(|captures| captures.get(1)) {
        found.push(place.as_str().trim());
        // The word that ends a place can begin the next one.
        from = place.end();
    }
    found
}

fn place_in(story: &str, people: &[String]) -> (Option<PlaceSuggestionDTO>, Option<String>) {
    let said = places_said(story);
    let is_venue = |name: &&&str| {
        let key = search_key(name);
        let first = key.split([' ', '-', '\'', '’']).next().unwrap_or_default();
        matches!(
            first,
            "musee" | "parc" | "eglise" | "chateau" | "hotel" | "plage" | "mont" | "lac" | "museum" | "park"
                | "church" | "lake" | "beach"
        )
    };
    let town = said.iter().rev().find_map(|name| town_named(name)).or_else(|| {
        // A town can also be said without any of these words.
        let names = pattern!(r"[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ'-]{2,}").find_iter(story).map(|name| name.as_str());
        let is_person = |name: &str| people.iter().any(|person| search_key(person) == search_key(name));
        names.filter(|name| !is_person(name)).find_map(town_named)
    });
    let is_town = |name: &str| town.as_ref().is_some_and(|town| search_key(&town.city) == search_key(name));
    let venue = said.iter().filter(|name| !is_town(name)).rfind(is_venue).map(|name| name.to_string());
    match (town, venue) {
        (Some(town), Some(venue)) => {
            let label = format!("{venue}, {}", town.city);
            (Some(PlaceSuggestionDTO { label: label.clone(), sublocation: Some(venue), ..town }), Some(label))
        }
        (Some(town), None) => (Some(town.clone()), Some(town.label)),
        (None, Some(venue)) => (None, Some(venue)),
        (None, None) => (None, said.first().map(|name| name.to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(text: &str, known: &[&str]) -> SpokenStory {
        let known: Vec<String> = known.iter().map(|name| name.to_string()).collect();
        SpokenStory::read(text, &known, "fr")
    }

    #[test]
    fn sorts_what_is_said_into_the_fields() {
        let story = read(
            "c'était en juillet 1978 devant le Musée des beaux-arts à Montréal avec Jeanne et Paul",
            &["Grand-Papa"],
        );
        assert_eq!(story.date_text.as_deref(), Some("Juillet 1978"));
        let place = story.place.unwrap();
        assert_eq!((place.city.as_str(), place.sublocation.as_deref()), ("Montréal", Some("Musée des beaux-arts")));
        assert_eq!(place.latitude, Some(45.5017));
        assert_eq!(story.place_text.as_deref(), Some("Musée des beaux-arts, Montréal"));
        assert_eq!(story.people, ["Jeanne", "Paul"]);
        assert!(story.story_text.starts_with("C'était en juillet 1978 devant"), "{}", story.story_text);
    }

    #[test]
    fn finds_known_people_anywhere() {
        let story = read("Été 1995 à Québec avec Papa et Marie", &["Papa"]);
        assert_eq!(story.date_text.as_deref(), Some("Été 1995"));
        assert_eq!(story.place.unwrap().city, "Québec");
        assert_eq!(story.people, ["Papa", "Marie"]);
        // "Léo" is not in "Léopold".
        assert_eq!(read("Ici, c'est grand-papa et Léopold", &["Léo", "Grand-Papa"]).people, ["Grand-Papa"]);
    }

    #[test]
    fn understands_the_dates_that_are_said() {
        for (said, date) in [
            ("C'était le 12 mai 1978 au matin", Some("12 mai 1978")),
            ("On July 4, 1976 we left", Some("4 juillet 1976")),
            ("L'été de 1962 au chalet", Some("Été 1962")),
            ("Autour de 1962, je pense", Some("Vers 1962")),
            ("Vers 1962", Some("Vers 1962")),
            ("Dans les années 60", Some("Années 1960")),
            ("En 1962", Some("1962")),
            ("Il y avait 2500 personnes", None),
            ("Hier", None),
        ] {
            assert_eq!(read(said, &[]).date_text.as_deref(), date, "{said}");
        }
    }

    #[test]
    fn keeps_a_place_that_it_does_not_know() {
        let story = read("On était chez Tante Rose avec Léo", &[]);
        assert_eq!((story.place, story.place_text.as_deref()), (None, Some("Tante Rose")));
        assert_eq!(read("Une belle journée", &[]).place_text, None);
        assert_eq!(read("  ", &["Papa"]), SpokenStory::default());
    }

    #[test]
    fn completes_what_the_photo_already_says() {
        let about = |caption: &str, people: &[&str], said: &str| {
            let story = read(said, people);
            let people = people.iter().map(|name| name.to_string()).collect();
            story.completing(&KnownDetails { people, caption: caption.into() })
        };
        // Saving replaces the list of people: nobody who was there can leave it.
        let story = about("Noël chez Mamie", &["Marie", "Léo"], "C'était avec Léo et Paul. Il neigeait.");
        assert_eq!(story.people, ["Marie", "Léo", "Paul"]);
        assert_eq!(
            story.completed_caption.as_deref(),
            Some("Noël chez Mamie. C'était avec Léo et Paul. Il neigeait.")
        );
        // What is already written is not written twice.
        let story = about("Il neigeait.", &["Marie"], "Il neigeait. On a mangé dehors.");
        assert_eq!(story.completed_caption, None);
        let story = about("Noël. Il neigeait fort.", &["Marie"], "Il neigeait fort. On a mangé dehors.");
        assert_eq!(story.completed_caption.as_deref(), Some("Noël. Il neigeait fort. On a mangé dehors."));
        // Nobody was named: the list of the photo does not change.
        assert!(story.people.is_empty());
        assert_eq!(about("Noël. Il neigeait.", &[], "Il neigeait").completed_caption.as_deref(), Some("Noël. Il neigeait."));
        assert_eq!(about("", &["Marie"], "Une belle journée").completed_caption, None);
        assert_eq!(about("Noël", &["Marie"], " "), SpokenStory::default());
    }
}
