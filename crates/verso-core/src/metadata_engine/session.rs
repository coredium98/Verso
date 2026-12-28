//! Long-lived ExifTool process driven over stdin, so a batch pays the interpreter start-up once.

use super::error::{EditError, ErrorCode};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};

/// Upper bound for one request. Large TIFF or video rewrites on slow disks stay well below it.
const REQUEST_TIMEOUT: Duration = Duration::from_secs(300);

/// How to start ExifTool on this machine.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExifToolCommand {
    pub program: PathBuf,
    pub script: Option<PathBuf>,
}

impl ExifToolCommand {
    /// Prefers the copy shipped inside the app, then `VERSO_EXIFTOOL`, then usual install locations.
    pub fn locate(bundled_dirs: &[PathBuf]) -> Option<Self> {
        let mut candidates: Vec<PathBuf> = Vec::new();
        for dir in bundled_dirs {
            candidates.push(dir.join(Self::file_name()));
        }
        if let Some(explicit) = std::env::var_os("VERSO_EXIFTOOL") {
            candidates.push(PathBuf::from(explicit));
        }
        if cfg!(target_os = "windows") {
            candidates.push(PathBuf::from(r"C:\Program Files\ExifTool\exiftool.exe"));
        } else {
            candidates.push(PathBuf::from("/opt/homebrew/bin/exiftool"));
            candidates.push(PathBuf::from("/usr/local/bin/exiftool"));
        }
        candidates
            .into_iter()
            .find(|path| path.is_file())
            .map(|path| Self::for_path(&path))
    }

    /// Where the copy shipped with Verso lives, relative to the running program.
    pub fn bundled_directories() -> Vec<PathBuf> {
        let mut directories = Vec::new();
        let program = std::env::current_exe().ok();
        if let Some(folder) = program.as_deref().and_then(Path::parent) {
            directories.push(folder.join("exiftool"));
            directories.push(folder.join("../Resources/exiftool"));
        }
        #[cfg(debug_assertions)]
        {
            let platform = if cfg!(windows) { "windows" } else { "macos" };
            let cache = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../.cache/exiftool");
            directories.push(cache.join(platform));
        }
        directories
    }

    fn file_name() -> &'static str {
        if cfg!(target_os = "windows") {
            "exiftool.exe"
        } else {
            "exiftool"
        }
    }

    fn for_path(path: &Path) -> Self {
        // Run the script through the system Perl instead of `env perl`: apps started from the
        // Finder have a minimal PATH, and a user-installed Perl could behave differently.
        let system_perl = Path::new("/usr/bin/perl");
        if cfg!(target_os = "macos") && system_perl.is_file() {
            return Self {
                program: system_perl.to_path_buf(),
                script: Some(path.to_path_buf()),
            };
        }
        Self {
            program: path.to_path_buf(),
            script: None,
        }
    }

    fn command(&self) -> Command {
        let mut command = Command::new(&self.program);
        if let Some(script) = &self.script {
            command.arg(script);
        }
        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x0800_0000;
            command.creation_flags(CREATE_NO_WINDOW);
        }
        command
    }
}

#[derive(Debug, Default)]
pub struct ExifToolOutput {
    pub stdout: String,
    pub stderr: String,
}

pub struct ExifToolSession {
    child: Child,
    stdin: ChildStdin,
    stdout: Receiver<String>,
    stderr: Receiver<String>,
    next_request: u64,
}

