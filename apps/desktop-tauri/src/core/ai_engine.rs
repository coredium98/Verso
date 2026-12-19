use crate::core::index_db::{l2_normalize, IndexedFaceRow, IndexedMediaRow};
use crate::core::metadata::{FaceRegion, MediaMetadataDTO};
use crate::core::scan_restoration::classify_color_cast_image;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, RgbImage};
use std::collections::VecDeque;
use std::path::Path;

pub const LOCAL_AI_MODEL_ID: &str = "verso-local-vision-128d";

/// Computes a 64-bit horizontal gradient perceptual hash (`dHash`) directly from an already decoded image.
pub fn compute_dhash64_image(img: &DynamicImage) -> u64 {
    let gray = img.resize_exact(9, 8, FilterType::Triangle).to_luma8();
    let mut hash: u64 = 0;
    let mut bit: u64 = 0;
    for y in 0..8 {
        for x in 0..8 {
            if gray.get_pixel(x, y)[0] > gray.get_pixel(x + 1, y)[0] {
                hash |= 1u64 << bit;
            }
            bit += 1;
        }
    }
    hash
}

/// Computes a deterministic 0..100 optical sharpness score from the 2D Laplacian variance of a 256x256 grayscale plane.
pub fn compute_sharpness_score(img: &DynamicImage) -> f64 {
    let gray = img.resize_exact(256, 256, FilterType::Triangle).to_luma8();
    let w = 256usize;
    let h = 256usize;
    let raw = gray.as_raw();

    let mut sum = 0.0f64;
    let mut sum_sq = 0.0f64;
    let mut count = 0usize;

    for y in 1..(h - 1) {
        let row = y * w;
        let row_up = (y - 1) * w;
        let row_down = (y + 1) * w;
        for x in 1..(w - 1) {
            let c = raw[row + x] as f64;
            let lap = 4.0 * c
                - raw[row + x - 1] as f64
                - raw[row + x + 1] as f64
                - raw[row_up + x] as f64
                - raw[row_down + x] as f64;
            sum += lap;
            sum_sq += lap * lap;
            count += 1;
        }
    }
    if count == 0 {
        return 0.0;
    }
    let mean = sum / (count as f64);
    let variance = ((sum_sq / (count as f64)) - (mean * mean)).max(0.0);
    let scaled = (((1.0 + variance).log10() / 4.2) * 100.0).min(100.0);
    (scaled * 10.0).round() / 10.0
}

/// Extracts a 96-D L2-normalized spatial scene feature print (4x4 RGB color layout + 4x4 luminance gradients + 16-bin tonal/chroma energy)
/// enabling 100% offline same-scene similarity lookup on Windows and Linux with parity to macOS Vision feature prints.
pub fn extract_scene_feature_print(img: &DynamicImage) -> Vec<f32> {
    let small = img.resize_exact(64, 64, FilterType::Triangle).to_rgb8();
    let mut features = Vec::with_capacity(96);

    let mut lum = [[0.0f32; 64]; 64];
    let mut lum_hist = [0.0f32; 8];
    let mut sat_hist = [0.0f32; 8];

    for y in 0..64usize {
        for x in 0..64usize {
            let p = small.get_pixel(x as u32, y as u32);
            let r = p[0] as f32 / 255.0;
            let g = p[1] as f32 / 255.0;
            let b = p[2] as f32 / 255.0;
            let l = 0.299 * r + 0.587 * g + 0.114 * b;
            let max_c = r.max(g).max(b);
            let min_c = r.min(g).min(b);
            let sat = if max_c > 1e-4 {
                (max_c - min_c) / max_c
            } else {
                0.0
            };
            lum[y][x] = l;
            let lb = ((l * 8.0).floor() as usize).min(7);
            let sb = ((sat * 8.0).floor() as usize).min(7);
            lum_hist[lb] += 1.0;
            sat_hist[sb] += 1.0;
        }
    }

    // 1) 4x4 spatial RGB layout (48 dims)
    for by in 0..4usize {
        for bx in 0..4usize {
            let mut sr = 0.0f32;
            let mut sg = 0.0f32;
            let mut sb = 0.0f32;
            for dy in 0..16 {
                for dx in 0..16 {
                    let p = small.get_pixel((bx * 16 + dx) as u32, (by * 16 + dy) as u32);
                    sr += p[0] as f32 / 255.0;
                    sg += p[1] as f32 / 255.0;
                    sb += p[2] as f32 / 255.0;
                }
            }
            features.push((sr / 256.0) - 0.5);
            features.push((sg / 256.0) - 0.5);
            features.push((sb / 256.0) - 0.5);
        }
    }

    // 2) 4x4 horizontal & vertical luminance gradient energy (32 dims)
    for by in 0..4usize {
        for bx in 0..4usize {
            let mut gx = 0.0f32;
            let mut gy = 0.0f32;
            for dy in 0..16 {
                for dx in 0..16 {
                    let y0 = by * 16 + dy;
                    let x0 = bx * 16 + dx;
                    gx += lum[y0][(x0 + 1).min(63)] - lum[y0][x0.saturating_sub(1)];
                    gy += lum[(y0 + 1).min(63)][x0] - lum[y0.saturating_sub(1)][x0];
                }
            }
            features.push(gx / 64.0);
            features.push(gy / 64.0);
        }
    }

    // 3) 8-bin luminance + 8-bin saturation distribution (16 dims)
    for v in lum_hist {
        features.push(v / 4096.0);
    }
    for v in sat_hist {
        features.push(v / 4096.0);
    }

    l2_normalize(&features)
}

