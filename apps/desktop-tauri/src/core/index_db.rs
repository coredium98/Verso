use crate::core::metadata::{FaceRegion, MediaMetadataDTO};
use crate::core::naming::MediaKind;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FaceSuggestionDTO {
    pub id: String,
    pub dismiss_key: String,
    pub file_path: String,
    pub filename: String,
    pub relative_folder: String,
    pub modified_at_unix_ms: i64,
    pub face_region: FaceRegion,
    pub suggested_name: String,
    pub confidence: i32,
    #[serde(
        rename = "visualDuplicateGroupID",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub visual_duplicate_group_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ClusteredFaceItemDTO {
    pub id: String,
    pub dismiss_key: String,
    pub file_path: String,
    pub filename: String,
    pub relative_folder: String,
    pub modified_at_unix_ms: i64,
    pub face_region: FaceRegion,
    pub similarity_pct: i32,
    #[serde(
        rename = "visualDuplicateGroupID",
        default,
        skip_serializing_if = "Option::is_none"
    )]
    pub visual_duplicate_group_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UnknownFaceClusterDTO {
    pub cluster_id: String,
    pub faces: Vec<ClusteredFaceItemDTO>,
    pub distinct_photo_count: usize,
    pub average_similarity_pct: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PeopleAnalysisDTO {
    pub engine_name: String,
    pub is_biometric_model_loaded: bool,
    pub indexed_photo_count: usize,
    pub total_local_photo_count: usize,
    pub known_suggestions: Vec<FaceSuggestionDTO>,
    pub unknown_clusters: Vec<UnknownFaceClusterDTO>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VersoIndexStatsDTO {
    pub indexed_photo_count: usize,
    pub indexed_face_count: usize,
    pub dismissed_suggestion_count: usize,
    pub database_size_bytes: u64,
    pub active_face_model: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PhotoScanInsightDTO {
    pub file_path: String,
    pub suggested_date_iso: Option<String>,
    pub suggested_date_raw: Option<String>,
    pub suggested_story_text: Option<String>,
    pub suggested_rotation_deg: i32,
    pub scene_tags: Vec<String>,
    pub dhash_hex: Option<String>,
    pub detected_color_cast: Option<String>,
    pub sharpness_score: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateScanMemberDTO {
    pub file_path: String,
    pub filename: String,
    pub relative_folder: String,
    pub file_size_bytes: u64,
    pub pixel_width: Option<u32>,
    pub pixel_height: Option<u32>,
    pub modified_at_unix_ms: i64,
    pub is_recommended_master: bool,
    pub sharpness_score: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SimilarPhotoMatchDTO {
    pub file_path: String,
    pub filename: String,
    pub relative_folder: String,
    pub similarity_pct: i32,
    pub has_date: bool,
    pub has_place: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SimilarPhotosResultDTO {
    pub anchor_file_path: String,
    pub matches: Vec<SimilarPhotoMatchDTO>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateScanGroupDTO {
    pub group_id: String,
    pub hamming_distance: u32,
    pub members: Vec<DuplicateScanMemberDTO>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FolderScanAnalysisDTO {
    pub insights: HashMap<String, PhotoScanInsightDTO>,
    pub duplicate_groups: Vec<DuplicateScanGroupDTO>,
}

#[derive(Debug, Clone)]
pub struct IndexedMediaRow {
    pub file_path: String,
    pub file_size: u64,
    pub mtime_ms: i64,
    pub dhash: Option<u64>,
    pub suggested_rotation_deg: i32,
    pub ocr_date_iso: Option<String>,
    pub ocr_date_raw: Option<String>,
    pub ocr_text: Option<String>,
    pub scene_tags: Vec<String>,
    pub sharpness_score: Option<f64>,
    pub detected_color_cast: Option<String>,
    pub feature_print: Vec<f32>,
}

#[derive(Debug, Clone)]
pub struct IndexedFaceRow {
    pub face_key: String,
    pub file_path: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub roll_deg: f64,
    pub embedding_model: String,
    pub embedding: Vec<f32>,
}

impl IndexedFaceRow {
    pub fn as_face_region(&self) -> FaceRegion {
        FaceRegion {
            id: self.face_key.clone(),
            name: String::new(),
            x: self.x,
            y: self.y,
            width: self.width,
            height: self.height,
            source: self.embedding_model.clone(),
        }
    }
}

/// Persistent 100% local SQLite3 WAL index shared by the cross-platform Rust host (`verso-index.sqlite`).
pub struct VersoIndexDB {
    db_path: PathBuf,
    conn: Mutex<Option<Connection>>,
}

impl VersoIndexDB {
    pub fn default_db_path() -> PathBuf {
        let base = dirs::data_local_dir().unwrap_or_else(std::env::temp_dir);
        base.join("Verso").join("verso-index.sqlite")
    }

    pub fn new(db_path: Option<PathBuf>) -> Self {
        let resolved = db_path.unwrap_or_else(Self::default_db_path);
        if let Some(parent) = resolved.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let conn = Connection::open(&resolved).ok();
        if let Some(ref c) = conn {
            let _ = c.execute_batch(
                "PRAGMA journal_mode = WAL;
                 PRAGMA synchronous = NORMAL;
                 PRAGMA foreign_keys = ON;

                 CREATE TABLE IF NOT EXISTS indexed_media (
                     file_path TEXT PRIMARY KEY,
                     file_size INTEGER NOT NULL,
                     mtime_ms INTEGER NOT NULL,
                     dhash INTEGER,
                     suggested_rotation_deg INTEGER NOT NULL DEFAULT 0,
                     ocr_date_iso TEXT,
                     ocr_date_raw TEXT,
                     ocr_text TEXT,
                     scene_tags_json TEXT NOT NULL DEFAULT '[]',
                     sharpness_score REAL,
                     detected_color_cast TEXT,
                     feature_print_blob BLOB,
                     indexed_at_ms INTEGER NOT NULL
                 );

                 CREATE TABLE IF NOT EXISTS indexed_faces (
                     face_key TEXT PRIMARY KEY,
                     file_path TEXT NOT NULL,
                     x REAL NOT NULL,
                     y REAL NOT NULL,
                     width REAL NOT NULL,
                     height REAL NOT NULL,
                     roll_deg REAL NOT NULL DEFAULT 0,
                     embedding_model TEXT NOT NULL,
                     embedding_dim INTEGER NOT NULL,
                     embedding_blob BLOB NOT NULL,
                     FOREIGN KEY (file_path) REFERENCES indexed_media(file_path) ON DELETE CASCADE
                 );

                 CREATE INDEX IF NOT EXISTS idx_indexed_faces_file_path ON indexed_faces(file_path);

                 CREATE TABLE IF NOT EXISTS dismissed_suggestions (
                     dismiss_key TEXT PRIMARY KEY,
                     kind TEXT NOT NULL,
                     created_at_ms INTEGER NOT NULL
                 );",
            );
            // Safe additive migrations for existing verso-index.sqlite databases
            let _ = c.execute("ALTER TABLE indexed_media ADD COLUMN sharpness_score REAL;", []);
            let _ = c.execute("ALTER TABLE indexed_media ADD COLUMN detected_color_cast TEXT;", []);
            let _ = c.execute("ALTER TABLE indexed_media ADD COLUMN feature_print_blob BLOB;", []);
        }
        Self {
            db_path: resolved,
            conn: Mutex::new(conn),
        }
    }

    pub fn upsert_photo_faces(
        &self,
        file_path: &str,
        file_size: u64,
        mtime_ms: i64,
        faces: &[IndexedFaceRow],
    ) {
        let Ok(mut guard) = self.conn.lock() else {
            return;
        };
        let Some(ref mut conn) = *guard else {
            return;
        };
        let Ok(tx) = conn.transaction() else {
            return;
        };

        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);

        let _ = tx.execute(
            "INSERT INTO indexed_media (file_path, file_size, mtime_ms, suggested_rotation_deg, scene_tags_json, indexed_at_ms)
             VALUES (?1, ?2, ?3, 0, '[]', ?4)
             ON CONFLICT(file_path) DO UPDATE SET
                 file_size = excluded.file_size,
                 mtime_ms = excluded.mtime_ms,
                 indexed_at_ms = excluded.indexed_at_ms;",
            params![file_path, file_size as i64, mtime_ms, now_ms],
        );

        let _ = tx.execute(
            "DELETE FROM indexed_faces WHERE file_path = ?1;",
            params![file_path],
        );

        for f in faces {
            if f.embedding.is_empty() {
                continue;
            }
            let mut blob = Vec::with_capacity(f.embedding.len() * 4);
            for val in &f.embedding {
                blob.extend_from_slice(&val.to_le_bytes());
            }
            let _ = tx.execute(
                "INSERT INTO indexed_faces (
                    face_key, file_path, x, y, width, height, roll_deg, embedding_model, embedding_dim, embedding_blob
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10);",
                params![
                    f.face_key,
                    f.file_path,
                    f.x,
                    f.y,
                    f.width,
                    f.height,
                    f.roll_deg,
                    f.embedding_model,
                    f.embedding.len() as i64,
                    blob
                ],
            );
        }

        let _ = tx.commit();
    }

    pub fn lookup_faces(&self, paths: &[String]) -> HashMap<String, Vec<IndexedFaceRow>> {
        let mut out: HashMap<String, Vec<IndexedFaceRow>> = HashMap::new();
        if paths.is_empty() {
            return out;
        }
        let Ok(guard) = self.conn.lock() else {
            return out;
        };
        let Some(ref conn) = *guard else {
            return out;
        };

        let Ok(mut stmt) = conn.prepare(
            "SELECT face_key, file_path, x, y, width, height, roll_deg, embedding_model, embedding_dim, embedding_blob
             FROM indexed_faces
             WHERE file_path = ?1
             ORDER BY x ASC;",
        ) else {
            return out;
        };

        for p in paths {
            let Ok(rows) = stmt.query_map(params![p], |row| {
                let face_key: String = row.get(0)?;
                let file_path: String = row.get(1)?;
                let x: f64 = row.get(2)?;
                let y: f64 = row.get(3)?;
                let width: f64 = row.get(4)?;
                let height: f64 = row.get(5)?;
                let roll_deg: f64 = row.get(6)?;
                let embedding_model: String = row.get(7)?;
                let dim: i64 = row.get(8)?;
                let blob: Vec<u8> = row.get(9)?;
                Ok((
                    face_key,
                    file_path,
                    x,
                    y,
                    width,
                    height,
                    roll_deg,
                    embedding_model,
                    dim,
                    blob,
                ))
            }) else {
                continue;
            };

            for item in rows.flatten() {
                let dim = item.8 as usize;
                if dim == 0 || item.9.len() != dim * 4 {
                    continue;
                }
                let mut vec = Vec::with_capacity(dim);
                for chunk in item.9.chunks_exact(4) {
                    vec.push(f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
                }
                out.entry(item.1.clone()).or_default().push(IndexedFaceRow {
                    face_key: item.0,
                    file_path: item.1,
                    x: item.2,
                    y: item.3,
                    width: item.4,
                    height: item.5,
                    roll_deg: item.6,
                    embedding_model: item.7,
                    embedding: vec,
                });
            }
        }
        out
    }

    pub fn add_dismissed_keys(&self, keys: &[String], kind: &str) -> usize {
        let cleaned: Vec<String> = keys
            .iter()
            .map(|k| k.trim().to_string())
            .filter(|k| !k.is_empty())
            .collect();
        if cleaned.is_empty() {
            return 0;
        }
        let Ok(mut guard) = self.conn.lock() else {
            return 0;
        };
        let Some(ref mut conn) = *guard else {
            return 0;
        };
        let Ok(tx) = conn.transaction() else {
            return 0;
        };
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);

        let mut inserted = 0usize;
        for key in &cleaned {
            if tx
                .execute(
                    "INSERT OR REPLACE INTO dismissed_suggestions (dismiss_key, kind, created_at_ms)
                     VALUES (?1, ?2, ?3);",
                    params![key, kind, now_ms],
                )
                .is_ok()
            {
                inserted += 1;
            }
        }
        let _ = tx.commit();
        inserted
    }

    pub fn load_dismissed_keys(&self) -> HashSet<String> {
        let mut set = HashSet::new();
        let Ok(guard) = self.conn.lock() else {
            return set;
        };
        let Some(ref conn) = *guard else {
            return set;
        };
        let Ok(mut stmt) = conn.prepare("SELECT dismiss_key FROM dismissed_suggestions;") else {
            return set;
        };
        if let Ok(rows) = stmt.query_map([], |row| row.get::<_, String>(0)) {
            for k in rows.flatten() {
                set.insert(k);
            }
        }
        set
    }

    pub fn stats(&self, active_face_model: &str) -> VersoIndexStatsDTO {
        let mut photo_count = 0usize;
        let mut face_count = 0usize;
        let mut dismissed_count = 0usize;

        if let Ok(guard) = self.conn.lock() {
            if let Some(ref conn) = *guard {
                photo_count = conn
                    .query_row("SELECT COUNT(*) FROM indexed_media;", [], |r| {
                        r.get::<_, i64>(0)
                    })
                    .unwrap_or(0) as usize;
                face_count = conn
                    .query_row("SELECT COUNT(*) FROM indexed_faces;", [], |r| {
                        r.get::<_, i64>(0)
                    })
                    .unwrap_or(0) as usize;
                dismissed_count = conn
                    .query_row("SELECT COUNT(*) FROM dismissed_suggestions;", [], |r| {
                        r.get::<_, i64>(0)
                    })
                    .unwrap_or(0) as usize;
            }
        }

        let db_size = fs::metadata(&self.db_path).map(|m| m.len()).unwrap_or(0);
        VersoIndexStatsDTO {
            indexed_photo_count: photo_count,
            indexed_face_count: face_count,
            dismissed_suggestion_count: dismissed_count,
            database_size_bytes: db_size,
            active_face_model: active_face_model.to_string(),
        }
    }

    pub fn clear_all(&self) {
        if let Ok(guard) = self.conn.lock() {
            if let Some(ref conn) = *guard {
                let _ = conn.execute_batch(
                    "DELETE FROM indexed_faces;
                     DELETE FROM indexed_media;
                     DELETE FROM dismissed_suggestions;",
                );
            }
        }
    }

    pub fn lookup_dhashes(&self, paths: &[String]) -> HashMap<String, (u64, i64, Option<u64>)> {
        let mut out = HashMap::new();
        if paths.is_empty() {
            return out;
        }
        let Ok(guard) = self.conn.lock() else {
            return out;
        };
        let Some(ref conn) = *guard else {
            return out;
        };
        let Ok(mut stmt) = conn.prepare(
            "SELECT file_size, mtime_ms, dhash FROM indexed_media WHERE file_path = ?1;",
        ) else {
            return out;
        };
        for p in paths {
            if let Ok(row) = stmt.query_row(params![p], |r| {
                let sz: i64 = r.get(0)?;
                let mt: i64 = r.get(1)?;
                let dh: Option<i64> = r.get(2)?;
                Ok((sz as u64, mt, dh.map(|v| v as u64)))
            }) {
                out.insert(p.clone(), row);
            }
        }
        out
    }

    pub fn upsert_dhash(&self, file_path: &str, file_size: u64, mtime_ms: i64, dhash: u64) {
        let Ok(guard) = self.conn.lock() else {
            return;
        };
        let Some(ref conn) = *guard else {
            return;
        };
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let _ = conn.execute(
            "INSERT INTO indexed_media (file_path, file_size, mtime_ms, dhash, suggested_rotation_deg, scene_tags_json, indexed_at_ms)
             VALUES (?1, ?2, ?3, ?4, 0, '[]', ?5)
             ON CONFLICT(file_path) DO UPDATE SET
                 file_size = excluded.file_size,
                 mtime_ms = excluded.mtime_ms,
                 dhash = excluded.dhash,
                 indexed_at_ms = excluded.indexed_at_ms;",
            params![file_path, file_size as i64, mtime_ms, dhash as i64, now_ms],
        );
    }

    pub fn upsert_photo_full(&self, row: &IndexedMediaRow, faces: &[IndexedFaceRow]) {
        let Ok(mut guard) = self.conn.lock() else {
            return;
        };
        let Some(ref mut conn) = *guard else {
            return;
        };
        let Ok(tx) = conn.transaction() else {
            return;
        };
        let now_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let scene_json = serde_json::to_string(&row.scene_tags).unwrap_or_else(|_| "[]".to_string());
        let dhash_i64 = row.dhash.map(|h| h as i64);
        let fp_blob: Option<Vec<u8>> = if row.feature_print.is_empty() {
            None
        } else {
            let mut buf = Vec::with_capacity(row.feature_print.len() * 4);
            for val in &row.feature_print {
                buf.extend_from_slice(&val.to_le_bytes());
            }
            Some(buf)
        };

        let _ = tx.execute(
            "INSERT INTO indexed_media (
                file_path, file_size, mtime_ms, dhash, suggested_rotation_deg,
                ocr_date_iso, ocr_date_raw, ocr_text, scene_tags_json,
                sharpness_score, detected_color_cast, feature_print_blob, indexed_at_ms
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
             ON CONFLICT(file_path) DO UPDATE SET
                 file_size = excluded.file_size,
                 mtime_ms = excluded.mtime_ms,
                 dhash = COALESCE(excluded.dhash, indexed_media.dhash),
                 suggested_rotation_deg = excluded.suggested_rotation_deg,
                 ocr_date_iso = COALESCE(excluded.ocr_date_iso, indexed_media.ocr_date_iso),
                 ocr_date_raw = COALESCE(excluded.ocr_date_raw, indexed_media.ocr_date_raw),
                 ocr_text = COALESCE(excluded.ocr_text, indexed_media.ocr_text),
                 scene_tags_json = excluded.scene_tags_json,
                 sharpness_score = COALESCE(excluded.sharpness_score, indexed_media.sharpness_score),
                 detected_color_cast = COALESCE(excluded.detected_color_cast, indexed_media.detected_color_cast),
                 feature_print_blob = COALESCE(excluded.feature_print_blob, indexed_media.feature_print_blob),
                 indexed_at_ms = excluded.indexed_at_ms;",
            params![
                row.file_path,
                row.file_size as i64,
                row.mtime_ms,
                dhash_i64,
                row.suggested_rotation_deg,
                row.ocr_date_iso,
                row.ocr_date_raw,
                row.ocr_text,
                scene_json,
                row.sharpness_score,
                row.detected_color_cast,
                fp_blob,
                now_ms
            ],
        );

        let _ = tx.execute(
            "DELETE FROM indexed_faces WHERE file_path = ?1;",
            params![row.file_path],
        );

        for f in faces {
            if f.embedding.is_empty() {
                continue;
            }
            let mut blob = Vec::with_capacity(f.embedding.len() * 4);
            for val in &f.embedding {
                blob.extend_from_slice(&val.to_le_bytes());
            }
            let _ = tx.execute(
                "INSERT INTO indexed_faces (
                    face_key, file_path, x, y, width, height, roll_deg, embedding_model, embedding_dim, embedding_blob
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10);",
                params![
                    f.face_key,
                    f.file_path,
                    f.x,
                    f.y,
                    f.width,
                    f.height,
                    f.roll_deg,
                    f.embedding_model,
                    f.embedding.len() as i64,
                    blob
                ],
            );
        }

        let _ = tx.commit();
    }

    pub fn clear_suggested_rotation(&self, paths: &[String]) {
        if paths.is_empty() {
            return;
        }
        let Ok(mut guard) = self.conn.lock() else {
            return;
        };
        let Some(ref mut conn) = *guard else {
            return;
        };
        let Ok(tx) = conn.transaction() else {
            return;
        };
        for path in paths {
            let _ = tx.execute(
                "UPDATE indexed_media SET suggested_rotation_deg = 0 WHERE file_path = ?1;",
                params![path],
            );
        }
        let _ = tx.commit();
    }

    pub fn lookup_media(&self, paths: &[String]) -> HashMap<String, IndexedMediaRow> {
        let mut out = HashMap::new();
        if paths.is_empty() {
            return out;
        }
        let Ok(guard) = self.conn.lock() else {
            return out;
        };
        let Some(ref conn) = *guard else {
            return out;
        };
        let Ok(mut stmt) = conn.prepare(
            "SELECT file_path, file_size, mtime_ms, dhash, suggested_rotation_deg,
                    ocr_date_iso, ocr_date_raw, ocr_text, scene_tags_json,
                    sharpness_score, detected_color_cast, feature_print_blob
             FROM indexed_media
             WHERE file_path = ?1;",
        ) else {
            return out;
        };

        for p in paths {
            if let Ok(row) = stmt.query_row(params![p], |r| {
                let fp: String = r.get(0)?;
                let sz: i64 = r.get(1)?;
                let mt: i64 = r.get(2)?;
                let dh: Option<i64> = r.get(3)?;
                let rot: i32 = r.get(4)?;
                let d_iso: Option<String> = r.get(5)?;
                let d_raw: Option<String> = r.get(6)?;
                let ocr_txt: Option<String> = r.get(7)?;
                let tags_json: String = r.get(8)?;
                let sharpness: Option<f64> = r.get(9)?;
                let color_cast: Option<String> = r.get(10)?;
                let fp_blob: Option<Vec<u8>> = r.get(11)?;
                let tags: Vec<String> = serde_json::from_str(&tags_json).unwrap_or_default();
                let mut feature_print = Vec::new();
                if let Some(blob) = fp_blob {
                    if !blob.is_empty() && blob.len() % 4 == 0 {
                        feature_print.reserve(blob.len() / 4);
                        for chunk in blob.chunks_exact(4) {
                            feature_print.push(f32::from_le_bytes([
                                chunk[0], chunk[1], chunk[2], chunk[3],
                            ]));
                        }
                    }
                }
                Ok(IndexedMediaRow {
                    file_path: fp,
                    file_size: sz.max(0) as u64,
                    mtime_ms: mt,
                    dhash: dh.map(|v| v as u64),
                    suggested_rotation_deg: rot,
                    ocr_date_iso: d_iso,
                    ocr_date_raw: d_raw,
                    ocr_text: ocr_txt,
                    scene_tags: tags,
                    sharpness_score: sharpness,
                    detected_color_cast: color_cast,
                    feature_print,
                })
            }) {
                out.insert(p.clone(), row);
            }
        }
        out
    }
}

pub fn compute_dhash64_file(path: &std::path::Path) -> Option<u64> {
    let img = image::open(path).ok()?;
    Some(crate::core::ai_engine::compute_dhash64_image(&img))
}

pub fn analyze_folder_scans_rust(
    items: &[MediaMetadataDTO],
    index_db: &VersoIndexDB,
    force_index: bool,
) -> FolderScanAnalysisDTO {
    let local_photos: Vec<&MediaMetadataDTO> = items
        .iter()
        .filter(|i| i.media_kind == MediaKind::Photo && !i.is_cloud_evicted)
        .collect();
    if local_photos.is_empty() {
        return FolderScanAnalysisDTO {
            insights: HashMap::new(),
            duplicate_groups: Vec::new(),
        };
    }

    let paths: Vec<String> = local_photos.iter().map(|i| i.file_path.clone()).collect();
    let mut media_rows = index_db.lookup_media(&paths);

    if force_index {
        for photo in &local_photos {
            let up_to_date = media_rows.get(&photo.file_path).is_some_and(|r| {
                r.file_size == photo.file_size_bytes
                    && r.mtime_ms == photo.modified_at_unix_ms
                    && r.dhash.is_some()
                    && r.sharpness_score.is_some()
                    && !r.feature_print.is_empty()
            });
            if !up_to_date {
                if let Some((row, faces)) = crate::core::ai_engine::index_single_photo_rust(photo) {
                    index_db.upsert_photo_full(&row, &faces);
                    media_rows.insert(photo.file_path.clone(), row);
                }
            }
        }
    }

    let dismissed = index_db.load_dismissed_keys();

    // Map companion `_verso` / `_back` / `_dos` OCR texts to their front photo stem
    let mut verso_text_by_front: HashMap<String, String> = HashMap::new();
    for photo in &local_photos {
        if let Some(front_stem) = crate::core::ai_engine::extract_front_stem_from_verso_filename(
            &photo.filename,
            &photo.relative_folder,
        ) {
            if let Some(text) = media_rows
                .get(&photo.file_path)
                .and_then(|r| r.ocr_text.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                verso_text_by_front.insert(front_stem, text.to_string());
            }
        }
    }

    let mut hashes: HashMap<String, u64> = HashMap::new();
    let mut insights = HashMap::with_capacity(local_photos.len());

    for photo in &local_photos {
        let Some(row) = media_rows.get(&photo.file_path) else {
            continue;
        };
        if let Some(dh) = row.dhash {
            hashes.insert(photo.file_path.clone(), dh);
        }

        let date_dismissed = dismissed.contains(&format!("ocr_date:{}", photo.file_path));
        let story_dismissed = dismissed.contains(&format!("ocr_story:{}", photo.file_path));
        let rot_dismissed = dismissed.contains(&format!("rotation:{}", photo.file_path));
        let cast_dismissed = dismissed.contains(&format!("color_cast:{}", photo.file_path));

        let stem_key = crate::core::ai_engine::canonical_photo_stem_key(
            &photo.filename,
            &photo.relative_folder,
        );
        let paired_verso = verso_text_by_front.get(&stem_key);
        let direct_text = row
            .ocr_text
            .as_deref()
            .map(str::trim)
            .filter(|s| s.len() >= 12);

        let candidate_story = if story_dismissed {
            None
        } else if let Some(paired) = paired_verso {
            Some(paired.clone())
        } else {
            direct_text.map(|s| s.to_string())
        };

        let dh_hex = row.dhash.map(|h| format!("{:016x}", h));
        insights.insert(
            photo.file_path.clone(),
            PhotoScanInsightDTO {
                file_path: photo.file_path.clone(),
                suggested_date_iso: if date_dismissed {
                    None
                } else {
                    row.ocr_date_iso.clone()
                },
                suggested_date_raw: if date_dismissed {
                    None
                } else {
                    row.ocr_date_raw.clone()
                },
                suggested_story_text: candidate_story,
                suggested_rotation_deg: if rot_dismissed {
                    0
                } else {
                    row.suggested_rotation_deg
                },
                scene_tags: row.scene_tags.clone(),
                dhash_hex: dh_hex,
                detected_color_cast: if cast_dismissed {
                    None
                } else {
                    row.detected_color_cast.clone()
                },
                sharpness_score: row.sharpness_score,
            },
        );
    }

    // Group duplicates with Hamming distance <= 5
    let hashed_vec: Vec<(&MediaMetadataDTO, u64)> = local_photos
        .iter()
        .filter_map(|&p| hashes.get(&p.file_path).map(|&h| (p, h)))
        .collect();
    let n = hashed_vec.len();
    let mut duplicate_groups = Vec::new();

    if (2..=2500).contains(&n) {
        let mut parent: Vec<usize> = (0..n).collect();
        let mut min_dist: Vec<u32> = vec![u32::MAX; n];

        fn find(parent: &mut [usize], mut x: usize) -> usize {
            while parent[x] != x {
                parent[x] = parent[parent[x]];
                x = parent[x];
            }
            x
        }

        for i in 0..n {
            for j in (i + 1)..n {
                let d = (hashed_vec[i].1 ^ hashed_vec[j].1).count_ones();
                if d <= 5 {
                    let ri = find(&mut parent, i);
                    let rj = find(&mut parent, j);
                    let md = d.min(min_dist[ri].min(min_dist[rj]));
                    if ri != rj {
                        parent[rj] = ri;
                    }
                    min_dist[ri] = md;
                }
            }
        }

        let mut buckets: HashMap<usize, Vec<&MediaMetadataDTO>> = HashMap::new();
        for i in 0..n {
            let r = find(&mut parent, i);
            buckets.entry(r).or_default().push(hashed_vec[i].0);
        }

        for (root_idx, mut members) in buckets {
            if members.len() < 2 {
                continue;
            }
            members.sort_by(|a, b| {
                let a_lossless = a.filename.to_lowercase().ends_with(".tif")
                    || a.filename.to_lowercase().ends_with(".tiff")
                    || a.filename.to_lowercase().ends_with(".png");
                let b_lossless = b.filename.to_lowercase().ends_with(".tif")
                    || b.filename.to_lowercase().ends_with(".tiff")
                    || b.filename.to_lowercase().ends_with(".png");
                let a_pixels =
                    (a.pixel_width.unwrap_or(0) as u64) * (a.pixel_height.unwrap_or(0) as u64);
                let b_pixels =
                    (b.pixel_width.unwrap_or(0) as u64) * (b.pixel_height.unwrap_or(0) as u64);
                let max_p = a_pixels.max(b_pixels);
                let min_p = a_pixels.min(b_pixels);
                let similar_res = max_p == 0 || (min_p as f64) / (max_p as f64) >= 0.90;
                let a_sharp = media_rows
                    .get(&a.file_path)
                    .and_then(|r| r.sharpness_score)
                    .unwrap_or(0.0);
                let b_sharp = media_rows
                    .get(&b.file_path)
                    .and_then(|r| r.sharpness_score)
                    .unwrap_or(0.0);

                b_lossless
                    .cmp(&a_lossless)
                    .then_with(|| {
                        if similar_res && (b_sharp - a_sharp).abs() >= 2.0 {
                            b_sharp
                                .partial_cmp(&a_sharp)
                                .unwrap_or(std::cmp::Ordering::Equal)
                        } else {
                            b_pixels.cmp(&a_pixels)
                        }
                    })
                    .then_with(|| {
                        if (b_sharp - a_sharp).abs() >= 0.5 {
                            b_sharp
                                .partial_cmp(&a_sharp)
                                .unwrap_or(std::cmp::Ordering::Equal)
                        } else {
                            std::cmp::Ordering::Equal
                        }
                    })
                    .then_with(|| b.file_size_bytes.cmp(&a.file_size_bytes))
            });

            let dtos: Vec<DuplicateScanMemberDTO> = members
                .iter()
                .enumerate()
                .map(|(idx, m)| DuplicateScanMemberDTO {
                    file_path: m.file_path.clone(),
                    filename: m.filename.clone(),
                    relative_folder: m.relative_folder.clone(),
                    file_size_bytes: m.file_size_bytes,
                    pixel_width: m.pixel_width,
                    pixel_height: m.pixel_height,
                    modified_at_unix_ms: m.modified_at_unix_ms,
                    is_recommended_master: idx == 0,
                    sharpness_score: media_rows.get(&m.file_path).and_then(|r| r.sharpness_score),
                })
                .collect();
            let dist = if min_dist[root_idx] == u32::MAX {
                0
            } else {
                min_dist[root_idx]
            };
            duplicate_groups.push(DuplicateScanGroupDTO {
                group_id: format!("dup-{}", dtos[0].file_path),
                hamming_distance: dist,
                members: dtos,
            });
        }
        duplicate_groups.sort_by(|a, b| a.hamming_distance.cmp(&b.hamming_distance));
    }

    FolderScanAnalysisDTO {
        insights,
        duplicate_groups,
    }
}

/// Finds visually similar same-scene photos within `items` purely read-only against SQLite cached feature prints.
pub fn find_visually_similar_photos_rust(
    anchor_file_path: &str,
    items: &[MediaMetadataDTO],
    index_db: &VersoIndexDB,
    max_results: usize,
    min_similarity_pct: i32,
) -> SimilarPhotosResultDTO {
    let local_photos: Vec<&MediaMetadataDTO> = items
        .iter()
        .filter(|i| i.media_kind == MediaKind::Photo && !i.is_cloud_evicted)
        .collect();
    if local_photos.is_empty() {
        return SimilarPhotosResultDTO {
            anchor_file_path: anchor_file_path.to_string(),
            matches: Vec::new(),
        };
    }

    let mut all_paths: Vec<String> = local_photos.iter().map(|p| p.file_path.clone()).collect();
    if !all_paths.iter().any(|p| p == anchor_file_path) {
        all_paths.push(anchor_file_path.to_string());
    }
    let media_rows = index_db.lookup_media(&all_paths);

    let mut anchor_fp: Vec<f32> = media_rows
        .get(anchor_file_path)
        .map(|r| r.feature_print.clone())
        .unwrap_or_default();
    if anchor_fp.is_empty() {
        if let Ok(img) = image::open(std::path::Path::new(anchor_file_path)) {
            anchor_fp = crate::core::ai_engine::extract_scene_feature_print(&img);
        }
    }
    if anchor_fp.is_empty() {
        return SimilarPhotosResultDTO {
            anchor_file_path: anchor_file_path.to_string(),
            matches: Vec::new(),
        };
    }

    let mut matches = Vec::new();
    for photo in &local_photos {
        if photo.file_path == anchor_file_path {
            continue;
        }
        let Some(row) = media_rows.get(&photo.file_path) else {
            continue;
        };
        if row.feature_print.len() != anchor_fp.len() {
            continue;
        }
        let cos = cosine_similarity(&anchor_fp, &row.feature_print);
        let pct = ((cos as f64) * 100.0).round().clamp(0.0, 100.0) as i32;
        if pct < min_similarity_pct {
            continue;
        }
        let has_date = photo
            .capture_date_raw
            .as_deref()
            .map(str::trim)
            .is_some_and(|s| !s.is_empty());
        let has_place = photo.gps.is_some()
            || photo
                .city
                .as_deref()
                .map(str::trim)
                .is_some_and(|s| !s.is_empty())
            || photo
                .sublocation
                .as_deref()
                .map(str::trim)
                .is_some_and(|s| !s.is_empty());

        matches.push(SimilarPhotoMatchDTO {
            file_path: photo.file_path.clone(),
            filename: photo.filename.clone(),
            relative_folder: photo.relative_folder.clone(),
            similarity_pct: pct,
            has_date,
            has_place,
        });
    }

    matches.sort_by(|a, b| {
        b.similarity_pct
            .cmp(&a.similarity_pct)
            .then_with(|| a.filename.cmp(&b.filename))
    });
    if max_results > 0 && matches.len() > max_results {
        matches.truncate(max_results);
    }

    SimilarPhotosResultDTO {
        anchor_file_path: anchor_file_path.to_string(),
        matches,
    }
}

pub fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    if a.is_empty() || a.len() != b.len() {
        return -1.0;
    }
    a.iter().zip(b.iter()).map(|(x, y)| x * y).sum()
}

pub fn l2_normalize(v: &[f32]) -> Vec<f32> {
    if v.is_empty() {
        return Vec::new();
    }
    let norm = v.iter().map(|x| x * x).sum::<f32>().sqrt();
    if norm <= 1e-8 {
        return Vec::new();
    }
    v.iter().map(|x| x / norm).collect()
}

pub fn compute_centroid(vectors: &[Vec<f32>]) -> Vec<f32> {
    let Some(first) = vectors.first() else {
        return Vec::new();
    };
    if first.is_empty() {
        return Vec::new();
    }
    let dim = first.len();
    let mut acc = vec![0.0f32; dim];
    let mut count = 0usize;
    for v in vectors {
        if v.len() == dim {
            for (i, val) in v.iter().enumerate() {
                acc[i] += val;
            }
            count += 1;
        }
    }
    if count == 0 {
        return Vec::new();
    }
    l2_normalize(&acc)
}

fn regions_overlap(a: &FaceRegion, b: &FaceRegion) -> bool {
    (a.x - b.x).abs() < (a.width + b.width) * 0.35
        && (a.y - b.y).abs() < (a.height + b.height) * 0.35
}

pub fn make_known_dismiss_key(file_path: &str, x: f64, y: f64, person_name: &str) -> String {
    let qx = (x * 100.0).round() as i64;
    let qy = (y * 100.0).round() as i64;
    format!(
        "face:{}:{}:{}:{}",
        file_path,
        qx,
        qy,
        person_name.trim().to_lowercase()
    )
}

pub fn make_cluster_dismiss_key(file_path: &str, x: f64, y: f64) -> String {
    let qx = (x * 100.0).round() as i64;
    let qy = (y * 100.0).round() as i64;
    format!("cluster:{}:{}:{}", file_path, qx, qy)
}

fn cosine_to_confidence_pct(cosine: f32, floor: f32) -> i32 {
    let span = (0.88 - floor).max(0.05);
    let normalized = ((cosine - floor) / span).clamp(0.0, 1.0) as f64;
    ((60.0 + normalized * 39.0).round() as i32).clamp(60, 99)
}

fn is_likely_copy_path(filename: &str, relative_folder: &str) -> bool {
    let combined = format!("{}/{}", relative_folder, filename).to_lowercase();
    combined
        .split(|c: char| !c.is_alphanumeric())
        .any(|tok| tok == "copy" || tok == "copie")
}

fn folder_depth(relative_folder: &str) -> usize {
    relative_folder
        .replace('\\', "/")
        .split('/')
        .filter(|s| !s.is_empty())
        .count()
}

fn compare_representative_preference(
    lhs_filename: &str,
    lhs_relative_folder: &str,
    lhs_file_path: &str,
    rhs_filename: &str,
    rhs_relative_folder: &str,
    rhs_file_path: &str,
) -> std::cmp::Ordering {
    let lhs_copy = is_likely_copy_path(lhs_filename, lhs_relative_folder);
    let rhs_copy = is_likely_copy_path(rhs_filename, rhs_relative_folder);
    lhs_copy
        .cmp(&rhs_copy)
        .then_with(|| folder_depth(lhs_relative_folder).cmp(&folder_depth(rhs_relative_folder)))
        .then_with(|| lhs_file_path.len().cmp(&rhs_file_path.len()))
        .then_with(|| lhs_file_path.cmp(rhs_file_path))
}

fn compute_visual_duplicate_group_ids(
    candidates: &[(&IndexedFaceRow, &MediaMetadataDTO)],
    media_dhashes: &HashMap<String, u64>,
    max_hamming_distance: u32,
) -> HashMap<usize, String> {
    let count = candidates.len();
    if count < 2 {
        return HashMap::new();
    }

    let mut parent: Vec<usize> = (0..count).collect();
    fn find(parent: &mut [usize], mut x: usize) -> usize {
        while parent[x] != x {
            parent[x] = parent[parent[x]];
            x = parent[x];
        }
        x
    }

    for i in 0..count {
        let (ri, _) = candidates[i];
        let hi = media_dhashes.get(&ri.file_path).copied();
        for j in (i + 1)..count {
            let (rj, _) = candidates[j];
            if ri.file_path == rj.file_path {
                continue;
            }
            let hj = media_dhashes.get(&rj.file_path).copied();
            let is_dup = match (hi, hj) {
                (Some(a), Some(b)) => (a ^ b).count_ones() <= max_hamming_distance,
                _ => {
                    let same_bbox = (ri.x - rj.x).abs() <= 0.005
                        && (ri.y - rj.y).abs() <= 0.005
                        && (ri.width - rj.width).abs() <= 0.005
                        && (ri.height - rj.height).abs() <= 0.005;
                    same_bbox && cosine_similarity(&ri.embedding, &rj.embedding) >= 0.995
                }
            };
            if is_dup {
                let root_i = find(&mut parent, i);
                let root_j = find(&mut parent, j);
                if root_i != root_j {
                    parent[root_j] = root_i;
                }
            }
        }
    }

    let mut buckets: HashMap<usize, Vec<usize>> = HashMap::new();
    for idx in 0..count {
        let root = find(&mut parent, idx);
        buckets.entry(root).or_default().push(idx);
    }

    let mut result = HashMap::new();
    for (_, members) in buckets {
        if members.len() < 2 {
            continue;
        }
        let primary_idx = *members
            .iter()
            .min_by(|&&lhs, &&rhs| {
                let (rl, ml) = candidates[lhs];
                let (rr, mr) = candidates[rhs];
                compare_representative_preference(
                    &ml.filename,
                    &ml.relative_folder,
                    &rl.file_path,
                    &mr.filename,
                    &mr.relative_folder,
                    &rr.file_path,
                )
            })
            .unwrap_or(&members[0]);
        let group_id = format!("vdup-{}", candidates[primary_idx].0.file_path);
        for m in members {
            result.insert(m, group_id.clone());
        }
    }
    result
}

/// Cross-platform deterministic agglomerative face clusterer + active known-person matcher.
pub fn cluster_indexed_faces(
    items: &[MediaMetadataDTO],
    faces_by_path: &HashMap<String, Vec<IndexedFaceRow>>,
    dismissed_keys: &HashSet<String>,
    active_model_id: &str,
    is_biometric_loaded: bool,
) -> PeopleAnalysisDTO {
    cluster_indexed_faces_with_gallery_and_dhashes(
        items,
        items,
        faces_by_path,
        &HashMap::new(),
        dismissed_keys,
        active_model_id,
        is_biometric_loaded,
    )
}

/// Clusters faces in `target_items` while matching against named face exemplars across `gallery_items`
/// (allowing subfolder views to match people named elsewhere in the parent folder without re-indexing).
pub fn cluster_indexed_faces_with_gallery(
    target_items: &[MediaMetadataDTO],
    gallery_items: &[MediaMetadataDTO],
    faces_by_path: &HashMap<String, Vec<IndexedFaceRow>>,
    dismissed_keys: &HashSet<String>,
    active_model_id: &str,
    is_biometric_loaded: bool,
) -> PeopleAnalysisDTO {
    cluster_indexed_faces_with_gallery_and_dhashes(
        target_items,
        gallery_items,
        faces_by_path,
        &HashMap::new(),
        dismissed_keys,
        active_model_id,
        is_biometric_loaded,
    )
}

/// Clusters faces in `target_items` while matching against named exemplars across `gallery_items`
/// and tagging visual duplicate photos (`dhash` Hamming distance <= 5) inside each drawer group.
pub fn cluster_indexed_faces_with_gallery_and_dhashes(
    target_items: &[MediaMetadataDTO],
    gallery_items: &[MediaMetadataDTO],
    faces_by_path: &HashMap<String, Vec<IndexedFaceRow>>,
    media_dhashes: &HashMap<String, u64>,
    dismissed_keys: &HashSet<String>,
    active_model_id: &str,
    is_biometric_loaded: bool,
) -> PeopleAnalysisDTO {
    let local_photos: Vec<&MediaMetadataDTO> = target_items
        .iter()
        .filter(|i| i.media_kind == MediaKind::Photo && !i.is_cloud_evicted)
        .collect();
    let gallery_photos: Vec<&MediaMetadataDTO> = gallery_items
        .iter()
        .filter(|i| i.media_kind == MediaKind::Photo && !i.is_cloud_evicted)
        .collect();

    let known_match_threshold: f32 = 0.48;
    let cluster_avg_threshold: f32 = 0.50;
    let cluster_min_threshold: f32 = 0.40;

    struct Candidate<'a> {
        row: IndexedFaceRow,
        item: &'a MediaMetadataDTO,
        cluster_dismiss_key: String,
    }

    let mut named_by_person: HashMap<String, (String, Vec<Vec<f32>>)> = HashMap::new();
    let mut unnamed_candidates: Vec<Candidate<'_>> = Vec::new();
    let mut already_named_in_photo: HashMap<String, HashSet<String>> = HashMap::new();

    // First harvest all named face exemplars from the full gallery (parent rule)
    for photo in &gallery_photos {
        let named_meta: Vec<&FaceRegion> = photo
            .face_regions
            .iter()
            .filter(|r| !r.name.trim().is_empty())
            .collect();
        if named_meta.is_empty() {
            continue;
        }
        if let Some(rows) = faces_by_path.get(&photo.file_path) {
            for row in rows {
                let region = row.as_face_region();
                if let Some(matched) = named_meta.iter().find(|ex| regions_overlap(ex, &region)) {
                    let clean = matched.name.trim().to_string();
                    let key = clean.to_lowercase();
                    let entry = named_by_person
                        .entry(key)
                        .or_insert_with(|| (clean, Vec::new()));
                    entry.1.push(row.embedding.clone());
                }
            }
        }
    }

    // Collect unnamed candidates strictly within the active target folder/subfolder
    for photo in &local_photos {
        let named_meta: Vec<&FaceRegion> = photo
            .face_regions
            .iter()
            .filter(|r| !r.name.trim().is_empty())
            .collect();

        let mut photo_people = HashSet::new();
        for nf in &named_meta {
            photo_people.insert(nf.name.trim().to_lowercase());
        }
        for kw in &photo.people {
            let c = kw.trim().to_lowercase();
            if !c.is_empty() {
                photo_people.insert(c);
            }
        }
        already_named_in_photo.insert(photo.file_path.clone(), photo_people);

        if let Some(rows) = faces_by_path.get(&photo.file_path) {
            for row in rows {
                let region = row.as_face_region();
                if named_meta.iter().any(|ex| regions_overlap(ex, &region)) {
                    continue;
                }
                let c_dismiss = make_cluster_dismiss_key(&row.file_path, row.x, row.y);
                if !dismissed_keys.contains(&c_dismiss) {
                    unnamed_candidates.push(Candidate {
                        row: row.clone(),
                        item: photo,
                        cluster_dismiss_key: c_dismiss,
                    });
                }
            }
        }
    }

    let mut known_gallery: Vec<(String, String, Vec<f32>, Vec<Vec<f32>>)> = Vec::new();
    for (key, (display, vecs)) in named_by_person {
        let centroid = compute_centroid(&vecs);
        if !centroid.is_empty() {
            let capped: Vec<Vec<f32>> = vecs.into_iter().take(8).collect();
            known_gallery.push((key, display, centroid, capped));
        }
    }

    let mut known_pairs: Vec<(FaceSuggestionDTO, Candidate<'_>)> = Vec::new();
    let mut remaining: Vec<Candidate<'_>> = Vec::new();

    for cand in unnamed_candidates {
        if known_gallery.is_empty() {
            remaining.push(cand);
            continue;
        }
        let empty_set = HashSet::new();
        let photo_people = already_named_in_photo
            .get(&cand.row.file_path)
            .unwrap_or(&empty_set);
        let mut best: Option<(String, f32, String)> = None;

        for (key, display, centroid, exemplars) in &known_gallery {
            if photo_people.contains(key) {
                continue;
            }
            let d_key = make_known_dismiss_key(&cand.row.file_path, cand.row.x, cand.row.y, display);
            if dismissed_keys.contains(&d_key) {
                continue;
            }
            let mut score = cosine_similarity(&cand.row.embedding, centroid);
            for ex in exemplars {
                let s = cosine_similarity(&cand.row.embedding, ex);
                if s > score {
                    score = s;
                }
            }
            if score >= known_match_threshold {
                if best.as_ref().map(|b| score > b.1).unwrap_or(true) {
                    best = Some((display.clone(), score, d_key));
                }
            }
        }

        if let Some((winner_name, score, d_key)) = best {
            let mut region = cand.row.as_face_region();
            region.name = winner_name.clone();
            let sug = FaceSuggestionDTO {
                id: cand.row.face_key.clone(),
                dismiss_key: d_key,
                file_path: cand.row.file_path.clone(),
                filename: cand.item.filename.clone(),
                relative_folder: cand.item.relative_folder.clone(),
                modified_at_unix_ms: cand.item.modified_at_unix_ms,
                face_region: region,
                suggested_name: winner_name,
                confidence: cosine_to_confidence_pct(score, known_match_threshold),
                visual_duplicate_group_id: None,
            };
            known_pairs.push((sug, cand));
        } else {
            remaining.push(cand);
        }
    }

    let mut known_indices_by_name: HashMap<String, Vec<usize>> = HashMap::new();
    for (idx, (sug, _)) in known_pairs.iter().enumerate() {
        known_indices_by_name
            .entry(sug.suggested_name.clone())
            .or_default()
            .push(idx);
    }
    for (_, group_indices) in known_indices_by_name {
        if group_indices.len() < 2 {
            continue;
        }
        let group_cands: Vec<(&IndexedFaceRow, &MediaMetadataDTO)> = group_indices
            .iter()
            .map(|&idx| (&known_pairs[idx].1.row, known_pairs[idx].1.item))
            .collect();
        let dup_map = compute_visual_duplicate_group_ids(&group_cands, media_dhashes, 5);
        for (local_idx, &global_idx) in group_indices.iter().enumerate() {
            known_pairs[global_idx].0.visual_duplicate_group_id = dup_map.get(&local_idx).cloned();
        }
    }

    let mut known_suggestions: Vec<FaceSuggestionDTO> =
        known_pairs.into_iter().map(|(s, _)| s).collect();
    known_suggestions.sort_by(|a, b| {
        a.suggested_name
            .cmp(&b.suggested_name)
            .then_with(|| b.confidence.cmp(&a.confidence))
            .then_with(|| {
                compare_representative_preference(
                    &a.filename,
                    &a.relative_folder,
                    &a.file_path,
                    &b.filename,
                    &b.relative_folder,
                    &b.file_path,
                )
            })
    });

    let mut unknown_clusters: Vec<UnknownFaceClusterDTO> = Vec::new();
    let m = remaining.len().min(1200);
    if m > 0 {
        let mut sim_matrix = vec![-1.0f32; m * m];
        for i in 0..m {
            sim_matrix[i * m + i] = 1.0;
            for j in (i + 1)..m {
                let s = cosine_similarity(&remaining[i].row.embedding, &remaining[j].row.embedding);
                sim_matrix[i * m + j] = s;
                sim_matrix[j * m + i] = s;
            }
        }

        let mut clusters: Vec<Vec<usize>> = (0..m).map(|i| vec![i]).collect();
        let mut cluster_paths: Vec<HashSet<String>> = (0..m)
            .map(|i| {
                let mut s = HashSet::new();
                s.insert(remaining[i].row.file_path.clone());
                s
            })
            .collect();

        while clusters.len() > 1 {
            let mut best_pair: Option<(usize, usize, f32)> = None;
            for a in 0..clusters.len() {
                for b in (a + 1)..clusters.len() {
                    if !cluster_paths[a].is_disjoint(&cluster_paths[b]) {
                        continue;
                    }
                    let mut sum_sim = 0.0f32;
                    let mut min_sim = 1.0f32;
                    'outer: for &ia in &clusters[a] {
                        for &ib in &clusters[b] {
                            let s = sim_matrix[ia * m + ib];
                            if s < cluster_min_threshold {
                                min_sim = s;
                                break 'outer;
                            }
                            if s < min_sim {
                                min_sim = s;
                            }
                            sum_sim += s;
                        }
                    }
                    if min_sim < cluster_min_threshold {
                        continue;
                    }
                    let avg = sum_sim / ((clusters[a].len() * clusters[b].len()) as f32);
                    if avg < cluster_avg_threshold {
                        continue;
                    }
                    if best_pair.as_ref().map(|bp| avg > bp.2).unwrap_or(true) {
                        best_pair = Some((a, b, avg));
                    }
                }
            }
            let Some((a, b, _)) = best_pair else {
                break;
            };
            let moved = clusters.remove(b);
            let moved_paths = cluster_paths.remove(b);
            clusters[a].extend(moved);
            cluster_paths[a].extend(moved_paths);
        }

        let include_singletons = m <= 24;
        for members in clusters {
            if members.len() < 2 && !include_singletons {
                continue;
            }
            let vecs: Vec<Vec<f32>> = members
                .iter()
                .map(|&i| remaining[i].row.embedding.clone())
                .collect();
            let centroid = compute_centroid(&vecs);
            let mut scored: Vec<(usize, f32, i32)> = members
                .iter()
                .map(|&i| {
                    let s = if centroid.is_empty() {
                        1.0
                    } else {
                        cosine_similarity(&remaining[i].row.embedding, &centroid)
                    };
                    let pct = if members.len() == 1 {
                        95
                    } else {
                        cosine_to_confidence_pct(s, cluster_min_threshold)
                    };
                    (i, s, pct)
                })
                .collect();
            scored.sort_by(|a, b| {
                b.2.cmp(&a.2)
                    .then_with(|| {
                        if (b.1 - a.1).abs() > 0.005 {
                            b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal)
                        } else {
                            std::cmp::Ordering::Equal
                        }
                    })
                    .then_with(|| {
                        let cl = &remaining[a.0];
                        let cr = &remaining[b.0];
                        compare_representative_preference(
                            &cl.item.filename,
                            &cl.item.relative_folder,
                            &cl.row.file_path,
                            &cr.item.filename,
                            &cr.item.relative_folder,
                            &cr.row.file_path,
                        )
                    })
            });

            let cluster_cands: Vec<(&IndexedFaceRow, &MediaMetadataDTO)> = scored
                .iter()
                .map(|&(idx, _, _)| (&remaining[idx].row, remaining[idx].item))
                .collect();
            let dup_map = compute_visual_duplicate_group_ids(&cluster_cands, media_dhashes, 5);

            let face_dtos: Vec<ClusteredFaceItemDTO> = scored
                .iter()
                .enumerate()
                .map(|(local_idx, &(idx, _, pct))| {
                    let c = &remaining[idx];
                    ClusteredFaceItemDTO {
                        id: c.row.face_key.clone(),
                        dismiss_key: c.cluster_dismiss_key.clone(),
                        file_path: c.row.file_path.clone(),
                        filename: c.item.filename.clone(),
                        relative_folder: c.item.relative_folder.clone(),
                        modified_at_unix_ms: c.item.modified_at_unix_ms,
                        face_region: c.row.as_face_region(),
                        similarity_pct: pct,
                        visual_duplicate_group_id: dup_map.get(&local_idx).cloned(),
                    }
                })
                .collect();

            let Some(lead) = face_dtos.first() else {
                continue;
            };
            let avg_pct = face_dtos.iter().map(|f| f.similarity_pct).sum::<i32>()
                / (face_dtos.len().max(1) as i32);
            let distinct_count: HashSet<&str> =
                face_dtos.iter().map(|f| f.file_path.as_str()).collect();

            unknown_clusters.push(UnknownFaceClusterDTO {
                cluster_id: format!("cluster-{}", lead.id),
                distinct_photo_count: distinct_count.len(),
                average_similarity_pct: avg_pct,
                faces: face_dtos,
            });
        }

        unknown_clusters.sort_by(|a, b| {
            b.faces
                .len()
                .cmp(&a.faces.len())
                .then_with(|| b.average_similarity_pct.cmp(&a.average_similarity_pct))
        });
    }

    PeopleAnalysisDTO {
        engine_name: active_model_id.to_string(),
        is_biometric_model_loaded: is_biometric_loaded,
        indexed_photo_count: local_photos.len(),
        total_local_photo_count: local_photos.len(),
        known_suggestions,
        unknown_clusters,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::Path;

    fn sample_photo(path: &str, name: &str, named_faces: Vec<FaceRegion>) -> MediaMetadataDTO {
        MediaMetadataDTO {
            file_path: path.to_string(),
            filename: name.to_string(),
            media_kind: MediaKind::Photo,
            file_size_bytes: 1024,
            pixel_width: Some(800),
            pixel_height: Some(600),
            capture_date_raw: None,
            camera_make: None,
            camera_model: None,
            gps: None,
            city: None,
            state: None,
            country: None,
            sublocation: None,
            caption: None,
            people: Vec::new(),
            face_regions: named_faces,
            relative_folder: String::new(),
            modified_at_unix_ms: 1700000000000,
            is_cloud_evicted: false,
            metadata_loaded: true,
        }
    }

    #[test]
    fn sqlite_wal_persists_embeddings_clusters_unknown_people_and_honors_dismissals() {
        let tmp = Path::new(&std::env::temp_dir()).join(format!(
            "verso-index-db-test-{}.sqlite",
            std::process::id()
        ));
        let _ = fs::remove_file(&tmp);
        let db = VersoIndexDB::new(Some(tmp.clone()));

        let person_a1 = l2_normalize(&[0.92, 0.12, 0.04, 0.01]);
        let person_a2 = l2_normalize(&[0.90, 0.15, 0.03, 0.02]);
        let person_b1 = l2_normalize(&[0.05, 0.10, 0.94, 0.08]);
        let person_b2 = l2_normalize(&[0.04, 0.12, 0.92, 0.11]);

        db.upsert_photo_faces(
            "/photos/001.tif",
            1024,
            1700000000000,
            &[
                IndexedFaceRow {
                    face_key: "/photos/001.tif#0".to_string(),
                    file_path: "/photos/001.tif".to_string(),
                    x: 0.30,
                    y: 0.40,
                    width: 0.15,
                    height: 0.15,
                    roll_deg: 0.0,
                    embedding_model: "arcface-r100-ane".to_string(),
                    embedding: person_a1,
                },
                IndexedFaceRow {
                    face_key: "/photos/001.tif#1".to_string(),
                    file_path: "/photos/001.tif".to_string(),
                    x: 0.72,
                    y: 0.42,
                    width: 0.15,
                    height: 0.15,
                    roll_deg: 0.0,
                    embedding_model: "arcface-r100-ane".to_string(),
                    embedding: person_b1,
                },
            ],
        );
        db.upsert_photo_faces(
            "/photos/002.tif",
            1024,
            1700000000000,
            &[IndexedFaceRow {
                face_key: "/photos/002.tif#0".to_string(),
                file_path: "/photos/002.tif".to_string(),
                x: 0.45,
                y: 0.38,
                width: 0.16,
                height: 0.16,
                roll_deg: 0.0,
                embedding_model: "arcface-r100-ane".to_string(),
                embedding: person_a2,
            }],
        );
        db.upsert_photo_faces(
            "/photos/003.tif",
            1024,
            1700000000000,
            &[IndexedFaceRow {
                face_key: "/photos/003.tif#0".to_string(),
                file_path: "/photos/003.tif".to_string(),
                x: 0.50,
                y: 0.44,
                width: 0.16,
                height: 0.16,
                roll_deg: 0.0,
                embedding_model: "arcface-r100-ane".to_string(),
                embedding: person_b2,
            }],
        );

        let paths = vec![
            "/photos/001.tif".to_string(),
            "/photos/002.tif".to_string(),
            "/photos/003.tif".to_string(),
        ];
        let loaded = db.lookup_faces(&paths);

        // Cold-start clustering: 0 named faces -> produces 2 distinct unknown clusters of 2 photos each
        let cold_items = vec![
            sample_photo("/photos/001.tif", "001.tif", vec![]),
            sample_photo("/photos/002.tif", "002.tif", vec![]),
            sample_photo("/photos/003.tif", "003.tif", vec![]),
        ];
        let cold = cluster_indexed_faces(
            &cold_items,
            &loaded,
            &db.load_dismissed_keys(),
            "arcface-r100-ane",
            true,
        );
        assert_eq!(cold.unknown_clusters.len(), 2);
        assert_eq!(cold.unknown_clusters[0].faces.len(), 2);
        assert_eq!(cold.unknown_clusters[1].faces.len(), 2);

        // Once person A is named "Papa" on 001.tif, 002.tif moves into knownSuggestions as "Papa"
        let warm_items = vec![
            sample_photo(
                "/photos/001.tif",
                "001.tif",
                vec![FaceRegion {
                    id: "f1".to_string(),
                    name: "Papa".to_string(),
                    x: 0.30,
                    y: 0.40,
                    width: 0.15,
                    height: 0.15,
                    source: "manual".to_string(),
                }],
            ),
            sample_photo("/photos/002.tif", "002.tif", vec![]),
            sample_photo("/photos/003.tif", "003.tif", vec![]),
        ];
        let warm = cluster_indexed_faces(
            &warm_items,
            &loaded,
            &db.load_dismissed_keys(),
            "arcface-r100-ane",
            true,
        );
        assert_eq!(warm.known_suggestions.len(), 1);
        assert_eq!(warm.known_suggestions[0].suggested_name, "Papa");
        assert_eq!(warm.known_suggestions[0].file_path, "/photos/002.tif");

        // Dismissing "Not Papa" suppresses that suggestion permanently
        let d_key = warm.known_suggestions[0].dismiss_key.clone();
        assert_eq!(db.add_dismissed_keys(&[d_key], "face"), 1);
        let after_dismiss = cluster_indexed_faces(
            &warm_items,
            &loaded,
            &db.load_dismissed_keys(),
            "arcface-r100-ane",
            true,
        );
        assert!(after_dismiss.known_suggestions.is_empty());

        let _ = fs::remove_file(&tmp);
    }

    #[test]
    fn visual_duplicate_scans_share_duplicate_group_id_and_prefer_non_copy_lead() {
        let vec = l2_normalize(&[0.95, 0.21, 0.04, 0.02]);
        let p040 = "/archive/2000 - Mariage/256368 - 040.tif";
        let p040_copy = "/archive/2000 - Mariage/Mariage Julie copy/256368 - 040 copy.tif";
        let p047 = "/archive/2000 - Mariage/256368 - 047.tif";
        let p099 = "/archive/2000 - Mariage/256368 - 099.tif";

        let mut photo_copy = sample_photo(p040_copy, "256368 - 040 copy.tif", vec![]);
        photo_copy.relative_folder = "2000 - Mariage/Mariage Julie copy".to_string();
        let mut photo_040 = sample_photo(p040, "256368 - 040.tif", vec![]);
        photo_040.relative_folder = "2000 - Mariage".to_string();
        let mut photo_047 = sample_photo(p047, "256368 - 047.tif", vec![]);
        photo_047.relative_folder = "2000 - Mariage".to_string();
        let mut photo_099 = sample_photo(p099, "256368 - 099.tif", vec![]);
        photo_099.relative_folder = "2000 - Mariage".to_string();

        let make_row = |path: &str, x: f64| IndexedFaceRow {
            face_key: format!("{}#0", path),
            file_path: path.to_string(),
            x,
            y: 0.35,
            width: 0.08,
            height: 0.11,
            roll_deg: 0.0,
            embedding_model: "arcface-r100-ane".to_string(),
            embedding: vec.clone(),
        };

        let mut faces_by_path = HashMap::new();
        faces_by_path.insert(p040_copy.to_string(), vec![make_row(p040_copy, 0.29)]);
        faces_by_path.insert(p040.to_string(), vec![make_row(p040, 0.29)]);
        faces_by_path.insert(p047.to_string(), vec![make_row(p047, 0.29)]);
        faces_by_path.insert(p099.to_string(), vec![make_row(p099, 0.54)]);

        let h040: u64 = 0x1C38_92A0_4410_0F00;
        let mut dhashes = HashMap::new();
        dhashes.insert(p040_copy.to_string(), h040);
        dhashes.insert(p040.to_string(), h040);
        dhashes.insert(p047.to_string(), h040 ^ 0b11);
        dhashes.insert(p099.to_string(), 0xE3C7_6D5F_BBEF_F0FF);

        let items = vec![photo_copy, photo_040, photo_047, photo_099];
        let analysis = cluster_indexed_faces_with_gallery_and_dhashes(
            &items,
            &items,
            &faces_by_path,
            &dhashes,
            &HashSet::new(),
            "arcface-r100-ane",
            true,
        );

        assert_eq!(analysis.unknown_clusters.len(), 1);
        let faces = &analysis.unknown_clusters[0].faces;
        assert_eq!(faces.len(), 4);
        assert_eq!(faces[0].relative_folder, "2000 - Mariage");

        let by_path: HashMap<&str, Option<&str>> = faces
            .iter()
            .map(|f| (f.file_path.as_str(), f.visual_duplicate_group_id.as_deref()))
            .collect();
        let expected = format!("vdup-{}", p040);
        assert_eq!(by_path[p040], Some(expected.as_str()));
        assert_eq!(by_path[p040_copy], Some(expected.as_str()));
        assert_eq!(by_path[p047], Some(expected.as_str()));
        assert_eq!(by_path[p099], None);
    }
}
