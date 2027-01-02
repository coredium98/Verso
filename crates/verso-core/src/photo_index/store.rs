//! What Verso knows about photos, kept in one SQLite file: the metadata they contain and what
//! was learned by looking at them.
//!
//! The metadata is quick to read again. The analysis can always be done again, but it takes hours on a large library and the
//! suggestions a person refused cannot be guessed. All of it follows the photos when Verso moves them.

use super::look::{Look, CLOTHES_SIZE};
use super::setting::{Setting, SettingModel};
use super::IndexStats;
use crate::local_scenes::read_setting;
use crate::metadata::{file_stat_ms, FaceRegion, MediaMetadataDTO};
use crate::printed_date::PhotoText;
use crate::sidecar;
use crate::system_media::text_lines;
use crate::thumbnails::open_upright;
use base64::prelude::{Engine, BASE64_STANDARD};
use rusqlite::{params, Connection, ErrorCode, OptionalExtension, Row};
use serde::{Deserialize, Deserializer, Serialize};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs;
use std::io::ErrorKind;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf, MAIN_SEPARATOR};
use std::sync::{Mutex, PoisonError};
use std::time::Duration;

/// Raise it with every change of the tables, and add the matching step to `migrate`.
const SCHEMA_VERSION: i64 = 11;

/// Raise it when more dates can be read on the photos: those without one are then read again.
const TEXT_VERSION: i64 = 2;

const ANALYSIS_TABLES: &str = "
    CREATE TABLE photos (
        id INTEGER PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        file_size INTEGER NOT NULL,
        modified_ms INTEGER NOT NULL,
        model TEXT,
        dhash INTEGER,
        rotation_deg INTEGER NOT NULL,
        ocr_date_iso TEXT,
        ocr_date_raw TEXT,
        ocr_text TEXT,
        scene_tags TEXT NOT NULL,
        sharpness REAL,
        color_cast TEXT,
        feature_print BLOB NOT NULL
    );
    CREATE TABLE faces (
        photo_id INTEGER NOT NULL REFERENCES photos(id) ON DELETE CASCADE,
        position INTEGER NOT NULL,
        x REAL NOT NULL,
        y REAL NOT NULL,
        width REAL NOT NULL,
        height REAL NOT NULL,
        embedding BLOB NOT NULL,
        PRIMARY KEY (photo_id, position)
    );
    CREATE TABLE dismissals (
        path TEXT NOT NULL,
        scope TEXT NOT NULL,
        detail TEXT NOT NULL,
        PRIMARY KEY (path, scope, detail)
    ) WITHOUT ROWID;
";

/// `summary` is the JSON of `MediaMetadataDTO`. When more is read from the photos, a new step of
/// `migrate` must empty this table, or known photos would never show it.
const METADATA_TABLE: &str = "
    CREATE TABLE metadata (
        path TEXT PRIMARY KEY,
        file_size INTEGER NOT NULL,
        modified_ms INTEGER NOT NULL,
        sidecar_ms INTEGER,
        summary TEXT NOT NULL
    );
";

/// `clothes` holds one vector for each face of the photo.
const LOOKS_TABLE: &str = "
    CREATE TABLE looks (
        photo_id INTEGER PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
        border REAL NOT NULL,
        is_monochrome INTEGER NOT NULL,
        clothes BLOB NOT NULL
    );
";

/// `parts` holds whole numbers of 8 bits, to multiply by `step`.
const SETTINGS_TABLE: &str = "
    CREATE TABLE settings (
        photo_id INTEGER PRIMARY KEY REFERENCES photos(id) ON DELETE CASCADE,
        whole BLOB NOT NULL,
        step REAL NOT NULL,
        parts BLOB NOT NULL,
        colors BLOB NOT NULL
    );
";

/// What a person said of a group of photos, one line for each photo. The photos of a confirmed
/// event have the same number in `event`. `unknown` was answered before Verso kept the difference.
const EVENT_ANSWERS_TABLE: &str = "
    CREATE TABLE event_answers (
        path TEXT PRIMARY KEY,
        answer TEXT NOT NULL CHECK (answer IN ('confirmed', 'refused', 'unknown')),
        event INTEGER,
        CHECK ((answer = 'confirmed') = (event IS NOT NULL))
    ) WITHOUT ROWID;
";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum EventAnswer {
    /// The photos of one event share a number.
    Confirmed(i64),
    Refused,
    /// Either of them: it was answered before Verso kept the difference.
    Unknown,
}

/// What was said of the event of a photo, before and after an answer.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EventAnswerChange {
    pub path: String,
    pub before: Option<EventAnswer>,
    pub after: Option<EventAnswer>,
}

/// One version of a photo file. What is known about it is valid as long as it does not change.
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoStamp {
    pub path: String,
    pub file_size: u64,
    pub modified_ms: i64,
}

impl PhotoStamp {
    pub(crate) fn read(path: &Path) -> Self {
        let (file_size, modified_ms) = file_stat_ms(path);
        Self {
            path: path.to_string_lossy().into_owned(),
            file_size,
            modified_ms,
        }
    }

    /// The hosts do not round times the same way, so one millisecond of difference is accepted.
    fn matches(&self, file_size: u64, modified_ms: i64) -> bool {
        self.file_size == file_size && self.modified_ms.abs_diff(modified_ms) <= 1
    }
}

#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoScan {
    pub dhash: Option<u64>,
    pub rotation_deg: i32,
    pub ocr_date_iso: Option<String>,
    pub ocr_date_raw: Option<String>,
    pub ocr_text: Option<String>,
    pub scene_tags: Vec<String>,
    pub sharpness: Option<f64>,
    pub color_cast: Option<String>,
    /// Empty when it was not loaded.
    #[serde(deserialize_with = "floats_from_base64")]
    pub feature_print: Vec<f32>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedFace {
    /// `x` and `y` are the middle of the face. Everything goes from 0 to 1.
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    #[serde(deserialize_with = "floats_from_base64")]
    pub embedding: Vec<f32>,
}