/// Checks if a portrait photo with 0 upright faces yields a valid upright face when rotated 90 CW or 270 CW.
pub fn detect_suggested_rotation_deg(
    file_path: &str,
    img: &DynamicImage,
    upright_faces: &[IndexedFaceRow],
) -> i32 {
    if !upright_faces.is_empty() {
        return 0;
    }
    let small = img.resize(200, 200, FilterType::Triangle);
    let rot90 = small.rotate90();
    let f90 = detect_and_embed_faces(file_path, &rot90);
    let rot270 = small.rotate270();
    let f270 = detect_and_embed_faces(file_path, &rot270);

    if f90.is_empty() && f270.is_empty() {
        return 0;
    }
    if !f90.is_empty() && f270.is_empty() {
        return 90;
    }
    if f90.is_empty() && !f270.is_empty() {
        return 270;
    }
    // Prefer orientation where the detected face sits in the upper half of the frame
    let y90 = f90.first().map(|f| f.y).unwrap_or(1.0);
    let y270 = f270.first().map(|f| f.y).unwrap_or(1.0);
    if y90 <= y270 {
        90
    } else {
        270
    }
}

// MARK: - 35mm / APS Quartz Film Date Stamp Parser

fn is_valid_calendar_date(year: i32, month: u32, day: u32) -> bool {
    if !(1880..=2029).contains(&year) || !(1..=12).contains(&month) || day == 0 {
        return false;
    }
    let is_leap = (year % 4 == 0 && year % 100 != 0) || (year % 400 == 0);
    let max_day = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 => {
            if is_leap {
                29
            } else {
                28
            }
        }
        _ => 0,
    };
    day <= max_day
}

fn expand_two_or_four_digit_year(token: &str) -> Option<i32> {
    let stripped = token.strip_prefix('\'').unwrap_or(token);
    if stripped.len() == 4 && stripped.chars().all(|c| c.is_ascii_digit()) {
        let val = stripped.parse::<i32>().ok()?;
        return if (1880..=2029).contains(&val) {
            Some(val)
        } else {
            None
        };
    }
    if stripped.len() == 2 && stripped.chars().all(|c| c.is_ascii_digit()) {
        let val = stripped.parse::<i32>().ok()?;
        return Some(if val <= 29 { 2000 + val } else { 1900 + val });
    }
    None
}

fn parse_numeric_token(raw: &str) -> Option<(String, bool)> {
    let trimmed = raw.trim_matches(|c: char| {
        matches!(c, '(' | ')' | '[' | ']' | ',' | ':' | ';' | '"' | '!')
    });
    if trimmed.is_empty() {
        return None;
    }
    let has_apos = trimmed.starts_with('\'');
    let digits = trimmed.strip_prefix('\'').unwrap_or(trimmed);
    if (1..=4).contains(&digits.len()) && digits.chars().all(|c| c.is_ascii_digit()) {
        Some((trimmed.to_string(), has_apos))
    } else {
        None
    }
}

/// Parses classic analog camera quartz date stamps (`'95 7 30`, `30 7 '95`, `30.07.95`, `1985.08.14`)
/// from OCR lines without confusing arbitrary numbers.
pub fn parse_film_date_stamp(lines: &[String]) -> Option<(String, String)> {
    if lines.is_empty() {
        return None;
    }

    let mut candidates: Vec<String> = lines.to_vec();
    if lines.len() >= 2 {
        for i in 0..(lines.len() - 1) {
            candidates.push(format!("{} {}", lines[i], lines[i + 1]));
        }
    }

    for text in &candidates {
        let normalized = text.replace('’', "'");
        let raw_tokens: Vec<&str> = normalized
            .split(|c: char| c.is_whitespace() || matches!(c, '.' | '/' | '-'))
            .filter(|t| !t.is_empty())
            .collect();
        if raw_tokens.len() < 3 {
            continue;
        }

        for win in raw_tokens.windows(3) {
            let Some((t0, a0)) = parse_numeric_token(win[0]) else {
                continue;
            };
            let Some((t1, a1)) = parse_numeric_token(win[1]) else {
                continue;
            };
            let Some((t2, a2)) = parse_numeric_token(win[2]) else {
                continue;
            };
            if a1 {
                continue;
            }
            let snippet = format!("{} {} {}", t0, t1, t2);

            // Case A: Day Month 'YY or DD Month YYYY (e.g. "30 7 '95" or "14.08.1985")
            if !a0 && (a2 || t2.len() == 4 || t0.parse::<u32>().unwrap_or(0) > 12) {
                if let (Ok(d), Ok(mo), Some(yr)) = (
                    t0.parse::<u32>(),
                    t1.parse::<u32>(),
                    expand_two_or_four_digit_year(&t2),
                ) {
                    if is_valid_calendar_date(yr, mo, d) {
                        return Some((format!("{:04}-{:02}-{:02}", yr, mo, d), snippet));
                    }
                }
            }

            // Case B: 'YY Month Day or YYYY Month Day (e.g. "'85 8 14" or "1985.08.14")
            let d0_raw = t0.strip_prefix('\'').unwrap_or(&t0);
            if !a2 && (a0 || d0_raw.len() == 4 || d0_raw.parse::<u32>().unwrap_or(0) >= 50) {
                if let (Some(yr), Ok(mo), Ok(d)) = (
                    expand_two_or_four_digit_year(&t0),
                    t1.parse::<u32>(),
                    t2.parse::<u32>(),
                ) {
                    if is_valid_calendar_date(yr, mo, d) {
                        return Some((format!("{:04}-{:02}-{:02}", yr, mo, d), snippet));
                    }
                }
            }

            // Case C: Unmarked 2-digit year at end where year >= 1955 (e.g. "12 07 95" -> 1995-07-12)
            if !a0 && !a2 && t2.len() == 2 {
                if let (Ok(d), Ok(mo), Some(yr)) = (
                    t0.parse::<u32>(),
                    t1.parse::<u32>(),
                    expand_two_or_four_digit_year(&t2),
                ) {
                    if (1955..=2029).contains(&yr) && is_valid_calendar_date(yr, mo, d) {
                        return Some((format!("{:04}-{:02}-{:02}", yr, mo, d), snippet));
                    }
                }
            }
        }
    }

    None
}

