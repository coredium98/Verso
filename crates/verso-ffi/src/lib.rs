//! C interface of the shared core, used by the Swift macOS host.
//!
//! Commands and results are JSON, so adding one never changes the interface itself. Only large
//! arrays of numbers have their own functions, because JSON would be slower than the work itself.

use serde::de::DeserializeOwned;
use serde::Deserialize;
use serde_json::{json, Value};
use std::ffi::{c_char, CStr, CString};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;
use std::slice;
use verso_core::grouping::{cluster_faces, group_similar_hashes, FaceThresholds};
use verso_core::metadata::MediaMetadataPatch;
use verso_core::metadata_engine::{ExifToolCommand, MetadataEdit, MetadataEngine};

pub struct VersoCore {
    metadata: MetadataEngine,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Config {
    undo_directory: PathBuf,
    #[serde(default)]
    exiftool_directories: Vec<PathBuf>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApplyRequest {
    edits: Vec<EditRequest>,
    undo_group: String,
}

#[derive(Deserialize)]
struct EditRequest {
    path: PathBuf,
    patch: MediaMetadataPatch,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RotateRequest {
    paths: Vec<PathBuf>,
    degrees_clockwise: i64,
    undo_group: String,
}

#[derive(Deserialize)]
struct RenameRequest {
    from: PathBuf,
    to: PathBuf,
}

impl VersoCore {
    fn new(config: Config) -> Self {
        let mut directories = config.exiftool_directories;
        directories.extend(ExifToolCommand::bundled_directories());
        let exiftool = ExifToolCommand::locate(&directories);
        Self {
            metadata: MetadataEngine::new(exiftool, config.undo_directory),
        }
    }

    fn call(&self, command: &str, payload: &str) -> Result<Value, String> {
        let outcomes = match command {
            "applyMetadata" => {
                let request: ApplyRequest = parse(payload)?;
                let edits: Vec<MetadataEdit> = request
                    .edits
                    .into_iter()
                    .map(|edit| MetadataEdit {
                        path: edit.path,
                        patch: edit.patch,
                    })
                    .collect();
                self.metadata.apply(&edits, &request.undo_group)
            }
            "rotatePhotos" => {
                let request: RotateRequest = parse(payload)?;
                let degrees = request.degrees_clockwise;
                self.metadata
                    .rotate(&request.paths, degrees, &request.undo_group)
            }
            "undoMetadata" => self.metadata.undo_latest(),
            "latestMetadataActionAt" => return Ok(json!(self.metadata.latest_action_at())),
            "followRenames" => {
                let renames: Vec<RenameRequest> = parse(payload)?;
                let renames: Vec<_> = renames.into_iter().map(|r| (r.from, r.to)).collect();
                self.metadata.follow_renames(&renames);
                return Ok(Value::Null);
            }
            other => return Err(format!("Unknown core command: {other}")),
        };
        serde_json::to_value(outcomes).map_err(|e| e.to_string())
    }
}

fn parse<T: DeserializeOwned>(payload: &str) -> Result<T, String> {
    serde_json::from_str(payload).map_err(|e| format!("Invalid payload: {e}"))
}

/// # Safety
/// `text` must be a valid, NUL-terminated string that outlives the returned reference.
unsafe fn borrow_text<'a>(text: *const c_char) -> Result<&'a str, String> {
    if text.is_null() {
        return Err("Unexpected NULL string".into());
    }
    // SAFETY: guaranteed by the caller.
    unsafe { CStr::from_ptr(text) }
        .to_str()
        .map_err(|e| e.to_string())
}

/// # Safety
/// `config` must be a valid NUL-terminated string.
#[no_mangle]
pub unsafe extern "C" fn verso_core_create(config: *const c_char) -> *mut VersoCore {
    // SAFETY: guaranteed by the caller.
    let config = unsafe { borrow_text(config) }.and_then(parse::<Config>);
    match config.map(|config| catch_unwind(|| VersoCore::new(config))) {
        Ok(Ok(core)) => Box::into_raw(Box::new(core)),
        _ => std::ptr::null_mut(),
    }
}

/// # Safety
/// `core` must come from `verso_core_create` and still be alive. The strings must be valid and
/// NUL-terminated.
#[no_mangle]
pub unsafe extern "C" fn verso_core_call(
    core: *const VersoCore,
    command: *const c_char,
    payload: *const c_char,
) -> *mut c_char {
    let run = || {
        // SAFETY: guaranteed by the caller.
        let (core, command, payload) =
            unsafe { (core.as_ref(), borrow_text(command)?, borrow_text(payload)?) };
        core.ok_or("The core is not available")?
            .call(command, payload)
    };
    // A panic must not cross into Swift.
    let result = catch_unwind(AssertUnwindSafe(run))
        .unwrap_or_else(|_| Err("The core stopped on an unexpected error".into()));
    let reply = match result {
        Ok(value) => json!({ "ok": value }),
        Err(error) => json!({ "error": error }),
    };
    // JSON escapes control characters, so the text never contains an inner NUL.
    CString::new(reply.to_string())
        .unwrap_or_default()
        .into_raw()
}

/// # Safety
/// `text` must be NULL or a string returned by `verso_core_call` that was not released yet.
#[no_mangle]
pub unsafe extern "C" fn verso_string_free(text: *mut c_char) {
    if !text.is_null() {
        // SAFETY: guaranteed by the caller.
        drop(unsafe { CString::from_raw(text) });
    }
}

/// # Safety
/// `core` must be NULL or come from `verso_core_create`, and must not be used afterwards.
#[no_mangle]
pub unsafe extern "C" fn verso_core_destroy(core: *mut VersoCore) {
    if !core.is_null() {
        // SAFETY: guaranteed by the caller.
        drop(unsafe { Box::from_raw(core) });
    }
}

/// Marks a photo that belongs to no group.
const NO_GROUP: u32 = u32::MAX;

/// Groups look-alike photos. Writes the group of each photo in `groups`, and the distance between
/// the two closest photos of that group in `distances`. Returns `false` when nothing was written.
///
/// # Safety
/// `hashes`, `groups` and `distances` must each hold `count` values.
#[no_mangle]
pub unsafe extern "C" fn verso_group_similar_hashes(
    hashes: *const u64,
    count: usize,
    max_distance: u32,
    groups: *mut u32,
    distances: *mut u32,
) -> bool {
    if count == 0 || hashes.is_null() || groups.is_null() || distances.is_null() {
        return false;
    }
    // SAFETY: guaranteed by the caller.
    let hashes = unsafe { slice::from_raw_parts(hashes, count) };
    let Ok(found) = catch_unwind(|| group_similar_hashes(hashes, max_distance)) else {
        return false;
    };
    // SAFETY: guaranteed by the caller.
    let (groups, distances) = unsafe {
        (
            slice::from_raw_parts_mut(groups, count),
            slice::from_raw_parts_mut(distances, count),
        )
    };
    groups.fill(NO_GROUP);
    distances.fill(0);
    for (group, id) in found.iter().zip(0..) {
        for &member in &group.members {
            groups[member] = id;
            distances[member] = group.min_distance;
        }
    }
    true
}

/// Groups the faces that look like the same person. Writes the group of each face in `groups`.
/// Returns `false` when nothing was written.
///
/// # Safety
/// `embeddings` must hold `count * dimension` values. `photos` and `groups` must hold `count`.
#[no_mangle]
pub unsafe extern "C" fn verso_cluster_faces(
    embeddings: *const f32,
    dimension: usize,
    photos: *const u32,
    count: usize,
    minimum_average: f32,
    minimum_similarity: f32,
    groups: *mut u32,
) -> bool {
    let Some(length) = count.checked_mul(dimension) else {
        return false;
    };
    if length == 0 || embeddings.is_null() || photos.is_null() || groups.is_null() {
        return false;
    }
    // SAFETY: guaranteed by the caller.
    let (embeddings, photos) = unsafe {
        (
            slice::from_raw_parts(embeddings, length),
            slice::from_raw_parts(photos, count),
        )
    };
    let faces: Vec<&[f32]> = embeddings.chunks_exact(dimension).collect();
    let thresholds = FaceThresholds {
        average: minimum_average,
        minimum: minimum_similarity,
    };
    let Ok(found) = catch_unwind(|| cluster_faces(&faces, photos, thresholds)) else {
        return false;
    };
    // SAFETY: guaranteed by the caller.
    let groups = unsafe { slice::from_raw_parts_mut(groups, count) };
    for (members, id) in found.iter().zip(0..) {
        for &member in members {
            groups[member] = id;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_errors_as_json_and_never_crashes_on_bad_input() {
        let directory = std::env::temp_dir().join(format!("verso-ffi-{}", std::process::id()));
        let config = CString::new(json!({ "undoDirectory": directory }).to_string()).unwrap();
        let call = |core: *const VersoCore, command: &str, payload: &str| -> Value {
            let (command, payload) = (CString::new(command), CString::new(payload));
            let (command, payload) = (command.unwrap(), payload.unwrap());
            // SAFETY: the strings live until the end of the call and the reply is freed once.
            unsafe {
                let reply = verso_core_call(core, command.as_ptr(), payload.as_ptr());
                let value = serde_json::from_str(borrow_text(reply).unwrap()).unwrap();
                verso_string_free(reply);
                value
            }
        };
        // SAFETY: `config` is valid and the core is destroyed once, at the end.
        unsafe {
            assert!(verso_core_create(std::ptr::null()).is_null());
            let core = verso_core_create(config.as_ptr());
            assert_eq!(
                call(core, "latestMetadataActionAt", "null"),
                json!({ "ok": null })
            );
            assert_eq!(call(core, "undoMetadata", "null"), json!({ "ok": [] }));
            assert!(call(core, "applyMetadata", "{").get("error").is_some());
            assert!(call(core, "unknown", "null").get("error").is_some());
            assert!(call(std::ptr::null(), "undoMetadata", "null")
                .get("error")
                .is_some());
            verso_core_destroy(core);
        }
    }
}
