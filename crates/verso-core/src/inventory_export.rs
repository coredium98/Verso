use crate::metadata::MediaMetadataDTO;
use crate::naming::MediaKind;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ArchivalInventoryResultDTO {
    pub csv_path: Option<String>,
    pub json_path: Option<String>,
    pub photo_count: usize,
    pub cancelled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchivalInventorySnapshotDTO {
    pub schema_version: u32,
    pub exported_at_unix_ms: u64,
    pub photo_count: usize,
    pub items: Vec<MediaMetadataDTO>,
}

pub fn escape_csv_field(value: &str) -> String {
    if !value.contains([',', '"', '\n', '\r']) {
        return value.to_string();
    }
    let escaped = value.replace('"', "\"\"");
    format!("\"{}\"", escaped)
}

fn media_kind_str(kind: MediaKind) -> &'static str {
    match kind {
        MediaKind::Photo => "photo",
        MediaKind::Video => "video",
        MediaKind::Other => "other",
    }
}

/// Exports a complete Excel-compatible UTF-8 BOM CSV (`Verso-Inventory.csv`) and lossless JSON
/// backup (`Verso-Inventory.json`) without mutating any original source media files.
pub fn export_archival_inventory_rust(
    items: &[MediaMetadataDTO],
    destination_dir: &Path,
) -> Result<ArchivalInventoryResultDTO, String> {
    fs::create_dir_all(destination_dir).map_err(|e| e.to_string())?;

    let mut sorted = items.to_vec();
    sorted.sort_by(|a, b| {
        a.relative_folder
            .to_lowercase()
            .cmp(&b.relative_folder.to_lowercase())
            .then_with(|| a.filename.to_lowercase().cmp(&b.filename.to_lowercase()))
    });

    let header = [
        "RelativeFolder",
        "Filename",
        "FilePath",
        "MediaKind",
        "CaptureDate",
        "City",
        "State",
        "Country",
        "Sublocation",
        "Latitude",
        "Longitude",
        "People",
        "Caption",
        "PixelWidth",
        "PixelHeight",
        "FileSizeBytes",
    ]
    .join(",");

    let mut lines = Vec::with_capacity(sorted.len() + 1);
    lines.push(header);

    for item in &sorted {
        let lat = item
            .gps
            .as_ref()
            .map(|g| format!("{:.6}", g.latitude))
            .unwrap_or_default();
        let lon = item
            .gps
            .as_ref()
            .map(|g| format!("{:.6}", g.longitude))
            .unwrap_or_default();
        let people_joined = item.people.join("; ");
        let pw = item.pixel_width.map(|v| v.to_string()).unwrap_or_default();
        let ph = item.pixel_height.map(|v| v.to_string()).unwrap_or_default();
        let sz = item.file_size_bytes.to_string();

        let cols = [
            item.relative_folder.as_str(),
            item.filename.as_str(),
            item.file_path.as_str(),
            media_kind_str(item.media_kind),
            item.capture_date_raw.as_deref().unwrap_or(""),
            item.city.as_deref().unwrap_or(""),
            item.state.as_deref().unwrap_or(""),
            item.country.as_deref().unwrap_or(""),
            item.sublocation.as_deref().unwrap_or(""),
            lat.as_str(),
            lon.as_str(),
            people_joined.as_str(),
            item.caption.as_deref().unwrap_or(""),
            pw.as_str(),
            ph.as_str(),
            sz.as_str(),
        ];
        let row: Vec<String> = cols.iter().map(|c| escape_csv_field(c)).collect();
        lines.push(row.join(","));
    }

    // Prefix UTF-8 BOM (EF BB BF) so Excel on Windows and macOS opens French accents without mojibake
    let mut csv_bytes: Vec<u8> = vec![0xEF, 0xBB, 0xBF];
    csv_bytes.extend_from_slice((lines.join("\r\n") + "\r\n").as_bytes());
    let csv_path = destination_dir.join("Verso-Inventory.csv");
    fs::write(&csv_path, &csv_bytes).map_err(|e| e.to_string())?;

    let now_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let snapshot = ArchivalInventorySnapshotDTO {
        schema_version: 1,
        exported_at_unix_ms: now_ms,
        photo_count: sorted.len(),
        items: sorted,
    };
    let json_bytes = serde_json::to_vec_pretty(&snapshot).map_err(|e| e.to_string())?;
    let json_path = destination_dir.join("Verso-Inventory.json");
    fs::write(&json_path, &json_bytes).map_err(|e| e.to_string())?;

    Ok(ArchivalInventoryResultDTO {
        csv_path: Some(csv_path.to_string_lossy().to_string()),
        json_path: Some(json_path.to_string_lossy().to_string()),
        photo_count: snapshot.photo_count,
        cancelled: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::metadata::{FaceRegion, GPSCoordinate};

    #[test]
    fn exports_excel_utf8_bom_csv_and_lossless_json_backup() {
        let tmp = std::env::temp_dir().join(format!(
            "verso-inv-rust-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let item = MediaMetadataDTO {
            file_path: "/archive/1985/photo_01.tif".to_string(),
            filename: "photo_01.tif".to_string(),
            media_kind: MediaKind::Photo,
            file_size_bytes: 54000,
            pixel_width: Some(4000),
            pixel_height: Some(3000),
            capture_date_raw: Some("1985:07:14 12:00:00".to_string()),
            camera_make: None,
            camera_model: None,
            gps: Some(GPSCoordinate {
                latitude: 45.501689,
                longitude: -73.567256,
                altitude: None,
            }),
            city: Some("Montréal".to_string()),
            state: Some("Québec".to_string()),
            country: Some("Canada".to_string()),
            sublocation: Some("Parc du Mont-Royal".to_string()),
            caption: Some("Été en famille, \"souvenir\" précieux".to_string()),
            rating: None,
            people: vec!["Jeanne".to_string(), "Paul".to_string()],
            face_regions: vec![FaceRegion {
                id: "f1".to_string(),
                name: "Jeanne".to_string(),
                x: 0.3,
                y: 0.25,
                width: 0.14,
                height: 0.18,
                source: "manual".to_string(),
            }],
            relative_folder: "1980s/1985 - Été".to_string(),
            modified_at_unix_ms: 1700000000000,
            is_cloud_evicted: false,
            metadata_loaded: true,
        };

        let res = export_archival_inventory_rust(&[item], &tmp).unwrap();
        assert!(!res.cancelled);
        assert_eq!(res.photo_count, 1);

        let csv_raw = fs::read(res.csv_path.unwrap()).unwrap();
        assert_eq!(&csv_raw[..3], &[0xEF, 0xBB, 0xBF]);
        let csv_str = String::from_utf8_lossy(&csv_raw[3..]);
        assert!(csv_str.contains("Montréal"));
        assert!(csv_str.contains("\"Été en famille, \"\"souvenir\"\" précieux\""));
        assert!(csv_str.contains("Jeanne; Paul"));

        let json_raw = fs::read(res.json_path.unwrap()).unwrap();
        let decoded: ArchivalInventorySnapshotDTO = serde_json::from_slice(&json_raw).unwrap();
        assert_eq!(decoded.photo_count, 1);
        assert_eq!(decoded.items[0].face_regions[0].name, "Jeanne");

        let _ = fs::remove_dir_all(&tmp);
    }
}