impl ExifToolSession {
    pub fn start(command: &ExifToolCommand) -> Result<Self, EditError> {
        let mut child = command
            .command()
            .args(["-stay_open", "True", "-@", "-"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| failed(format!("ExifTool did not start: {e}")))?;
        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| failed("ExifTool stdin is unavailable"))?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| failed("ExifTool stdout is unavailable"))?;
        let stderr = child
            .stderr
            .take()
            .ok_or_else(|| failed("ExifTool stderr is unavailable"))?;
        Ok(Self {
            child,
            stdin,
            // Both pipes are drained continuously: a full pipe would otherwise block ExifTool.
            stdout: drain_lines(stdout),
            stderr: drain_lines(stderr),
            next_request: 1,
        })
    }

    pub fn execute(&mut self, args: &[String]) -> Result<ExifToolOutput, EditError> {
        let id = self.next_request;
        self.next_request += 1;
        let out_marker = format!("{{ready{id}}}");
        let err_marker = format!("{{done{id}}}");

        let mut request = String::new();
        for arg in args {
            request.push_str(&encode_argument(arg));
            request.push('\n');
        }
        request.push_str(&format!("-echo4\n{err_marker}\n-execute{id}\n"));
        self.stdin
            .write_all(request.as_bytes())
            .and_then(|_| self.stdin.flush())
            .map_err(|e| failed(format!("ExifTool stopped unexpectedly: {e}")))?;

        let deadline = Instant::now() + REQUEST_TIMEOUT;
        let stdout = collect_until(&self.stdout, &out_marker, deadline)?;
        let stderr = collect_until(&self.stderr, &err_marker, deadline)?;
        Ok(ExifToolOutput { stdout, stderr })
    }
}

impl Drop for ExifToolSession {
    fn drop(&mut self) {
        let _ = self.stdin.write_all(b"-stay_open\nFalse\n");
        let _ = self.stdin.flush();
        let deadline = Instant::now() + Duration::from_millis(500);
        while Instant::now() < deadline {
            if matches!(self.child.try_wait(), Ok(Some(_))) {
                return;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

fn failed(detail: impl Into<String>) -> EditError {
    EditError::new(ErrorCode::ToolFailed, detail)
}

fn drain_lines(stream: impl std::io::Read + Send + 'static) -> Receiver<String> {
    let (sender, receiver) = channel();
    std::thread::spawn(move || {
        let mut reader = BufReader::new(stream);
        let mut buffer = Vec::new();
        loop {
            buffer.clear();
            match reader.read_until(b'\n', &mut buffer) {
                Ok(0) | Err(_) => return,
                Ok(_) => {
                    let line = String::from_utf8_lossy(&buffer)
                        .trim_end_matches(['\r', '\n'])
                        .to_string();
                    if sender.send(line).is_err() {
                        return;
                    }
                }
            }
        }
    });
    receiver
}

fn collect_until(
    lines: &Receiver<String>,
    marker: &str,
    deadline: Instant,
) -> Result<String, EditError> {
    let mut collected = String::new();
    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        match lines.recv_timeout(remaining) {
            Ok(line) => {
                if let Some(before) = line.strip_suffix(marker) {
                    collected.push_str(before);
                    return Ok(collected);
                }
                collected.push_str(&line);
                collected.push('\n');
            }
            Err(RecvTimeoutError::Timeout) => {
                return Err(failed("ExifTool did not answer in time"))
            }
            Err(RecvTimeoutError::Disconnected) => {
                return Err(failed("ExifTool stopped unexpectedly"))
            }
        }
    }
}

/// ExifTool reads one argument per line. The `#[CSTR]` form lets a value contain line breaks.
fn encode_argument(arg: &str) -> String {
    let mut encoded = String::with_capacity(arg.len() + 7);
    encoded.push_str("#[CSTR]");
    for ch in arg.chars() {
        match ch {
            '\\' => encoded.push_str("\\\\"),
            '\n' => encoded.push_str("\\n"),
            '\r' => encoded.push_str("\\r"),
            '\0' => {}
            other => encoded.push(other),
        }
    }
    encoded
}

#[cfg(test)]
mod tests {
    use super::encode_argument;

    #[test]
    fn arguments_stay_on_one_line() {
        assert_eq!(
            encode_argument("-XMP-dc:Description=a\\b\nc"),
            "#[CSTR]-XMP-dc:Description=a\\\\b\\nc"
        );
    }
}