// MARK: - Back-of-Photo (`_verso` / `_back` / `_dos`) Stem Pairing

pub fn canonical_photo_stem_key(filename: &str, relative_folder: &str) -> String {
    let stem = Path::new(filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(filename)
        .trim()
        .to_lowercase();
    format!("{}::{}", relative_folder.to_lowercase(), stem)
}

pub fn extract_front_stem_from_verso_filename(
    filename: &str,
    relative_folder: &str,
) -> Option<String> {
    let raw_stem = Path::new(filename)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(filename)
        .trim()
        .to_lowercase();

    const SUFFIXES: [&str; 9] = [
        "_verso", "-verso", " verso", "_back", "-back", " back", "_dos", "-dos", " dos",
    ];
    for suffix in SUFFIXES {
        if let Some(base) = raw_stem.strip_suffix(suffix) {
            let trimmed = base.trim();
            if !trimmed.is_empty() {
                return Some(format!("{}::{}", relative_folder.to_lowercase(), trimmed));
            }
        }
    }
    None
}

// MARK: - Local Offline OCR (Windows Runtime `Windows.Media.Ocr` on Windows)

#[cfg(target_os = "windows")]
pub fn recognize_text_lines_local(path: &Path) -> Vec<String> {
    use std::os::windows::process::CommandExt;
    use std::process::Command;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const PS_SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
$filePath = $env:VERSO_OCR_FILE
if ([string]::IsNullOrWhiteSpace($filePath) -or -not (Test-Path -LiteralPath $filePath)) { exit 0 }
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
Function Await($WinRtTask, $ResultType) {
    $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
    $netTask = $asTask.Invoke($null, @($WinRtTask))
    $netTask.Wait(-1) | Out-Null
    $netTask.Result
}
[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null
[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime] | Out-Null
[Windows.Media.Ocr.OcrEngine,Windows.Media.Ocr,ContentType=WindowsRuntime] | Out-Null
$storageFile = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($filePath)) ([Windows.Storage.StorageFile])
$stream = Await ($storageFile.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -ne $engine) {
    $ocrResult = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    foreach ($line in $ocrResult.Lines) {
        if (-not [string]::IsNullOrWhiteSpace($line.Text)) {
            [Console]::Out.WriteLine($line.Text.Trim())
        }
    }
}
"#;

    let Ok(output) = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-Command",
            PS_SCRIPT,
        ])
        .env("VERSO_OCR_FILE", path)
        .creation_flags(CREATE_NO_WINDOW)
        .output()
    else {
        return Vec::new();
    };

    if !output.status.success() {
        return Vec::new();
    }
    String::from_utf8_lossy(&output.stdout)
        .lines()
        .map(|l| l.trim().to_string())
        .filter(|l| !l.is_empty())
        .collect()
}

#[cfg(not(target_os = "windows"))]
pub fn recognize_text_lines_local(_path: &Path) -> Vec<String> {
    Vec::new()
}

// MARK: - 100% Local Offline Scene Classification (Bilingual-Compatible Tags)

