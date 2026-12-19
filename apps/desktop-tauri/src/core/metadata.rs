use crate::core::naming::{classify_media, is_hidden_or_temp, MediaKind};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::time::UNIX_EPOCH;
use walkdir::WalkDir;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GPSCoordinate {
    pub latitude: f64,
    pub longitude: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub altitude: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FaceRegion {
    pub id: String,
    pub name: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaItemSummary {
    pub file_path: String,
    pub filename: String,
    pub media_kind: MediaKind,
    pub file_size_bytes: u64,
    pub relative_folder: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaMetadataDTO {
    pub file_path: String,
    pub filename: String,
    pub media_kind: MediaKind,
    pub file_size_bytes: u64,
    pub pixel_width: Option<u32>,
    pub pixel_height: Option<u32>,
    pub capture_date_raw: Option<String>,
    pub camera_make: Option<String>,
    pub camera_model: Option<String>,
    pub gps: Option<GPSCoordinate>,
    pub city: Option<String>,
    pub state: Option<String>,
    pub country: Option<String>,
    pub sublocation: Option<String>,
    pub caption: Option<String>,
    pub people: Vec<String>,
    pub face_regions: Vec<FaceRegion>,
    pub relative_folder: String,
    pub modified_at_unix_ms: i64,
    pub is_cloud_evicted: bool,
    pub metadata_loaded: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaMetadataPatch {
    pub exif_date_string: Option<String>,
    pub iptc_date_string: Option<String>,
    pub gps: Option<GPSCoordinate>,
    pub city: Option<String>,
    pub state: Option<String>,
    pub country: Option<String>,
    pub sublocation: Option<String>,
    pub caption: Option<String>,
    pub people: Option<Vec<String>>,
    pub face_regions: Option<Vec<FaceRegion>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaceSuggestionDTO {
    pub id: String,
    pub label: String,
    pub city: String,
    pub state: String,
    pub country: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sublocation: Option<String>,
    pub latitude: f64,
    pub longitude: f64,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CachedMetadataEntry {
    file_size_bytes: u64,
    modified_at_unix_ms: i64,
    dto: MediaMetadataDTO,
}

/// Persistent RAM + disk metadata cache keyed by `(filePath, fileSizeBytes, modifiedAtUnixMs)`.
pub struct MetadataCache {
    cache_file: Option<PathBuf>,
    entries: Mutex<HashMap<String, CachedMetadataEntry>>,
}

impl MetadataCache {
    pub fn new(cache_file: Option<PathBuf>) -> Self {
        let loaded = cache_file
            .as_ref()
            .and_then(|p| fs::read(p).ok())
            .and_then(|bytes| serde_json::from_slice::<HashMap<String, CachedMetadataEntry>>(&bytes).ok())
            .unwrap_or_default();
        Self {
            cache_file,
            entries: Mutex::new(loaded),
        }
    }

    pub fn default_cache_path() -> Option<PathBuf> {
        dirs::cache_dir().map(|base| {
            base.join("io.github.coredium98.Verso")
                .join("metadata-cache-v1.json")
        })
    }

    pub fn lookup(
        &self,
        file_path: &str,
        file_size_bytes: u64,
        modified_at_unix_ms: i64,
        relative_folder: &str,
    ) -> Option<MediaMetadataDTO> {
        if modified_at_unix_ms <= 0 {
            return None;
        }
        let guard = self.entries.lock().ok()?;
        let hit = guard.get(file_path)?;
        if hit.file_size_bytes == file_size_bytes && hit.modified_at_unix_ms == modified_at_unix_ms
        {
            let mut dto = hit.dto.clone();
            dto.relative_folder = relative_folder.to_string();
            dto.metadata_loaded = true;
            Some(dto)
        } else {
            None
        }
    }

    pub fn store(&self, dto: &MediaMetadataDTO) {
        if dto.modified_at_unix_ms <= 0 {
            return;
        }
        if let Ok(mut guard) = self.entries.lock() {
            guard.insert(
                dto.file_path.clone(),
                CachedMetadataEntry {
                    file_size_bytes: dto.file_size_bytes,
                    modified_at_unix_ms: dto.modified_at_unix_ms,
                    dto: dto.clone(),
                },
            );
        }
    }

    pub fn invalidate(&self, file_path: &str) {
        if let Ok(mut guard) = self.entries.lock() {
            guard.remove(file_path);
        }
    }

    pub fn flush(&self) {
        let Some(ref path) = self.cache_file else {
            return;
        };
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(guard) = self.entries.lock() {
            if let Ok(bytes) = serde_json::to_vec(&*guard) {
                let _ = fs::write(path, bytes);
            }
        }
    }
}

pub fn file_stat_ms(path: &Path) -> (u64, i64) {
    match fs::metadata(path) {
        Ok(meta) => {
            let size = meta.len();
            let mtime = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
                .unwrap_or(0);
            (size, mtime)
        }
        Err(_) => (0, 0),
    }
}

/// Phase-1 (<15 ms) stat-only media summary without opening or decoding the image container.
pub fn fast_media_summary(path: &Path, relative_folder: String) -> Option<MediaMetadataDTO> {
    let filename = path.file_name()?.to_str()?.to_string();
    if is_hidden_or_temp(&filename) {
        return None;
    }
    let media_kind = classify_media(&filename);
    if media_kind == MediaKind::Other {
        return None;
    }
    let (file_size_bytes, modified_at_unix_ms) = file_stat_ms(path);
    Some(MediaMetadataDTO {
        file_path: path.to_string_lossy().to_string(),
        filename,
        media_kind,
        file_size_bytes,
        pixel_width: None,
        pixel_height: None,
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
        face_regions: Vec::new(),
        relative_folder,
        modified_at_unix_ms,
        is_cloud_evicted: false,
        metadata_loaded: false,
    })
}

fn exif_ascii(exif_data: &exif::Exif, tag: exif::Tag) -> Option<String> {
    let field = exif_data.get_field(tag, exif::In::PRIMARY)?;
    match &field.value {
        exif::Value::Ascii(vecs) => vecs
            .first()
            .map(|bytes| {
                String::from_utf8_lossy(bytes)
                    .trim()
                    .trim_matches('\0')
                    .to_string()
            })
            .filter(|s| !s.is_empty()),
        _ => {
            let rendered = field
                .display_value()
                .to_string()
                .trim()
                .trim_matches('"')
                .to_string();
            if rendered.is_empty() {
                None
            } else {
                Some(rendered)
            }
        }
    }
}

fn exif_dms_degrees(exif_data: &exif::Exif, tag: exif::Tag) -> Option<f64> {
    let field = exif_data.get_field(tag, exif::In::PRIMARY)?;
    if let exif::Value::Rational(ref vals) = field.value {
        if vals.len() >= 3 {
            let deg = vals[0].to_f64();
            let min = vals[1].to_f64();
            let sec = vals[2].to_f64();
            if deg.is_finite() && min.is_finite() && sec.is_finite() {
                return Some(deg + (min / 60.0) + (sec / 3600.0));
            }
        }
    }
    None
}

/// Phase-2 full header inspection (image dimensions + EXIF tags), backed by `MetadataCache`.
pub fn inspect_media_file(
    path: &Path,
    relative_folder: String,
    cache: Option<&MetadataCache>,
) -> Option<MediaMetadataDTO> {
    let mut dto = fast_media_summary(path, relative_folder.clone())?;
    let file_path_str = dto.file_path.clone();

    if let Some(c) = cache {
        if let Some(cached) = c.lookup(
            &file_path_str,
            dto.file_size_bytes,
            dto.modified_at_unix_ms,
            &relative_folder,
        ) {
            return Some(cached);
        }
    }

    if dto.media_kind == MediaKind::Photo {
        if let Ok((w, h)) = image::image_dimensions(path) {
            dto.pixel_width = Some(w);
            dto.pixel_height = Some(h);
        }

        if let Ok(file) = File::open(path) {
            let mut reader = BufReader::new(file);
            if let Ok(exif_data) = exif::Reader::new().read_from_container(&mut reader) {
                dto.capture_date_raw = exif_ascii(&exif_data, exif::Tag::DateTimeOriginal)
                    .or_else(|| exif_ascii(&exif_data, exif::Tag::DateTime));
                dto.camera_make = exif_ascii(&exif_data, exif::Tag::Make);
                dto.camera_model = exif_ascii(&exif_data, exif::Tag::Model);
                dto.caption = exif_ascii(&exif_data, exif::Tag::ImageDescription);

                if let (Some(mut lat), Some(mut lon)) = (
                    exif_dms_degrees(&exif_data, exif::Tag::GPSLatitude),
                    exif_dms_degrees(&exif_data, exif::Tag::GPSLongitude),
                ) {
                    if let Some(lat_ref) = exif_ascii(&exif_data, exif::Tag::GPSLatitudeRef) {
                        if lat_ref.to_ascii_uppercase().starts_with('S') {
                            lat = -lat.abs();
                        }
                    }
                    if let Some(lon_ref) = exif_ascii(&exif_data, exif::Tag::GPSLongitudeRef) {
                        if lon_ref.to_ascii_uppercase().starts_with('W') {
                            lon = -lon.abs();
                        }
                    }
                    dto.gps = Some(GPSCoordinate {
                        latitude: lat,
                        longitude: lon,
                        altitude: None,
                    });
                }
            }
        }
    }

    dto.metadata_loaded = true;
    if let Some(c) = cache {
        c.store(&dto);
    }
    Some(dto)
}

/// Recursively lists all supported photo and video files under `root`, tagging each with its relative subfolder path.
pub fn list_media_recursive(root: &Path) -> Vec<MediaItemSummary> {
    let mut items = Vec::new();
    for entry in WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || e.file_name()
                    .to_str()
                    .map(|n| !n.starts_with('.'))
                    .unwrap_or(false)
        })
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let filename = match entry.file_name().to_str() {
            Some(name) if !is_hidden_or_temp(name) => name.to_string(),
            _ => continue,
        };
        let kind = classify_media(&filename);
        if kind == MediaKind::Other {
            continue;
        }
        let file_size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
        let rel_folder = entry
            .path()
            .parent()
            .and_then(|p| p.strip_prefix(root).ok())
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();

        items.push(MediaItemSummary {
            file_path: entry.path().to_string_lossy().to_string(),
            filename,
            media_kind: kind,
            file_size_bytes,
            relative_folder: rel_folder,
        });
    }

    items.sort_by(|a, b| {
        a.relative_folder
            .cmp(&b.relative_folder)
            .then_with(|| a.filename.cmp(&b.filename))
    });
    items
}

/// Lists media files either directly in `target_dir` or recursively below it, preserving `relative_folder` relative to `rule_root`.
pub fn collect_folder_media_paths(
    rule_root: &Path,
    target_dir: &Path,
    recursive: bool,
) -> Vec<(PathBuf, String)> {
    let max_depth = if recursive { usize::MAX } else { 1 };
    let mut results = Vec::new();
    for entry in WalkDir::new(target_dir)
        .max_depth(max_depth)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            e.depth() == 0
                || e.file_name()
                    .to_str()
                    .map(|n| !n.starts_with('.'))
                    .unwrap_or(false)
        })
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let Some(name) = entry.file_name().to_str() else {
            continue;
        };
        if is_hidden_or_temp(name) || classify_media(name) == MediaKind::Other {
            continue;
        }
        let rel_folder = entry
            .path()
            .parent()
            .and_then(|p| p.strip_prefix(rule_root).ok())
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        results.push((entry.path().to_path_buf(), rel_folder));
    }
    results.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
    results
}

