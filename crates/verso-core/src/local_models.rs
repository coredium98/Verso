//! Runs the open models that come with the app, for the systems that have none of their own.
//!
//! ONNX Runtime does the work, on this computer only. `scripts/fetch-local-models.mjs` fetches it
//! with the models.

use ort::environment::Environment;
use ort::session::Session;
use ort::value::TensorRef;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard, OnceLock, PoisonError};
use std::time::{Duration, Instant};

/// The models take several hundred megabytes. They are closed when nobody needs them.
const KEPT_OPEN: Duration = Duration::from_secs(60);

/// Room for models that are opened by the first use.
pub struct Slot<T: 'static>(Mutex<Option<Open<T>>>);

struct Open<T> {
    id: &'static str,
    engine: T,
    last_use: Instant,
}

impl<T: Send> Slot<T> {
    pub const fn new() -> Self {
        Self(Mutex::new(None))
    }

    /// Does some work with the models called `id`. Others that were open are closed first.
    pub fn with<R>(
        &'static self,
        id: &'static str,
        open: impl FnOnce() -> Result<T, String>,
        work: impl FnOnce(&mut T) -> Result<R, String>,
    ) -> Result<R, String> {
        let mut slot = lock(&self.0);
        if slot.as_ref().is_none_or(|open| open.id != id) {
            let was_empty = slot.is_none();
            *slot = None;
            *slot = Some(Open { id, engine: open()?, last_use: Instant::now() });
            if was_empty {
                std::thread::spawn(|| self.close_when_idle());
            }
        }
        let Some(open) = slot.as_mut() else { return Err("no engine".into()) };
        let result = work(&mut open.engine);
        open.last_use = Instant::now();
        result
    }

    fn close_when_idle(&self) {
        loop {
            std::thread::sleep(KEPT_OPEN / 2);
            let mut slot = lock(&self.0);
            if slot.as_ref().is_none_or(|open| open.last_use.elapsed() >= KEPT_OPEN) {
                *slot = None;
                return;
            }
        }
    }
}

/// Runs a model with one input.
pub fn run<T>(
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

pub fn open_model(file: &Path) -> Result<Session, String> {
    // Half of the processor stays free for the person.
    let cores = std::thread::available_parallelism().map_or(1, usize::from);
    let builder = Session::builder(&start_runtime()?.environment).map_err(text)?;
    let mut builder = builder.with_intra_threads((cores / 2).clamp(1, 4)).map_err(text)?;
    builder.commit_from_file(file).map_err(|error| format!("{}: {error}", file.display()))
}

pub fn text(error: impl std::fmt::Display) -> String {
    error.to_string()
}

pub struct Runtime {
    /// The files that come with the app.
    pub folder: PathBuf,
    environment: Environment,
}

/// Loads ONNX Runtime once.
pub fn start_runtime() -> Result<&'static Runtime, String> {
    static STARTED: OnceLock<Result<Runtime, String>> = OnceLock::new();
    let started = STARTED.get_or_init(|| {
        let folder = bundled_folders().into_iter().find(|folder| folder.join(RUNTIME).is_file());
        let folder = folder.ok_or("the models did not come with this copy of Verso")?;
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

pub fn bundled_folders() -> Vec<PathBuf> {
    let program = std::env::current_exe().ok();
    let mut folders: Vec<PathBuf> =
        program.as_deref().and_then(Path::parent).map(|f| f.join("local-models")).into_iter().collect();
    #[cfg(debug_assertions)]
    {
        let platform = if cfg!(windows) { "windows" } else { "macos" };
        let cache = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.cache/local-models");
        folders.push(cache.join(platform));
    }
    folders.retain(|folder| folder.is_dir());
    folders
}

pub fn lock<T>(value: &Mutex<T>) -> MutexGuard<'_, T> {
    value.lock().unwrap_or_else(PoisonError::into_inner)
}