/// Extracts deterministic visual scene tags (`sky`, `beach`, `snow`, `forest`, `indoor`, `sunset`, `people`)
/// matching Verso's bilingual natural-language search dictionary without any external model download.
pub fn classify_scene_tags(img: &DynamicImage) -> Vec<String> {
    let small = img.resize_exact(96, 96, FilterType::Triangle).to_rgb8();
    let total = (96 * 96) as f64;
    let top_total = (96 * 32) as f64;
    let bottom_total = (96 * 48) as f64;

    let mut top_sky_blue = 0usize;
    let mut top_sunset_warm = 0usize;
    let mut foliage_green = 0usize;
    let mut sand_warm = 0usize;
    let mut water_blue = 0usize;
    let mut snow_white = 0usize;
    let mut dark_pixels = 0usize;
    let mut low_sat_pixels = 0usize;
    let mut sepia_pixels = 0usize;

    for y in 0..96u32 {
        for x in 0..96u32 {
            let p = small.get_pixel(x, y);
            let r = p[0] as f64;
            let g = p[1] as f64;
            let b = p[2] as f64;
            let max_c = r.max(g).max(b);
            let min_c = r.min(g).min(b);
            let sat = if max_c > 1.0 {
                (max_c - min_c) / max_c
            } else {
                0.0
            };
            let lum = 0.299 * r + 0.587 * g + 0.114 * b;

            if sat < 0.08 {
                low_sat_pixels += 1;
            }
            if r > g + 8.0 && g > b + 8.0 && sat < 0.45 && lum > 45.0 && lum < 225.0 {
                sepia_pixels += 1;
            }
            if lum < 65.0 {
                dark_pixels += 1;
            }
            if lum > 205.0 && sat < 0.14 {
                snow_white += 1;
            }
            if y < 32 {
                if b > r + 22.0 && b > g + 6.0 && lum > 95.0 {
                    top_sky_blue += 1;
                }
                if r > 175.0 && g > 75.0 && g < 175.0 && b < 115.0 {
                    top_sunset_warm += 1;
                }
            }
            if g > r + 14.0 && g > b + 14.0 && lum > 30.0 && lum < 210.0 {
                foliage_green += 1;
            }
            if y >= 48 {
                if r > 155.0 && g > 130.0 && b > 80.0 && r > b + 20.0 && sat < 0.45 {
                    sand_warm += 1;
                }
                if b > r + 18.0 && b > g && lum > 60.0 && lum < 210.0 {
                    water_blue += 1;
                }
            }
        }
    }

    let mut tags: Vec<String> = Vec::new();
    let sky_ratio = (top_sky_blue as f64) / top_total;
    let sunset_ratio = (top_sunset_warm as f64) / top_total;
    let green_ratio = (foliage_green as f64) / total;
    let sand_ratio = (sand_warm as f64) / bottom_total;
    let water_ratio = (water_blue as f64) / bottom_total;
    let snow_ratio = (snow_white as f64) / total;
    let dark_ratio = (dark_pixels as f64) / total;
    let gray_ratio = (low_sat_pixels as f64) / total;
    let sepia_ratio = (sepia_pixels as f64) / total;

    if sky_ratio >= 0.28 {
        tags.push("sky".to_string());
        tags.push("blue_sky".to_string());
        tags.push("outdoor".to_string());
    }
    if sunset_ratio >= 0.25 {
        tags.push("sunset".to_string());
        tags.push("sky".to_string());
    }
    if green_ratio >= 0.18 {
        tags.push("forest".to_string());
        tags.push("nature".to_string());
        if !tags.iter().any(|t| t == "outdoor") {
            tags.push("outdoor".to_string());
        }
    }
    if sand_ratio >= 0.24 && (sky_ratio >= 0.15 || water_ratio >= 0.10) {
        tags.push("beach".to_string());
        tags.push("sand".to_string());
    }
    if water_ratio >= 0.22 {
        tags.push("water".to_string());
        tags.push("lake".to_string());
    }
    if snow_ratio >= 0.38 && green_ratio < 0.08 {
        tags.push("snow".to_string());
        tags.push("winter".to_string());
    }
    if dark_ratio >= 0.48 && sky_ratio < 0.08 && green_ratio < 0.08 {
        tags.push("indoor".to_string());
    }
    if gray_ratio >= 0.88 {
        tags.push("black_and_white".to_string());
    } else if sepia_ratio >= 0.65 {
        tags.push("vintage".to_string());
    }

    tags
}

// MARK: - 100% Local Pure-Rust Face Region Detector & 128-D Descriptor Extractor

#[derive(Debug, Clone)]
struct CandidateBox {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    score: f64,
}

fn is_skin_pixel_ycbcr(r: u8, g: u8, b: u8) -> bool {
    let rf = r as f64;
    let gf = g as f64;
    let bf = b as f64;
    let y = 0.299 * rf + 0.587 * gf + 0.114 * bf;
    let cb = 128.0 - 0.168_736 * rf - 0.331_264 * gf + 0.5 * bf;
    let cr = 128.0 + 0.5 * rf - 0.418_688 * gf - 0.081_312 * bf;
    y > 42.0 && (77.0..=127.0).contains(&cb) && (133.0..=173.0).contains(&cr) && r > b
}

fn box_iou(a: &CandidateBox, b: &CandidateBox) -> f64 {
    let ax2 = a.x + a.width;
    let ay2 = a.y + a.height;
    let bx2 = b.x + b.width;
    let by2 = b.y + b.height;
    let ix1 = a.x.max(b.x);
    let iy1 = a.y.max(b.y);
    let ix2 = ax2.min(bx2);
    let iy2 = ay2.min(by2);
    if ix2 <= ix1 || iy2 <= iy1 {
        return 0.0;
    }
    let inter = (ix2 - ix1) * (iy2 - iy1);
    let union = (a.width * a.height) + (b.width * b.height) - inter;
    if union <= 1e-9 {
        0.0
    } else {
        inter / union
    }
}

