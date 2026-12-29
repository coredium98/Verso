//! Makes the questionnaires for the family, and finds the photos that their answers are about.

use super::{iso_now, now_ms, Problem, RuleBook};
use crate::metadata::{FaceRegion, MediaMetadataDTO};
use crate::naming::MediaKind;
use crate::photo_index::unnamed_regions;
use crate::questionnaire::{
    pictures, read_answers, Answers, Labels, Question, Questionnaire, Sheet, SheetPhoto, MAX_FACES,
    MAX_PHOTOS,
};
use crate::safe_file::free_path;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewQuestionnaire {
    pub file_paths: Vec<PathBuf>,
    /// A page to fill in a browser.
    #[serde(default)]
    pub page: bool,
    /// A PDF to print, or to fill on screen.
    #[serde(default)]
    pub pdf: bool,
    /// Copies that the Mac app made of the photos, since only macOS opens some formats.
    #[serde(default)]
    pub pictures: HashMap<PathBuf, PathBuf>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WrittenQuestionnaire {
    /// Empty when the person chose no folder.
    pub files: Vec<PathBuf>,
    pub photo_count: usize,
    /// Photos that could not be opened, or that are only in the cloud.
    pub skipped_count: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestionnaireSummary {
    pub code: String,
    pub created_at: String,
    pub photo_count: usize,
}

/// Where the answers are.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnswerSource {
    pub file_path: Option<PathBuf>,
    /// What someone wrote in a message.
    pub text: Option<String>,
    /// No answer yet: the person types what they read on paper.
    pub code: Option<String>,
}

impl AnswerSource {
    pub fn is_missing(&self) -> bool {
        self.file_path.is_none() && self.text.is_none() && self.code.is_none()
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnsweredQuestionnaire {
    pub code: String,
    pub from: String,
    pub photos: Vec<AnsweredPhoto>,
    /// Answers about photos that are not there anymore.
    pub missing_count: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnsweredPhoto {
    pub number: usize,
    pub photo: MediaMetadataDTO,
    /// All the faces of the question. Those without an answer have no name.
    pub faces: Vec<FaceRegion>,
    pub others: String,
    pub when: String,
    pub place: String,
    pub story: String,
}

fn name_of(file: &Path) -> String {
    file.file_name().unwrap_or_default().to_string_lossy().into_owned()
}

impl RuleBook {
    pub fn questionnaires(&self) -> Vec<QuestionnaireSummary> {
        let all = self.questionnaires.all().into_iter();
        all.map(|Questionnaire { code, created_at, photos }| QuestionnaireSummary {
            code,
            created_at,
            photo_count: photos.len(),
        })
        .collect()
    }

    pub fn write_questionnaire(
        &self,
        request: &NewQuestionnaire,
        folder: &Path,
    ) -> Result<WrittenQuestionnaire, String> {
        let asked = request.file_paths.len();
        if asked > MAX_PHOTOS {
            return Err(self.in_language(&Problem::TooManyQuestions { most: MAX_PHOTOS }));
        }
        let mut items = self.read_photos(&request.file_paths);
        items.retain(|item| item.media_kind == MediaKind::Photo && !item.is_cloud_evicted);
        let picture_of = |item: &MediaMetadataDTO| {
            let path = PathBuf::from(&item.file_path);
            request.pictures.get(&path).cloned().unwrap_or(path)
        };
        let pictures = pictures(&items.iter().map(picture_of).collect::<Vec<_>>());
        let mut unnamed = unnamed_regions(&self.library.index, &items)?;
        let mut questions = Vec::new();
        let mut photos = Vec::new();
        for (item, picture) in items.iter().zip(pictures) {
            let Some(picture) = picture else { continue };
            let mut faces = unnamed.remove(&item.file_path).unwrap_or_default();
            faces.truncate(MAX_FACES);
            questions.push(Question { path: item.file_path.clone().into(), faces: faces.clone() });
            photos.push(SheetPhoto { picture, faces, known_people: people_of(item) });
        }
        if photos.is_empty() {
            return Err(self.in_language(&Problem::NoPhotoToAsk));
        }

        let labels = Labels::of(&self.read(|state| state.ui_language.clone()));
        let code = self.questionnaires.new_code(now_ms());
        let sheet = Sheet { labels, code: code.clone(), photos };
        // No question mark: Windows refuses it in a name.
        let stem = format!("{} - {code}", labels.title.trim_end_matches([' ', '?']));
        let mut files = Vec::new();
        let mut save = |extension: &str, content: &[u8]| {
            let file = free_path(folder, &stem, extension);
            let problem = |detail| Problem::NotWritten { name: name_of(&file), detail };
            fs::write(&file, content).map_err(|e| self.in_language(&problem(e.to_string())))?;
            files.push(file);
            Ok::<_, String>(())
        };
        if request.page {
            save("html", sheet.page().as_bytes())?;
        }
        if request.pdf {
            save("pdf", &sheet.pdf()?)?;
        }
        let photo_count = questions.len();
        let created_at = iso_now();
        let made = Questionnaire { code, created_at, photos: questions };
        self.questionnaires
            .add(made)
            .map_err(|detail| self.in_language(&Problem::NotSaved { detail }))?;
        Ok(WrittenQuestionnaire { files, photo_count, skipped_count: asked - photo_count })
    }

    pub fn read_questionnaire(&self, source: &AnswerSource) -> Result<AnsweredQuestionnaire, String> {
        let is_typed = source.code.is_some();
        let mut name = String::new();
        let answers = if let Some(code) = &source.code {
            Answers { code: code.clone(), ..Answers::default() }
        } else if let Some(file) = &source.file_path {
            name = name_of(file);
            let problem = |detail| Problem::NotRead { name: name.clone(), detail };
            read_answers(file).map_err(|e| self.in_language(&problem(e.to_string())))?
        } else {
            Answers::from_text(source.text.as_deref().unwrap_or_default())
        };
        if !is_typed && answers.is_empty() {
            return Err(self.in_language(&Problem::NoAnswers { name }));
        }
        let Some(questionnaire) = self.questionnaires.find(&answers.code) else {
            return Err(self.in_language(&Problem::UnknownQuestionnaire { code: answers.code }));
        };

        let questions = questionnaire.photos.into_iter().enumerate();
        let answered: Vec<_> = questions
            .map(|(index, question)| (index + 1, question))
            .filter_map(|(number, question)| {
                let answer = answers.photos.get(&number).cloned();
                let answer = answer.or_else(|| is_typed.then(Default::default))?;
                Some((number, question, answer))
            })
            .collect();
        let paths = answered.iter().map(|(_, question, _)| question.path.clone());
        let paths: Vec<PathBuf> = paths.filter(|path| path.exists()).collect();
        let items = self.read_photos(&paths).into_iter();
        let mut items: HashMap<_, _> =
            items.map(|item| (PathBuf::from(&item.file_path), item)).collect();
        let answered_count = answered.len();
        let photos: Vec<AnsweredPhoto> = answered
            .into_iter()
            .filter_map(|(number, question, answer)| {
                let photo = items.remove(&question.path)?;
                let named = |(index, face): (usize, FaceRegion)| FaceRegion {
                    name: answer.faces.get(&(index + 1)).cloned().unwrap_or_default(),
                    ..face
                };
                Some(AnsweredPhoto {
                    number,
                    photo,
                    faces: question.faces.into_iter().enumerate().map(named).collect(),
                    others: answer.others,
                    when: answer.when,
                    place: answer.place,
                    story: answer.story,
                })
            })
            .collect();
        Ok(AnsweredQuestionnaire {
            code: questionnaire.code,
            from: answers.from,
            missing_count: answered_count - photos.len(),
            photos,
        })
    }

    fn read_photos(&self, paths: &[PathBuf]) -> Vec<MediaMetadataDTO> {
        self.library.read(paths.iter().map(|path| (path.clone(), String::new())).collect())
    }
}

fn people_of(item: &MediaMetadataDTO) -> Vec<String> {
    let faces = item.face_regions.iter().map(|face| &face.name);
    let mut people: Vec<String> = Vec::new();
    for name in item.people.iter().chain(faces).map(|name| name.trim()) {
        if !name.is_empty() && !people.iter().any(|known| known.eq_ignore_ascii_case(name)) {
            people.push(name.to_string());
        }
    }
    people
}
