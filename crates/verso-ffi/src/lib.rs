//! C interface of the shared core, used by the Swift macOS host.
//!
//! Commands and results are JSON, so adding one never changes the interface itself. Vectors are
//! base64 texts of 32-bit little-endian numbers.

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::ffi::{c_char, CStr, CString};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;
use std::sync::Arc;
use verso_core::crop::save_cropped_copy;
use verso_core::metadata::{MediaMetadataDTO, MediaMetadataPatch};
use verso_core::metadata_engine::{ExifToolCommand, MetadataEdit};
use verso_core::naming::{classify_media, MediaKind};
use verso_core::photo_index::{
    analyze_people, find_similar_photos, PhotoAnalysis, PhotoStamp, Setting,
    SettingModel, SettingReading,
};
use verso_core::photo_library::PhotoLibrary;
use verso_core::places::search_places;
use verso_core::printed_date::PhotoText;
use verso_core::rules::RuleBook;

pub struct VersoCore {
    library: Arc<PhotoLibrary>,
    rules: RuleBook,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Config {
    undo_directory: PathBuf,
    index_file: PathBuf,
    state_file: PathBuf,
    /// Used until the person chooses one.
    language: String,
    #[serde(default)]
    exiftool_directories: Vec<PathBuf>,
    #[serde(default)]
    describer_directories: Vec<PathBuf>,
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
struct OutdatedPhotosRequest {
    model: String,
    photos: Vec<PhotoStamp>,
}

#[derive(Deserialize)]
struct SaveSettingRequest {
    path: String,
    /// `None` when the photo could not be read.
    reading: Option<SettingReading>,
}

#[derive(Deserialize)]
struct SaveTextRequest {
    path: String,
    lines: Vec<String>,
}

#[derive(Deserialize)]
struct SaveAnalysesRequest {
    model: String,
    analyses: Vec<PhotoAnalysis>,
}

#[derive(Deserialize)]
struct ForgetMissingRequest {
    folder: PathBuf,
    existing: Vec<String>,
}

#[derive(Deserialize)]
struct PeopleRequest {
    model: String,
    photos: Vec<MediaMetadataDTO>,
    gallery: Vec<MediaMetadataDTO>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SimilarPhotosRequest {
    anchor: String,
    photos: Vec<MediaMetadataDTO>,
    max_results: usize,
    min_similarity_pct: i32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MediaRequest {
    /// An album or a watched folder.
    #[serde(rename = "ruleID")]
    rule_id: String,
    relative_subfolder_path: Option<String>,
    recursive: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MediaFile {
    path: PathBuf,
    relative_folder: String,
}

#[derive(Deserialize)]
struct CarryRequest {
    source: PathBuf,
    exported: PathBuf,
}

#[derive(Deserialize)]
struct PlacesRequest {
    query: String,
    language: String,
}

impl VersoCore {
    fn new(config: Config) -> Self {
        let mut directories = config.exiftool_directories;
        directories.extend(ExifToolCommand::bundled_directories());
        let exiftool = ExifToolCommand::locate(&directories);
        let library = PhotoLibrary::new(exiftool, config.undo_directory, config.index_file);
        let library = Arc::new(library);
        Self {
            rules: RuleBook::with_programs(
                Some(config.state_file),
                Arc::clone(&library),
                &config.language,
                &config.describer_directories,
            ),
            library,
        }
    }

    /// The host only says which files it found. What they contain is already in the index.
    fn recall(&self, mut items: Vec<MediaMetadataDTO>) -> Result<Vec<MediaMetadataDTO>, String> {
        self.library.index.recall_metadata(&mut items)?;
        Ok(items)
    }

    fn call(&self, command: &str, payload: &str) -> Result<Value, String> {
        let index = &self.library.index;
        match command {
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
                let (edits, group) = (self.rules.read_choices(&edits), &request.undo_group);
                answer(self.rules.edit_photos(|library| library.apply(&edits, group))?)
            }
            "rotatePhotos" => {
                let request: RotateRequest = parse(payload)?;
                let RotateRequest { paths, degrees_clockwise, undo_group } = &request;
                answer(self.rules.edit_photos(|library| {
                    library.rotate(paths, *degrees_clockwise, undo_group)
                })?)
            }
            "undoMetadata" => answer(self.rules.undo_metadata()?),
            "redoMetadata" => answer(self.rules.redo_metadata()?),
            "canUndoMetadata" => answer(self.library.can_undo()),
            "recallMetadata" => answer(self.recall(parse(payload)?)?),
            "saveMetadata" => {
                answer(self.library.remember(parse(payload)?))
            }
            "carrySidecar" => {
                let request: CarryRequest = parse(payload)?;
                answer(self.library.carry_sidecar(&request.source, &request.exported)?)
            }
            "saveCroppedCopy" => answer(save_cropped_copy(&self.library, &parse(payload)?)?),
            "outdatedPhotos" => {
                let request: OutdatedPhotosRequest = parse(payload)?;
                answer(index.outdated(&request.model, &request.photos)?)
            }
            "saveAnalyses" => {
                let request: SaveAnalysesRequest = parse(payload)?;
                answer(index.save(&request.model, &request.analyses)?)
            }
            "photosWithoutLook" => {
                let paths: Vec<String> = parse(payload)?;
                let paths: Vec<&str> = paths.iter().map(String::as_str).collect();
                answer(index.without_look(&paths)?)
            }
            "photosWithoutSetting" => {
                let paths: Vec<String> = parse(payload)?;
                let paths: Vec<&str> = paths.iter().map(String::as_str).collect();
                answer(index.without_setting(SettingModel::Vision, &paths)?)
            }
            "photosWithoutText" => {
                let paths: Vec<String> = parse(payload)?;
                let paths: Vec<&str> = paths.iter().map(String::as_str).collect();
                answer(index.without_text(&paths)?)
            }
            "saveTextLines" => {
                let request: SaveTextRequest = parse(payload)?;
                answer(index.save_text(&request.path, &PhotoText::of(&request.lines))?)
            }
            "saveSetting" => {
                let request: SaveSettingRequest = parse(payload)?;
                let setting = request.reading.map(Setting::of).unwrap_or_default();
                answer(index.save_setting(&request.path, &setting)?)
            }
            "studyLook" => answer(index.study_look(&parse::<String>(payload)?)?),
            "forgetMissingPhotos" => {
                let request: ForgetMissingRequest = parse(payload)?;
                let existing: Vec<&str> = request.existing.iter().map(String::as_str).collect();
                answer(index.forget_missing(&request.folder, &existing)?)
            }
            "analyzePeople" => {
                let request: PeopleRequest = parse(payload)?;
                let photos = self.recall(request.photos)?;
                let gallery = self.recall(request.gallery)?;
                answer(analyze_people(index, &photos, &gallery, &request.model)?)
            }
            "analyzeScans" => {
                let photos = self.recall(parse(payload)?)?;
                answer(self.rules.analyze_scans(&photos)?)
            }
            "findSimilarPhotos" => {
                let request: SimilarPhotosRequest = parse(payload)?;
                let photos = self.recall(request.photos)?;
                answer(find_similar_photos(
                    index,
                    &request.anchor,
                    &photos,
                    request.max_results,
                    request.min_similarity_pct,
                )?)
            }
            "dismissSuggestions" => {
                let keys: Vec<String> = parse(payload)?;
                answer(index.dismiss(&keys)?)
            }
            "indexStats" => answer(index.stats(&parse::<String>(payload)?)?),
            "clearIndex" => answer(index.clear()?),
            "listMedia" => {
                let request: MediaRequest = parse(payload)?;
                let subfolder = request.relative_subfolder_path.as_deref();
                let files = self.rules.list_media(&request.rule_id, subfolder, request.recursive);
                let files = files.into_iter();
                answer(files.map(|(path, relative_folder)| MediaFile { path, relative_folder })
                    .collect::<Vec<_>>())
            }
            "searchPlaces" => {
                let request: PlacesRequest = parse(payload)?;
                search_places(&request.query, &request.language).and_then(answer)
            }
            _ => self.call_rules(command, &parse(payload)?),
        }
    }

    fn call_rules(&self, command: &str, payload: &Value) -> Result<Value, String> {
        let answer = self.rules.call(command, payload);
        answer
            .or_else(|| self.rules.call_from_host(command, payload))
            .unwrap_or_else(|| Err(format!("Unknown core command: {command}")))
    }
}

fn answer(value: impl Serialize) -> Result<Value, String> {
    serde_json::to_value(value).map_err(|e| e.to_string())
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

/// 1 for a photo, 2 for a video and 0 for anything else.
///
/// # Safety
/// `filename` must be NULL or a valid, NUL-terminated string.
#[no_mangle]
pub unsafe extern "C" fn verso_media_kind(filename: *const c_char) -> i32 {
    // SAFETY: guaranteed by the caller.
    match unsafe { borrow_text(filename) }.map(classify_media) {
        Ok(MediaKind::Photo) => 1,
        Ok(MediaKind::Video) => 2,
        Ok(MediaKind::Other) | Err(_) => 0,
    }
}

/// What the lines read on a photo say, as `PhotoText`. `lines` is a JSON list of texts.
///
/// # Safety
/// `lines` must be NULL or a valid, NUL-terminated string.
#[no_mangle]
pub unsafe extern "C" fn verso_read_photo_text(lines: *const c_char) -> *mut c_char {
    // SAFETY: guaranteed by the caller.
    let lines: Vec<String> = unsafe { borrow_text(lines) }.and_then(parse).unwrap_or_default();
    let text = json!(PhotoText::of(&lines));
    CString::new(text.to_string()).unwrap_or_default().into_raw()
}

/// # Safety
/// `text` must be NULL or a string returned by this library that was not released yet.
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn answers_errors_as_json_and_never_crashes_on_bad_input() {
        let directory = std::env::temp_dir().join(format!("verso-ffi-{}", std::process::id()));
        let config = CString::new(json!({
            "undoDirectory": directory,
            "indexFile": directory.join("index.sqlite"),
            "stateFile": directory.join("state.json"),
            "language": "en",
        }).to_string()).unwrap();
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
                call(core, "canUndoMetadata", "null"),
                json!({ "ok": false })
            );
            assert_eq!(call(core, "undoMetadata", "null"), json!({ "ok": [] }));
            assert!(call(core, "applyMetadata", "{").get("error").is_some());
            let missing = json!({ "ruleID": "missing", "recursive": true });
            assert_eq!(call(core, "listMedia", &missing.to_string()), json!({ "ok": [] }));
            let kinds = ["a.HEIC", "a.mov", "a.txt"].map(|name| CString::new(name).unwrap());
            assert_eq!(kinds.map(|name| verso_media_kind(name.as_ptr())), [1, 2, 0]);
            assert_eq!(verso_media_kind(std::ptr::null()), 0);
            assert!(call(core, "unknown", "null").get("error").is_some());
            assert!(call(std::ptr::null(), "undoMetadata", "null")
                .get("error")
                .is_some());
            verso_core_destroy(core);
        }
    }
}