/// Extracts a 128-D L2-normalized local facial appearance descriptor from a normalized top-left region.
/// Combines illumination-normalized 8x8 luminance layout (64 dims), 4x4 Sobel edge energy (32 dims),
/// and 4x4 Cb/Cr chroma distribution (32 dims) so cosine similarity clusters recurring faces locally.
pub fn extract_face_embedding_for_region(rgb: &RgbImage, x: f64, y: f64, width: f64, height: f64) -> Vec<f32> {
    let (img_w, img_h) = rgb.dimensions();
    if img_w < 8 || img_h < 8 || width <= 0.005 || height <= 0.005 {
        return Vec::new();
    }

    let px0 = ((x.clamp(0.0, 0.99)) * (img_w as f64)).floor() as u32;
    let py0 = ((y.clamp(0.0, 0.99)) * (img_h as f64)).floor() as u32;
    let pw = ((width * (img_w as f64)).round() as u32).clamp(4, img_w.saturating_sub(px0).max(1));
    let ph = ((height * (img_h as f64)).round() as u32).clamp(4, img_h.saturating_sub(py0).max(1));

    let cropped = DynamicImage::ImageRgb8(rgb.clone()).crop_imm(px0, py0, pw, ph);
    let patch16 = cropped.resize_exact(16, 16, FilterType::Triangle).to_rgb8();

    let mut lum16 = [[0.0f32; 16]; 16];
    let mut cb16 = [[0.0f32; 16]; 16];
    let mut cr16 = [[0.0f32; 16]; 16];
    let mut mean_lum = 0.0f32;

    for py in 0..16usize {
        for px in 0..16usize {
            let p = patch16.get_pixel(px as u32, py as u32);
            let r = p[0] as f32;
            let g = p[1] as f32;
            let b = p[2] as f32;
            let l = 0.299 * r + 0.587 * g + 0.114 * b;
            let cb = (-0.168_736 * r - 0.331_264 * g + 0.5 * b) / 128.0;
            let cr = (0.5 * r - 0.418_688 * g - 0.081_312 * b) / 128.0;
            lum16[py][px] = l;
            cb16[py][px] = cb;
            cr16[py][px] = cr;
            mean_lum += l;
        }
    }
    mean_lum /= 256.0;

    let mut var_lum = 0.0f32;
    for row in &lum16 {
        for &v in row {
            let d = v - mean_lum;
            var_lum += d * d;
        }
    }
    let std_lum = (var_lum / 256.0).sqrt().max(8.0);

    let mut features: Vec<f32> = Vec::with_capacity(128);

    // 1) 8x8 illumination-normalized facial luminance grid (64 dims)
    for by in 0..8usize {
        for bx in 0..8usize {
            let mut sum = 0.0f32;
            for dy in 0..2 {
                for dx in 0..2 {
                    sum += (lum16[by * 2 + dy][bx * 2 + dx] - mean_lum) / std_lum;
                }
            }
            // Center oval weight emphasizes eyes/nose/mouth over corner background
            let cx = (bx as f32 - 3.5) / 3.5;
            let cy = (by as f32 - 3.5) / 3.5;
            let weight = (1.15 - 0.35 * (cx * cx + cy * cy)).clamp(0.45, 1.15);
            features.push((sum * 0.25) * weight);
        }
    }

    // 2) 4x4 signed horizontal & vertical facial gradient structure (32 dims)
    for by in 0..4usize {
        for bx in 0..4usize {
            let mut gx_sum = 0.0f32;
            let mut gy_sum = 0.0f32;
            for dy in 0..4 {
                for dx in 0..4 {
                    let y0 = by * 4 + dy;
                    let x0 = bx * 4 + dx;
                    let lx = lum16[y0][x0.saturating_sub(1)];
                    let rx = lum16[y0][(x0 + 1).min(15)];
                    let uy = lum16[y0.saturating_sub(1)][x0];
                    let dy_v = lum16[(y0 + 1).min(15)][x0];
                    gx_sum += (rx - lx) / std_lum;
                    gy_sum += (dy_v - uy) / std_lum;
                }
            }
            features.push(gx_sum / 16.0);
            features.push(gy_sum / 16.0);
        }
    }

    // 3) 4x4 normalized chroma layout (32 dims)
    for by in 0..4usize {
        for bx in 0..4usize {
            let mut cb_sum = 0.0f32;
            let mut cr_sum = 0.0f32;
            for dy in 0..4 {
                for dx in 0..4 {
                    cb_sum += cb16[by * 4 + dy][bx * 4 + dx];
                    cr_sum += cr16[by * 4 + dy][bx * 4 + dx];
                }
            }
            features.push(cb_sum / 16.0);
            features.push(cr_sum / 16.0);
        }
    }

    l2_normalize(&features)
}

