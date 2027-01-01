//! Runs the real engine for the tests of the web interface, on real files in temporary folders.
//!
//! Nothing is answered here: each command goes to `VersoDaemon::dispatch`, like in the Windows app.

#[allow(dead_code)]
#[path = "../src/test_pictures.rs"]
mod test_pictures;

use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Shutdown, TcpListener, TcpStream};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};
use std::{env, fs, process, thread};
use verso_core::daemon::VersoDaemon;
use verso_core::photo_index::{PhotoAnalysis, PhotoIndex};

/// A watched folder with its own settings and its own index.
struct Archive {
    base: PathBuf,
    daemon: Arc<VersoDaemon>,
    /// What the engine told the window. `None` once the archive is closed.
    news: Mutex<Option<Vec<Value>>>,
    has_news: Condvar,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct NewArchive {
    /// Paths in the watched folder, such as `1978/a.jpg`.
    files: Vec<String>,
    target_mode: String,
}

#[derive(Default)]
struct Engine {
    opened: AtomicUsize,
    archives: Mutex<HashMap<String, Arc<Archive>>>,
}

/// A real picture, that its `seed` makes different from the others. Other formats only get a text.
fn write_file(path: &Path, seed: u32) -> Result<(), String> {
    fs::create_dir_all(path.parent().unwrap()).map_err(|e| e.to_string())?;
    if image::ImageFormat::from_path(path).is_ok() {
        test_pictures::picture(seed).save(path).map_err(|e| e.to_string())
    } else {
        fs::write(path, path.to_string_lossy().as_bytes()).map_err(|e| e.to_string())
    }
}

fn protect(file: &Path, is_read_only: bool) -> Result<(), String> {
    let mut permissions = fs::metadata(file).map_err(|e| e.to_string())?.permissions();
    permissions.set_readonly(is_read_only);
    fs::set_permissions(file, permissions).map_err(|e| e.to_string())
}

impl Archive {
    /// A file inside the watched folder. The tests never touch another one.
    fn file(&self, body: &Value) -> Result<PathBuf, String> {
        let name = Path::new(body["file"].as_str().ok_or("No file")?);
        let is_inside = name.components().all(|part| matches!(part, Component::Normal(_)));
        is_inside.then(|| self.base.join("Archive").join(name)).ok_or("Outside the folder".into())
    }

    fn tell(&self, function: &str, value: Value) {
        if let Some(news) = self.news.lock().unwrap().as_mut() {
            news.push(json!({ "function": function, "value": value }));
        }
        self.has_news.notify_all();
    }

    /// Waits for what was not told yet.
    fn news_after(&self, known: usize) -> Value {
        let news = self.news.lock().unwrap();
        let is_waiting = |news: &mut Option<Vec<Value>>| news.as_ref().is_some_and(|n| n.len() <= known);
        let wait = self.has_news.wait_timeout_while(news, Duration::from_secs(5), is_waiting);
        let (news, _) = wait.unwrap();
        news.as_ref().map_or(Value::Null, |news| json!(news[known..]))
    }
}

impl Engine {
    fn open(&self, wanted: NewArchive) -> Result<Value, String> {
        let id = (self.opened.fetch_add(1, Ordering::Relaxed) + 1).to_string();
        let base = env::temp_dir().join(format!("verso-web-test-{}-{id}", process::id()));
        let root = base.join("Archive");
        fs::create_dir_all(&root).map_err(|e| e.to_string())?;
        for (seed, file) in (1..).zip(&wanted.files) {
            write_file(&root.join(file), seed)?;
        }
        let daemon = Arc::new(VersoDaemon::new(Some(base.join("state.json")), base.join("index.sqlite")));
        let folder = json!({ "path": root, "targetMode": wanted.target_mode });
        let rule_id = daemon.rules().call_from_host("addFolder", &folder).unwrap()?;
        let news = Mutex::new(Some(Vec::new()));
        let archive = Archive { base, daemon, news, has_news: Condvar::new() };
        self.archives.lock().unwrap().insert(id.clone(), Arc::new(archive));
        Ok(json!({ "id": id, "root": root, "ruleID": rule_id }))
    }

    /// Everything that still works for the archive holds it: a command, or the reading of its photos.
    /// The files are only removed once nothing writes there anymore.
    fn close(&self, id: &str, body: &Value) -> Result<Value, String> {
        let mut archive = self.archives.lock().unwrap().remove(id).ok_or("Unknown archive")?;
        *archive.news.lock().unwrap() = None;
        archive.has_news.notify_all();
        let started = Instant::now();
        let archive = loop {
            archive = match Arc::try_unwrap(archive) {
                Ok(archive) => break archive,
                Err(_) if started.elapsed() > Duration::from_secs(20) => {
                    return Err("A command of this archive never ended".into());
                }
                Err(archive) => archive,
            };
            thread::sleep(Duration::from_millis(5));
        };
        // Windows does not remove a protected file.
        for file in body["protected"].as_array().into_iter().flatten() {
            protect(&archive.file(&json!({ "file": file }))?, false)?;
        }
        let Archive { base, daemon, .. } = archive;
        // Windows does not remove an open index either.
        drop(daemon);
        fs::remove_dir_all(&base).map(|()| Value::Null).map_err(|e| e.to_string())
    }