impl DetectedFace {
    /// Region without a name. `position` is the place of the face in its photo.
    pub fn region(&self, path: &str, position: usize, model: &str) -> FaceRegion {
        FaceRegion {
            id: format!("{path}#{position}"),
            name: String::new(),
            x: self.x,
            y: self.y,
            width: self.width,
            height: self.height,
            source: model.to_string(),
        }
    }
}

/// Everything one analysis found in a photo.
#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct PhotoAnalysis {
    pub photo: PhotoStamp,
    pub scan: PhotoScan,
    pub faces: Vec<DetectedFace>,
    /// Added later by `study_look` when the host did not look for it.
    #[serde(skip)]
    pub look: Option<Look>,
    /// `None` when nothing could read it. The host of macOS gives it later.
    #[serde(skip)]
    pub setting: Option<Setting>,
}

pub struct PhotoIndex {
    file: PathBuf,
    /// Opened by the first use, because upgrading a large index takes time.
    connection: Mutex<Option<Connection>>,
}

impl PhotoIndex {
    pub fn new(file: PathBuf) -> Self {
        Self {
            file,
            connection: Mutex::new(None),
        }
    }

    pub fn default_file() -> PathBuf {
        let base = dirs::cache_dir().unwrap_or_else(std::env::temp_dir);
        base.join("io.github.coredium98.Verso").join("verso-index.sqlite")
    }

    /// Completes `items` with the metadata already read from the same version of their files.
    pub fn recall_metadata(&self, items: &mut [MediaMetadataDTO]) -> Result<(), String> {
        self.run(|connection| {
            let sql =
                "SELECT file_size, modified_ms, summary, sidecar_ms FROM metadata WHERE path = ?1";
            let mut statement = connection.prepare(sql)?;
            for item in items {
                let read = |row: &Row| {
                    Ok((stamp(row, 0)?, row.get::<_, String>(2)?, row.get::<_, Option<i64>>(3)?))
                };
                let known = statement.query_row([&item.file_path], read).optional()?;
                let Some(((file_size, modified_ms), summary, sidecar_ms)) = known else {
                    continue;
                };
                if !PhotoStamp::from(&*item).matches(file_size, modified_ms)
                    || sidecar::modified_ms(Path::new(&item.file_path)) != sidecar_ms
                {
                    continue;
                }
                // An unreadable summary is only read again from the photo.
                if let Ok(summary) = serde_json::from_str::<MediaMetadataDTO>(&summary) {
                    // The file may have moved since, or left this computer for the cloud.
                    let file = std::mem::replace(item, summary);
                    item.file_path = file.file_path;
                    item.filename = file.filename;
                    item.media_kind = file.media_kind;
                    item.relative_folder = file.relative_folder;
                    item.is_cloud_evicted = file.is_cloud_evicted;
                }
            }
            Ok(())
        })
    }

    /// True when one of these photos is not anymore the version that was read. Photos that were
    /// never read do not count.
    pub fn has_outdated_metadata(&self, photos: &[PathBuf]) -> Result<bool, String> {
        self.run(|connection| {
            let sql = "SELECT file_size, modified_ms, sidecar_ms FROM metadata WHERE path = ?1";
            let mut statement = connection.prepare(sql)?;
            for photo in photos {
                let read = |row: &Row| Ok((stamp(row, 0)?, row.get::<_, Option<i64>>(2)?));
                let known = statement.query_row([photo.to_string_lossy()], read).optional()?;
                if known.is_some_and(|((file_size, modified_ms), sidecar_ms)| {
                    !PhotoStamp::read(photo).matches(file_size, modified_ms)
                        || sidecar::modified_ms(photo) != sidecar_ms
                }) {
                    return Ok(true);
                }
            }
            Ok(false)
        })
    }

    /// Remembers what was read from these files. Items that were not read are ignored, and those of
    /// a file that changed since: a slow reading must not replace what an edit wrote.
    pub fn save_metadata(&self, items: &[MediaMetadataDTO]) -> Result<(), String> {
        let is_read = |item: &&MediaMetadataDTO| {
            let has_changed = || {
                let path = Path::new(&item.file_path);
                let (file_size, modified_ms) = file_stat_ms(path);
                path.exists() && !PhotoStamp::from(*item).matches(file_size, modified_ms)
            };
            item.metadata_loaded
                && !item.is_cloud_evicted
                && item.modified_at_unix_ms > 0
                && !has_changed()
        };
        self.run(|connection| {
            let transaction = connection.transaction()?;
            {
                let mut statement = transaction.prepare(
                    "INSERT OR REPLACE INTO metadata
                         (path, file_size, modified_ms, sidecar_ms, summary)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                )?;
                for item in items.iter().filter(is_read) {
                    statement.execute(params![
                        item.file_path,
                        item.file_size_bytes as i64,
                        item.modified_at_unix_ms,
                        sidecar::modified_ms(Path::new(&item.file_path)),
                        serde_json::to_string(item).unwrap_or_default(),
                    ])?;
                }
            }
            transaction.commit()
        })
    }

    /// Forgets the metadata of files that were just changed. Some disks store dates too roughly
    /// to notice it.
    pub fn forget_metadata(&self, paths: &[&Path]) -> Result<(), String> {
        self.run(|connection| {
            let transaction = connection.transaction()?;
            for path in paths {
                transaction
                    .execute("DELETE FROM metadata WHERE path = ?1", [path.to_string_lossy()])?;
            }
            transaction.commit()
        })
    }

