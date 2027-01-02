use crate::naming::{classify_media, is_hidden_or_temp, natural_key, MediaKind};
use crate::rules::is_skipped_folder;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use unicode_normalization::UnicodeNormalization;
use walkdir::{DirEntry, WalkDir};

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
    /// Center of the face, from 0 to 1, from the top left corner of the photo.
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub source: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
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
    /// From 1 to 5 stars. `None` without a rating.
    pub rating: Option<u8>,
    pub people: Vec<String>,
    pub face_regions: Vec<FaceRegion>,
    pub relative_folder: String,
    pub modified_at_unix_ms: i64,
    pub is_cloud_evicted: bool,
    pub metadata_loaded: bool,
}

impl MediaMetadataDTO {
    /// Everyone in the photo, from its keywords and its named faces. "paul" and "Paul" are the same
    /// person: the first spelling stays.
    pub fn everyone(&self) -> Vec<String> {
        let faces = self.face_regions.iter().map(|face| &face.name);
        let names = self.people.iter().chain(faces).map(|name| name.trim());
        let mut known = HashSet::new();
        names
            .filter(|name| !name.is_empty() && known.insert(name.to_lowercase()))
            .map(str::to_string)
            .collect()
    }

    /// The names of the place, from the closest to the widest.
    pub fn place_names(&self) -> Vec<&str> {
        let fields = [&self.sublocation, &self.city, &self.state, &self.country];
        let names = fields.into_iter().flatten().map(|name| name.trim());
        names.filter(|name| !name.is_empty()).collect()
    }
}

/// Someone was taken for someone else.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PersonChange {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaMetadataPatch {
    /// `1978:07:21 12:00:00`.
    pub exif_date_string: Option<String>,
    /// A date the way a person writes it. `RuleBook::read_choices` turns it into
    /// `exif_date_string` before the photos change. An empty one takes the date away.
    pub date_text: Option<String>,
    #[serde(skip)]
    pub(crate) removes_date: bool,
    /// A place the way a person writes it. A town that Verso knows also gets its position. An empty
    /// one takes the place away.
    pub place_text: Option<String>,
    pub gps: Option<GPSCoordinate>,
    /// Takes the position away, when `gps` gives no other one. A merge asks for it, a place that
    /// replaces another one, and a place that is erased.
    #[serde(skip)]
    pub(crate) removes_position: bool,
    pub city: Option<String>,
    pub state: Option<String>,
    pub country: Option<String>,
    pub sublocation: Option<String>,
    pub caption: Option<String>,
    /// Texts to keep after the caption, except those that it already has.
    #[serde(default)]
    pub added_captions: Vec<String>,
    /// From 1 to 5 stars. 0 removes them.
    pub rating: Option<u8>,
    /// Gives or takes away the heart. `RuleBook::read_choices` turns it into `rating`: a photo that
    /// is no longer a favorite has the stars that it had before.
    pub favorite: Option<bool>,
    pub people: Option<Vec<String>>,
    /// People to name besides the ones that the photo already names.
    #[serde(default)]
    pub added_people: Vec<String>,
    /// Gives another name to someone, in the list and under the faces.
    pub person_change: Option<PersonChange>,
    pub face_regions: Option<Vec<FaceRegion>>,
    /// Faces to merge with the ones already stored in the photo.
    pub added_face_regions: Option<Vec<FaceRegion>>,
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

/// True for a file that iCloud or a similar service would have to download first.
#[cfg(target_os = "macos")]
pub fn is_only_in_cloud(path: &Path) -> bool {
    use std::os::macos::fs::MetadataExt;
    /// `SF_DATALESS` in `sys/stat.h`.
    const WITHOUT_CONTENT: u32 = 0x4000_0000;
    fs::metadata(path).is_ok_and(|file| file.st_flags() & WITHOUT_CONTENT != 0)
}

#[cfg(not(any(windows, target_os = "macos")))]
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
        rating: None,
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

fn read_exif(path: &Path) -> Option<exif::Exif> {
    let mut reader = BufReader::new(File::open(path).ok()?);
    exif::Reader::new().read_from_container(&mut reader).ok()
}

/// False for the zeros and the spaces that some cameras write when they do not know the date.
pub fn is_written_date(date: &str) -> bool {
    date.chars().any(|digit| matches!(digit, '1'..='9'))
}

fn original_date(exif_data: &exif::Exif) -> Option<String> {
    exif_ascii(exif_data, exif::Tag::DateTimeOriginal).filter(|date| is_written_date(date))
}

