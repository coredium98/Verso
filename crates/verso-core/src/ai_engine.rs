use crate::grouping::l2_normalize;
use crate::local_faces::{face_model, read_faces, rotation_to_upright};
use crate::local_scenes::{can_read_settings, read_setting};
use crate::metadata::FaceRegion;
use crate::photo_index::{Look, PhotoAnalysis, PhotoScan, PhotoStamp};
use crate::rules::timestamp::this_year;
use crate::scan_restoration::classify_color_cast_image;
use crate::system_media::text_lines;
use crate::thumbnails::open_upright;
use image::imageops::FilterType;
use image::DynamicImage;
use std::path::Path;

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

// MARK: - 35mm / APS Quartz Film Date Stamp Parser

/// The years that a printed date can have. A later one was misread.
fn is_possible_year(year: i32) -> bool {
    (1880..=this_year()).contains(&year)
}

fn is_valid_calendar_date(year: i32, month: u32, day: u32) -> bool {
    if !is_possible_year(year) || !(1..=12).contains(&month) || day == 0 {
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
        return Some(val).filter(|&year| is_possible_year(year));
    }
    if stripped.len() == 2 && stripped.chars().all(|c| c.is_ascii_digit()) {
        let val = stripped.parse::<i32>().ok()?;
        // '29 is not 1929: it stays a year to come, which is refused.
        return Some(if val <= (this_year() - 2000).max(29) { 2000 + val } else { 1900 + val });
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
                    if yr >= 1955 && is_valid_calendar_date(yr, mo, d) {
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

/// The faces of one photo, for the `detectFaces` command.
pub fn detect_faces_in_file(file_path: &str) -> Vec<FaceRegion> {
    let faces = open_upright(Path::new(file_path)).map(|img| read_faces(&img));
    let faces = faces.iter().flatten().enumerate();
    faces.map(|(position, face)| face.region(file_path, position, face_model().id)).collect()
}

/// Complete local analysis of one photo. `None` when the picture cannot be read.
pub fn analyze_photo(photo: PhotoStamp) -> Option<PhotoAnalysis> {
    let path = Path::new(&photo.path);
    let img = open_upright(path)?;
    let faces = read_faces(&img);
    let mut scene_tags = classify_scene_tags(&img);
    if !faces.is_empty() && !scene_tags.iter().any(|t| t == "people") {
        scene_tags.push("people".to_string());
    }

    let ocr_lines = text_lines(path);
    let (ocr_date_iso, ocr_date_raw) = parse_film_date_stamp(&ocr_lines).unzip();
    let narrative_lines: Vec<String> = ocr_lines
        .into_iter()
        .filter(|line| line.chars().filter(|c| c.is_alphabetic()).count() >= 4)
        .collect();

    let scan = PhotoScan {
        dhash: Some(compute_dhash64_image(&img)),
        rotation_deg: rotation_to_upright(&img),
        ocr_date_iso,
        ocr_date_raw,
        ocr_text: (!narrative_lines.is_empty()).then(|| narrative_lines.join(" ")),
        scene_tags,
        sharpness: Some(compute_sharpness_score(&img)),
        color_cast: Some(classify_color_cast_image(&img)),
        feature_print: extract_scene_feature_print(&img),
    };
    let look = Some(Look::of(&img, scan.rotation_deg, &faces));
    let setting = can_read_settings().then(|| read_setting(&img)).and_then(|read| {
        read.inspect_err(|error| eprintln!("The setting could not be read: {error}")).ok()
    });
    Some(PhotoAnalysis { photo, scan, faces, look, setting })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::grouping::similarity;
    use crate::metadata::fast_media_summary;
    use crate::photo_index::{analyze_people, analyze_scans, PhotoIndex};
    use crate::test_pictures::save_portrait;
    use image::{Rgb, RgbImage};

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
        // The apostrophe marks the year, even when that number could be a day.
        let marked = parse_film_date_stamp(&["'14 8 12".to_string()]).unwrap();
        assert_eq!(marked.0, "2014-08-12");
        let next = this_year() + 1;
        for to_come in [format!("{next}.08.14"), format!("14.08.{next}"), format!("'{} 8 14", next - 2000)] {
            assert_eq!(parse_film_date_stamp(&[to_come]), None);
        }
        let now = parse_film_date_stamp(&[format!("'{} 1 1", next - 2001)]).unwrap();
        assert_eq!(now.0, format!("{}-01-01", next - 1));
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
        save_portrait(&p1, [70, 145, 225]);
        save_portrait(&p2, [65, 140, 220]);

        let photos = [&p1, &p2].map(|path| fast_media_summary(path, String::new()).unwrap());
        let analyses = photos.each_ref().map(|photo| analyze_photo(photo.into()).unwrap());
        for analysis in &analyses {
            assert_eq!(analysis.faces.len(), 1);
            assert_eq!(analysis.faces[0].embedding.len(), 512);
            assert_eq!(analysis.scan.feature_print.len(), 96);
        }
        let [first, second] = analyses.each_ref().map(|a| a.faces[0].embedding.as_slice());
        assert!(similarity(first, second) > 0.90);

        let index = PhotoIndex::new(tmp.join("index.sqlite"));
        index.save(face_model().id, &analyses).unwrap();
        let people = analyze_people(&index, &photos, &[], face_model().id).unwrap();
        assert_eq!(people.unknown_clusters.len(), 1);
        assert_eq!(people.unknown_clusters[0].distinct_photo_count, 2);

        let scans = analyze_scans(&index, &photos).unwrap();
        let insight = &scans.insights[&photos[0].file_path];
        for tag in ["sky", "people"] {
            assert!(insight.scene_tags.iter().any(|t| t == tag), "{tag}");
        }
        assert!(insight.sharpness_score.unwrap() > 10.0);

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
        assert!(similarity(&fp_a, &fp_b) > 0.99);
        assert!(similarity(&fp_a, &fp_c) < 0.70);
    }
}