    /// Photos that `model` never analyzed, or that changed since.
    pub fn outdated(&self, model: &str, photos: &[PhotoStamp]) -> Result<Vec<String>, String> {
        self.run(|connection| {
            let sql = "SELECT file_size, modified_ms, model FROM photos WHERE path = ?1";
            let mut statement = connection.prepare(sql)?;
            let mut outdated = Vec::new();
            for photo in photos {
                let is_current = |row: &Row| {
                    let used_model: Option<String> = row.get(2)?;
                    let (file_size, modified_ms) = stamp(row, 0)?;
                    Ok(photo.matches(file_size, modified_ms)
                        && used_model.as_deref() == Some(model))
                };
                let current = statement.query_row([&photo.path], is_current).optional()?;
                if current != Some(true) {
                    outdated.push(photo.path.clone());
                }
            }
            Ok(outdated)
        })
    }

    /// Replaces everything known about these photos.
    pub fn save(&self, model: &str, analyses: &[PhotoAnalysis]) -> Result<(), String> {
        self.run(|connection| {
            let transaction = connection.transaction()?;
            {
                let mut save_photo = transaction.prepare(
                    "INSERT INTO photos (path, file_size, modified_ms, model, dhash, rotation_deg,
                         ocr_date_iso, ocr_date_raw, ocr_text, scene_tags, sharpness, color_cast,
                         feature_print, text_version)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
                     ON CONFLICT (path) DO UPDATE SET
                         file_size = excluded.file_size, modified_ms = excluded.modified_ms,
                         model = excluded.model, dhash = excluded.dhash,
                         rotation_deg = excluded.rotation_deg,
                         ocr_date_iso = excluded.ocr_date_iso, ocr_date_raw = excluded.ocr_date_raw,
                         ocr_text = excluded.ocr_text, scene_tags = excluded.scene_tags,
                         sharpness = excluded.sharpness, color_cast = excluded.color_cast,
                         feature_print = excluded.feature_print,
                         text_version = excluded.text_version
                     RETURNING id",
                )?;
                let mut remove_faces =
                    transaction.prepare("DELETE FROM faces WHERE photo_id = ?1")?;
                let mut remove_look =
                    transaction.prepare("DELETE FROM looks WHERE photo_id = ?1")?;
                let mut remove_setting =
                    transaction.prepare("DELETE FROM settings WHERE photo_id = ?1")?;
                let mut save_face = transaction.prepare(
                    "INSERT INTO faces (photo_id, position, x, y, width, height, embedding)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                )?;
                for PhotoAnalysis { photo, scan, faces, look, setting } in analyses {
                    let values = params![
                        photo.path,
                        photo.file_size as i64,
                        photo.modified_ms,
                        model,
                        scan.dhash.map(|hash| hash as i64),
                        scan.rotation_deg,
                        scan.ocr_date_iso,
                        scan.ocr_date_raw,
                        scan.ocr_text,
                        serde_json::to_string(&scan.scene_tags).unwrap_or_default(),
                        scan.sharpness,
                        scan.color_cast,
                        bytes_of(&scan.feature_print),
                        TEXT_VERSION,
                    ];
                    let id: i64 = save_photo.query_row(values, |row| row.get(0))?;
                    remove_faces.execute([id])?;
                    remove_look.execute([id])?;
                    remove_setting.execute([id])?;
                    for (position, face) in faces.iter().enumerate() {
                        save_face.execute(params![
                            id,
                            position as i64,
                            face.x,
                            face.y,
                            face.width,
                            face.height,
                            bytes_of(&face.embedding)
                        ])?;
                    }
                    if let Some(look) = look {
                        save_look(&transaction, &photo.path, look)?;
                    }
                    if let Some(setting) = setting {
                        save_setting(&transaction, &photo.path, setting)?;
                    }
                }
            }
            transaction.commit()
        })
    }

    /// What the scans show, without their feature prints.
    pub fn scans(&self, paths: &[&str]) -> Result<HashMap<String, PhotoScan>, String> {
        let sql = "SELECT dhash, rotation_deg, ocr_date_iso, ocr_date_raw, ocr_text, scene_tags,
                       sharpness, color_cast
                   FROM photos WHERE path = ?1";
        self.find_each(paths, sql, |row| {
            let scene_tags: String = row.get(5)?;
            Ok(PhotoScan {
                dhash: row.get::<_, Option<i64>>(0)?.map(|hash| hash as u64),
                rotation_deg: row.get(1)?,
                ocr_date_iso: row.get(2)?,
                ocr_date_raw: row.get(3)?,
                ocr_text: row.get(4)?,
                scene_tags: serde_json::from_str(&scene_tags).unwrap_or_default(),
                sharpness: row.get(6)?,
                color_cast: row.get(7)?,
                feature_print: Vec::new(),
            })
        })
    }

    /// Perceptual hash of every indexed photo. `None` when the picture has no hash.
    pub fn hashes(&self, paths: &[&str]) -> Result<HashMap<String, Option<u64>>, String> {
        self.find_each(paths, "SELECT dhash FROM photos WHERE path = ?1", |row| {
            Ok(row.get::<_, Option<i64>>(0)?.map(|hash| hash as u64))
        })
    }

    /// The analyzed photos whose paper and clothes were never looked at.
    pub fn without_look(&self, paths: &[&str]) -> Result<Vec<String>, String> {
        let sql = "SELECT EXISTS (SELECT 1 FROM looks WHERE photo_id = id) FROM photos
                   WHERE path = ?1";
        self.missing(paths, sql)
    }

