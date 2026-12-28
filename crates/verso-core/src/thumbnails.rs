use crate::metadata::file_stat_ms;
use image::codecs::jpeg::JpegEncoder;
use image::DynamicImage;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

const MAX_MEMORY_ENTRIES: usize = 600;

/// Persistent L1 (RAM) + L2 (SHA-256 disk JPEG) thumbnail generator for the Tauri 2 custom `verso://thumb` protocol.
pub struct ThumbnailService {
    disk_dir: Option<PathBuf>,
    memory_cache: Mutex<HashMap<String, Vec<u8>>>,
}

impl ThumbnailService {
    pub fn new(disk_dir: Option<PathBuf>) -> Self {
        if let Some(ref dir) = disk_dir {
            let _ = fs::create_dir_all(dir);
        }
        Self {
            disk_dir,
            memory_cache: Mutex::new(HashMap::new()),
        }
    }

    pub fn default_disk_dir() -> Option<PathBuf> {
        dirs::cache_dir().map(|base| {
            base.join("io.github.coredium98.Verso")
                .join("Thumbnails-v1")
        })
    }

    pub fn bucket_pixel_size(requested: u32) -> u32 {
        let clamped = requested.clamp(80, 2400);
        if clamped < 140 {
            128
        } else if clamped < 280 {
            256
        } else if clamped < 440 {
            384
        } else if clamped < 760 {
            640
        } else if clamped < 1300 {
            1200
        } else {
            2048
        }
    }

    fn cache_key(file_path: &str, mtime_ms: i64, bucket: u32, crop: Option<&str>) -> String {
        let mut hasher = Sha256::new();
        hasher.update(file_path.as_bytes());
        hasher.update(b"|");
        hasher.update(mtime_ms.to_string().as_bytes());
        hasher.update(b"|");
        hasher.update(bucket.to_string().as_bytes());
        if let Some(c) = crop {
            if !c.is_empty() {
                hasher.update(b"|crop:");
                hasher.update(c.as_bytes());
            }
        }
        let digest = hasher.finalize();
        digest.iter().map(|b| format!("{:02x}", b)).collect()
    }

    pub fn thumbnail_jpeg(
        &self,
        raw_path: &str,
        mtime_hint: i64,
        requested_size: u32,
        crop_param: Option<&str>,
    ) -> Option<Vec<u8>> {
        let path = Path::new(raw_path);
        if !path.is_file() {
            return None;
        }
        let bucket = Self::bucket_pixel_size(requested_size);
        let mtime = if mtime_hint > 0 {
            mtime_hint
        } else {
            file_stat_ms(path).1
        };
        let key = Self::cache_key(raw_path, mtime, bucket, crop_param);

        if let Ok(guard) = self.memory_cache.lock() {
            if let Some(bytes) = guard.get(&key) {
                return Some(bytes.clone());
            }
        }

        let disk_file = self
            .disk_dir
            .as_ref()
            .map(|dir| dir.join(format!("{}.jpg", key)));

        if let Some(ref df) = disk_file {
            if let Ok(bytes) = fs::read(df) {
                if !bytes.is_empty() {
                    self.store_memory(key, bytes.clone());
                    return Some(bytes);
                }
            }
        }

        let jpeg = Self::decode_and_encode_jpeg(path, bucket, crop_param)?;
        if let Some(ref df) = disk_file {
            let _ = fs::write(df, &jpeg);
        }
        self.store_memory(key, jpeg.clone());
        Some(jpeg)
    }

    fn store_memory(&self, key: String, bytes: Vec<u8>) {
        if let Ok(mut guard) = self.memory_cache.lock() {
            if guard.len() >= MAX_MEMORY_ENTRIES {
                guard.clear();
            }
            guard.insert(key, bytes);
        }
    }

    fn read_exif_orientation(path: &Path) -> u32 {
        let Ok(file) = File::open(path) else {
            return 1;
        };
        let mut reader = BufReader::new(file);
        let Ok(exif_data) = exif::Reader::new().read_from_container(&mut reader) else {
            return 1;
        };
        exif_data
            .get_field(exif::Tag::Orientation, exif::In::PRIMARY)
            .and_then(|f| f.value.get_uint(0))
            .unwrap_or(1)
    }

