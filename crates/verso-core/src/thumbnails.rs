use crate::metadata::{file_stat_ms, is_only_in_cloud};
use crate::safe_file::temporary_sibling;
use crate::psd;
use crate::system_media;
use image::codecs::jpeg::JpegEncoder;
use image::{DynamicImage, ImageDecoder};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime};

const MEMORY_LIMIT: usize = 128 * 1024 * 1024;
const DISK_LIMIT: u64 = 1_000_000_000;

/// The size of the disk cache is checked again after this many new thumbnails.
const NEW_FILES_BETWEEN_CHECKS: usize = 1_000;

/// The latest thumbnails, up to a total size.
#[derive(Default)]
struct MemoryCache {
    thumbnails: HashMap<String, (Vec<u8>, u64)>,
    size: usize,
    uses: u64,
}

impl MemoryCache {
    fn get(&mut self, key: &str) -> Option<Vec<u8>> {
        let (jpeg, last_use) = self.thumbnails.get_mut(key)?;
        self.uses += 1;
        *last_use = self.uses;
        Some(jpeg.clone())
    }

    fn insert(&mut self, key: String, jpeg: Vec<u8>, limit: usize) {
        self.uses += 1;
        self.size += jpeg.len();
        if let Some((replaced, _)) = self.thumbnails.insert(key, (jpeg, self.uses)) {
            self.size -= replaced.len();
        }
        if self.size <= limit {
            return;
        }
        let mut oldest: Vec<(u64, String)> =
            self.thumbnails.iter().map(|(key, (_, last_use))| (*last_use, key.clone())).collect();
        oldest.sort_unstable();
        for (_, key) in oldest {
            if self.size <= limit / 10 * 8 {
                break;
            }
            self.size -= self.thumbnails.remove(&key).map_or(0, |(jpeg, _)| jpeg.len());
        }
    }
}

/// Makes thumbnails and keeps them in memory and on the disk. The Mac app has its own, made
/// with the decoders of macOS.
pub struct ThumbnailService {
    disk_dir: Option<PathBuf>,
    memory: Mutex<MemoryCache>,
    new_files: AtomicUsize,
}