    /// The analyzed photos where an earlier version of Verso found no printed date, and that have no
    /// other date. This version can read more of them.
    pub fn without_text(&self, paths: &[&str]) -> Result<Vec<String>, String> {
        let sql = format!(
            "SELECT text_version >= {TEXT_VERSION} OR ocr_date_raw IS NOT NULL OR EXISTS (
                 SELECT 1 FROM metadata WHERE metadata.path = photos.path
                     AND json_extract(summary, '$.captureDateRaw') IS NOT NULL)
             FROM photos WHERE path = ?1"
        );
        self.missing(paths, &sql)
    }

    /// Without effect when the photo is not in the index anymore.
    pub fn save_text(&self, path: &str, text: &PhotoText) -> Result<(), String> {
        self.run(|connection| {
            // The notes that were read before stay: the same words are still on the photo.
            connection.execute(
                "UPDATE photos SET text_version = ?2, ocr_date_iso = ?3, ocr_date_raw = ?4
                 WHERE path = ?1",
                params![path, TEXT_VERSION, text.date_iso, text.date_raw],
            )
        })?;
        Ok(())
    }

    /// Reads the text of a photo that was already analyzed.
    pub fn study_text(&self, path: &str) -> Result<(), String> {
        // An unusual picture says nothing, and must not be opened again each time.
        let lines = catch_unwind(|| text_lines(Path::new(path))).unwrap_or_default();
        self.save_text(path, &PhotoText::of(&lines))
    }

    /// The analyzed photos whose setting was never read by `model`.
    pub fn without_setting(
        &self,
        model: SettingModel,
        paths: &[&str],
    ) -> Result<Vec<String>, String> {
        let sql = format!(
            "SELECT EXISTS (SELECT 1 FROM settings WHERE photo_id = id AND settings.model = '{}')
             FROM photos WHERE path = ?1",
            model.id()
        );
        self.missing(paths, &sql)
    }

    /// The paths of analyzed photos for which `sql` says no.
    fn missing(&self, paths: &[&str], sql: &str) -> Result<Vec<String>, String> {
        let known = self.find_each(paths, sql, |row| row.get::<_, bool>(0))?;
        let is_missing = |path: &&&str| known.get(**path) == Some(&false);
        Ok(paths.iter().filter(is_missing).map(|path| path.to_string()).collect())
    }

    /// Looks at the paper and the clothes of a photo that was already analyzed.
    pub fn study_look(&self, path: &str) -> Result<(), String> {
        let rotation = self.scans(&[path])?.get(path).map_or(0, |scan| scan.rotation_deg);
        let model = self.model_of(path)?.unwrap_or_default();
        let faces = self.faces(&model, &[path])?.remove(path).unwrap_or_default();
        // An unusual picture says nothing, and must not be opened again each time.
        let study = || Some(Look::of(&open_upright(Path::new(path))?, rotation, &faces));
        let look = catch_unwind(AssertUnwindSafe(study)).ok().flatten().unwrap_or_default();
        self.run(|connection| save_look(connection, path, &look))
    }

    pub fn looks(&self, paths: &[&str]) -> Result<HashMap<String, Look>, String> {
        let sql = "SELECT border, is_monochrome, clothes FROM looks
                   JOIN photos ON photos.id = photo_id WHERE path = ?1";
        self.find_each(paths, sql, |row| {
            Ok(Look {
                border: row.get(0)?,
                is_monochrome: row.get(1)?,
                clothes: floats(row, 2)?.chunks(CLOTHES_SIZE).map(<[f32]>::to_vec).collect(),
            })
        })
    }

    /// Without effect when the photo is not in the index anymore.
    pub fn save_setting(&self, path: &str, setting: &Setting) -> Result<(), String> {
        self.run(|connection| save_setting(connection, path, setting))
    }

    /// Reads the setting of a photo that was already analyzed, with the model that comes with the
    /// app.
    pub fn study_setting(&self, path: &str) -> Result<(), String> {
        let study = || open_upright(Path::new(path)).map(|picture| read_setting(&picture)).transpose();
        // An unusual picture says nothing, and must not be opened again each time.
        let setting = catch_unwind(study).unwrap_or(Ok(None))?;
        let setting = setting.unwrap_or_else(|| Setting::unreadable(SettingModel::Siglip2));
        self.save_setting(path, &setting)
    }

    pub fn settings(&self, paths: &[&str]) -> Result<HashMap<String, Setting>, String> {
        let sql = "SELECT whole, step, parts, colors, settings.model FROM settings
                   JOIN photos ON photos.id = photo_id WHERE path = ?1";
        let settings = self.find_each(paths, sql, |row| {
            let parts = row.get_ref(2)?.as_blob()?;
            // Another version of Verso may have used a model that this one does not know.
            let Some(model) = SettingModel::of(row.get_ref(4)?.as_str()?) else { return Ok(None) };
            Ok(Some(Setting {
                model,
                whole: floats(row, 0)?,
                step: row.get(1)?,
                parts: parts.iter().map(|part| part.cast_signed()).collect(),
                colors: floats(row, 3)?,
            }))
        })?;
        Ok(settings.into_iter().filter_map(|(path, setting)| Some((path, setting?))).collect())
    }

    /// Feature prints of photos taken here and there in the whole index.
    pub fn some_feature_prints(&self, count: usize) -> Result<Vec<Vec<f32>>, String> {
        self.run(|connection| {
            connection
                .prepare(
                    // A prime number mixes the photos of all folders, always in the same way.
                    "SELECT feature_print FROM photos WHERE length(feature_print) > 0
                     ORDER BY id * 7919 % 10007, id LIMIT ?1",
                )?
                .query_map([count as i64], |row| floats(row, 0))?
                .collect()
        })
    }

    pub fn feature_prints(&self, paths: &[&str]) -> Result<HashMap<String, Vec<f32>>, String> {
        let sql = "SELECT feature_print FROM photos WHERE path = ?1";
        self.find_each(paths, sql, |row| floats(row, 0))
    }

    /// The model that found the faces of this photo.
    pub fn model_of(&self, path: &str) -> Result<Option<String>, String> {
        let sql = "SELECT model FROM photos WHERE path = ?1";
        Ok(self.find_each(&[path], sql, |row| row.get(0))?.remove(path).flatten())
    }

    /// Everything already read from the photos inside these folders. The files are not opened.
    pub fn known_metadata(&self, folders: &[&Path]) -> Result<Vec<MediaMetadataDTO>, String> {
        self.run(|connection| {
            let sql = "SELECT path, summary FROM metadata WHERE path > ?1 AND path < ?2";
            let mut statement = connection.prepare(sql)?;
            let mut found = BTreeMap::new();
            for folder in folders {
                let (first, last) = paths_inside(&folder.to_string_lossy());
                let rows = statement.query_map([first, last], |row| {
                    Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
                })?;
                for row in rows {
                    let (path, summary) = row?;
                    let Ok(photo) = serde_json::from_str::<MediaMetadataDTO>(&summary) else {
                        continue;
                    };
                    let parent = Path::new(&path).parent().unwrap_or(folder);
                    let relative = parent.strip_prefix(folder).unwrap_or(Path::new(""));
                    let relative_folder = relative.to_string_lossy().replace('\\', "/");
                    // The file may have moved since it was read.
                    found.insert(path.clone(), MediaMetadataDTO {
                        file_path: path,
                        relative_folder,
                        ..photo
                    });
                }
            }
            Ok(found.into_values().collect())
        })
    }

    /// Faces found by `model`, from left to right.
    pub fn faces(
        &self,
        model: &str,
        paths: &[&str],
    ) -> Result<HashMap<String, Vec<DetectedFace>>, String> {
        self.run(|connection| {
            let mut statement = connection.prepare(
                "SELECT x, y, width, height, embedding
                 FROM faces JOIN photos ON photos.id = photo_id
                 WHERE path = ?1 AND model = ?2 ORDER BY position",
            )?;
            let mut found = HashMap::new();
            for path in paths {
                let rows = statement.query_map([path, model], |row| {
                    Ok(DetectedFace {
                        x: row.get(0)?,
                        y: row.get(1)?,
                        width: row.get(2)?,
                        height: row.get(3)?,
                        embedding: floats(row, 4)?,
                    })
                })?;
                let faces = rows.collect::<rusqlite::Result<Vec<_>>>()?;
                if !faces.is_empty() {
                    found.insert(path.to_string(), faces);
                }
            }
            Ok(found)
        })
    }

    /// The colors of this photo were corrected in a copy.
    pub fn forget_color_cast(&self, path: &str) -> Result<(), String> {
        self.dismiss(&[format!("color_cast:{path}")]).map(drop)
    }

    /// Remembers suggestions that must not come back. Returns the ones that were not refused before.
    pub fn dismiss(&self, keys: &[String]) -> Result<Vec<String>, String> {
        let keys: Vec<&str> = keys.iter().map(|k| k.trim()).filter(|k| !k.is_empty()).collect();
        self.run(|connection| {
            let transaction = connection.transaction()?;
            let added = save_dismissals(&transaction, &keys)?;
            transaction.commit()?;
            Ok(added)
        })
    }

    /// Takes answers back, or gives them again.
    pub fn change_answers(
        &self,
        added: &[String],
        removed: &[String],
        events: &[(String, Option<EventAnswer>)],
    ) -> Result<(), String> {
        self.run(|connection| {
            let transaction = connection.transaction()?;
            save_dismissals(&transaction, &added.iter().map(String::as_str).collect::<Vec<_>>())?;
            for key in removed {
                let (scope, path, detail) = split_dismissal(key);
                transaction.execute(
                    "DELETE FROM dismissals WHERE path = ?1 AND scope = ?2 AND detail = ?3",
                    [path, scope, detail],
                )?;
            }
            for (path, answer) in events {
                save_event_answer(&transaction, path, *answer)?;
            }
            transaction.commit()
        })
    }

    pub fn dismissed(&self) -> Result<HashSet<String>, String> {
        self.run(|connection| {
            connection
                .prepare("SELECT scope || path || detail FROM dismissals")?
                .query_map([], |row| row.get(0))?
                .collect()
        })
    }

    /// Keeps what a person said of these photos: they are one event, or they are not. The last
    /// answer of a photo replaces the others. Returns what changed.
    pub fn answer_event(&self, paths: &[String], is_same_event: bool) -> Result<Vec<EventAnswerChange>, String> {
        let known = self.event_answers()?;
        self.run(|connection| {
            let transaction = connection.transaction()?;
            let next = "SELECT COALESCE(MAX(event), 0) + 1 FROM event_answers";
            let next: i64 = transaction.query_row(next, [], |row| row.get(0))?;
            let after = Some(if is_same_event { EventAnswer::Confirmed(next) } else { EventAnswer::Refused });
            for path in paths {
                save_event_answer(&transaction, path, after)?;
            }
            transaction.commit()?;
            let change = |path: &String| EventAnswerChange { path: path.clone(), before: known.get(path).copied(), after };
            Ok(paths.iter().map(change).collect())
        })
    }

    /// The answers about events, by photo.
    pub fn event_answers(&self) -> Result<HashMap<String, EventAnswer>, String> {
        self.run(|connection| {
            connection
                .prepare("SELECT path, answer, event FROM event_answers")?
                .query_map([], |row| {
                    let answer = match (row.get_ref(1)?.as_str()?, row.get(2)?) {
                        (_, Some(event)) => EventAnswer::Confirmed(event),
                        ("refused", _) => EventAnswer::Refused,
                        _ => EventAnswer::Unknown,
                    };
                    Ok((row.get(0)?, answer))
                })?
                .collect()
        })
    }

    /// Runs an edit that leaves the picture itself unchanged, then keeps the analysis valid.
    pub fn keep_through_edit<T>(&self, paths: &[PathBuf], edit: impl FnOnce() -> T) -> T {
        let current: Vec<&PathBuf> = {
            let stamps: Vec<PhotoStamp> = paths.iter().map(|p| PhotoStamp::read(p)).collect();
            let names: Vec<&str> = stamps.iter().map(|s| s.path.as_str()).collect();
            let sql = "SELECT file_size, modified_ms FROM photos WHERE path = ?1";
            // Without an answer, the photos are only analyzed again.
            let known = self.find_each(&names, sql, |row| stamp(row, 0)).unwrap_or_default();
            let is_current = |s: &PhotoStamp| {
                known.get(&s.path).is_some_and(|&(size, modified)| s.matches(size, modified))
            };
            let pairs = paths.iter().zip(&stamps);
            pairs.filter(|(_, s)| is_current(s)).map(|(path, _)| path).collect()
        };
        let result = edit();
        let _ = self.run(|connection| {
            let transaction = connection.transaction()?;
            for path in current {
                let now = PhotoStamp::read(path);
                transaction.execute(
                    "UPDATE photos SET file_size = ?2, modified_ms = ?3 WHERE path = ?1",
                    params![now.path, now.file_size as i64, now.modified_ms],
                )?;
            }
            transaction.commit()
        });
        result
    }

    /// Stops suggesting to turn photos that were just turned. They are analyzed again later.
    pub fn forget_rotations(&self, paths: &[&Path]) -> Result<(), String> {
        self.run(|connection| {
            let transaction = connection.transaction()?;
            for path in paths {
                transaction.execute(
                    "UPDATE photos SET rotation_deg = 0 WHERE path = ?1",
                    [path.to_string_lossy()],
                )?;
            }
            transaction.commit()
        })
    }

    /// Follows files and folders that Verso renamed or moved, in order.
    pub fn follow_renames(&self, renames: &[(PathBuf, PathBuf)]) -> Result<(), String> {
        self.run(|connection| {
            let transaction = connection.transaction()?;
            follow_paths(&transaction, &["photos", "metadata", "dismissals", "event_answers"], renames)?;
            transaction.commit()
        })
    }

    /// Forgets the photos that are no longer in `folder`, except their refused suggestions. `existing` lists all of its
    /// photos. An empty list is ignored: the disk is probably not connected.
    pub fn forget_missing(&self, folder: &Path, existing: &[&str]) -> Result<(), String> {
        if existing.is_empty() {
            return Ok(());
        }
        let existing: HashSet<&str> = existing.iter().copied().collect();
        self.run(|connection| {
            let transaction = connection.transaction()?;
            let (first, last) = paths_inside(&folder.to_string_lossy());
            for table in ["photos", "metadata"] {
                let sql = format!("SELECT path FROM {table} WHERE path > ?1 AND path < ?2");
                let known: Vec<String> = transaction
                    .prepare(&sql)?
                    .query_map([&first, &last], |row| row.get(0))?
                    .collect::<rusqlite::Result<_>>()?;
                let sql = format!("DELETE FROM {table} WHERE path = ?1");
                let mut forget = transaction.prepare(&sql)?;
                for path in known.iter().filter(|path| !existing.contains(path.as_str())) {
                    forget.execute([path])?;
                }
            }
            transaction.commit()
        })
    }

    pub fn stats(&self, model: &str) -> Result<IndexStats, String> {
        let [photos, faces, dismissals, refused] = self.run(|connection| {
            let count = |table: &str| {
                let sql = format!("SELECT COUNT(*) FROM {table}");
                connection.query_row(&sql, [], |row| row.get::<_, i64>(0))
            };
            let refused = "event_answers WHERE answer != 'confirmed'";
            Ok([count("photos")?, count("faces")?, count("dismissals")?, count(refused)?])
        })?;
        let size = |file: &PathBuf| fs::metadata(file).map_or(0, |m| m.len());
        Ok(IndexStats {
            indexed_photo_count: photos as usize,
            indexed_face_count: faces as usize,
            dismissed_suggestion_count: (dismissals + refused) as usize,
            database_size_bytes: database_files(&self.file).iter().map(size).sum(),
            active_face_model: model.to_string(),
        })
    }

    /// Deletes the file itself, so no face stays on the disk.
    pub fn clear(&self) -> Result<(), String> {
        let mut connection = self.connection.lock().unwrap_or_else(PoisonError::into_inner);
        *connection = None;
        let mut files = database_files(&self.file).to_vec();
        files.push(damaged_file(&self.file));
        for file in files {
            match fs::remove_file(&file) {
                Err(e) if e.kind() != ErrorKind::NotFound => return Err(e.to_string()),
                _ => {}
            }
        }
        Ok(())
    }

    fn find_each<T>(
        &self,
        paths: &[&str],
        sql: &str,
        read: impl Fn(&Row) -> rusqlite::Result<T>,
    ) -> Result<HashMap<String, T>, String> {
        self.run(|connection| {
            let mut statement = connection.prepare(sql)?;
            let mut found = HashMap::with_capacity(paths.len());
            for path in paths {
                if let Some(value) = statement.query_row([path], &read).optional()? {
                    found.insert(path.to_string(), value);
                }
            }
            Ok(found)
        })
    }

    fn run<T>(
        &self,
        work: impl FnOnce(&mut Connection) -> rusqlite::Result<T>,
    ) -> Result<T, String> {
        let mut connection = self.connection.lock().unwrap_or_else(PoisonError::into_inner);
        let connection = match &mut *connection {
            Some(open) => open,
            closed => closed.insert(open(&self.file)?),
        };
        work(connection).map_err(|e| format!("Photo index: {e}"))
    }
}

