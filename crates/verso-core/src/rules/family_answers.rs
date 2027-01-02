//! Puts the answers of the family beside what the photos already say.
//!
//! An answer never replaces what a photo says, unless the person asks for it.

use crate::metadata::{FaceRegion, MediaMetadataDTO, MediaMetadataPatch};
use crate::naming::search_key;
use crate::photo_index::is_same_region;
use crate::questionnaire::{Labels, PhotoAnswer};
use crate::suggestions::TypedDate;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// What to write in a photo. The person corrects it first. Empty texts change nothing.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct AnswerDraft {
    /// The names of the faces, in the order of the question.
    pub faces: Vec<String>,
    pub others: String,
    pub when: String,
    pub place: String,
    pub story: String,
}

#[derive(Debug, Deserialize)]
pub struct ReviewedAnswers {
    photos: Vec<ReviewedPhoto>,
}

#[derive(Debug, Deserialize)]
struct ReviewedPhoto {
    photo: MediaMetadataDTO,
    faces: Vec<FaceRegion>,
    draft: AnswerDraft,
}

#[derive(Debug, Serialize)]
pub struct AnswerEffect {
    /// What Verso understands of the date. Without one, the words go in the caption.
    date: Option<TypedDate>,
    /// `None` when the answers add nothing.
    patch: Option<MediaMetadataPatch>,
}

/// The name that the photo already gives to this face.
pub fn current_name(photo: &MediaMetadataDTO, face: &FaceRegion) -> String {
    let mut named = photo.face_regions.iter().filter(|region| !region.name.trim().is_empty());
    named.find(|region| is_same_region(region, face)).map_or_else(String::new, |r| r.name.trim().into())
}

/// The spelling that the person already uses for someone.
pub fn spelled(name: &str, known_people: &[String]) -> String {
    let key = search_key(name.trim());
    let known = known_people.iter().find(|known| search_key(known.trim()) == key);
    known.map_or_else(|| name.trim().to_string(), Clone::clone)
}

impl AnswerDraft {
    /// `faces` already have the names of the answer.
    pub fn new(
        photo: &MediaMetadataDTO,
        faces: &[FaceRegion],
        answer: &PhotoAnswer,
        known_people: &[String],
    ) -> Self {
        let unless = |is_known: bool, text: &str| if is_known { String::new() } else { text.to_string() };
        let has_date = photo.capture_date_raw.as_ref().is_some_and(|date| !date.trim().is_empty());
        let has_place = photo.gps.is_some() || !photo.place_names().is_empty();
        let faces = faces.iter().map(|face| unless(!current_name(photo, face).is_empty(), &face.name));
        let others = list_of_names(&answer.others).into_iter().map(|name| spelled(&name, known_people));
        Self {
            faces: faces.collect(),
            others: others.collect::<Vec<_>>().join(", "),
            when: unless(has_date, &answer.when),
            place: unless(has_place, &answer.place),
            story: answer.story.clone(),
        }
    }
}

impl ReviewedAnswers {
    /// What each photo would receive, in the same order.
    pub fn effects(self, language: &str) -> Vec<AnswerEffect> {
        self.photos.into_iter().map(|reviewed| reviewed.effect(language)).collect()
    }
}

impl ReviewedPhoto {
    fn effect(self, language: &str) -> AnswerEffect {
        let Self { photo, faces, draft } = self;
        let (when, place, story) = (draft.when.trim(), draft.place.trim(), draft.story.trim());
        let date = TypedDate::typed(when, language);
        let caption = photo.caption.as_deref().unwrap_or_default();
        let mut added_captions = vec![story.to_string()];
        if date.is_none() && !when.is_empty() {
            // "The year of the ice storm" is no date for a computer, but it says a lot.
            let labels = Labels::of(language);
            added_captions.push(format!("{}{} {when}", labels.when, labels.colon));
        }
        added_captions.retain(|text| !text.is_empty() && !caption.contains(text.as_str()));

        let mut people = photo.everyone();
        let mut known: HashSet<String> = people.iter().map(|name| search_key(name)).collect();
        let already = people.len();
        people.extend(list_of_names(&draft.others).into_iter().filter(|name| known.insert(search_key(name))));
        let named: Vec<FaceRegion> = faces
            .into_iter()
            .zip(&draft.faces)
            .filter(|(_, name)| !name.trim().is_empty())
            .map(|(face, name)| FaceRegion { name: name.trim().into(), ..face })
            .collect();

        let adds_people = people.len() > already;
        let adds_something = adds_people
            || date.is_some()
            || !place.is_empty()
            || !added_captions.is_empty()
            || !named.is_empty();
        let patch = adds_something.then(|| MediaMetadataPatch {
            date_text: date.is_some().then(|| when.to_string()),
            place_text: (!place.is_empty()).then(|| place.to_string()),
            people: adds_people.then_some(people),
            added_captions,
            added_face_regions: (!named.is_empty()).then_some(named),
            ..MediaMetadataPatch::default()
        });
        AnswerEffect { date, patch }
    }
}

