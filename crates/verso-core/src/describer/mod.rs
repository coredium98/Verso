//! Describes a photo in a sentence, with an open model that runs on this computer.
//!
//! The program that runs the model comes with the app (`scripts/fetch-describer.mjs`). The model
//! takes 3.4 GB: it is only downloaded when the person asks for it.

mod caption;
mod disk_space;
mod download;
mod engine;

#[cfg(test)]
mod tests;

pub use caption::Facts;

use crate::local_models::lock;
use crate::rules::Problem;
use crate::thumbnails::open_upright;
use download::{Download, Interruption, ModelFile};
use engine::Engine;
use image::codecs::jpeg::JpegEncoder;
use image::DynamicImage;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};

macro_rules! model_file {
    ($name:literal, $size:literal, $sha256:literal) => {
        ModelFile {
            name: $name,
            url: concat!(
                "https://huggingface.co/ggml-org/Qwen3.5-4B-GGUF/resolve/",
                "8d43d974efc48399cb58957ad49c8b26bf5a109c/",
                $name
            ),
            size: $size,
            sha256: $sha256,
        }
    };
}

const MODEL: ModelFile = model_file!(
    "Qwen3.5-4B-Q4_K_M.gguf",
    3_032_091_584,
    "217002fa8008ef4fc6d548353a3aebef055a96e6ff8e0e2c0953ef8254a89c14"
);
/// The part of the model that looks at pictures.
const EYES: ModelFile = model_file!(
    "mmproj-Qwen3.5-4B-Q8_0.gguf",
    366_894_560,
    "5a5ba634d46f9888599963bfc52194eadf099e1efdbee46d71957d911cf62654"
);
const FILES: [ModelFile; 2] = [EYES, MODEL];
const PICTURE: &str = "photo.jpg";
/// The model was measured with pictures of this size.
const LONGEST_SIDE: u32 = 1024;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DescriberStatus {
    /// Without the program that runs the model, there is nothing to offer.
    pub is_available: bool,
    pub is_installed: bool,
    pub size_bytes: u64,
    pub is_downloading: bool,
    /// What is already there. A download that was stopped goes on from here.
    pub downloaded_bytes: u64,
    /// Why the last download ended too early.
    pub problem: Option<String>,
}

#[derive(Default)]
struct State {
    download: Option<Arc<Download>>,
    problem: Option<Problem>,
}

pub struct Describer {
    /// The model, and nothing else.
    folder: Option<PathBuf>,
    engine: Option<Engine>,
    state: Mutex<State>,
    /// Held while the model works: two at once would take twice the memory.
    work: Mutex<()>,
    /// Grows with each request. Only the latest one continues.
    turn: AtomicU64,
}

impl Describer {
    /// `programs` are more folders where the program that runs the model can be.
    pub fn new(folder: Option<PathBuf>, programs: &[PathBuf]) -> Self {
        Self {
            folder,
            engine: Engine::locate(programs),
            state: Mutex::default(),
            work: Mutex::default(),
            turn: AtomicU64::new(0),
        }
    }

    pub fn status(&self, language: &str) -> DescriberStatus {
        let state = lock(&self.state);
        DescriberStatus {
            is_available: self.engine.is_some() && self.folder.is_some(),
            is_installed: self.installed().is_some(),
            size_bytes: FILES.iter().map(|file| file.size).sum(),
            is_downloading: state.download.is_some(),
            downloaded_bytes: self.downloaded(state.download.as_deref()),
            problem: state.problem.as_ref().map(|problem| problem.message(language)),
        }
    }

    fn downloaded(&self, download: Option<&Download>) -> u64 {
        let on_disk = |folder: &PathBuf| FILES.iter().map(|file| file.already_there(folder)).sum();
        download.map_or_else(|| self.folder.as_ref().map_or(0, on_disk), Download::done)
    }

    /// The folder of the model, once it is complete.
    fn installed(&self) -> Option<&Path> {
        let folder = self.folder.as_deref()?;
        FILES.iter().all(|file| file.is_in(folder)).then_some(folder)
    }

