use crate::core::naming::{classify_media, is_hidden_or_temp, MediaKind};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::Command;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GPSCoordinate {
    pub latitude: f64,
    pub longitude: f64,
    pub altitude: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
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

/// Locates ExifTool across macOS and Windows standard install locations or PATH.
pub fn locate_exiftool() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let candidates = ["exiftool.exe", r"C:\Program Files\ExifTool\exiftool.exe"];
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

/// Writes EXIF, IPTC, and XMP metadata losslessly via ExifTool (cross-platform Windows & macOS).
pub fn apply_metadata_with_exiftool(
    exiftool: &Path,
    file_path: &Path,
    patch: &MediaMetadataPatch,
) -> Result<(), String> {
    let mut args: Vec<String> = vec!["-overwrite_original".into(), "-charset".into(), "utf8".into()];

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
    if let Some(ref people) = patch.people {
        args.push("-XMP-iptcExt:PersonInImage=".into());
        args.push("-IPTC:Keywords=".into());
        for person in people {
            let trimmed = person.trim();
            if !trimmed.is_empty() {
                args.push(format!("-XMP-iptcExt:PersonInImage+={}", trimmed));
                args.push(format!("-IPTC:Keywords+={}", trimmed));
            }
        }
    }

    args.push(file_path.to_string_lossy().to_string());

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

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn lists_nested_subfolders_recursively_with_forward_slashes() {
        let tmp = std::env::temp_dir().join(format!("verso-rust-test-{}", std::process::id()));
        let nested = tmp.join("1970-1980").join("Box 1");
        fs::create_dir_all(&nested).unwrap();
        fs::write(nested.join("scan-1.jpg"), b"fakejpg").unwrap();
        fs::write(nested.join(".DS_Store"), b"ignored").unwrap();

        let items = list_media_recursive(&tmp);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].filename, "scan-1.jpg");
        assert_eq!(items[0].relative_folder, "1970-1980/Box 1");

        let _ = fs::remove_dir_all(&tmp);
    }
}