/// Locates ExifTool across macOS and Windows standard install locations or PATH.
pub fn locate_exiftool() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let candidates = [
        "exiftool.exe",
        r"C:\Program Files\ExifTool\exiftool.exe",
        r"C:\Windows\exiftool.exe",
    ];
    #[cfg(not(target_os = "windows"))]
    let candidates = [
        "/opt/homebrew/bin/exiftool",
        "/usr/local/bin/exiftool",
        "/usr/bin/exiftool",
        "exiftool",
    ];

    for candidate in candidates {
        let p = PathBuf::from(candidate);
        if p.is_file() {
            return Some(p);
        }
        if Command::new(candidate)
            .arg("-ver")
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false)
        {
            return Some(p);
        }
    }
    None
}

/// Writes EXIF, IPTC, and XMP (including MWG face regions) metadata losslessly via ExifTool.
pub fn apply_metadata_with_exiftool(
    exiftool: &Path,
    file_paths: &[PathBuf],
    patch: &MediaMetadataPatch,
) -> Result<(), String> {
    if file_paths.is_empty() {
        return Ok(());
    }
    let mut args: Vec<String> = vec![
        "-overwrite_original".into(),
        "-charset".into(),
        "utf8".into(),
    ];

    if let Some(ref exif_date) = patch.exif_date_string {
        if !exif_date.is_empty() {
            args.push(format!("-EXIF:DateTimeOriginal={}", exif_date));
            args.push(format!("-XMP-photoshop:DateCreated={}", exif_date));
        }
    }
    if let Some(ref iptc_date) = patch.iptc_date_string {
        if !iptc_date.is_empty() {
            args.push(format!("-IPTC:DateCreated={}", iptc_date));
        }
    }
    if let Some(ref gps) = patch.gps {
        args.push(format!("-GPSLatitude={}", gps.latitude.abs()));
        args.push(format!(
            "-GPSLatitudeRef={}",
            if gps.latitude < 0.0 { "South" } else { "North" }
        ));
        args.push(format!("-GPSLongitude={}", gps.longitude.abs()));
        args.push(format!(
            "-GPSLongitudeRef={}",
            if gps.longitude < 0.0 { "West" } else { "East" }
        ));
    }
    if let Some(ref city) = patch.city {
        args.push(format!("-IPTC:City={}", city));
        args.push(format!("-XMP-photoshop:City={}", city));
    }
    if let Some(ref state) = patch.state {
        args.push(format!("-IPTC:Province-State={}", state));
        args.push(format!("-XMP-photoshop:State={}", state));
    }
    if let Some(ref country) = patch.country {
        args.push(format!("-IPTC:Country-PrimaryLocationName={}", country));
        args.push(format!("-XMP-photoshop:Country={}", country));
    }
    if let Some(ref sublocation) = patch.sublocation {
        args.push(format!("-IPTC:Sub-location={}", sublocation));
        args.push(format!("-XMP-iptcCore:Location={}", sublocation));
    }
    if let Some(ref caption) = patch.caption {
        args.push(format!("-IPTC:Caption-Abstract={}", caption));
        args.push(format!("-XMP-dc:Description={}", caption));
    }

    let mut merged_people: Vec<String> = patch.people.clone().unwrap_or_default();
    if let Some(ref regions) = patch.face_regions {
        for r in regions {
            let trimmed = r.name.trim();
            if !trimmed.is_empty()
                && !merged_people
                    .iter()
                    .any(|existing| existing.eq_ignore_ascii_case(trimmed))
            {
                merged_people.push(trimmed.to_string());
            }
        }
    }

    if patch.people.is_some() || patch.face_regions.is_some() {
        args.push("-XMP-iptcExt:PersonInImage=".into());
        args.push("-IPTC:Keywords=".into());
        args.push("-XMP-dc:Subject=".into());
        for person in &merged_people {
            let trimmed = person.trim();
            if !trimmed.is_empty() {
                args.push(format!("-XMP-iptcExt:PersonInImage+={}", trimmed));
                args.push(format!("-IPTC:Keywords+={}", trimmed));
                args.push(format!("-XMP-dc:Subject+={}", trimmed));
            }
        }
    }

    for fp in file_paths {
        args.push(fp.to_string_lossy().to_string());
    }

    let output = Command::new(exiftool)
        .args(&args)
        .output()
        .map_err(|e| format!("Failed to invoke ExifTool: {}", e))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("ExifTool failed: {}", stderr.trim()));
    }
    Ok(())
}

