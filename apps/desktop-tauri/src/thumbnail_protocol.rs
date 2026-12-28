//! Answers `verso://thumb`, the small pictures of the interface.

use std::collections::HashMap;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::{Arc, Condvar, Mutex, PoisonError};
use std::thread;
use tauri::http::{Request, Response};
use verso_core::thumbnails::ThumbnailService;

type Job = Box<dyn FnOnce() + Send>;

/// A few threads that decode photos. The latest request goes first: it is what the person sees
/// after a fast scroll.
#[derive(Default)]
struct Workers {
    jobs: Mutex<Vec<Job>>,
    added: Condvar,
}

impl Workers {
    fn start(count: usize) -> Arc<Self> {
        let workers = Arc::new(Self::default());
        for _ in 0..count {
            let workers = Arc::clone(&workers);
            let work = move || loop {
                let job = workers.next();
                // One unusual picture must not stop this thread.
                let _ = catch_unwind(AssertUnwindSafe(job));
            };
            if let Err(error) = thread::Builder::new().name("verso-thumbnails".into()).spawn(work) {
                eprintln!("A thumbnail thread did not start: {error}");
            }
        }
        workers
    }

    fn next(&self) -> Job {
        let mut jobs = self.jobs.lock().unwrap_or_else(PoisonError::into_inner);
        loop {
            match jobs.pop() {
                Some(job) => return job,
                None => jobs = self.added.wait(jobs).unwrap_or_else(PoisonError::into_inner),
            }
        }
    }

    fn add(&self, job: Job) {
        self.jobs.lock().unwrap_or_else(PoisonError::into_inner).push(job);
        self.added.notify_one();
    }
}

#[derive(Clone)]
pub struct ThumbnailProtocol {
    service: Arc<ThumbnailService>,
    workers: Arc<Workers>,
}

impl ThumbnailProtocol {
    pub fn new(service: ThumbnailService) -> Self {
        let processors = thread::available_parallelism().map_or(2, usize::from);
        let service = Arc::new(service);
        let workers = Workers::start((processors / 2).clamp(2, 6));
        let cleaning = Arc::clone(&service);
        workers.add(Box::new(move || cleaning.remove_oldest_from_disk()));
        Self { service, workers }
    }

    pub fn answer(
        &self,
        request: Request<Vec<u8>>,
        respond: impl FnOnce(Response<Vec<u8>>) + Send + 'static,
    ) {
        let service = Arc::clone(&self.service);
        self.workers.add(Box::new(move || respond(thumbnail(&service, &request))));
    }
}

fn thumbnail(service: &ThumbnailService, request: &Request<Vec<u8>>) -> Response<Vec<u8>> {
    let uri = request.uri();
    // Windows writes the same address as `http://verso.localhost/thumb`.
    if uri.host() != Some("thumb") && uri.path().trim_start_matches('/') != "thumb" {
        return response(404, "no-store", Vec::new());
    }
    let parameters = query_parameters(uri.query().unwrap_or_default());
    let text = |key: &str| parameters.get(key).map(String::as_str);
    let Some(path) = text("path") else {
        return response(400, "no-store", Vec::new());
    };
    let size = text("size").and_then(|size| size.parse().ok()).unwrap_or(320);
    let modified_at = text("mtime").and_then(|time| time.parse().ok()).unwrap_or(0);
    match service.thumbnail_jpeg(path, modified_at, size, text("crop")) {
        // The address changes with the photo, so its picture never does.
        Some(jpeg) if modified_at > 0 => response(200, "public, max-age=31536000, immutable", jpeg),
        Some(jpeg) => response(200, "no-cache", jpeg),
        None => response(404, "no-store", Vec::new()),
    }
}

fn response(status: u16, cache_control: &str, jpeg: Vec<u8>) -> Response<Vec<u8>> {
    let response = Response::builder()
        .status(status)
        .header("Content-Type", "image/jpeg")
        .header("Cache-Control", cache_control)
        .header("Access-Control-Allow-Origin", "*");
    response.body(jpeg).unwrap_or_default()
}

fn percent_decode(input: &str) -> String {
    let mut bytes = input.as_bytes().iter();
    let mut decoded = Vec::with_capacity(input.len());
    while let Some(&byte) = bytes.next() {
        let rest = bytes.as_slice();
        let digit = |at: usize| rest.get(at).and_then(|digit| char::from(*digit).to_digit(16));
        match (byte, digit(0), digit(1)) {
            (b'%', Some(high), Some(low)) => {
                decoded.push((high * 16 + low) as u8);
                bytes.nth(1);
            }
            (b'+', ..) => decoded.push(b' '),
            _ => decoded.push(byte),
        }
    }
    String::from_utf8_lossy(&decoded).into_owned()
}

fn query_parameters(query: &str) -> HashMap<String, String> {
    let pairs = query.split('&').filter_map(|pair| pair.split_once('='));
    pairs.map(|(key, value)| (percent_decode(key), percent_decode(value))).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc::channel;

    #[test]
    fn decodes_percent_encoded_thumb_query_parameters() {
        let parameters = query_parameters(
            "path=C%3A%5CUsers%5CJeanne%5CPhotos%201985%5CC%2B%2B%20Vacance+001%.tif&size=360&crop=0.1%2C0.2%2C0.5%2C0.5",
        );
        assert_eq!(parameters["path"], r"C:\Users\Jeanne\Photos 1985\C++ Vacance 001%.tif");
        assert_eq!(parameters["size"], "360");
        assert_eq!(parameters["crop"], "0.1,0.2,0.5,0.5");
    }

    #[test]
    fn the_latest_request_goes_first_and_a_failure_stops_nothing() {
        let (order, received) = channel();
        let (release, blocked) = channel::<()>();
        let (started, has_started) = channel();
        let workers = Workers::start(1);
        workers.add(Box::new(move || {
            started.send(()).unwrap();
            let _ = blocked.recv();
        }));
        has_started.recv().unwrap();
        for number in 1..=2 {
            let order = order.clone();
            workers.add(Box::new(move || order.send(number).unwrap()));
        }
        workers.add(Box::new(|| panic!("unreadable picture")));
        release.send(()).unwrap();
        assert_eq!([received.recv().unwrap(), received.recv().unwrap()], [2, 1]);
    }
}