/// Opens the index. An unreadable file is set aside and replaced by an empty index.
fn open(file: &Path) -> Result<Connection, String> {
    let describe = |e: &dyn std::fmt::Display| format!("Photo index: {e}");
    prepare_file(file).map_err(|e| describe(&e))?;
    match connect(file) {
        Err(e) if is_damaged(&e) => {
            let [database, journals @ ..] = database_files(file);
            fs::rename(&database, damaged_file(file)).map_err(|e| describe(&e))?;
            for journal in journals {
                let _ = fs::remove_file(journal);
            }
            prepare_file(file).map_err(|e| describe(&e))?;
            connect(file)
        }
        connected => connected,
    }
    .map_err(|e| describe(&e))
}

fn is_damaged(error: &rusqlite::Error) -> bool {
    let code = error.sqlite_error_code();
    matches!(code, Some(ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase))
}

/// Faces are private: only the account that runs Verso can read the file.
fn prepare_file(file: &Path) -> std::io::Result<()> {
    if let Some(folder) = file.parent() {
        fs::create_dir_all(folder)?;
    }
    let mut options = fs::OpenOptions::new();
    options.create(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        let opened = options.mode(0o600).open(file)?;
        opened.set_permissions(fs::Permissions::from_mode(0o600))
    }
    #[cfg(not(unix))]
    options.open(file).map(|_| ())
}