/// When the photo was taken, as the photo itself says it.
pub fn capture_date(path: &Path) -> Option<String> {
    original_date(&read_exif(path)?)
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

        if let Some(exif_data) = read_exif(path) {
            dto.capture_date_raw = original_date(&exif_data);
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

    dto.metadata_loaded = true;
}

/// The name of a photo that iCloud keeps under `.name.jpg.icloud` until it is downloaded.
fn name_in_cloud(filename: &str) -> Option<&str> {
    filename.strip_prefix('.')?.strip_suffix(".icloud").filter(|name| !name.is_empty())
}

/// The path as the Mac app writes it: an accent is apart from its letter. A name that came from
/// elsewhere can have them in one piece, and what is known about a photo is found by its path.
pub(crate) fn as_the_host_writes(path: &Path) -> PathBuf {
    match path.to_str() {
        Some(text) if cfg!(target_os = "macos") => text.nfd().collect::<String>().into(),
        _ => path.to_path_buf(),
    }
}

/// The photos and videos of `folder`, sorted like Finder and Explorer do. Each one comes with its
/// folder, relative to `root`.
pub fn list_media(root: &Path, folder: &Path, recursive: bool) -> Vec<(PathBuf, String)> {
    let max_depth = if recursive { usize::MAX } else { 1 };
    let is_visited = |entry: &DirEntry| {
        let is_folder = entry.depth() > 0 && entry.file_type().is_dir();
        !is_folder || !is_skipped_folder(&entry.file_name().to_string_lossy(), fs::symlink_metadata(entry.path()).ok())
    };
    let entries = WalkDir::new(folder).max_depth(max_depth).into_iter().filter_entry(is_visited);
    let mut found = Vec::new();
    for entry in entries.flatten().filter(|entry| entry.file_type().is_file()) {
        let Some(name) = entry.file_name().to_str() else {
            continue;
        };
        let name = name_in_cloud(name).unwrap_or(name);
        if is_hidden_or_temp(name) || classify_media(name) == MediaKind::Other {
            continue;
        }
        let parent = entry.path().parent().and_then(|parent| parent.strip_prefix(root).ok());
        let relative = parent.map(|p| p.to_string_lossy().replace('\\', "/")).unwrap_or_default();
        let order = (natural_key(&relative), natural_key(name));
        found.push((order, as_the_host_writes(entry.path()), relative));
    }
    found.sort_by(|a, b| a.0.cmp(&b.0));
    found.into_iter().map(|(_, path, relative)| (path, relative)).collect()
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

        let items = list_media(&tmp, &tmp, true);
        assert_eq!(items, [(real_png.clone(), "1970-1980/Box 1".to_string())]);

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

    #[test]
    #[cfg(target_os = "macos")]
    fn an_accent_is_always_written_the_same_way() {
        let root = crate::safe_file::temporary_sibling(&std::env::temp_dir().join("accents"));
        let (together, apart) = ("Bo\u{ee}te", "Boi\u{302}te");
        fs::create_dir_all(root.join(together)).unwrap();
        fs::write(root.join(together).join("No\u{eb}l.jpg"), "photo").unwrap();
        let found = list_media(&root, &root, true);
        let path = root.join(apart).join("Noe\u{308}l.jpg");
        assert!(path.is_file());
        assert_eq!(found, [(path, together.to_string())]);
        fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn lists_photos_in_the_order_of_the_finder_and_leaves_libraries_alone() {
        let root = crate::safe_file::temporary_sibling(&std::env::temp_dir().join("list-media"));
        let files = [
            "scan-10.jpg", "scan-2.jpg", "notes.txt", "copy.jpg.part", ".hidden.jpg",
            ".cloud.heic.icloud", "Box 10/a.jpg", "Box 2/b.mov", "Photos.photoslibrary/c.jpg",
            ".trash/d.jpg",
        ];
        for file in files {
            let file = root.join(file);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, "photo").unwrap();
        }
        let names = |folder: &Path, recursive: bool| -> Vec<String> {
            let found = list_media(&root, folder, recursive).into_iter();
            found
                .map(|(path, folder)| {
                    format!("{folder}/{}", path.file_name().unwrap().to_string_lossy())
                })
                .collect()
        };
        let direct = ["/.cloud.heic.icloud", "/scan-2.jpg", "/scan-10.jpg"];
        assert_eq!(names(&root, false), direct);
        assert_eq!(names(&root, true), [&direct[..], &["Box 2/b.mov", "Box 10/a.jpg"]].concat());
        assert_eq!(names(&root.join("Box 2"), false), ["Box 2/b.mov"]);
        assert!(names(&root.join("missing"), true).is_empty());
        fs::remove_dir_all(&root).unwrap();
    }
}