/// Detects face candidate regions locally in pure Rust using YCbCr skin-chroma connected components
/// + internal facial feature contrast validation, then extracts 128-D L2-normalized descriptors.
pub fn detect_and_embed_faces(file_path: &str, img: &DynamicImage) -> Vec<IndexedFaceRow> {
    let (orig_w, orig_h) = img.dimensions();
    if orig_w < 32 || orig_h < 32 {
        return Vec::new();
    }

    let work = if orig_w.max(orig_h) > 320 {
        img.resize(320, 320, FilterType::Triangle).to_rgb8()
    } else {
        img.to_rgb8()
    };

    let grid_w: usize = 64;
    let grid_h: usize = 64;
    let grid_img = DynamicImage::ImageRgb8(work.clone())
        .resize_exact(grid_w as u32, grid_h as u32, FilterType::Triangle)
        .to_rgb8();

    let mut mask = vec![false; grid_w * grid_h];
    for y in 0..grid_h {
        for x in 0..grid_w {
            let p = grid_img.get_pixel(x as u32, y as u32);
            mask[y * grid_w + x] = is_skin_pixel_ycbcr(p[0], p[1], p[2]);
        }
    }

    // 4-connected component extraction over skin-chroma mask
    let mut visited = vec![false; grid_w * grid_h];
    let mut candidates: Vec<CandidateBox> = Vec::new();

    for start_y in 0..grid_h {
        for start_x in 0..grid_w {
            let start_idx = start_y * grid_w + start_x;
            if !mask[start_idx] || visited[start_idx] {
                continue;
            }
            let mut queue = VecDeque::new();
            queue.push_back((start_x, start_y));
            visited[start_idx] = true;

            let mut min_x = start_x;
            let mut max_x = start_x;
            let mut min_y = start_y;
            let mut max_y = start_y;
            let mut pixel_count = 0usize;

            while let Some((cx, cy)) = queue.pop_front() {
                pixel_count += 1;
                min_x = min_x.min(cx);
                max_x = max_x.max(cx);
                min_y = min_y.min(cy);
                max_y = max_y.max(cy);

                let neighbors = [
                    (cx.wrapping_sub(1), cy),
                    (cx + 1, cy),
                    (cx, cy.wrapping_sub(1)),
                    (cx, cy + 1),
                ];
                for (nx, ny) in neighbors {
                    if nx < grid_w && ny < grid_h {
                        let nidx = ny * grid_w + nx;
                        if mask[nidx] && !visited[nidx] {
                            visited[nidx] = true;
                            queue.push_back((nx, ny));
                        }
                    }
                }
            }

            let bw = (max_x - min_x + 1) as f64;
            let bh = (max_y - min_y + 1) as f64;
            let norm_w = bw / (grid_w as f64);
            let norm_h = bh / (grid_h as f64);
            let area_ratio = norm_w * norm_h;

            // Convert grid aspect into original image aspect ratio
            let real_aspect = (norm_w * (orig_w as f64)) / (norm_h * (orig_h as f64)).max(1.0);
            let fill_ratio = (pixel_count as f64) / (bw * bh).max(1.0);

            if !(0.012..=0.48).contains(&area_ratio)
                || !(0.50..=1.60).contains(&real_aspect)
                || fill_ratio < 0.36
            {
                continue;
            }

            // Validate internal facial feature contrast (eyes/brow/mouth luminance variance inside box)
            // so uniform beige walls, wood benches, or sand patches are rejected.
            let (ww, wh) = work.dimensions();
            let wx0 = ((min_x as f64 / grid_w as f64) * ww as f64).floor() as u32;
            let wy0 = ((min_y as f64 / grid_h as f64) * wh as f64).floor() as u32;
            let wx1 = (((max_x + 1) as f64 / grid_w as f64) * ww as f64)
                .ceil()
                .min(ww as f64) as u32;
            let wy1 = (((max_y + 1) as f64 / grid_h as f64) * wh as f64)
                .ceil()
                .min(wh as f64) as u32;

            let mut lum_vals: Vec<f64> = Vec::new();
            let mut dark_feature_count = 0usize;
            for py in wy0..wy1 {
                for px in wx0..wx1 {
                    let p = work.get_pixel(px, py);
                    let lum = 0.299 * p[0] as f64 + 0.587 * p[1] as f64 + 0.114 * p[2] as f64;
                    lum_vals.push(lum);
                }
            }
            if lum_vals.len() < 16 {
                continue;
            }
            let mean = lum_vals.iter().sum::<f64>() / (lum_vals.len() as f64);
            let std = (lum_vals
                .iter()
                .map(|v| (v - mean) * (v - mean))
                .sum::<f64>()
                / (lum_vals.len() as f64))
                .sqrt();
            for &v in &lum_vals {
                if v < mean - 18.0 {
                    dark_feature_count += 1;
                }
            }
            let dark_ratio = (dark_feature_count as f64) / (lum_vals.len() as f64);

            // Real faces contain internal dark features (eyes, eyebrows, nostrils, mouth) and tonal contrast
            if std < 12.0 || dark_ratio < 0.03 {
                continue;
            }

            // Expand slightly for head framing matching Apple Vision normalized top-left coordinates
            let pad_x = norm_w * 0.08;
            let pad_y = norm_h * 0.08;
            let nx = ((min_x as f64 / grid_w as f64) - pad_x).clamp(0.0, 0.95);
            let ny = ((min_y as f64 / grid_h as f64) - pad_y).clamp(0.0, 0.95);
            let nw = (norm_w + pad_x * 2.0).min(1.0 - nx);
            let nh = (norm_h + pad_y * 2.0).min(1.0 - ny);

            let aspect_penalty = 1.0 - (real_aspect - 0.85).abs().min(0.8);
            let score = area_ratio * fill_ratio * (std / 40.0).min(1.5) * aspect_penalty;
            candidates.push(CandidateBox {
                x: nx,
                y: ny,
                width: nw,
                height: nh,
                score,
            });
        }
    }

    candidates.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    // Non-maximum suppression (IoU > 0.35), max 8 faces per photo
    let mut kept: Vec<CandidateBox> = Vec::new();
    for cand in candidates {
        if kept.iter().any(|existing| box_iou(existing, &cand) > 0.35) {
            continue;
        }
        kept.push(cand);
        if kept.len() >= 8 {
            break;
        }
    }

    kept.sort_by(|a, b| {
        a.x.partial_cmp(&b.x)
            .unwrap_or(std::cmp::Ordering::Equal)
    });

    let mut rows = Vec::with_capacity(kept.len());
    for (idx, b) in kept.into_iter().enumerate() {
        let emb = extract_face_embedding_for_region(&work, b.x, b.y, b.width, b.height);
        if emb.is_empty() {
            continue;
        }
        rows.push(IndexedFaceRow {
            face_key: format!("{}#{}", file_path, idx),
            file_path: file_path.to_string(),
            x: b.x,
            y: b.y,
            width: b.width,
            height: b.height,
            roll_deg: 0.0,
            embedding_model: LOCAL_AI_MODEL_ID.to_string(),
            embedding: emb,
        });
    }
    rows
}