fn connect(file: &Path) -> rusqlite::Result<Connection> {
    let mut connection = Connection::open(file)?;
    connection.busy_timeout(Duration::from_secs(5))?;
    connection.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA synchronous = NORMAL;
         PRAGMA foreign_keys = ON;
         PRAGMA secure_delete = ON;",
    )?;
    migrate(&mut connection)?;
    Ok(connection)
}

fn migrate(connection: &mut Connection) -> rusqlite::Result<()> {
    let version: i64 = connection.query_row("PRAGMA user_version", [], |row| row.get(0))?;
    if version >= SCHEMA_VERSION {
        return Ok(());
    }
    // The first version had no number.
    let has_first_version: bool = connection.query_row(
        "SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE name = 'indexed_media')",
        [],
        |row| row.get(0),
    )?;
    let transaction = connection.transaction()?;
    if version < 2 {
        transaction.execute_batch(ANALYSIS_TABLES)?;
        if has_first_version {
            import_first_version(&transaction)?;
        }
    }
    if version < 5 {
        transaction.execute_batch("DROP TABLE IF EXISTS metadata;")?;
        transaction.execute_batch(METADATA_TABLE)?;
    }
    if version < 6 {
        transaction.execute_batch(LOOKS_TABLE)?;
    }
    if version < 7 {
        transaction.execute_batch(SETTINGS_TABLE)?;
    }
    if version < 8 {
        // Only Vision read the settings until then.
        transaction.execute_batch(&format!(
            "ALTER TABLE settings ADD COLUMN model TEXT NOT NULL DEFAULT '{}';",
            SettingModel::Vision.id()
        ))?;
    }
    if version < 9 {
        transaction.execute_batch(
            "ALTER TABLE photos ADD COLUMN text_version INTEGER NOT NULL DEFAULT 1;",
        )?;
    }
    if version < 10 {
        transaction.execute_batch(EVENT_ANSWERS_TABLE)?;
        // Accepted or refused, a group was kept in the same way until then.
        transaction.execute_batch(
            "INSERT INTO event_answers (path, answer)
                 SELECT DISTINCT path, 'unknown' FROM dismissals WHERE scope = 'event:';
             DELETE FROM dismissals WHERE scope = 'event:';",
        )?;
    }
    if version < 11 {
        // Videos, empty dates and keywords were not read the same way until then.
        transaction.execute_batch("DELETE FROM metadata;")?;
    }
    transaction.pragma_update(None, "user_version", SCHEMA_VERSION)?;
    transaction.commit()?;
    if has_first_version {
        connection.execute_batch("VACUUM")?;
    }
    Ok(())
}