    fn apply_orientation(img: DynamicImage, orientation: u32) -> DynamicImage {
        match orientation {
            2 => img.fliph(),
            3 => img.rotate180(),
            4 => img.flipv(),
            5 => img.rotate90().fliph(),
            6 => img.rotate90(),
            7 => img.rotate270().fliph(),
            8 => img.rotate270(),
            _ => img,
        }
    }

    fn apply_normalized_crop(img: DynamicImage, crop_raw: &str) -> DynamicImage {
        let parts: Vec<f64> = crop_raw
            .split(',')
            .filter_map(|s| s.trim().parse::<f64>().ok())
            .collect();
        if parts.len() != 4 {
            return img;
        }
        let (nx, ny, nw, nh) = (
            parts[0].clamp(0.0, 1.0),
            parts[1].clamp(0.0, 1.0),
            parts[2].clamp(0.01, 1.0),
            parts[3].clamp(0.01, 1.0),
        );
        let (iw, ih) = (img.width(), img.height());
        if iw < 2 || ih < 2 {
            return img;
        }
        let x = ((nx * f64::from(iw)).round() as u32).min(iw - 1);
        let y = ((ny * f64::from(ih)).round() as u32).min(ih - 1);
        let w = ((nw * f64::from(iw)).round() as u32)
            .max(1)
            .min(iw.saturating_sub(x));
        let h = ((nh * f64::from(ih)).round() as u32)
            .max(1)
            .min(ih.saturating_sub(y));
        img.crop_imm(x, y, w, h)
    }

    fn decode_and_encode_jpeg(
        path: &Path,
        bucket: u32,
        crop_param: Option<&str>,
    ) -> Option<Vec<u8>> {
        let oriented = open_upright(path)?;
        let cropped = match crop_param {
            Some(c) if !c.is_empty() => Self::apply_normalized_crop(oriented, c),
            _ => oriented,
        };
        let thumb = cropped.thumbnail(bucket, bucket);
        let rgb = thumb.to_rgb8();
        let mut out = Vec::with_capacity(16 * 1024);
        let mut encoder = JpegEncoder::new_with_quality(&mut out, 82);
        encoder.encode_image(&rgb).ok()?;
        Some(out)
    }
}

/// Decodes a photo the way it should be seen, with its orientation applied.
pub fn open_upright(path: &Path) -> Option<DynamicImage> {
    let decoded = image::open(path).ok()?;
    let orientation = ThumbnailService::read_exif_orientation(path);
    Some(ThumbnailService::apply_orientation(decoded, orientation))
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, Rgba};

    #[test]
    fn generates_and_caches_jpeg_thumbnails_with_optional_crop() {
        let tmp = std::env::temp_dir().join(format!("verso-thumb-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();

        let src_png = tmp.join("sample.png");
        let img: ImageBuffer<Rgba<u8>, Vec<u8>> =
            ImageBuffer::from_fn(400, 300, |x, y| Rgba([(x % 255) as u8, (y % 255) as u8, 140, 255]));
        img.save(&src_png).unwrap();

        let cache_dir = tmp.join("cache");
        let service = ThumbnailService::new(Some(cache_dir.clone()));

        let bytes = service
            .thumbnail_jpeg(&src_png.to_string_lossy(), 12345, 220, None)
            .expect("should encode thumbnail");
        assert!(bytes.len() > 64);
        assert_eq!(&bytes[0..2], &[0xFF, 0xD8]);

        let cropped = service
            .thumbnail_jpeg(&src_png.to_string_lossy(), 12345, 180, Some("0.2,0.2,0.5,0.5"))
            .expect("should encode cropped thumbnail");
        assert_eq!(&cropped[0..2], &[0xFF, 0xD8]);

        let cached_files = fs::read_dir(&cache_dir).unwrap().count();
        assert_eq!(cached_files, 2);

        let _ = fs::remove_dir_all(&tmp);
    }
}
