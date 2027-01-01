//! Telling the story of a photo aloud, for the Windows app. The Mac app listens by itself.

use super::request::Request;
use super::VersoDaemon;
use crate::microphone::MicrophoneError;
use crate::rules::{answer, Answer, Problem};
use crate::storyteller::StoryListener;
use serde::Serialize;
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToldStoryDTO {
    pub transcript: String,
    pub is_voice_kept: bool,
}

impl VersoDaemon {
    /// Receives the text while the person speaks.
    pub fn set_story_listener(&self, listener: StoryListener) {
        self.storyteller.set_listener(listener);
    }

    pub(super) fn story_command(&self, command: &str, request: Request) -> Option<Answer> {
        Some(match command {
            "startStory" => self.start_story(request).and_then(answer),
            "finishStory" => self.finish_story().and_then(answer),
            _ => return None,
        })
    }

    /// Returns whether the voice will stay beside the photo.
    fn start_story(&self, request: Request) -> Result<bool, String> {
        // A story that was not finished belongs to its own photo.
        self.finish_story()?;
        let (language, is_protected) =
            self.rules.read(|state| (state.ui_language.clone(), state.master_files_locked));
        // Nothing can be added beside protected originals.
        let photo = request.optional_text("filePath").filter(|_| !is_protected).map(PathBuf::from);
        self.storyteller.start(&language, request.list("names"), photo).map_err(|error| {
            let problem = match error {
                MicrophoneError::Missing => Problem::NoMicrophone,
                MicrophoneError::Refused => Problem::MicrophoneRefused,
                MicrophoneError::Other(detail) => Problem::NothingWritten { detail },
            };
            problem.message(&language)
        })
    }

    /// Stops listening, then keeps the voice. Empty when nobody was telling a story.
    pub fn finish_story(&self) -> Result<ToldStoryDTO, String> {
        let Some(story) = self.storyteller.finish() else {
            return Ok(ToldStoryDTO { transcript: String::new(), is_voice_kept: false });
        };
        let is_voice_kept = story.voice.is_some_and(|voice| match voice.recording {
            Ok(recording) => {
                let is_kept = self.rules.keep_voice(&voice.photo, &recording);
                if is_kept {
                    let _ = fs::remove_file(recording);
                }
                is_kept
            }
            Err((recording, detail)) => {
                self.rules.report_voice_not_kept(&voice.photo, &recording, detail);
                false
            }
        });
        match story.failure {
            Some(detail) => {
                let problem = Problem::NothingWritten { detail };
                Err(self.rules.read(|state| problem.message(&state.ui_language)))
            }
            None => Ok(ToldStoryDTO { transcript: story.transcript, is_voice_kept }),
        }
    }
}