    /// Downloads the model in the background. Goes on from where it stopped the last time.
    pub fn start_download(self: &Arc<Self>) {
        let mut state = lock(&self.state);
        let Some(folder) = self.folder.clone().filter(|_| state.download.is_none()) else { return };
        if self.installed().is_some() {
            return;
        }
        let download = Arc::new(Download::default());
        *state = State { download: Some(Arc::clone(&download)), problem: None };
        drop(state);

        let describer = Arc::clone(self);
        std::thread::spawn(move || {
            let problem = match download.run(&folder, &FILES) {
                Ok(()) | Err(Interruption::Stopped) => None,
                Err(Interruption::NoSpace { missing }) => Some(Problem::NoSpaceForDescriber { missing }),
                Err(Interruption::Failed(detail)) => Some(Problem::DescriberNotDownloaded { detail }),
            };
            *lock(&describer.state) = State { download: None, problem };
        });
    }

    /// What is already there stays, for the next time.
    pub fn stop_download(&self) {
        if let Some(download) = &lock(&self.state).download {
            download.stop();
        }
    }

    /// Gives the space back.
    pub fn remove(&self) -> Result<(), Problem> {
        self.stop_download();
        self.stop();
        let _work = lock(&self.work);
        let Some(folder) = &self.folder else { return Ok(()) };
        lock(&self.state).problem = None;
        match fs::remove_dir_all(folder) {
            Err(error) if folder.exists() => Err(Problem::DescriberNotRemoved { detail: error.to_string() }),
            _ => Ok(()),
        }
    }

    /// A sentence about the photo. `None` when the person stopped it, or when the model keeps
    /// writing something that nobody told it.
    pub fn describe(&self, photo: &Path, facts: &Facts, language: &str) -> Result<Option<String>, Problem> {
        let turn = self.turn.fetch_add(1, Ordering::SeqCst) + 1;
        let is_stopped = || self.turn.load(Ordering::SeqCst) != turn;
        let failed = |detail: String| Problem::NotDescribed { detail };

        let _work = lock(&self.work);
        let (Some(engine), Some(folder)) = (&self.engine, self.installed()) else {
            return Err(Problem::DescriberMissing);
        };
        if is_stopped() {
            return Ok(None);
        }
        let name = || photo.file_name().unwrap_or_default().to_string_lossy().into_owned();
        let upright = open_upright(photo).ok_or_else(|| Problem::PhotoNotOpened { name: name() })?;
        let picture = Picture::of(upright, folder).map_err(failed)?;
        let mut refused = Vec::new();
        for _ in 0..2 {
            let question = facts.question(language, &refused);
            let Some(answer) = engine.ask(folder, &question, &is_stopped).map_err(failed)? else { break };
            let Some(caption) = caption::read(&answer) else { continue };
            let unknown = facts.unknown_words(&caption);
            if unknown.is_empty() {
                return Ok(Some(caption));
            }
            refused.extend(unknown);
        }
        drop(picture);
        Ok(None)
    }

    pub fn stop(&self) {
        self.turn.fetch_add(1, Ordering::SeqCst);
    }
}

/// A small copy of the photo, beside the model: this name has no accent, which the program could
/// misread on Windows.
struct Picture(PathBuf);

impl Picture {
    fn of(picture: DynamicImage, folder: &Path) -> Result<Self, String> {
        let is_large = picture.width().max(picture.height()) > LONGEST_SIDE;
        let small = if is_large { picture.thumbnail(LONGEST_SIDE, LONGEST_SIDE) } else { picture };
        let copy = Self(folder.join(PICTURE));
        let mut bytes = Vec::new();
        JpegEncoder::new_with_quality(&mut bytes, 90)
            .encode_image(&small.to_rgb8())
            .map_err(|error| error.to_string())?;
        fs::write(&copy.0, bytes).map_err(|error| error.to_string())?;
        Ok(copy)
    }
}

impl Drop for Picture {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}
