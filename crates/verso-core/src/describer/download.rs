//! Downloads large files that must be exactly the expected ones, and goes on after an interruption.

use super::disk_space;
use sha2::{Digest, Sha256};
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::thread;
use std::time::Duration;

const USER_AGENT: &str = concat!("Verso/", env!("CARGO_PKG_VERSION"), " (https://github.com/coredium98/Verso)");
/// A connection that gives nothing for so long is lost.
const PATIENCE: Duration = Duration::from_secs(20);
/// How many times in a row the network can give nothing.
const TRIES: u32 = 5;
const BUFFER: usize = 1 << 20;
/// So that the computer still has some room once the model is there.
const SPARE_ROOM: u64 = 1 << 30;

#[derive(Debug, Clone, Copy)]
pub struct ModelFile {
    pub name: &'static str,
    pub url: &'static str,
    pub size: u64,
    pub sha256: &'static str,
}

impl ModelFile {
    /// Only a checked file gets its name.
    pub fn is_in(&self, folder: &Path) -> bool {
        size_of(&folder.join(self.name)) == self.size
    }

    fn part(&self, folder: &Path) -> PathBuf {
        folder.join(format!("{}.part", self.name))
    }

    pub fn already_there(&self, folder: &Path) -> u64 {
        if self.is_in(folder) { self.size } else { size_of(&self.part(folder)) }
    }
}

#[derive(Debug, PartialEq)]
pub enum Interruption {
    Stopped,
    NoSpace { missing: u64 },
    Failed(String),
}

impl From<io::Error> for Interruption {
    fn from(error: io::Error) -> Self {
        Self::Failed(error.to_string())
    }
}

/// One download, which can be followed and stopped from elsewhere.
#[derive(Default)]
pub struct Download {
    done: AtomicU64,
    is_stopping: AtomicBool,
}

impl Download {
    pub fn done(&self) -> u64 {
        self.done.load(Ordering::SeqCst)
    }

    pub fn stop(&self) {
        self.is_stopping.store(true, Ordering::SeqCst);
    }

    fn check_stop(&self) -> Result<(), Interruption> {
        if self.is_stopping.load(Ordering::SeqCst) { Err(Interruption::Stopped) } else { Ok(()) }
    }

    pub fn run(&self, folder: &Path, files: &[ModelFile]) -> Result<(), Interruption> {
        fs::create_dir_all(folder)?;
        let there = || files.iter().map(|file| file.already_there(folder)).sum::<u64>();
        self.done.store(there(), Ordering::SeqCst);
        let all: u64 = files.iter().map(|file| file.size).sum();
        let needed = all.saturating_sub(there());
        if let Some(room) = disk_space::available(folder) {
            let missing = (needed + SPARE_ROOM).saturating_sub(room);
            if missing > 0 {
                return Err(Interruption::NoSpace { missing });
            }
        }
        for file in files.iter().filter(|file| !file.is_in(folder)) {
            self.fetch(folder, file)?;
            self.done.store(there(), Ordering::SeqCst);
        }
        Ok(())
    }

    fn fetch(&self, folder: &Path, file: &ModelFile) -> Result<(), Interruption> {
        let part = file.part(folder);
        let others = self.done() - size_of(&part);
        let mut failures = 0;
        while size_of(&part) < file.size {
            let before = size_of(&part);
            let result = self.receive(file, &part, others);
            self.check_stop()?;
            if size_of(&part) > before {
                failures = 0;
            } else {
                failures += 1;
            }
            if let Err(error) = result {
                if failures >= TRIES {
                    return Err(Interruption::Failed(error));
                }
                thread::sleep(Duration::from_secs(u64::from(failures)));
            }
        }
        if self.content(&part)? != file.sha256 {
            // Going on from a wrong file would never end well.
            fs::remove_file(&part)?;
            return Err(Interruption::Failed(format!("{} is not the expected file", file.name)));
        }
        fs::rename(&part, folder.join(file.name))?;
        Ok(())
    }

    /// Adds to `part` what it misses. `others` is the size of the files that are complete.
    fn receive(&self, file: &ModelFile, part: &Path, others: u64) -> Result<(), String> {
        let there = size_of(part);
        let answer = ureq::get(file.url)
            .config()
            .timeout_connect(Some(PATIENCE))
            .timeout_recv_response(Some(PATIENCE))
            .timeout_per_read(Some(PATIENCE))
            .build()
            .header("User-Agent", USER_AGENT)
            .header("Range", format!("bytes={there}-"))
            .call()
            .map_err(|error| error.to_string())?;
        // A site that ignores the range sends the whole file again.
        let goes_on = answer.status() == 206;
        let mut there = if goes_on { there } else { 0 };
        let mut output = OpenOptions::new()
            .create(true)
            .append(goes_on)
            .write(true)
            .truncate(!goes_on)
            .open(part)
            .map_err(|error| error.to_string())?;
        // Never more than what is expected, whatever the site sends.
        let mut input = answer.into_body().into_reader().take(file.size - there);
        let (mut buffer, start) = (vec![0; BUFFER], there);
        while self.check_stop().is_ok() {
            let count = input.read(&mut buffer).map_err(|error| error.to_string())?;
            if count == 0 {
                break;
            }
            output.write_all(&buffer[..count]).map_err(|error| error.to_string())?;
            there += count as u64;
            self.done.store(others + there, Ordering::SeqCst);
        }
        if there == start { Err("the site sent nothing".into()) } else { Ok(()) }
    }

    /// The SHA-256 of a file.
    fn content(&self, file: &Path) -> Result<String, Interruption> {
        let mut input = File::open(file)?;
        let (mut hasher, mut buffer) = (Sha256::new(), vec![0; BUFFER]);
        loop {
            self.check_stop()?;
            match input.read(&mut buffer)? {
                0 => break,
                count => hasher.update(&buffer[..count]),
            }
        }
        Ok(hasher.finalize().iter().map(|byte| format!("{byte:02x}")).collect())
    }
}

/// 0 when there is no file.
fn size_of(file: &Path) -> u64 {
    fs::metadata(file).map_or(0, |about| about.len())
}
