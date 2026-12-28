use crate::naming::{classify_media, is_hidden_or_temp, MediaKind};
use serde::{Deserialize, Serialize};
use std::fs::{self, File};
use std::io::BufReader;
use std::path::{Path, PathBuf};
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
    /// Faces to merge with the ones already stored in the photo.
    pub added_face_regions: Option<Vec<FaceRegion>>,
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

/// True for a file that OneDrive or a similar service would have to download first.
#[cfg(windows)]
pub fn is_only_in_cloud(path: &Path) -> bool {
    use std::os::windows::fs::MetadataExt;
    const OFFLINE: u32 = 0x1000;
    const RECALL_ON_OPEN: u32 = 0x0004_0000;
    const RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;
    const MISSING_CONTENT: u32 = OFFLINE | RECALL_ON_OPEN | RECALL_ON_DATA_ACCESS;
    fs::metadata(path).is_ok_and(|file| file.file_attributes() & MISSING_CONTENT != 0)
}

/// The Mac app finds the photos that are only in iCloud from Swift.
#[cfg(not(windows))]
pub fn is_only_in_cloud(_path: &Path) -> bool {
    false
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
        is_cloud_evicted: is_only_in_cloud(path),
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

/// Reads the size and the EXIF tags of a photo. `MetadataEngine::describe` completes them.
pub fn read_header(dto: &mut MediaMetadataDTO) {
    let path = Path::new(&dto.file_path).to_path_buf();
    let path = path.as_path();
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

        let mut full = fast;
        read_header(&mut full);
        assert!(full.metadata_loaded);
        assert_eq!(full.pixel_width, Some(64));
        assert_eq!(full.pixel_height, Some(48));

        let _ = fs::remove_dir_all(&tmp);
    }
}