/// Version 1 repeated the path of the photo in every table, and had no version number.
fn import_first_version(connection: &Connection) -> rusqlite::Result<()> {
    for column in ["sharpness_score REAL", "detected_color_cast TEXT", "feature_print_blob BLOB"] {
        // The oldest files miss these columns. Adding one that exists fails, without effect.
        let _ = connection.execute(&format!("ALTER TABLE indexed_media ADD COLUMN {column}"), []);
    }
    connection.execute_batch(
        "INSERT INTO photos (path, file_size, modified_ms, model, dhash, rotation_deg,
             ocr_date_iso, ocr_date_raw, ocr_text, scene_tags, sharpness, color_cast, feature_print)
         SELECT file_path, file_size, mtime_ms,
             -- Without a model, the photo is analyzed again. A photo without faces did not say
             -- which model looked at it: the last one used is the best answer.
             CASE WHEN dhash IS NOT NULL AND sharpness_score IS NOT NULL
                      AND length(feature_print_blob) > 0
                 THEN COALESCE(
                     (SELECT embedding_model FROM indexed_faces f
                      WHERE f.file_path = m.file_path LIMIT 1),
                     (SELECT embedding_model FROM indexed_faces f
                      ORDER BY f.rowid DESC LIMIT 1))
             END,
             dhash, suggested_rotation_deg, ocr_date_iso, ocr_date_raw, ocr_text, scene_tags_json,
             sharpness_score, detected_color_cast, COALESCE(feature_print_blob, x'')
         FROM indexed_media m;

         INSERT INTO faces (photo_id, position, x, y, width, height, embedding)
         SELECT photos.id, row_number() OVER (PARTITION BY photos.id ORDER BY x) - 1,
             x, y, width, height, embedding_blob
         FROM indexed_faces JOIN photos ON path = file_path;",
    )?;
    let keys: Vec<String> = connection
        .prepare("SELECT dismiss_key FROM dismissed_suggestions")?
        .query_map([], |row| row.get(0))?
        .collect::<rusqlite::Result<_>>()?;
    save_dismissals(connection, &keys.iter().map(String::as_str).collect::<Vec<_>>())?;
    connection.execute_batch(
        "DROP TABLE indexed_faces; DROP TABLE indexed_media; DROP TABLE dismissed_suggestions;",
    )
}