/// Applies a metadata patch in-memory onto an existing `MediaMetadataDTO` so cached metadata stays accurate immediately.
pub fn merge_patch_into_dto(dto: &mut MediaMetadataDTO, patch: &MediaMetadataPatch) {
    if let Some(ref date_str) = patch.exif_date_string {
        if !date_str.is_empty() {
            dto.capture_date_raw = Some(date_str.clone());
        }
    }
    if let Some(ref gps) = patch.gps {
        dto.gps = Some(gps.clone());
    }
    if let Some(ref city) = patch.city {
        dto.city = if city.is_empty() {
            None
        } else {
            Some(city.clone())
        };
    }
    if let Some(ref state) = patch.state {
        dto.state = if state.is_empty() {
            None
        } else {
            Some(state.clone())
        };
    }
    if let Some(ref country) = patch.country {
        dto.country = if country.is_empty() {
            None
        } else {
            Some(country.clone())
        };
    }
    if let Some(ref sublocation) = patch.sublocation {
        dto.sublocation = if sublocation.is_empty() {
            None
        } else {
            Some(sublocation.clone())
        };
    }
    if let Some(ref caption) = patch.caption {
        dto.caption = if caption.is_empty() {
            None
        } else {
            Some(caption.clone())
        };
    }
    if let Some(ref people) = patch.people {
        dto.people = people
            .iter()
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty())
            .collect();
    }
    if let Some(ref regions) = patch.face_regions {
        dto.face_regions = regions.clone();
        for r in regions {
            let clean = r.name.trim();
            if !clean.is_empty()
                && !dto
                    .people
                    .iter()
                    .any(|existing| existing.eq_ignore_ascii_case(clean))
            {
                dto.people.push(clean.to_string());
            }
        }
    }
    dto.metadata_loaded = true;
}

