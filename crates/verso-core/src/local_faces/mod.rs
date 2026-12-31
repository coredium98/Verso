//! Finds the faces of a photo and tells people apart, for the systems that cannot do it themselves.
//!
//! YuNet finds the faces, then AuraFace turns each one into numbers that are close for the same
//! person. ONNX Runtime runs both. The three come with the app, see `scripts/fetch-local-models.mjs`.
//! `research/7-open-models` tells how they were chosen and where every value below comes from.

mod finder;
mod straighten;

use crate::grouping::l2_normalize;
use crate::local_models::{lock, open_model, run, start_runtime, text, Runtime, Slot};
use crate::photo_index::DetectedFace;
use finder::{find, FoundFace, LONGEST};
use image::imageops::{rotate270, rotate90, FilterType};
use image::{DynamicImage, RgbImage};
use ort::session::Session;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;
use straighten::{straighten, SIDE};

/// Change it with every change of the results, so that the photos are analyzed again.
pub const AURAFACE_ID: &str = "yunet-auraface-2";
pub const ARCFACE_ID: &str = "yunet-arcface-r100-int8-2";
/// The models could not be read. The photos are analyzed again once they can.
pub const NO_FACE_MODEL_ID: &str = "no-face-model-1";

/// A model that the person may add. Its license is not clear enough for Verso to share the file:
/// it is never in the repository, in the installers, or downloaded.
const OWN_FILE: &str = "arcfaceresnet100-11-int8.onnx";
const OWN_FILE_SIZE: u64 = 65_764_892;
const OWN_FILE_SHA256: &str = "c625ca68a422418c48aa84f73341337e0a92b111f327909005d1eec07c95f936";

/// Smaller faces, in pixels of the photo, are too blurred to tell people apart.
const SMALLEST_FACE: f64 = 40.0;

/// With less, a detail that looks like a face would turn photos that are fine.
const SURE_OF_THE_ROTATION: f32 = 0.8;

/// What Verso did with the model that the person added.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum OwnFile {
    Absent,
    Used,
    /// It has the right name, but it is another file or an incomplete one.
    Refused,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FaceModel {
    pub id: &'static str,
    pub own_file: OwnFile,
}

/// The model in use. Cheap to call: files are only read again when they change.
pub fn face_model() -> FaceModel {
    let own_file = own_file_state(own_file_path().as_deref());
    let id = match own_file {
        _ if start_runtime().is_err() => NO_FACE_MODEL_ID,
        OwnFile::Used => ARCFACE_ID,
        _ => AURAFACE_ID,
    };
    FaceModel { id, own_file }
}

/// The faces of an upright photo, from left to right, and the model that read them.
pub fn read_faces(img: &DynamicImage) -> Vec<DetectedFace> {
    let picture = img.to_rgb8();
    let read = with_engine(|engine| {
        let mut found = find(&mut engine.finder, &picture)?;
        found.retain(|face| face.width.min(face.height) >= SMALLEST_FACE);
        found.sort_by(|a, b| a.x.total_cmp(&b.x));
        found.iter().map(|face| engine.describe(&picture, face)).collect()
    });
    logged(read)
}

/// Degrees that put a photo upright, clockwise: 0, 90 or 270. It is told by the faces, whose mouth
/// is under the eyes and not beside them.
pub fn rotation_to_upright(img: &DynamicImage) -> i32 {
    let small = if img.width().max(img.height()) > LONGEST {
        img.resize(LONGEST, LONGEST, FilterType::Triangle).to_rgb8()
    } else {
        img.to_rgb8()
    };
    let answer = with_engine(|engine| {
        let mut surest_upright = |picture: &RgbImage| {
            let faces = find(&mut engine.finder, picture)?;
            let upright = faces.iter().filter(|face| face.is_upright()).map(|face| face.sure);
            Ok::<_, String>(upright.fold(0.0, f32::max))
        };
        let as_it_is = surest_upright(&small)?;
        let mut best = (0, as_it_is.max(SURE_OF_THE_ROTATION));
        for (degrees, turned) in [(90, rotate90(&small)), (270, rotate270(&small))] {
            let sure = surest_upright(&turned)?;
            if sure > best.1 {
                best = (degrees, sure);
            }
        }
        Ok(best.0)
    });
    answer.unwrap_or(0)
}

