//! Makes the questionnaires for the family, and finds the photos that their answers are about.

use super::family_answers::{current_name, spelled, AnswerDraft};
use super::find_photo::Wanted;
use super::{iso_now, now_ms, Problem, RuleBook};
use crate::metadata::{FaceRegion, MediaMetadataDTO};
use crate::naming::MediaKind;
use crate::photo_index::unnamed_regions;
use crate::questionnaire::{
    key_of, photos_of_key, pictures, read_answers, Answers, Labels, Question, Questionnaire, Sheet,
    SheetPhoto, MAX_ASKED, MAX_FACES, MAX_PHOTOS,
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
    /// The names that the person already uses.
    #[serde(default)]
    pub known_people: Vec<String>,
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
    /// Answers about photos that are not in the watched folders.
    pub missing_count: usize,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AnsweredPhoto {
    pub number: usize,
    pub photo: MediaMetadataDTO,
    /// All the faces of the question. Those without an answer have no name.
    pub faces: Vec<FaceRegion>,
    /// The names that the photo already gives to these faces.
    pub current_names: Vec<String>,
    pub others: String,
    pub when: String,
    pub place: String,
    pub story: String,
    /// What Verso proposes to write.
    pub draft: AnswerDraft,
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
        if asked > MAX_ASKED {
            return Err(self.in_language(&Problem::TooManyQuestions { most: MAX_ASKED }));
        }
        let mut items = self.read_photos(&request.file_paths);
        items.retain(|item| item.media_kind == MediaKind::Photo && !item.is_cloud_evicted);
        let mut written = WrittenQuestionnaire::default();
        let parts = items.chunks(MAX_PHOTOS);
        let count = parts.len();
        for (index, part) in parts.enumerate() {
            let part_of = (count > 1).then_some((index + 1, count));
            written.photo_count += self.write_part(request, part, part_of, folder, &mut written.files)?;
        }
        if written.photo_count == 0 {
            return Err(self.in_language(&Problem::NoPhotoToAsk));
        }
        written.skipped_count = asked - written.photo_count;
        Ok(written)
    }

    /// Writes one questionnaire. Returns how many of its photos could be opened.
    fn write_part(
        &self,
        request: &NewQuestionnaire,
        items: &[MediaMetadataDTO],
        part_of: Option<(usize, usize)>,
        folder: &Path,
        files: &mut Vec<PathBuf>,
    ) -> Result<usize, String> {
        let paths: Vec<PathBuf> = items.iter().map(|item| PathBuf::from(&item.file_path)).collect();
        let pictures = pictures(&paths);
        let mut unnamed = unnamed_regions(&self.library.index, items)?;
        let mut questions = Vec::new();
        let mut photos = Vec::new();
        for (item, picture) in items.iter().zip(pictures) {
            let Some(picture) = picture else { continue };
            let mut faces = unnamed.remove(&item.file_path).unwrap_or_default();
            faces.truncate(MAX_FACES);
            questions.push(Question {
                path: item.file_path.clone().into(),
                taken: item.capture_date_raw.clone(),
                look: picture.look,
                faces: faces.clone(),
            });
            photos.push(SheetPhoto { picture, faces, known_people: item.everyone() });
        }
        if photos.is_empty() {
            return Ok(0);
        }

        let labels = Labels::of(&self.read(|state| state.ui_language.clone()));
        let code = self.questionnaires.new_code(now_ms());
        let sheet = Sheet { labels, code: code.clone(), key: key_of(&questions), photos };
        // No question mark: Windows refuses it in a name.
        let title = labels.title.trim_end_matches([' ', '?']);
        let part = part_of.map(|(number, count)| format!(" {number}-{count}")).unwrap_or_default();
        let stem = format!("{title}{part} - {code}");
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
        Ok(photo_count)
    }

    pub fn read_questionnaire(&self, source: &AnswerSource) -> Result<AnsweredQuestionnaire, String> {
        let mut is_typed = source.code.is_some();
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
        let is_empty = !is_typed && answers.is_empty();
        let mut questionnaire = match self.questionnaires.find(&answers.code) {
            Some(_) if is_empty => return Err(self.in_language(&Problem::NoAnswers { name })),
            Some(known) => known,
            None => match self.learn_questionnaire(&answers)? {
                Some(learned) => {
                    // An empty one is now known here, to type or to paste its answers.
                    is_typed |= is_empty;
                    learned
                }
                None if is_empty => return Err(self.in_language(&Problem::NoAnswers { name })),
                None => {
                    return Err(self.in_language(&Problem::UnknownQuestionnaire { code: answers.code }));
                }
            },
        };
        let is_answered = |index: usize| is_typed || answers.photos.contains_key(&(index + 1));
        self.find_questions(&mut questionnaire, is_answered)?;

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
        let paths: Vec<PathBuf> =
            paths.filter(|path| path.is_absolute() && path.exists()).collect();
        let items = self.read_photos(&paths).into_iter();
        let mut items: HashMap<_, _> =
            items.map(|item| (PathBuf::from(&item.file_path), item)).collect();
        let answered_count = answered.len();
        let photos: Vec<AnsweredPhoto> = answered
            .into_iter()
            .filter_map(|(number, question, answer)| {
                let photo = items.remove(&question.path)?;
                let named = |(index, face): (usize, FaceRegion)| {
                    let name = answer.faces.get(&(index + 1)).map_or("", String::as_str);
                    FaceRegion { name: spelled(name, &source.known_people), ..face }
                };
                let faces: Vec<_> = question.faces.into_iter().enumerate().map(named).collect();
                Some(AnsweredPhoto {
                    number,
                    draft: AnswerDraft::new(&photo, &faces, &answer, &source.known_people),
                    current_names: faces.iter().map(|face| current_name(&photo, face)).collect(),
                    photo,
                    faces,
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

    /// Another computer made this questionnaire. Its key says what the photos look like.
    fn learn_questionnaire(&self, answers: &Answers) -> Result<Option<Questionnaire>, String> {
        let code = &answers.code;
        let is_code = (1..=16).contains(&code.len()) && code.bytes().all(|b| b.is_ascii_alphanumeric());
        let Some(photos) = photos_of_key(&answers.key).filter(|_| is_code) else {
            return Ok(None);
        };
        let learned = Questionnaire { code: code.clone(), created_at: iso_now(), photos };
        self.questionnaires
            .add(learned.clone())
            .map_err(|detail| self.in_language(&Problem::NotSaved { detail }))?;
        Ok(Some(learned))
    }

    /// Looks for the photos that are not at their place, and remembers where they are.
    fn find_questions(
        &self,
        questionnaire: &mut Questionnaire,
        is_answered: impl Fn(usize) -> bool,
    ) -> Result<(), String> {
        let photos = questionnaire.photos.iter_mut().enumerate();
        let lost = photos.filter(|(index, photo)| is_answered(*index) && !photo.is_found());
        let mut lost: Vec<&mut Question> = lost.map(|(_, photo)| photo).collect();
        let wanted: Vec<Wanted> = lost
            .iter()
            .map(|photo| Wanted {
                name: name_of(&photo.path),
                taken: photo.taken.clone(),
                look: photo.look,
            })
            .collect();
        let found = self.find_photos(&wanted)?;
        if found.iter().all(Option::is_none) {
            return Ok(());
        }
        for (photo, path) in lost.iter_mut().zip(found) {
            if let Some(path) = path {
                photo.path = path;
            }
        }
        // Without it, Verso only looks for them again the next time.
        let _ = self.questionnaires.place(&questionnaire.code, &questionnaire.photos);
        Ok(())
    }

    pub(super) fn read_photos(&self, paths: &[PathBuf]) -> Vec<MediaMetadataDTO> {
        self.library.read(paths.iter().map(|path| (path.clone(), String::new())).collect())
    }
}