/// Queries OpenStreetMap Nominatim for place autocomplete suggestions (matching the macOS Swift implementation).
pub fn search_places_nominatim(query: &str, language: &str) -> Vec<PlaceSuggestionDTO> {
    let trimmed = query.trim();
    if trimmed.chars().count() < 3 {
        return Vec::new();
    }

    #[derive(Deserialize)]
    struct NominatimAddress {
        tourism: Option<String>,
        museum: Option<String>,
        amenity: Option<String>,
        leisure: Option<String>,
        historic: Option<String>,
        building: Option<String>,
        city: Option<String>,
        town: Option<String>,
        village: Option<String>,
        municipality: Option<String>,
        state: Option<String>,
        country: Option<String>,
    }

    #[derive(Deserialize)]
    struct NominatimResult {
        place_id: u64,
        name: Option<String>,
        display_name: String,
        lat: String,
        lon: String,
        address: Option<NominatimAddress>,
    }

    let accept_lang = if language == "en" { "en" } else { "fr" };
    let resp = ureq::get("https://nominatim.openstreetmap.org/search")
        .set(
            "User-Agent",
            "Verso/0.6 (https://github.com/coredium98/Verso)",
        )
        .set("Accept-Language", accept_lang)
        .query("format", "jsonv2")
        .query("addressdetails", "1")
        .query("limit", "6")
        .query("q", trimmed)
        .call();

    let Ok(ok_resp) = resp else {
        return Vec::new();
    };
    let Ok(items) = ok_resp.into_json::<Vec<NominatimResult>>() else {
        return Vec::new();
    };

    let first_non_empty = |opts: &[Option<&String>]| -> Option<String> {
        for opt in opts {
            if let Some(s) = opt {
                let t = s.trim();
                if !t.is_empty() {
                    return Some(t.to_string());
                }
            }
        }
        None
    };

    let mut out = Vec::with_capacity(items.len());
    for item in items {
        let (Ok(lat), Ok(lon)) = (item.lat.parse::<f64>(), item.lon.parse::<f64>()) else {
            continue;
        };
        let addr = item.address.as_ref();
        let city = first_non_empty(&[
            addr.and_then(|a| a.city.as_ref()),
            addr.and_then(|a| a.town.as_ref()),
            addr.and_then(|a| a.village.as_ref()),
            addr.and_then(|a| a.municipality.as_ref()),
        ])
        .unwrap_or_default();
        let state = addr
            .and_then(|a| a.state.clone())
            .unwrap_or_default();
        let country = addr
            .and_then(|a| a.country.clone())
            .unwrap_or_default();
        let poi = first_non_empty(&[
            item.name.as_ref(),
            addr.and_then(|a| a.museum.as_ref()),
            addr.and_then(|a| a.tourism.as_ref()),
            addr.and_then(|a| a.historic.as_ref()),
            addr.and_then(|a| a.amenity.as_ref()),
            addr.and_then(|a| a.leisure.as_ref()),
            addr.and_then(|a| a.building.as_ref()),
        ]);
        let sublocation = poi.filter(|p| {
            !p.eq_ignore_ascii_case(&city) && !p.eq_ignore_ascii_case(&country)
        });
        let resolved_city = if city.is_empty() {
            sublocation.clone().unwrap_or_else(|| trimmed.to_string())
        } else {
            city
        };
        out.push(PlaceSuggestionDTO {
            id: format!("osm:{}", item.place_id),
            label: item.display_name,
            city: resolved_city,
            state,
            country,
            sublocation,
            latitude: lat,
            longitude: lon,
            source: "openstreetmap".to_string(),
        });
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lists_nested_subfolders_recursively_with_forward_slashes() {
        let tmp = std::env::temp_dir().join(format!("verso-rust-test-{}", std::process::id()));
        let nested = tmp.join("1970-1980").join("Box 1");
        fs::create_dir_all(&nested).unwrap();
        let real_png = nested.join("scan-1.png");
        let img: image::ImageBuffer<image::Rgba<u8>, Vec<u8>> =
            image::ImageBuffer::from_fn(64, 48, |x, y| {
                image::Rgba([(x * 3) as u8, (y * 4) as u8, 120, 255])
            });
        img.save(&real_png).unwrap();
        fs::write(nested.join(".DS_Store"), b"ignored").unwrap();

        let items = list_media_recursive(&tmp);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].filename, "scan-1.png");
        assert_eq!(items[0].relative_folder, "1970-1980/Box 1");

        let fast = fast_media_summary(&real_png, "1970-1980/Box 1".to_string()).unwrap();
        assert!(!fast.metadata_loaded);
        assert!(fast.file_size_bytes > 50);

        let full = inspect_media_file(&real_png, "1970-1980/Box 1".to_string(), None).unwrap();
        assert!(full.metadata_loaded);
        assert_eq!(full.pixel_width, Some(64));
        assert_eq!(full.pixel_height, Some(48));

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn metadata_cache_persists_and_invalidates_on_mtime_change() {
        let tmp = std::env::temp_dir().join(format!("verso-metacache-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let cache_path = tmp.join("cache.json");

        let cache = MetadataCache::new(Some(cache_path.clone()));
        let mut sample = MediaMetadataDTO {
            file_path: "/photos/1985.jpg".to_string(),
            filename: "1985.jpg".to_string(),
            media_kind: MediaKind::Photo,
            file_size_bytes: 1024,
            pixel_width: Some(800),
            pixel_height: Some(600),
            capture_date_raw: Some("1985:07:14 12:00:00".to_string()),
            camera_make: None,
            camera_model: None,
            gps: None,
            city: Some("Montréal".to_string()),
            state: None,
            country: Some("Canada".to_string()),
            sublocation: None,
            caption: None,
            people: vec!["Jeanne".to_string()],
            face_regions: Vec::new(),
            relative_folder: "1980s".to_string(),
            modified_at_unix_ms: 1700000000000,
            is_cloud_evicted: false,
            metadata_loaded: true,
        };
        cache.store(&sample);
        cache.flush();

        let reloaded = MetadataCache::new(Some(cache_path));
        let hit = reloaded
            .lookup("/photos/1985.jpg", 1024, 1700000000000, "1980s")
            .unwrap();
        assert_eq!(hit.city.as_deref(), Some("Montréal"));
        assert!(reloaded
            .lookup("/photos/1985.jpg", 1024, 1700000000999, "1980s")
            .is_none());

        let patch = MediaMetadataPatch {
            caption: Some("Visite au musée".to_string()),
            ..Default::default()
        };
        merge_patch_into_dto(&mut sample, &patch);
        assert_eq!(sample.caption.as_deref(), Some("Visite au musée"));

        let _ = fs::remove_dir_all(&tmp);
    }
}
