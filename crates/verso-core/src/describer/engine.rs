//! The program that runs the model: `llama-mtmd-cli` of llama.cpp.
//!
//! It starts for one question and ends with its answer. Its memory then goes back to the computer,
//! and nothing listens on the network.

use super::{EYES, MODEL, PICTURE};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

const PROGRAM: &str = if cfg!(windows) { "llama-mtmd-cli.exe" } else { "llama-mtmd-cli" };
/// A computer without a graphics card needs 15 seconds or more. An old one needs minutes.
const LONGEST_WORK: Duration = Duration::from_secs(600);
const LONGEST_ANSWER: &str = "200";
/// Room for the picture, the question and the answer.
const CONTEXT: &str = "4096";

pub struct Question {
    pub rules: String,
    pub request: String,
}

pub struct Engine {
    program: PathBuf,
}

impl Engine {
    /// The copy that comes with the app. `others` are folders where it can also be.
    pub fn locate(others: &[PathBuf]) -> Option<Self> {
        let mut folders = others.to_vec();
        let running = std::env::current_exe().ok();
        if let Some(folder) = running.as_deref().and_then(Path::parent) {
            folders.push(folder.join("describer"));
            folders.push(folder.join("../Helpers"));
        }
        #[cfg(debug_assertions)]
        {
            let platform = if cfg!(windows) { "windows" } else { "macos" };
            let cache = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.cache/describer");
            folders.push(cache.join(platform));
        }
        let program = folders.into_iter().map(|folder| folder.join(PROGRAM)).find(|file| file.is_file())?;
        Some(Self { program })
    }

    /// Asks about the picture in `folder`, where the model is. `None` when it was stopped.
    pub fn ask(
        &self,
        folder: &Path,
        question: &Question,
        is_stopped: &dyn Fn() -> bool,
    ) -> Result<Option<String>, String> {
        let mut command = Command::new(&self.program);
        command
            // The names in the folder of the model have no accents. Its path can have some.
            .current_dir(folder)
            .args(["-m", MODEL.name, "--mmproj", EYES.name, "--image", PICTURE])
            .args(["-sys", &question.rules, "-p", &question.request])
            .args(["--temp", "0", "-n", LONGEST_ANSWER, "-c", CONTEXT])
            .args(["--no-warmup", "--offline"])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            // The person goes on with something else meanwhile.
            const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x0000_4000;
            command.creation_flags(CREATE_NO_WINDOW | BELOW_NORMAL_PRIORITY_CLASS);
        }
        let started = Instant::now();
        let mut child = command.spawn().map_err(|error| error.to_string())?;
        // A full pipe would block the program.
        let (answer, log) = (read_all(child.stdout.take()), read_all(child.stderr.take()));
        let status = loop {
            if let Some(status) = child.try_wait().map_err(|error| error.to_string())? {
                break status;
            }
            if is_stopped() {
                end(&mut child);
                return Ok(None);
            }
            if started.elapsed() > LONGEST_WORK {
                end(&mut child);
                return Err("the model took too long".into());
            }
            thread::sleep(Duration::from_millis(50));
        };
        let (answer, log) = (answer.join().unwrap_or_default(), log.join().unwrap_or_default());
        if status.success() {
            return Ok(Some(answer));
        }
        let reason = log.lines().rev().map(str::trim).find(|line| !line.is_empty()).unwrap_or_default();
        Err(format!("{status}: {reason}"))
    }
}

fn end(child: &mut Child) {
    let _ = child.kill();
    let _ = child.wait();
}

fn read_all(pipe: Option<impl Read + Send + 'static>) -> JoinHandle<String> {
    thread::spawn(move || {
        let mut bytes = Vec::new();
        if let Some(mut pipe) = pipe {
            let _ = pipe.read_to_end(&mut bytes);
        }
        String::from_utf8_lossy(&bytes).into_owned()
    })
}