fn logged<T>(result: Result<Vec<T>, String>) -> Vec<T> {
    result.unwrap_or_else(|error| {
        eprintln!("The faces could not be read: {error}");
        Vec::new()
    })
}

struct Engine {
    model: &'static str,
    finder: Session,
    describer: Session,
}

impl Engine {
    fn open(model: &'static str) -> Result<Self, String> {
        let Runtime { folder, .. } = start_runtime()?;
        let describer = match model {
            ARCFACE_ID => own_file_path().ok_or("no folder for the settings")?,
            _ => folder.join("auraface.onnx"),
        };
        Ok(Self {
            model,
            finder: open_model(&folder.join("yunet.onnx"))?,
            describer: open_model(&describer)?,
        })
    }

    fn describe(&mut self, picture: &RgbImage, face: &FoundFace) -> Result<DetectedFace, String> {
        let mut pixels = straighten(picture, &face.points);
        if self.model != ARCFACE_ID {
            pixels.iter_mut().for_each(|value| *value = (*value - 127.5) / 127.5);
        }
        let side = SIDE as i64;
        let numbers = run(&mut self.describer, "data", [1, 3, side, side], &pixels, |answer| {
            let (_, numbers) = answer[0].try_extract_tensor::<f32>().map_err(text)?;
            Ok(l2_normalize(numbers))
        })?;
        let (width, height) = (f64::from(picture.width()), f64::from(picture.height()));
        let (left, right) = (face.x.max(0.0), (face.x + face.width).min(width));
        let (top, bottom) = (face.y.max(0.0), (face.y + face.height).min(height));
        // The middle of the face, like macOS and the regions saved in the photos (MWG-RS).
        Ok(DetectedFace {
            x: (left + right) / 2.0 / width,
            y: (top + bottom) / 2.0 / height,
            width: (right - left) / width,
            height: (bottom - top) / height,
            embedding: numbers,
        })
    }
}

static ENGINE: Slot<Engine> = Slot::new();

fn with_engine<T>(work: impl FnOnce(&mut Engine) -> Result<T, String>) -> Result<T, String> {
    let model = face_model().id;
    ENGINE.with(model, || Engine::open(model), work)
}

/// The folder where the person may add a model of their own.
pub fn own_models_folder() -> Option<PathBuf> {
    Some(dirs::config_dir()?.join("io.github.coredium98.Verso").join("models"))
}

fn own_file_path() -> Option<PathBuf> {
    Some(own_models_folder()?.join(OWN_FILE))
}

fn own_file_state(file: Option<&Path>) -> OwnFile {
    type Checked = (PathBuf, u64, Option<SystemTime>, OwnFile);
    static CHECKED: Mutex<Option<Checked>> = Mutex::new(None);

    let Some((file, about)) = file.and_then(|file| Some((file, fs::metadata(file).ok()?))) else {
        return OwnFile::Absent;
    };
    let stamp = (about.len(), about.modified().ok());
    let mut checked = lock(&CHECKED);
    if let Some((path, size, modified, state)) = checked.as_ref() {
        if path == file && (*size, *modified) == stamp {
            return *state;
        }
    }
    let is_expected = about.len() == OWN_FILE_SIZE && sha256(file).is_ok_and(|sum| sum == OWN_FILE_SHA256);
    let state = if is_expected { OwnFile::Used } else { OwnFile::Refused };
    *checked = Some((file.to_path_buf(), stamp.0, stamp.1, state));
    state
}

fn sha256(file: &Path) -> std::io::Result<String> {
    let sum = Sha256::digest(fs::read(file)?);
    Ok(sum.iter().map(|byte| format!("{byte:02x}")).collect())
}


#[cfg(test)]
mod tests;
