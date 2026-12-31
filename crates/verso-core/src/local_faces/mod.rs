//! Finds the faces of a photo and tells people apart, for the systems that cannot do it themselves.
//!
//! YuNet finds the faces, then AuraFace turns each one into numbers that are close for the same
//! person. ONNX Runtime runs both. The three come with the app, see `scripts/fetch-face-models.mjs`.
//! `research/7-open-models` tells how they were chosen and where every value below comes from.

mod finder;
mod straighten;

use crate::grouping::l2_normalize;
use crate::photo_index::DetectedFace;
use finder::{find, FoundFace, LONGEST};
use image::imageops::{rotate270, rotate90, FilterType};
use image::{DynamicImage, RgbImage};
use ort::environment::Environment;
use ort::session::Session;
use ort::value::TensorRef;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant, SystemTime};
use straighten::{straighten, SIDE};

/// Change it with every change of the results, so that the photos are analyzed again.
pub const AURAFACE_ID: &str = "yunet-auraface-1";
pub const ARCFACE_ID: &str = "yunet-arcface-r100-int8-1";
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

/// The models take several hundred megabytes. They are closed when nobody needs them.
const KEPT_OPEN: Duration = Duration::from_secs(60);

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
    last_use: Instant,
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
            last_use: Instant::now(),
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
        let (left, top) = (face.x.clamp(0.0, width), face.y.clamp(0.0, height));
        Ok(DetectedFace {
            x: left / width,
            y: top / height,
            width: ((face.x + face.width).min(width) - left) / width,
            height: ((face.y + face.height).min(height) - top) / height,
            embedding: numbers,
        })
    }
}

/// Runs a model with one input.
fn run<T>(
    session: &mut Session,
    input: &str,
    shape: [i64; 4],
    values: &[f32],
    read: impl FnOnce(&ort::session::SessionOutputs) -> Result<T, String>,
) -> Result<T, String> {
    let values = TensorRef::from_array_view((shape, values)).map_err(text)?;
    let answer = session.run(ort::inputs![input => values]).map_err(text)?;
    read(&answer)
}

fn open_model(file: &Path) -> Result<Session, String> {
    // Half of the processor stays free for the person.
    let cores = std::thread::available_parallelism().map_or(1, usize::from);
    let builder = Session::builder(&start_runtime()?.environment).map_err(text)?;
    let mut builder = builder.with_intra_threads((cores / 2).clamp(1, 4)).map_err(text)?;
    builder.commit_from_file(file).map_err(|error| format!("{}: {error}", file.display()))
}

fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}

static ENGINE: Mutex<Option<Engine>> = Mutex::new(None);

fn with_engine<T>(work: impl FnOnce(&mut Engine) -> Result<T, String>) -> Result<T, String> {
    let model = face_model().id;
    let mut slot = lock(&ENGINE);
    if slot.as_ref().is_none_or(|engine| engine.model != model) {
        let was_empty = slot.is_none();
        *slot = Some(Engine::open(model)?);
        if was_empty {
            std::thread::spawn(close_when_idle);
        }
    }
    let Some(engine) = slot.as_mut() else { return Err("no engine".into()) };
    let result = work(engine);
    engine.last_use = Instant::now();
    result
}

fn close_when_idle() {
    loop {
        std::thread::sleep(KEPT_OPEN / 2);
        let mut slot = lock(&ENGINE);
        if slot.as_ref().is_none_or(|engine| engine.last_use.elapsed() >= KEPT_OPEN) {
            *slot = None;
            return;
        }
    }
}

struct Runtime {
    /// The files that come with the app.
    folder: PathBuf,
    environment: Environment,
}

/// Loads ONNX Runtime once.
fn start_runtime() -> Result<&'static Runtime, String> {
    static STARTED: OnceLock<Result<Runtime, String>> = OnceLock::new();
    let started = STARTED.get_or_init(|| {
        let folder = bundled_folders().into_iter().find(|folder| folder.join(RUNTIME).is_file());
        let folder = folder.ok_or("the models of faces did not come with this copy of Verso")?;
        // ONNX Runtime needs these files of Microsoft. A new computer does not have them, and an
        // old copy makes it crash.
        #[cfg(windows)]
        for name in ["vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll", "msvcp140_1.dll"] {
            let file = folder.join(name);
            if file.is_file() {
                ort::util::preload_dylib(&file).map_err(|e| format!("{}: {e}", file.display()))?;
            }
        }
        // Nothing is sent to anyone. The official files of Microsoft can send a first message before
        // `with_telemetry` refuses it: only this variable, set before they start, prevents it.
        std::env::set_var("ORT_DISABLE_TELEMETRY", "1");
        // The whole path, because Windows has an older copy of its own.
        let builder = ort::init_from(folder.join(RUNTIME)).map_err(text)?;
        let environment = builder.with_telemetry(false).build().map_err(text)?;
        Ok(Runtime { folder, environment })
    });
    if let Err(error) = started {
        static TOLD: OnceLock<()> = OnceLock::new();
        TOLD.get_or_init(|| eprintln!("ONNX Runtime did not start: {error}"));
    }
    started.as_ref().map_err(Clone::clone)
}

const RUNTIME: &str = if cfg!(windows) { "onnxruntime.dll" } else { "libonnxruntime.dylib" };

fn bundled_folders() -> Vec<PathBuf> {
    let program = std::env::current_exe().ok();
    let mut folders: Vec<PathBuf> =
        program.as_deref().and_then(Path::parent).map(|f| f.join("face-models")).into_iter().collect();
    #[cfg(debug_assertions)]
    {
        let platform = if cfg!(windows) { "windows" } else { "macos" };
        let cache = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.cache/face-models");
        folders.push(cache.join(platform));
    }
    folders.retain(|folder| folder.is_dir());
    folders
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

fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
mod tests;