    fn answer(&self, path: &str, body: Value) -> Result<Value, String> {
        let mut parts = path.trim_matches('/').split('/');
        let (action, id) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
        if action == "open" {
            return self.open(serde_json::from_value(body).map_err(|e| e.to_string())?);
        }
        if action == "close" {
            return self.close(id, &body);
        }
        let archive = self.archives.lock().unwrap().get(id).cloned();
        let archive = match archive {
            Some(archive) => archive,
            // The window was closed while it waited.
            None if action == "news" => return Ok(Value::Null),
            None => return Err("Unknown archive".into()),
        };
        match action {
            "call" => {
                let command = body["command"].as_str().unwrap_or_default();
                let window = Arc::clone(&archive);
                let tell = move |batch| window.tell("__VERSO_PUSH_MEDIA_BATCH__", json!(batch));
                archive.daemon.dispatch(command, body["payload"].clone(), Arc::new(tell))
            }
            // What an app does around the engine, such as noticing that the disk changed.
            "host" => {
                let command = body["command"].as_str().unwrap_or_default();
                let answer = archive.daemon.rules().call_from_host(command, &body["payload"]);
                answer.unwrap_or_else(|| Err(format!("Unknown command: {command}")))
            }
            "addFile" => write_file(&archive.file(&body)?, 1000).map(|()| Value::Null),
            "writeText" => {
                let file = archive.file(&body)?;
                let text = body["text"].as_str().ok_or("No text")?;
                fs::write(&file, text).map_err(|e| e.to_string())?;
                Ok(json!(file))
            }
            "removeFile" => {
                fs::remove_file(archive.file(&body)?).map(|()| Value::Null).map_err(|e| e.to_string())
            }
            // Like the box "Read-only" of the system.
            "protectFile" => protect(&archive.file(&body)?, true).map(|()| Value::Null),
            // What the system reads in the pictures, which not every computer can do the same way. It
            // goes in the real index, by the same door as the analysis of the Mac app.
            "saveAnalysis" => {
                let analysis: PhotoAnalysis =
                    serde_json::from_value(body["analysis"].clone()).map_err(|e| e.to_string())?;
                let model = body["model"].as_str().unwrap_or_default();
                PhotoIndex::new(archive.base.join("index.sqlite")).save(model, &[analysis])?;
                Ok(Value::Null)
            }
            "news" => Ok(archive.news_after(body["known"].as_u64().unwrap_or(0) as usize)),
            _ => Err(format!("Unknown action: {action}")),
        }
    }

    fn serve(&self, mut stream: TcpStream) -> std::io::Result<()> {
        let mut reader = BufReader::new(stream.try_clone()?);
        let mut first = String::new();
        reader.read_line(&mut first)?;
        let mut length = 0;
        loop {
            let mut header = String::new();
            reader.read_line(&mut header)?;
            let Some((name, value)) = header.trim().split_once(':') else { break };
            if name.eq_ignore_ascii_case("content-length") {
                length = value.trim().parse().unwrap_or(0);
            }
        }
        let mut body = vec![0; length];
        reader.read_exact(&mut body)?;
        let path = first.split_whitespace().nth(1).unwrap_or("/");
        let answer = match self.answer(path, serde_json::from_slice(&body).unwrap_or_default()) {
            Ok(data) => json!({ "ok": true, "data": data }),
            Err(error) => json!({ "ok": false, "error": error }),
        }
        .to_string();
        let head = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close";
        write!(stream, "{head}\r\nContent-Length: {}\r\n\r\n{answer}", answer.len())?;
        // The test closes first, once it has read everything. Closing here right away can cut the
        // connection before that, above all on Windows.
        // The answer is sent: a test that already left is not an error.
        let _ = stream
            .shutdown(Shutdown::Write)
            .and_then(|()| stream.set_read_timeout(Some(Duration::from_secs(5))))
            .and_then(|()| reader.read_to_end(&mut Vec::new()));
        Ok(())
    }
}

fn main() {
    // Only this computer can reach it.
    let listener = TcpListener::bind(("127.0.0.1", 0)).expect("a free port");
    println!("{}", listener.local_addr().unwrap());
    // The tests are over once the program that started this one closes its end.
    thread::spawn(|| {
        let _ = std::io::stdin().read_to_end(&mut Vec::new());
        process::exit(0);
    });
    let engine = Arc::new(Engine::default());
    for stream in listener.incoming().flatten() {
        let engine = Arc::clone(&engine);
        thread::spawn(move || {
            // Without this, a test only sees that its connection was cut.
            if let Err(error) = engine.serve(stream) {
                eprintln!("The test engine could not answer: {error}");
            }
        });
    }
}
