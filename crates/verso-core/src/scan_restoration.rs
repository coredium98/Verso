use crate::metadata::MediaMetadataDTO;
use crate::photo_library::PhotoLibrary;
use crate::thumbnails::open_upright;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageFormat, RgbImage};
use serde::{Deserialize, Serialize};
use std::io::Cursor;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SplitFlatbedScanResultDTO {
    pub detected_count: usize,
    pub created_files: Vec<String>,
    pub master_preserved: bool,
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoRestorationPreviewDTO {
    pub file_path: String,
    pub before_data_url: String,
    pub after_data_url: String,
    pub detected_cast: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveRestoredCopyResultDTO {
    pub output_path: String,
    pub master_preserved: bool,
    pub updated_item: Option<MediaMetadataDTO>,
}

fn base64_encode(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((n >> 18) & 63) as usize] as char);
        out.push(TABLE[((n >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((n >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(n & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

const UNREADABLE: &str = "This photo format cannot be read";

fn unique_sibling_path(dir: &Path, base_name: &str, ext: &str) -> PathBuf {
    let mut candidate = dir.join(format!("{}.{}", base_name, ext));
    let mut suffix = 2usize;
    while candidate.exists() {
        candidate = dir.join(format!("{}_{}.{}", base_name, suffix, ext));
        suffix += 1;
    }
    candidate
}

fn percentile_bounds(hist: &[usize; 256], total: usize) -> (f64, f64) {
    let low_target = ((total as f64) * 0.015).max(1.0) as usize;
    let high_target = ((total as f64) * 0.985).max(1.0) as usize;
    let mut acc = 0usize;
    let mut lo = 0usize;
    let mut hi = 255usize;
    let mut found_lo = false;
    for (i, &count) in hist.iter().enumerate() {
        acc += count;
        if !found_lo && acc >= low_target {
            lo = i;
            found_lo = true;
        }
        if acc >= high_target {
            hi = i;
            break;
        }
    }
    if hi.saturating_sub(lo) < 18 {
        (0.0, 255.0)
    } else {
        (lo as f64, hi as f64)
    }
}

fn build_lut(lo: f64, hi: f64, strength: f64) -> [u8; 256] {
    let mut lut = [0u8; 256];
    let span = (hi - lo).max(18.0);
    let contrast = 1.0 + 0.06 * strength;
    for (i, slot) in lut.iter_mut().enumerate() {
        let orig = i as f64;
        let stretched = (((orig - lo) / span) * 255.0).clamp(0.0, 255.0);
        let blended = orig * (1.0 - strength) + stretched * strength;
        let contrasted = (((blended / 255.0) - 0.5) * contrast + 0.5) * 255.0;
        *slot = contrasted.round().clamp(0.0, 255.0) as u8;
    }
    lut
}

pub fn classify_color_cast_image(img: &DynamicImage) -> String {
    let small = img.resize(256, 256, FilterType::Triangle).to_rgb8();
    restore_rgb_image(&small, 0.0).1
}

pub fn restore_rgb_image(rgb: &RgbImage, strength: f64) -> (RgbImage, String) {
    let clamped = strength.clamp(0.0, 1.0);
    let (w, h) = rgb.dimensions();
    let total = (w as usize) * (h as usize);
    if total == 0 {
        return (rgb.clone(), "neutral".to_string());
    }

    let mut hist_r = [0usize; 256];
    let mut hist_g = [0usize; 256];
    let mut hist_b = [0usize; 256];
    let mut sum_r = 0.0f64;
    let mut sum_g = 0.0f64;
    let mut sum_b = 0.0f64;
    let raw = rgb.as_raw();
    let step = (total / 200_000).max(1);
    let mut sampled = 0usize;

    let mut idx = 0usize;
    while idx < total {
        let off = idx * 3;
        let r = raw[off] as usize;
        let g = raw[off + 1] as usize;
        let b = raw[off + 2] as usize;
        hist_r[r] += 1;
        hist_g[g] += 1;
        hist_b[b] += 1;
        sum_r += r as f64;
        sum_g += g as f64;
        sum_b += b as f64;
        sampled += 1;
        idx += step;
    }

    let denom = sampled.max(1) as f64;
    let mean_r = sum_r / denom;
    let mean_g = sum_g / denom;
    let mean_b = sum_b / denom;

    let (lo_r, hi_r) = percentile_bounds(&hist_r, sampled);
    let (lo_g, hi_g) = percentile_bounds(&hist_g, sampled);
    let (lo_b, hi_b) = percentile_bounds(&hist_b, sampled);

    let avg_span = ((hi_r - lo_r) + (hi_g - lo_g) + (hi_b - lo_b)) / 3.0;
    let cast = if (mean_r - mean_b) > 18.0 && (mean_g - mean_b) > 10.0 {
        "warm_yellow"
    } else if (mean_r - mean_g) > 16.0 && (mean_b - mean_g) > 8.0 {
        "magenta"
    } else if avg_span < 175.0 {
        "faded"
    } else {
        "neutral"
    };

    if clamped <= 0.001 {
        return (rgb.clone(), cast.to_string());
    }

    let lut_r = build_lut(lo_r, hi_r, clamped);
    let lut_g = build_lut(lo_g, hi_g, clamped);
    let lut_b = build_lut(lo_b, hi_b, clamped);

    let mut out_raw = Vec::with_capacity(raw.len());
    for px in raw.chunks_exact(3) {
        out_raw.push(lut_r[px[0] as usize]);
        out_raw.push(lut_g[px[1] as usize]);
        out_raw.push(lut_b[px[2] as usize]);
    }
    let out_img = RgbImage::from_raw(w, h, out_raw).unwrap_or_else(|| rgb.clone());
    (out_img, cast.to_string())
}

fn encode_jpeg_base64(img: &DynamicImage) -> Result<String, String> {
    let mut buf = Cursor::new(Vec::new());
    img.write_to(&mut buf, ImageFormat::Jpeg)
        .map_err(|e| e.to_string())?;
    Ok(format!(
        "data:image/jpeg;base64,{}",
        base64_encode(buf.get_ref())
    ))
}

pub fn preview_photo_restoration_rust(
    file_path: &str,
    strength: f64,
) -> Result<PhotoRestorationPreviewDTO, String> {
    let img = open_upright(Path::new(file_path)).ok_or(UNREADABLE)?;
    let (w, h) = img.dimensions();
    let preview = if w.max(h) > 1024 {
        img.resize(1024, 1024, FilterType::Triangle)
    } else {
        img
    };
    let rgb = preview.to_rgb8();
    let (restored_rgb, cast) = restore_rgb_image(&rgb, strength);
    let before_url = encode_jpeg_base64(&DynamicImage::ImageRgb8(rgb))?;
    let after_url = encode_jpeg_base64(&DynamicImage::ImageRgb8(restored_rgb))?;
    Ok(PhotoRestorationPreviewDTO {
        file_path: file_path.to_string(),
        before_data_url: before_url,
        after_data_url: after_url,
        detected_cast: cast,
    })
}

pub fn save_restored_photo_copy_rust(
    file_path: &str,
    strength: f64,
    library: &PhotoLibrary,
) -> Result<SaveRestoredCopyResultDTO, String> {
    let src = Path::new(file_path);
    let img = open_upright(src).ok_or(UNREADABLE)?;
    let rgb = img.to_rgb8();
    let (restored_rgb, _) = restore_rgb_image(&rgb, strength);

    let dir = src.parent().unwrap_or_else(|| Path::new("."));
    let stem = src
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("photo");
    let out_path = unique_sibling_path(dir, &format!("{}_restored", stem), "jpg");
    library.save_jpeg_copy(src, &DynamicImage::ImageRgb8(restored_rgb), &out_path)?;

    let updated = library.read(vec![(out_path.clone(), String::new())]).pop();
    Ok(SaveRestoredCopyResultDTO {
        output_path: out_path.to_string_lossy().to_string(),
        master_preserved: true,
        updated_item: updated,
    })
}

pub fn split_flatbed_scan_rust(
    file_path: &str,
    library: &PhotoLibrary,
) -> Result<SplitFlatbedScanResultDTO, String> {
    let src = Path::new(file_path);
    let img = open_upright(src).ok_or(UNREADABLE)?;
    let (full_w, full_h) = img.dimensions();
    let small = img.resize(256, 256, FilterType::Triangle).to_rgb8();
    let (sw, sh) = small.dimensions();
    let sw_u = sw as usize;
    let sh_u = sh as usize;

    let mut border_luma = 0.0f64;
    let mut border_cnt = 0usize;
    for x in 0..sw {
        for &y in &[0, sh.saturating_sub(1)] {
            let p = small.get_pixel(x, y);
            border_luma += 0.299 * (p[0] as f64) + 0.587 * (p[1] as f64) + 0.114 * (p[2] as f64);
            border_cnt += 1;
        }
    }
    let bed_luma = border_luma / border_cnt.max(1) as f64;
    if bed_luma < 205.0 {
        return Ok(SplitFlatbedScanResultDTO {
            detected_count: 0,
            created_files: Vec::new(),
            master_preserved: true,
            message: Some("No bright flatbed borders detected on this scan.".to_string()),
        });
    }

    let thresh = bed_luma - 28.0;
    let mut mask = vec![false; sw_u * sh_u];
    for y in 0..sh_u {
        for x in 0..sw_u {
            let p = small.get_pixel(x as u32, y as u32);
            let luma = 0.299 * (p[0] as f64) + 0.587 * (p[1] as f64) + 0.114 * (p[2] as f64);
            if luma < thresh {
                mask[y * sw_u + x] = true;
            }
        }
    }

    let mut visited = vec![false; sw_u * sh_u];
    let min_area = ((sw_u * sh_u) as f64 * 0.04) as usize;
    let max_area = ((sw_u * sh_u) as f64 * 0.90) as usize;
    let mut boxes: Vec<(u32, u32, u32, u32)> = Vec::new();

    for y in 0..sh_u {
        for x in 0..sw_u {
            let start = y * sw_u + x;
            if !mask[start] || visited[start] {
                continue;
            }
            let mut queue = vec![start];
            visited[start] = true;
            let mut qi = 0usize;
            let (mut min_x, mut max_x, mut min_y, mut max_y) = (x, x, y, y);
            let mut count = 0usize;

            while qi < queue.len() {
                let cur = queue[qi];
                qi += 1;
                count += 1;
                let cx = cur % sw_u;
                let cy = cur / sw_u;
                min_x = min_x.min(cx);
                max_x = max_x.max(cx);
                min_y = min_y.min(cy);
                max_y = max_y.max(cy);

                if cx > 0 && mask[cur - 1] && !visited[cur - 1] {
                    visited[cur - 1] = true;
                    queue.push(cur - 1);
                }
                if cx + 1 < sw_u && mask[cur + 1] && !visited[cur + 1] {
                    visited[cur + 1] = true;
                    queue.push(cur + 1);
                }
                if cy > 0 && mask[cur - sw_u] && !visited[cur - sw_u] {
                    visited[cur - sw_u] = true;
                    queue.push(cur - sw_u);
                }
                if cy + 1 < sh_u && mask[cur + sw_u] && !visited[cur + sw_u] {
                    visited[cur + sw_u] = true;
                    queue.push(cur + sw_u);
                }
            }

            let box_area = (max_x - min_x + 1) * (max_y - min_y + 1);
            if count >= min_area && box_area <= max_area {
                let sx = (full_w as f64) / (sw_u as f64);
                let sy = (full_h as f64) / (sh_u as f64);
                let rx = ((min_x as f64) * sx).floor() as u32;
                let ry = ((min_y as f64) * sy).floor() as u32;
                let rw = (((max_x - min_x + 1) as f64) * sx)
                    .ceil()
                    .min((full_w.saturating_sub(rx)) as f64) as u32;
                let rh = (((max_y - min_y + 1) as f64) * sy)
                    .ceil()
                    .min((full_h.saturating_sub(ry)) as f64) as u32;
                if rw >= 32 && rh >= 32 {
                    boxes.push((rx, ry, rw, rh));
                }
            }
        }
    }

    boxes.sort_by(|a, b| {
        if (a.1 as i64 - b.1 as i64).abs() > (full_h as i64 / 8) {
            a.1.cmp(&b.1)
        } else {
            a.0.cmp(&b.0)
        }
    });

    if boxes.is_empty() {
        return Ok(SplitFlatbedScanResultDTO {
            detected_count: 0,
            created_files: Vec::new(),
            master_preserved: true,
            message: Some("No distinct paper photo borders detected on this scan.".to_string()),
        });
    }

    let dir = src.parent().unwrap_or_else(|| Path::new("."));
    let stem = src
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("scan");
    let mut created = Vec::new();
    for (idx, (rx, ry, rw, rh)) in boxes.into_iter().enumerate() {
        let cropped = img.crop_imm(rx, ry, rw, rh);
        let out_path = unique_sibling_path(dir, &format!("{}_crop_{}", stem, idx + 1), "jpg");
        library.save_jpeg_copy(src, &cropped, &out_path)?;
        created.push(out_path.to_string_lossy().to_string());
    }

    Ok(SplitFlatbedScanResultDTO {
        detected_count: created.len(),
        created_files: created,
        master_preserved: true,
        message: None,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::metadata_engine::ExifToolCommand;
    use image::Rgb;

    #[test]
    fn splits_two_photos_on_white_bed_and_restores_yellow_cast_non_destructively() {
        let tmp = std::env::temp_dir().join(format!(
            "verso-restore-rust-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&tmp).unwrap();

        // 1. Flatbed scan with 2 distinct photos on bright white scanner bed
        let mut sheet = RgbImage::from_pixel(400, 240, Rgb([250, 250, 250]));
        for y in 20..220 {
            for x in 20..180 {
                sheet.put_pixel(x, y, Rgb([60, 110, 170]));
            }
            for x in 220..380 {
                sheet.put_pixel(x, y, Rgb([170, 90, 70]));
            }
        }
        let sheet_path = tmp.join("flatbed_sheet.png");
        sheet.save(&sheet_path).unwrap();
        let orig_bytes = std::fs::read(&sheet_path).unwrap();

        let exiftool = ExifToolCommand::locate(&ExifToolCommand::bundled_directories());
        let library = PhotoLibrary::new(exiftool, tmp.join("undo"), tmp.join("index.sqlite"));
        let split = split_flatbed_scan_rust(sheet_path.to_str().unwrap(), &library).unwrap();
        assert_eq!(split.detected_count, 2);
        assert!(split.master_preserved);
        assert_eq!(std::fs::read(&sheet_path).unwrap(), orig_bytes);

        // 2. Vintage yellow-cast print restoration
        let mut faded = RgbImage::new(120, 120);
        for y in 0..120 {
            for x in 0..120 {
                let r = (150 + (x % 80)) as u8;
                let g = (135 + (y % 70)) as u8;
                let b = (60 + ((x + y) % 50)) as u8;
                faded.put_pixel(x, y, Rgb([r, g, b]));
            }
        }
        let faded_path = tmp.join("vintage_1975.png");
        faded.save(&faded_path).unwrap();
        let preview = preview_photo_restoration_rust(faded_path.to_str().unwrap(), 0.8).unwrap();
        assert_eq!(preview.detected_cast, "warm_yellow");
        assert!(preview.after_data_url.starts_with("data:image/jpeg;base64,"));

        let saved =
            save_restored_photo_copy_rust(faded_path.to_str().unwrap(), 0.8, &library).unwrap();
        assert!(saved.master_preserved);
        assert!(Path::new(&saved.output_path).exists());

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn a_restored_copy_is_upright_and_keeps_the_details_of_the_photo() {
        let tmp = crate::safe_file::temporary_sibling(&std::env::temp_dir().join("restored"));
        std::fs::create_dir_all(&tmp).unwrap();
        let photo = tmp.join("a.jpg");
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/camera.jpg");
        std::fs::copy(fixture, &photo).unwrap();
        let exiftool = ExifToolCommand::locate(&ExifToolCommand::bundled_directories());
        let library = PhotoLibrary::new(exiftool, tmp.join("undo"), tmp.join("index.sqlite"));
        library.rotate(std::slice::from_ref(&photo), 90, "turned");

        let saved = save_restored_photo_copy_rust(photo.to_str().unwrap(), 0.5, &library).unwrap();
        assert_eq!(image::image_dimensions(&saved.output_path).unwrap(), (48, 64));
        let original = library.read(vec![(photo, String::new())]).remove(0);
        let copy = saved.updated_item.unwrap();
        assert!(original.capture_date_raw.is_some() || original.gps.is_some(), "{original:?}");
        assert_eq!(copy.capture_date_raw, original.capture_date_raw);
        assert_eq!(copy.caption, original.caption);
        // Windows keeps a folder while the index inside it is open.
        drop(library);
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