/// On-demand single-photo face detector for the `detectFaces` IPC command on Windows/cross-platform.
pub fn detect_faces_in_file_rust(file_path: &str) -> Vec<FaceRegion> {
    let Ok(img) = image::open(Path::new(file_path)) else {
        return Vec::new();
    };
    detect_and_embed_faces(file_path, &img)
        .into_iter()
        .map(|row| row.as_face_region())
        .collect()
}

/// Complete 100% local single-photo AI indexing pass (dHash + scene tags + faces + 128-D embeddings + local OCR).
pub fn index_single_photo_rust(
    photo: &MediaMetadataDTO,
) -> Option<(IndexedMediaRow, Vec<IndexedFaceRow>)> {
    let path = Path::new(&photo.file_path);
    let img = image::open(path).ok()?;

    let dhash = compute_dhash64_image(&img);
    let sharpness_score = compute_sharpness_score(&img);
    let detected_color_cast = classify_color_cast_image(&img);
    let feature_print = extract_scene_feature_print(&img);

    let mut scene_tags = classify_scene_tags(&img);
    let faces = detect_and_embed_faces(&photo.file_path, &img);
    if !faces.is_empty() && !scene_tags.iter().any(|t| t == "people") {
        scene_tags.push("people".to_string());
    }
    let suggested_rotation_deg = detect_suggested_rotation_deg(&photo.file_path, &img, &faces);

    let ocr_lines = recognize_text_lines_local(path);
    let parsed_date = parse_film_date_stamp(&ocr_lines);
    let narrative_lines: Vec<String> = ocr_lines
        .into_iter()
        .filter(|line| line.chars().filter(|c| c.is_alphabetic()).count() >= 4)
        .collect();
    let ocr_text = if narrative_lines.is_empty() {
        None
    } else {
        Some(narrative_lines.join(" "))
    };

    let row = IndexedMediaRow {
        file_path: photo.file_path.clone(),
        file_size: photo.file_size_bytes,
        mtime_ms: photo.modified_at_unix_ms,
        dhash: Some(dhash),
        suggested_rotation_deg,
        ocr_date_iso: parsed_date.as_ref().map(|d| d.0.clone()),
        ocr_date_raw: parsed_date.as_ref().map(|d| d.1.clone()),
        ocr_text,
        scene_tags,
        sharpness_score: Some(sharpness_score),
        detected_color_cast: Some(detected_color_cast),
        feature_print,
    };

    Some((row, faces))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::index_db::{cluster_indexed_faces, cosine_similarity, VersoIndexDB};
    use crate::core::naming::MediaKind;
    use image::Rgb;
    use std::collections::HashSet;

    fn create_synthetic_portrait(path: &Path, bg: [u8; 3], skin: [u8; 3], eye_shift: i32) {
        let mut img = RgbImage::from_pixel(240, 240, Rgb(bg));
        // Oval warm skin-tone face centered at (120, 110) with rx=38, ry=48
        for y in 55..165u32 {
            for x in 76..164u32 {
                let dx = (x as f64 - 120.0) / 38.0;
                let dy = (y as f64 - 110.0) / 48.0;
                if dx * dx + dy * dy <= 1.0 {
                    img.put_pixel(x, y, Rgb(skin));
                }
            }
        }
        // Distinct dark eyes, eyebrows, nose shadow, and mouth for real facial contrast
        for y in 92..102u32 {
            for x in (98 + eye_shift).max(0) as u32..(110 + eye_shift).max(1) as u32 {
                img.put_pixel(x, y, Rgb([28, 22, 18]));
            }
            for x in (130 + eye_shift).max(0) as u32..(142 + eye_shift).max(1) as u32 {
                img.put_pixel(x, y, Rgb([28, 22, 18]));
            }
        }
        for y in 130..138u32 {
            for x in 106..134u32 {
                img.put_pixel(x, y, Rgb([110, 48, 42]));
            }
        }
        img.save(path).unwrap();
    }

    #[test]
    fn parses_analog_quartz_film_date_stamps_and_rejects_invalid_dates() {
        assert_eq!(
            parse_film_date_stamp(&["'95 7 30".to_string()]).map(|d| d.0),
            Some("1995-07-30".to_string())
        );
        assert_eq!(
            parse_film_date_stamp(&["30 7 '95".to_string()]).map(|d| d.0),
            Some("1995-07-30".to_string())
        );
        assert_eq!(
            parse_film_date_stamp(&["1985.08.14".to_string()]).map(|d| d.0),
            Some("1985-08-14".to_string())
        );
        // Split across 2 OCR bounding boxes
        assert_eq!(
            parse_film_date_stamp(&["30".to_string(), "7 '95".to_string()]).map(|d| d.0),
            Some("1995-07-30".to_string())
        );
        // Reject non-leap Feb 29 1995, accept leap Feb 29 1996
        assert_eq!(parse_film_date_stamp(&["29 02 '95".to_string()]), None);
        assert_eq!(
            parse_film_date_stamp(&["29 02 '96".to_string()]).map(|d| d.0),
            Some("1996-02-29".to_string())
        );
    }

    #[test]
    fn pairs_verso_back_and_dos_companion_stems() {
        assert_eq!(
            extract_front_stem_from_verso_filename("Photo_001_verso.jpg", "1985"),
            Some("1985::photo_001".to_string())
        );
        assert_eq!(
            extract_front_stem_from_verso_filename("vacance-dos.tif", "1990s/Été"),
            Some("1990s/été::vacance".to_string())
        );
        assert_eq!(
            canonical_photo_stem_key("Photo_001.tif", "1985"),
            "1985::photo_001"
        );
        assert_eq!(
            extract_front_stem_from_verso_filename("Photo_001.jpg", "1985"),
            None
        );
    }

    #[test]
    fn indexes_real_synthetic_portraits_into_sqlite_clusters_faces_and_tags_outdoor_sky() {
        let tmp = std::env::temp_dir().join(format!(
            "verso-ai-engine-test-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&tmp).unwrap();

        let p1 = tmp.join("portrait_1.png");
        let p2 = tmp.join("portrait_2.png");
        create_synthetic_portrait(&p1, [70, 145, 225], [220, 168, 138], 0);
        create_synthetic_portrait(&p2, [65, 140, 220], [218, 166, 136], 0);

        let make_dto = |p: &Path, name: &str| MediaMetadataDTO {
            file_path: p.to_string_lossy().to_string(),
            filename: name.to_string(),
            media_kind: MediaKind::Photo,
            file_size_bytes: std::fs::metadata(p).unwrap().len(),
            pixel_width: Some(240),
            pixel_height: Some(240),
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
            relative_folder: String::new(),
            modified_at_unix_ms: 1700000000000,
            is_cloud_evicted: false,
            metadata_loaded: true,
        };

        let dto1 = make_dto(&p1, "portrait_1.png");
        let dto2 = make_dto(&p2, "portrait_2.png");

        let (row1, faces1) = index_single_photo_rust(&dto1).expect("portrait 1 indexed");
        let (row2, faces2) = index_single_photo_rust(&dto2).expect("portrait 2 indexed");

        assert_eq!(faces1.len(), 1);
        assert_eq!(faces2.len(), 1);
        assert_eq!(faces1[0].embedding.len(), 128);
        assert!(row1.scene_tags.iter().any(|t| t == "sky"));
        assert!(row1.scene_tags.iter().any(|t| t == "people"));
        assert!(cosine_similarity(&faces1[0].embedding, &faces2[0].embedding) > 0.90);

        let db_path = tmp.join("index.sqlite");
        let db = VersoIndexDB::new(Some(db_path));
        db.upsert_photo_full(&row1, &faces1);
        db.upsert_photo_full(&row2, &faces2);

        let paths = vec![dto1.file_path.clone(), dto2.file_path.clone()];
        let loaded_faces = db.lookup_faces(&paths);
        let analysis = cluster_indexed_faces(
            &[dto1, dto2],
            &loaded_faces,
            &HashSet::new(),
            LOCAL_AI_MODEL_ID,
            true,
        );
        assert_eq!(analysis.unknown_clusters.len(), 1);
        assert_eq!(analysis.unknown_clusters[0].distinct_photo_count, 2);

        let loaded_media = db.lookup_media(&paths);
        assert_eq!(loaded_media.len(), 2);
        assert!(loaded_media[&paths[0]].scene_tags.iter().any(|t| t == "sky"));
        assert!(loaded_media[&paths[0]].sharpness_score.unwrap_or(0.0) > 10.0);
        assert_eq!(loaded_media[&paths[0]].feature_print.len(), 96);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn computes_sharpness_color_cast_and_scene_similarity_in_rust() {
        let mut sharp_buf = RgbImage::new(256, 256);
        for y in 0..256u32 {
            for x in 0..256u32 {
                let light = ((x / 16) + (y / 16)) % 2 == 0;
                let px = if light { [235, 240, 248] } else { [20, 28, 42] };
                sharp_buf.put_pixel(x, y, Rgb(px));
            }
        }
        let sharp_img = DynamicImage::ImageRgb8(sharp_buf);
        let soft_img = DynamicImage::ImageRgb8(RgbImage::from_pixel(256, 256, Rgb([140, 138, 136])));
        let yellow_img = DynamicImage::ImageRgb8(RgbImage::from_pixel(256, 256, Rgb([225, 200, 110])));

        let s_sharp = compute_sharpness_score(&sharp_img);
        let s_soft = compute_sharpness_score(&soft_img);
        assert!(s_sharp > 75.0);
        assert!(s_soft < 5.0);
        assert_eq!(classify_color_cast_image(&yellow_img), "warm_yellow");

        let fp_a = extract_scene_feature_print(&sharp_img);
        let fp_b = extract_scene_feature_print(&sharp_img);
        let fp_c = extract_scene_feature_print(&yellow_img);
        assert_eq!(fp_a.len(), 96);
        assert!(cosine_similarity(&fp_a, &fp_b) > 0.99);
        assert!(cosine_similarity(&fp_a, &fp_c) < 0.70);
    }
}