impl ThumbnailService {
    pub fn new(disk_dir: Option<PathBuf>) -> Self {
        if let Some(ref dir) = disk_dir {
            let _ = fs::create_dir_all(dir);
        }
        Self {
            disk_dir,
            memory: Mutex::default(),
            new_files: AtomicUsize::new(0),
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
                // Before 1.37.1, "crop" cut the portraits at the wrong place.
                hasher.update(b"|face:");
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

        if let Some(jpeg) = self.memory().get(&key) {
            return Some(jpeg);
        }
        let file = self.disk_dir.as_ref().map(|folder| folder.join(format!("{key}.jpg")));
        let kept = file.as_deref().and_then(|file| {
            let jpeg = fs::read(file).ok().filter(|jpeg| !jpeg.is_empty())?;
            keep_on_disk(file);
            Some(jpeg)
        });
        let jpeg = match kept {
            Some(jpeg) => jpeg,
            // Opening a photo that is only in the cloud would download it.
            None if is_only_in_cloud(path) => return None,
            None => {
                let jpeg = Self::decode_and_encode_jpeg(path, bucket, crop_param)?;
                if let Some(file) = &file {
                    self.save(file, &jpeg);
                }
                jpeg
            }
        };
        self.memory().insert(key, jpeg.clone(), MEMORY_LIMIT);
        Some(jpeg)
    }

    fn memory(&self) -> MutexGuard<'_, MemoryCache> {
        self.memory.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Only avoids work next time: a full disk must not hide the photo.
    fn save(&self, file: &Path, jpeg: &[u8]) {
        // Another thread never reads half of a thumbnail.
        let unfinished = temporary_sibling(file);
        let saved = fs::write(&unfinished, jpeg).and_then(|()| fs::rename(&unfinished, file));
        if saved.is_err() {
            let _ = fs::remove_file(&unfinished);
        }
        if self.new_files.fetch_add(1, Ordering::Relaxed) % NEW_FILES_BETWEEN_CHECKS
            == NEW_FILES_BETWEEN_CHECKS - 1
        {
            self.remove_oldest_from_disk();
        }
    }

    /// Brings the disk cache back under its limit, without the thumbnails used the longest ago.
    pub fn remove_oldest_from_disk(&self) {
        if let Some(folder) = &self.disk_dir {
            remove_oldest(folder, DISK_LIMIT);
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

    /// The portrait of one face, like `FaceCropper` on macOS. `face` is `x,y,width,height`, where
    /// `x` and `y` are its middle and everything goes from 0 to 1.
    fn portrait(img: DynamicImage, face: &str) -> DynamicImage {
        /// The hair and the chin are around the face.
        const MARGIN: f64 = 1.45;
        const SMALLEST: f64 = 10.0;
        let numbers: Vec<f64> = face.split(',').filter_map(|n| n.trim().parse().ok()).collect();
        let (width, height) = (f64::from(img.width()), f64::from(img.height()));
        let &[x, y, face_width, face_height] = &numbers[..] else {
            return img;
        };
        if numbers.iter().any(|n| !n.is_finite()) || width <= SMALLEST || height <= SMALLEST {
            return img;
        }
        let side = ((face_width * width).max(face_height * height) * MARGIN).max(SMALLEST);
        let span = |middle: f64, length: f64| {
            let start = (middle * length - side / 2.0).clamp(0.0, length - SMALLEST);
            (start.round() as u32, side.min(length - start).round() as u32)
        };
        let ((left, wide), (top, high)) = (span(x, width), span(y, height));
        img.crop_imm(left, top, wide, high)
    }

    fn decode_and_encode_jpeg(
        path: &Path,
        bucket: u32,
        crop_param: Option<&str>,
    ) -> Option<Vec<u8>> {
        let oriented = open_upright(path)?;
        let cropped = match crop_param {
            Some(c) if !c.is_empty() => Self::portrait(oriented, c),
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

/// The modification date of a cached file is the last time it was useful.
fn keep_on_disk(file: &Path) {
    const DAY: Duration = Duration::from_secs(86_400);
    let used_at = fs::metadata(file).and_then(|metadata| metadata.modified());
    if used_at.is_ok_and(|used_at| used_at.elapsed().is_ok_and(|age| age > DAY)) {
        let opened = File::options().write(true).open(file);
        let _ = opened.and_then(|file| file.set_modified(SystemTime::now()));
    }
}

fn remove_oldest(folder: &Path, limit: u64) {
    let Ok(entries) = fs::read_dir(folder) else {
        return;
    };
    let mut files: Vec<(SystemTime, u64, PathBuf)> = entries
        .flatten()
        .filter_map(|entry| {
            let metadata = entry.metadata().ok().filter(fs::Metadata::is_file)?;
            Some((metadata.modified().ok()?, metadata.len(), entry.path()))
        })
        .collect();
    let mut total: u64 = files.iter().map(|(_, size, _)| size).sum();
    if total <= limit {
        return;
    }
    files.sort_unstable();
    // Going lower than the limit avoids doing this again after every new thumbnail.
    for (_, size, file) in files {
        if total <= limit / 10 * 8 {
            break;
        }
        if fs::remove_file(file).is_ok() {
            total -= size;
        }
    }
}

/// The meaning of the colors that [`open_upright`] gives, when they are not the usual ones (sRGB).
pub fn color_profile(path: &Path) -> Option<Vec<u8>> {
    // Photos that the system opens are already converted.
    let mut decoder = image::ImageReader::open(path).ok()?.into_decoder().ok()?;
    let profile = decoder.icc_profile().ok()??;
    // A profile for gray or printed colors does not describe an RGB picture.
    (profile.get(16..20) == Some(b"RGB ")).then_some(profile)
}

/// Decodes a photo the way it should be seen, with its orientation applied.
pub fn open_upright(path: &Path) -> Option<DynamicImage> {
    let Ok(decoded) = image::open(path) else {
        let psd = psd::open(path);
        let psd = psd.map(|(picture, turned)| ThumbnailService::apply_orientation(picture, turned));
        return psd.or_else(|| system_media::open_upright(path));
    };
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

    #[test]
    fn a_portrait_has_the_face_in_its_middle() {
        // A green face, 40 wide and 60 high, around (260, 120).
        let is_face = |x: u32, y: u32| (240..280).contains(&x) && (90..150).contains(&y);
        let photo = image::RgbImage::from_fn(400, 300, |x, y| {
            image::Rgb(if is_face(x, y) { [0, 200, 0] } else { [90, 90, 90] })
        });
        let photo = DynamicImage::ImageRgb8(photo);
        let portrait = ThumbnailService::portrait(photo.clone(), "0.65,0.4,0.1,0.2").to_rgb8();
        assert_eq!(portrait.dimensions(), (87, 87));
        let green = portrait.enumerate_pixels().filter(|(_, _, pixel)| pixel[1] == 200);
        let green: Vec<(u32, u32)> = green.map(|(x, y, _)| (x, y)).collect();
        assert_eq!(green.len(), 40 * 60);
        let middle = |of: fn(&(u32, u32)) -> u32| {
            green.iter().map(|at| f64::from(of(at))).sum::<f64>() / green.len() as f64
        };
        assert!((middle(|at| at.0) - 43.0).abs() < 1.5 && (middle(|at| at.1) - 43.0).abs() < 1.5);

        // Near an edge, it stays inside of the photo.
        let corner = ThumbnailService::portrait(photo.clone(), "0.98,0.02,0.1,0.2");
        assert!(corner.width() < 87 && corner.height() == 87);
        for unusable in ["", "0.5,0.5", "NaN,0.5,0.1,0.1"] {
            assert_eq!(ThumbnailService::portrait(photo.clone(), unusable).width(), 400);
        }
    }

    #[test]
    fn the_thumbnails_used_the_longest_ago_leave_first() {
        let mut memory = MemoryCache::default();
        for key in ["a", "b", "c"] {
            memory.insert(key.into(), vec![0; 30], 100);
        }
        memory.get("a");
        memory.insert("d".into(), vec![0; 30], 100);
        assert!(memory.get("a").is_some() && memory.get("d").is_some());
        assert!(memory.get("b").is_none() && memory.size <= 80);

        let folder = temporary_sibling(&std::env::temp_dir().join("thumbnails"));
        fs::create_dir_all(&folder).unwrap();
        for (name, age) in [("old", 3), ("older", 4), ("recent", 0)] {
            let file = File::create(folder.join(name)).unwrap();
            file.set_len(40).unwrap();
            let day = Duration::from_secs(86_400);
            file.set_modified(SystemTime::now() - day * age).unwrap();
        }
        keep_on_disk(&folder.join("older"));
        remove_oldest(&folder, 100);
        assert!(!folder.join("old").exists());
        assert!(folder.join("older").exists() && folder.join("recent").exists());
        fs::remove_dir_all(&folder).unwrap();
    }
}