/// "Léo, Anne et Paul", as separate names.
fn list_of_names(text: &str) -> Vec<String> {
    let mut names = Vec::new();
    for part in text.split([',', ';', '\n']) {
        let words: Vec<&str> = part.split_whitespace().collect();
        let is_and = |word: &&str| ["et", "and", "&"].contains(&word.to_lowercase().as_str());
        names.extend(words.split(is_and).filter(|name| !name.is_empty()).map(|name| name.join(" ")));
    }
    names
}

#[cfg(test)]
mod tests {
    use super::*;

    fn face(id: &str, name: &str, x: f64) -> FaceRegion {
        let (id, name) = (id.to_string(), name.to_string());
        FaceRegion { id, name, x, y: 0.2, width: 0.1, height: 0.1, source: "model".into() }
    }

    fn answer(others: &str, when: &str, place: &str, story: &str) -> PhotoAnswer {
        let [others, when, place, story] = [others, when, place, story].map(str::to_string);
        PhotoAnswer { others, when, place, story, ..PhotoAnswer::default() }
    }

    fn patch(
        photo: &MediaMetadataDTO,
        faces: Vec<FaceRegion>,
        answer: &PhotoAnswer,
        known: &[String],
    ) -> Option<MediaMetadataPatch> {
        let draft = AnswerDraft::new(photo, &faces, answer, known);
        ReviewedPhoto { photo: photo.clone(), faces, draft }.effect("fr").patch
    }

    #[test]
    fn a_photo_that_says_nothing_receives_everything() {
        let known = ["Anne Côté".to_string()];
        let faces = vec![face("f1", &spelled("Paul", &known), 0.1), face("f2", "", 0.7)];
        let answer = answer("Léo; anne cote et Jean", "été 1962", "Percé, Québec", "Au bord de l'eau.");
        let patch = patch(&MediaMetadataDTO::default(), faces, &answer, &known).unwrap();
        let named = patch.added_face_regions.unwrap();
        assert_eq!(named.iter().map(|face| (&*face.id, &*face.name)).collect::<Vec<_>>(), [("f1", "Paul")]);
        assert_eq!(patch.people.unwrap(), ["Léo", "Anne Côté", "Jean"]);
        assert_eq!(patch.date_text.as_deref(), Some("été 1962"));
        assert_eq!(patch.place_text.as_deref(), Some("Percé, Québec"));
        assert_eq!(patch.added_captions, ["Au bord de l'eau."]);
    }

    #[test]
    fn an_answer_replaces_nothing_by_itself_and_adds_nothing_twice() {
        let photo = MediaMetadataDTO {
            capture_date_raw: Some("1965:01:01 12:00:00".into()),
            city: Some("Gaspé".into()),
            caption: Some("Au lac.".into()),
            people: vec!["Léo".into()],
            face_regions: vec![face("old", "Paul", 0.1)],
            ..MediaMetadataDTO::default()
        };
        let faces = || vec![face("f1", "Pierre", 0.1)];
        assert!(patch(&photo, faces(), &answer("léo", "1962", "Percé", "Au lac."), &[]).is_none());
        let patch = patch(&photo, faces(), &answer("léo & Zoé", "1962", "Percé", "Il pleuvait."), &[]).unwrap();
        assert_eq!(patch.people.unwrap(), ["Léo", "Paul", "Zoé"]);
        assert_eq!(patch.added_captions, ["Il pleuvait."]);
        assert!(patch.date_text.is_none() && patch.place_text.is_none() && patch.added_face_regions.is_none());
    }

    #[test]
    fn words_that_are_no_date_join_the_story() {
        let answer = answer("", "l'année du verglas", "", "");
        let patch = patch(&MediaMetadataDTO::default(), Vec::new(), &answer, &[]).unwrap();
        assert_eq!(patch.added_captions, ["Quand\u{a0}: l'année du verglas"]);
        assert!(patch.date_text.is_none());
    }
}
