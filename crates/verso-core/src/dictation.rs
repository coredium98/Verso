//! Writes what a person says, for the systems that have no dictation of their own.
//!
//! TinyASR does the work, on this computer only. `third-party/tinyasr` has its code, and
//! `scripts/fetch-local-models.mjs` fetches its models.

use crate::local_models::bundled_folders;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use tinyasr::{Event, Models, Options, Session, Transcription, Word, DEFAULT_BEAM, DEFAULT_CONTEXT_SCORE};

/// Sounds are given at this rate, on one channel, from -1 to 1.
pub const SAMPLE_RATE: u32 = tinyasr::SAMPLE_RATE;

const VOICE_FINDER: &str = "silero_vad.onnx";

/// The names of the archive help to spell what is said. With too many, any word starts to look like one.
const MOST_NAMES: usize = 200;

/// Receives the text so far, each time that it changes.
pub type TextListener = Box<dyn Fn(&str) + Send>;

/// Listens to one person, until `finish`.
pub struct Dictation {
    sounds: Sender<Vec<f32>>,
    is_over: Arc<AtomicBool>,
    worker: JoinHandle<Result<String, String>>,
}

fn model_of(language: &str) -> (&'static str, &'static str) {
    if language == "en" { ("en", "dictation-en.tzf") } else { ("fr", "dictation-fr.tzf") }
}

fn folder_with(model: &str) -> Option<PathBuf> {
    bundled_folders().into_iter().find(|folder| folder.join(model).is_file() && folder.join(VOICE_FINDER).is_file())
}

impl Dictation {
    /// `names` are the people and the places that the person can talk about.
    pub fn start(language: &str, names: Vec<String>, on_text: TextListener) -> Result<Self, String> {
        let (language, model) = model_of(language);
        let folder = folder_with(model).ok_or("the dictation did not come with this copy of Verso")?;
        let (sounds, heard) = channel::<Vec<f32>>();
        let is_over = Arc::new(AtomicBool::new(false));
        let is_last_part = Arc::clone(&is_over);
        let listen = move || {
            // The sounds wait in the channel while the models open.
            let mut models = Models::load_file(folder.join(model), folder.join(VOICE_FINDER))?;
            // Half of the processor stays free for the person.
            let cores = thread::available_parallelism().map_or(1, usize::from);
            models.set_threads((cores / 2).clamp(1, 4));
            let names: Vec<&str> = names.iter().map(|name| name.trim()).filter(|name| !name.is_empty()).take(MOST_NAMES).collect();

            let mut live = Session::new(&models, language, Options::default())?;
            live.set_context_phrases(&names, DEFAULT_CONTEXT_SCORE);
            let (mut all, mut said, mut shown) = (Vec::new(), Vec::new(), String::new());
            for sound in heard {
                // Nobody reads the live text anymore: on a slow computer, the end comes sooner.
                if is_last_part.load(Ordering::Relaxed) {
                    all.extend(sound);
                    continue;
                }
                let mut open = None;
                for event in live.push(&sound) {
                    match event {
                        Event::Commit(words) => {
                            said.extend(words);
                            open = Some(Vec::new());
                        }
                        Event::Replace(words) => said = words,
                        Event::Partial { open: words, tail } => open = Some([words, tail].concat()),
                        Event::Eou { .. } => {}
                    }
                }
                all.extend(sound);
                let Some(open) = open else { continue };
                let text = written(said.iter().chain(&open));
                if text != shown {
                    on_text(&text);
                    shown = text;
                }
            }
            drop(live);

            // Once everything is known, a second reading makes fewer mistakes than the live one.
            let mut reading = Transcription::new(&models, language, DEFAULT_BEAM)?;
            reading.set_context_phrases(&names, DEFAULT_CONTEXT_SCORE);
            reading.push(&all);
            reading.finish();
            let words: Vec<Word> = reading.flatten().collect();
            Ok(written(&words))
        };
        let worker = thread::Builder::new().name("verso-dictation".into()).spawn(listen);
        Ok(Self { sounds, is_over, worker: worker.map_err(|error| error.to_string())? })
    }

    /// Where the sounds of the microphone go.
    pub fn sounds(&self) -> Sender<Vec<f32>> {
        self.sounds.clone()
    }

    /// The whole text. Every other sender must be gone by then.
    pub fn finish(self) -> Result<String, String> {
        self.is_over.store(true, Ordering::Relaxed);
        drop(self.sounds);
        self.worker.join().map_err(|_| "the dictation stopped by accident".to_string())?
    }
}

/// The words as a sentence. "..." only tells that the person was cut off.
fn written<'a>(words: impl IntoIterator<Item = &'a Word>) -> String {
    let mut text = String::new();
    for word in words {
        if !text.is_empty() && !word.join {
            text.push(' ');
        }
        text.push_str(&word.text);
    }
    text.trim().trim_end_matches("...").to_string()
}