/// Without effect when the photo is not in the index anymore.
fn save_look(connection: &Connection, path: &str, look: &Look) -> rusqlite::Result<()> {
    connection.execute(
        "INSERT OR REPLACE INTO looks (photo_id, border, is_monochrome, clothes)
         SELECT id, ?2, ?3, ?4 FROM photos WHERE path = ?1",
        params![path, look.border, look.is_monochrome, bytes_of(&look.clothes.concat())],
    )?;
    Ok(())
}

/// Without effect when the photo is not in the index anymore.
fn save_setting(connection: &Connection, path: &str, setting: &Setting) -> rusqlite::Result<()> {
    let parts: Vec<u8> = setting.parts.iter().map(|part| part.cast_unsigned()).collect();
    connection.execute(
        "INSERT OR REPLACE INTO settings (photo_id, model, whole, step, parts, colors)
         SELECT id, ?2, ?3, ?4, ?5, ?6 FROM photos WHERE path = ?1",
        params![
            path,
            setting.model.id(),
            bytes_of(&setting.whole),
            setting.step,
            parts,
            bytes_of(&setting.colors)
        ],
    )?;
    Ok(())
}

fn save_event_answer(
    connection: &Connection,
    path: &str,
    answer: Option<EventAnswer>,
) -> rusqlite::Result<()> {
    let (word, event) = match answer {
        None => {
            connection.execute("DELETE FROM event_answers WHERE path = ?1", [path])?;
            return Ok(());
        }
        Some(EventAnswer::Confirmed(event)) => ("confirmed", Some(event)),
        Some(EventAnswer::Refused) => ("refused", None),
        Some(EventAnswer::Unknown) => ("unknown", None),
    };
    connection.execute(
        "INSERT OR REPLACE INTO event_answers (path, answer, event) VALUES (?1, ?2, ?3)",
        params![path, word, event],
    )?;
    Ok(())
}

/// Returns the keys that were not there.
fn save_dismissals(connection: &Connection, keys: &[&str]) -> rusqlite::Result<Vec<String>> {
    let mut statement = connection
        .prepare("INSERT OR IGNORE INTO dismissals (scope, path, detail) VALUES (?1, ?2, ?3)")?;
    let mut added = Vec::new();
    for key in keys {
        let (scope, path, detail) = split_dismissal(key);
        if statement.execute([scope, path, detail])? > 0 {
            added.push(key.to_string());
        }
    }
    Ok(added)
}

/// Splits `scope:path` or `scope:path:x:y…` into its scope, its path and the rest, so that the
/// path can follow the photo. Joined again, the three parts give the same key.
pub(crate) fn split_dismissal(key: &str) -> (&str, &str, &str) {
    let Some(colon) = key.find(':') else {
        return ("", key, "");
    };
    let (scope, rest) = key.split_at(colon + 1);
    let is_number = |part: Option<&str>| {
        part.is_some_and(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_digit()))
    };
    let is_position = |text: &str| {
        let mut parts = text.split(':');
        is_number(parts.next()) && is_number(parts.next())
    };
    let position = rest.match_indices(':').find(|(at, _)| is_position(&rest[at + 1..]));
    let (path, detail) = rest.split_at(position.map_or(rest.len(), |(at, _)| at));
    (scope, path, detail)
}

/// Changes the paths of files and folders that were renamed or moved, in order.
pub(crate) fn follow_paths(
    connection: &Connection,
    tables: &[&str],
    renames: &[(PathBuf, PathBuf)],
) -> rusqlite::Result<()> {
    for (from, to) in renames {
        let (from, to) = (from.to_string_lossy(), to.to_string_lossy());
        let (first, last) = paths_inside(&from);
        for table in tables {
            // What was known about a replaced file is not true anymore.
            connection.execute(
                &format!(
                    "UPDATE OR REPLACE {table} SET path = ?2 || substr(path, ?3)
                     WHERE path = ?1 OR (path > ?4 AND path < ?5)"
                ),
                params![from, to, from.chars().count() as i64 + 1, first, last],
            )?;
        }
    }
    Ok(())
}

/// Every path inside `folder` is strictly between the two returned texts.
fn paths_inside(folder: &str) -> (String, String) {
    let folder = folder.trim_end_matches(MAIN_SEPARATOR);
    let after_separator = char::from(MAIN_SEPARATOR as u8 + 1);
    (format!("{folder}{MAIN_SEPARATOR}"), format!("{folder}{after_separator}"))
}

fn database_files(file: &Path) -> [PathBuf; 3] {
    ["", "-wal", "-shm"].map(|suffix| {
        let mut name = file.as_os_str().to_owned();
        name.push(suffix);
        PathBuf::from(name)
    })
}

fn damaged_file(file: &Path) -> PathBuf {
    file.with_extension("damaged.sqlite")
}

fn stamp(row: &Row, first_column: usize) -> rusqlite::Result<(u64, i64)> {
    Ok((row.get::<_, i64>(first_column)? as u64, row.get(first_column + 1)?))
}

fn bytes_of(values: &[f32]) -> Vec<u8> {
    values.iter().flat_map(|value| value.to_le_bytes()).collect()
}

fn floats_of(bytes: &[u8]) -> Vec<f32> {
    let (values, _) = bytes.as_chunks();
    values.iter().map(|value| f32::from_le_bytes(*value)).collect()
}

fn floats(row: &Row, column: usize) -> rusqlite::Result<Vec<f32>> {
    Ok(floats_of(row.get_ref(column)?.as_blob()?))
}

/// Vectors cross the C interface as base64, which is much shorter than JSON numbers.
pub(super) fn floats_from_base64<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Vec<f32>, D::Error> {
    Ok(floats_of(&bytes_from_base64(deserializer)?))
}

pub(super) fn bytes_from_base64<'de, D: Deserializer<'de>>(
    deserializer: D,
) -> Result<Vec<u8>, D::Error> {
    let text = String::deserialize(deserializer)?;
    BASE64_STANDARD.decode(text).map_err(serde::de::Error::custom)
}

#[cfg(test)]
#[path = "store_tests.rs"]
mod tests;
