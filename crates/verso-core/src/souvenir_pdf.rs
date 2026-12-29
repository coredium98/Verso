use crate::metadata::MediaMetadataDTO;
use crate::photo_library::PhotoLibrary;
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageFormat};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs::File;
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SouvenirBookPayloadDTO {
    pub file_paths: Vec<String>,
    pub title: String,
    pub subtitle: Option<String>,
    pub layout: String, // "onePerPage" | "twoPerPage" | "mosaicGrid"
    #[serde(default)]
    pub theme: Option<String>, // "appleWhite" | "warmLinen" | "museumDark"
    #[serde(default)]
    pub language: Option<String>, // "fr" | "en"
    #[serde(default)]
    pub sort_chronologically: Option<bool>,
    pub output_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SouvenirBookResultDTO {
    pub output_path: Option<String>,
    pub page_count: usize,
    pub photo_count: usize,
    pub cancelled: bool,
}

#[derive(Clone, Copy)]
struct BookPalette {
    bg: (f64, f64, f64),
    mat_fill: (f64, f64, f64),
    mat_stroke: (f64, f64, f64),
    shadow: (f64, f64, f64),
    ink_primary: (f64, f64, f64),
    ink_secondary: (f64, f64, f64),
    ink_tertiary: (f64, f64, f64),
    hairline: (f64, f64, f64),
    accent: (f64, f64, f64),
}

impl BookPalette {
    fn resolve(id: Option<&str>) -> Self {
        match id {
            Some("warmLinen") => Self {
                bg: (0.976, 0.965, 0.945),
                mat_fill: (1.0, 1.0, 1.0),
                mat_stroke: (0.875, 0.847, 0.808),
                shadow: (0.895, 0.880, 0.858),
                ink_primary: (0.145, 0.125, 0.106),
                ink_secondary: (0.420, 0.388, 0.353),
                ink_tertiary: (0.545, 0.514, 0.478),
                hairline: (0.875, 0.847, 0.808),
                accent: (0.722, 0.243, 0.298),
            },
            Some("museumDark") => Self {
                bg: (0.071, 0.071, 0.078),
                mat_fill: (0.985, 0.985, 0.988),
                mat_stroke: (0.28, 0.28, 0.31),
                shadow: (0.03, 0.03, 0.035),
                ink_primary: (0.961, 0.961, 0.969),
                ink_secondary: (0.631, 0.631, 0.651),
                ink_tertiary: (0.450, 0.450, 0.480),
                hairline: (0.21, 0.21, 0.24),
                accent: (0.910, 0.320, 0.520),
            },
            _ => Self {
                bg: (1.0, 1.0, 1.0),
                mat_fill: (1.0, 1.0, 1.0),
                mat_stroke: (0.90, 0.90, 0.92),
                shadow: (0.935, 0.935, 0.945),
                ink_primary: (0.114, 0.114, 0.122),
                ink_secondary: (0.431, 0.431, 0.451),
                ink_tertiary: (0.525, 0.525, 0.545),
                hairline: (0.898, 0.898, 0.918),
                accent: (0.784, 0.114, 0.380),
            },
        }
    }
}

fn pdf_escape_ascii(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        let mapped = match ch {
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'É' | 'È' | 'Ê' | 'Ë' => 'E',
            'à' | 'â' | 'ä' => 'a',
            'À' | 'Â' | 'Ä' => 'A',
            'î' | 'ï' => 'i',
            'Î' | 'Ï' => 'I',
            'ô' | 'ö' => 'o',
            'Ô' | 'Ö' => 'O',
            'ù' | 'û' | 'ü' => 'u',
            'Ù' | 'Û' | 'Ü' => 'U',
            'ç' => 'c',
            'Ç' => 'C',
            '·' => '-',
            '(' => {
                out.push_str("\\(");
                continue;
            }
            ')' => {
                out.push_str("\\)");
                continue;
            }
            '\\' => {
                out.push_str("\\\\");
                continue;
            }
            c if c.is_ascii() && !c.is_control() => c,
            _ => ' ',
        };
        out.push(mapped);
    }
    out
}

fn format_human_date(raw: Option<&str>, is_english: bool) -> Option<String> {
    let s = raw?.trim();
    if s.len() < 4 {
        return None;
    }
    let normalized = s.chars().take(10).collect::<String>().replace(':', "-");
    let parts: Vec<&str> = normalized.split('-').collect();
    let year: i32 = parts.first()?.parse().ok()?;
    if !(1800..=2100).contains(&year) {
        return None;
    }
    const MONTHS_FR: [&str; 12] = [
        "janvier",
        "fevrier",
        "mars",
        "avril",
        "mai",
        "juin",
        "juillet",
        "aout",
        "septembre",
        "octobre",
        "novembre",
        "decembre",
    ];
    const MONTHS_EN: [&str; 12] = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];

    if parts.len() >= 3 {
        if let (Ok(mo), Ok(day)) = (parts[1].parse::<usize>(), parts[2].parse::<u32>()) {
            if (1..=12).contains(&mo) && (1..=31).contains(&day) {
                return Some(if is_english {
                    format!("{} {}, {}", MONTHS_EN[mo - 1], day, year)
                } else {
                    let day_str = if day == 1 {
                        "1er".to_string()
                    } else {
                        day.to_string()
                    };
                    format!("{} {} {}", day_str, MONTHS_FR[mo - 1], year)
                });
            }
        }
    }
    if parts.len() >= 2 {
        if let Ok(mo) = parts[1].parse::<usize>() {
            if (1..=12).contains(&mo) {
                return Some(if is_english {
                    format!("{} {}", MONTHS_EN[mo - 1], year)
                } else {
                    format!("{} {}", MONTHS_FR[mo - 1], year)
                });
            }
        }
    }
    Some(year.to_string())
}

fn format_place(meta: Option<&MediaMetadataDTO>) -> Option<String> {
    let m = meta?;
    let parts: Vec<&str> = [
        m.sublocation.as_deref(),
        m.city.as_deref(),
        m.country.as_deref(),
    ]
    .into_iter()
    .flatten()
    .map(str::trim)
    .filter(|s| !s.is_empty())
    .collect();
    if parts.is_empty() {
        None
    } else {
        Some(parts.join(", "))
    }
}

/// A smaller upright copy as JPEG, without any metadata, with its width and height.
pub(crate) fn load_jpeg(path: &Path, max_side: u32) -> Option<(Vec<u8>, u32, u32)> {
    let img = crate::thumbnails::open_upright(path)?;
    let (w, h) = img.dimensions();
    let resized = if w.max(h) > max_side {
        img.resize(max_side, max_side, FilterType::Triangle)
    } else {
        img
    };
    let rgb = resized.to_rgb8();
    let (rw, rh) = rgb.dimensions();
    let mut buf = Cursor::new(Vec::new());
    DynamicImage::ImageRgb8(rgb)
        .write_to(&mut buf, ImageFormat::Jpeg)
        .ok()?;
    Some((buf.into_inner(), rw, rh))
}

fn push_framed_jpeg_ops(
    ops: &mut String,
    objects: &mut Vec<Vec<u8>>,
    xobj_refs: &mut Vec<String>,
    slot_num: usize,
    path: &Path,
    box_rect: (f64, f64, f64, f64),
    palette: BookPalette,
) {
    let Some((jpeg_bytes, iw, ih)) = load_jpeg(path, 1400) else {
        return;
    };
    let mut img_obj = format!(
        "<< /Type /XObject /Subtype /Image /Width {} /Height {} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream\n",
        iw,
        ih,
        jpeg_bytes.len()
    )
    .into_bytes();
    img_obj.extend_from_slice(&jpeg_bytes);
    img_obj.extend_from_slice(b"\nendstream");
    objects.push(img_obj);
    let img_id = objects.len();
    let img_name = format!("Im{}", slot_num);
    xobj_refs.push(format!("/{} {} 0 R", img_name, img_id));

    let (bx, by, bw, bh) = box_rect;
    let pad = 5.0;
    let inner_w = (bw - pad * 2.0).max(10.0);
    let inner_h = (bh - pad * 2.0).max(10.0);
    let scale = (inner_w / (iw.max(1) as f64)).min(inner_h / (ih.max(1) as f64));
    let dw = (iw as f64) * scale;
    let dh = (ih as f64) * scale;
    let dx = bx + (bw - dw) / 2.0;
    let dy = by + (bh - dh) / 2.0;

    let mx = dx - pad;
    let my = dy - pad;
    let mw = dw + pad * 2.0;
    let mh = dh + pad * 2.0;

    // Subtle soft drop shadow + crisp archival passe-partout mat + hairline border
    ops.push_str(&format!(
        "{:.3} {:.3} {:.3} rg {:.2} {:.2} {:.2} {:.2} re f\n",
        palette.shadow.0,
        palette.shadow.1,
        palette.shadow.2,
        mx + 2.5,
        my - 3.0,
        mw,
        mh
    ));
    ops.push_str(&format!(
        "{:.3} {:.3} {:.3} rg {:.2} {:.2} {:.2} {:.2} re f\n",
        palette.mat_fill.0, palette.mat_fill.1, palette.mat_fill.2, mx, my, mw, mh
    ));
    ops.push_str(&format!(
        "0.5 w {:.3} {:.3} {:.3} RG {:.2} {:.2} {:.2} {:.2} re S\n",
        palette.mat_stroke.0, palette.mat_stroke.1, palette.mat_stroke.2, mx, my, mw, mh
    ));
    ops.push_str(&format!(
        "q {:.2} 0 0 {:.2} {:.2} {:.2} cm /{} Do Q\n",
        dw, dh, dx, dy, img_name
    ));
}

fn draw_centered_text(
    ops: &mut String,
    font_tag: &str,
    font_size: f64,
    center_x: f64,
    y: f64,
    color: (f64, f64, f64),
    text: &str,
) {
    let escaped = pdf_escape_ascii(text);
    // Approximate average character width (0.48 * fontSize) for clean centering without external font metrics
    let approx_w = (escaped.len() as f64) * font_size * 0.46;
    let x = (center_x - approx_w / 2.0).max(56.0);
    ops.push_str(&format!(
        "{:.3} {:.3} {:.3} rg BT /{} {:.1} Tf {:.2} {:.2} Td ({}) Tj ET\n",
        color.0, color.1, color.2, font_tag, font_size, x, y, escaped
    ));
}

/// Pure zero-dependency Apple-editorial PDF 1.4 photobook writer for Windows/cross-platform parity.
pub fn export_souvenir_book_pdf_rust(
    payload: &SouvenirBookPayloadDTO,
    destination: &Path,
    library: &PhotoLibrary,
) -> Result<SouvenirBookResultDTO, String> {
    let valid_paths: Vec<String> = payload
        .file_paths
        .iter()
        .filter(|p| Path::new(p).is_file())
        .cloned()
        .collect();
    if valid_paths.is_empty() {
        return Err("No local photos available to export into the PDF souvenir album.".to_string());
    }

    let is_english = payload
        .language
        .as_deref()
        .unwrap_or("fr")
        .to_lowercase()
        .starts_with("en");
    let palette = BookPalette::resolve(payload.theme.as_deref());
    let should_sort = payload.sort_chronologically.unwrap_or(true);

    struct Entry {
        path: String,
        meta: Option<MediaMetadataDTO>,
        sort_key: String,
    }

    let files = valid_paths.iter().map(|path| (PathBuf::from(path), String::new())).collect();
    let metadata: HashMap<String, MediaMetadataDTO> = library
        .read(files)
        .into_iter()
        .map(|item| (item.file_path.clone(), item))
        .collect();
    let mut entries: Vec<Entry> = valid_paths
        .into_iter()
        .map(|fp| {
            let p = Path::new(&fp);
            // The same photo can be chosen twice.
            let meta = metadata.get(&fp).cloned();
            let raw_date = meta
                .as_ref()
                .and_then(|m| m.capture_date_raw.as_deref())
                .map(str::trim)
                .unwrap_or("");
            let sort_date = if raw_date.is_empty() {
                "9999:99:99"
            } else {
                raw_date
            };
            let fname = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_lowercase();
            let sort_key = format!("{}|{}", sort_date, fname);
            Entry {
                path: fp,
                meta,
                sort_key,
            }
        })
        .collect();

    if should_sort {
        entries.sort_by(|a, b| a.sort_key.cmp(&b.sort_key));
    }

    let mut objects: Vec<Vec<u8>> = Vec::new();
    let add_obj = |objs: &mut Vec<Vec<u8>>, body: Vec<u8>| -> usize {
        objs.push(body);
        objs.len()
    };

    // Reserve Catalog (1), Pages (2), and 4 classic PDF Type1 editorial fonts (Helvetica + Times serif pairing)
    let catalog_id = add_obj(&mut objects, Vec::new());
    let pages_id = add_obj(&mut objects, Vec::new());
    let font_sans_id = add_obj(
        &mut objects,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_vec(),
    );
    let font_sans_bold_id = add_obj(
        &mut objects,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>".to_vec(),
    );
    let font_serif_bold_id = add_obj(
        &mut objects,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>".to_vec(),
    );
    let font_serif_italic_id = add_obj(
        &mut objects,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic >>".to_vec(),
    );

    let font_dict = format!(
        "/F1 {} 0 R /F2 {} 0 R /F3 {} 0 R /F4 {} 0 R",
        font_sans_id, font_sans_bold_id, font_serif_bold_id, font_serif_italic_id
    );

    let mut page_ids: Vec<usize> = Vec::new();

    let book_title = if payload.title.trim().is_empty() {
        "Album Verso".to_string()
    } else {
        payload.title.trim().to_string()
    };

    let mut years: Vec<String> = entries
        .iter()
        .filter_map(|e| {
            let raw = e.meta.as_ref()?.capture_date_raw.as_deref()?;
            let y: String = raw.chars().take(4).collect();
            if y.len() == 4 && y.chars().all(|c| c.is_ascii_digit()) {
                Some(y)
            } else {
                None
            }
        })
        .collect();
    years.sort();
    let date_range = match (years.first(), years.last()) {
        (Some(a), Some(b)) if a != b => Some(format!("{} - {}", a, b)),
        (Some(a), _) => Some(a.clone()),
        _ => None,
    };

    // MARK: Page 1 - Apple Editorial Cover with Hero Photo / Triptych
    {
        let mut ops = format!(
            "{:.3} {:.3} {:.3} rg 0 0 612 792 re f\n",
            palette.bg.0, palette.bg.1, palette.bg.2
        );
        let mut xobj_refs: Vec<String> = Vec::new();

        if entries.len() >= 3 {
            push_framed_jpeg_ops(
                &mut ops,
                &mut objects,
                &mut xobj_refs,
                1,
                Path::new(&entries[0].path),
                (56.0, 326.0, 314.0, 396.0),
                palette,
            );
            push_framed_jpeg_ops(
                &mut ops,
                &mut objects,
                &mut xobj_refs,
                2,
                Path::new(&entries[1].path),
                (382.0, 530.0, 174.0, 192.0),
                palette,
            );
            push_framed_jpeg_ops(
                &mut ops,
                &mut objects,
                &mut xobj_refs,
                3,
                Path::new(&entries[2].path),
                (382.0, 326.0, 174.0, 192.0),
                palette,
            );
        } else if entries.len() == 2 {
            push_framed_jpeg_ops(
                &mut ops,
                &mut objects,
                &mut xobj_refs,
                1,
                Path::new(&entries[0].path),
                (56.0, 336.0, 244.0, 372.0),
                palette,
            );
            push_framed_jpeg_ops(
                &mut ops,
                &mut objects,
                &mut xobj_refs,
                2,
                Path::new(&entries[1].path),
                (312.0, 336.0, 244.0, 372.0),
                palette,
            );
        } else if let Some(first) = entries.first() {
            push_framed_jpeg_ops(
                &mut ops,
                &mut objects,
                &mut xobj_refs,
                1,
                Path::new(&first.path),
                (56.0, 326.0, 500.0, 396.0),
                palette,
            );
        }

        let photo_word = if is_english {
            if entries.len() == 1 {
                "PHOTOGRAPH"
            } else {
                "PHOTOGRAPHS"
            }
        } else if entries.len() == 1 {
            "PHOTOGRAPHIE"
        } else {
            "PHOTOGRAPHIES"
        };
        let kicker = match &date_range {
            Some(dr) => format!("{}  -  {} {}", dr, entries.len(), photo_word),
            None => format!("{} {}", entries.len(), photo_word),
        };
        draw_centered_text(&mut ops, "F2", 9.0, 306.0, 272.0, palette.ink_secondary, &kicker);
        draw_centered_text(&mut ops, "F3", 28.0, 306.0, 224.0, palette.ink_primary, &book_title);

        // Centered accent rule
        ops.push_str(&format!(
            "{:.3} {:.3} {:.3} rg 289 202 34 1.5 re f\n",
            palette.accent.0, palette.accent.1, palette.accent.2
        ));

        if let Some(sub) = payload
            .subtitle
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            draw_centered_text(&mut ops, "F1", 12.5, 306.0, 174.0, palette.ink_secondary, sub);
        }

        let colophon = if is_english {
            "VERSO - PRIVATE ARCHIVE"
        } else {
            "VERSO - ARCHIVE PRIVEE"
        };
        draw_centered_text(&mut ops, "F2", 7.5, 306.0, 40.0, palette.ink_tertiary, colophon);

        let content_id = add_obj(
            &mut objects,
            format!("<< /Length {} >>\nstream\n{}\nendstream", ops.len(), ops).into_bytes(),
        );
        let xobj_dict = if xobj_refs.is_empty() {
            String::new()
        } else {
            format!(" /XObject << {} >>", xobj_refs.join(" "))
        };
        let cover_page_id = add_obj(
            &mut objects,
            format!(
                "<< /Type /Page /Parent {} 0 R /MediaBox [0 0 612 792] /Resources << /Font << {} >>{} >> /Contents {} 0 R >>",
                pages_id, font_dict, xobj_dict, content_id
            )
            .into_bytes(),
        );
        page_ids.push(cover_page_id);
    }

    // MARK: Interior Spreads
    let mut idx = 0usize;
    let mut page_num = 1usize;

    while idx < entries.len() {
        let remaining = entries.len() - idx;
        let chunk_size = match payload.layout.as_str() {
            "twoPerPage" => remaining.min(2),
            "mosaicGrid" => {
                if remaining == 5 {
                    3
                } else {
                    remaining.min(4)
                }
            }
            _ => 1,
        };
        let slice = &entries[idx..(idx + chunk_size)];
        page_num += 1;

        let mut xobj_refs: Vec<String> = Vec::new();
        let mut ops = format!(
            "{:.3} {:.3} {:.3} rg 0 0 612 792 re f\n",
            palette.bg.0, palette.bg.1, palette.bg.2
        );

        // Running editorial header + hairline
        ops.push_str(&format!(
            "{:.3} {:.3} {:.3} rg BT /F2 7.5 Tf 56 752 Td ({}) Tj ET\n",
            palette.ink_tertiary.0,
            palette.ink_tertiary.1,
            palette.ink_tertiary.2,
            pdf_escape_ascii(&book_title.to_uppercase())
        ));
        ops.push_str(&format!(
            "{:.3} {:.3} {:.3} rg 56 742 500 0.5 re f\n",
            palette.hairline.0, palette.hairline.1, palette.hairline.2
        ));

        let slots: Vec<(f64, f64, f64, f64, f64, f64, f64)> = match slice.len() {
            1 => vec![(56.0, 248.0, 500.0, 470.0, 306.0, 206.0, 186.0)],
            2 => vec![
                (56.0, 472.0, 500.0, 246.0, 306.0, 444.0, 426.0),
                (56.0, 132.0, 500.0, 246.0, 306.0, 104.0, 86.0),
            ],
            3 => vec![
                (56.0, 412.0, 500.0, 306.0, 306.0, 388.0, 372.0),
                (56.0, 112.0, 242.0, 244.0, 177.0, 90.0, 74.0),
                (314.0, 112.0, 242.0, 244.0, 435.0, 90.0, 74.0),
            ],
            _ => vec![
                (56.0, 452.0, 242.0, 266.0, 177.0, 430.0, 414.0),
                (314.0, 452.0, 242.0, 266.0, 435.0, 430.0, 414.0),
                (56.0, 114.0, 242.0, 266.0, 177.0, 92.0, 76.0),
                (314.0, 114.0, 242.0, 266.0, 435.0, 92.0, 76.0),
            ],
        };

        for (slot_idx, entry) in slice.iter().enumerate() {
            let (bx, by, bw, bh, cx, title_y, sub_y) = slots[slot_idx];
            push_framed_jpeg_ops(
                &mut ops,
                &mut objects,
                &mut xobj_refs,
                slot_idx + 1,
                Path::new(&entry.path),
                (bx, by, bw, bh),
                palette,
            );

            let date_str = format_human_date(
                entry.meta.as_ref().and_then(|m| m.capture_date_raw.as_deref()),
                is_english,
            );
            let place_str = format_place(entry.meta.as_ref());
            let fallback_stem = Path::new(&entry.path)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("photo")
                .to_string();

            let headline = match (&date_str, &place_str) {
                (Some(d), _) => d.clone(),
                (None, Some(pl)) => pl.clone(),
                (None, None) => fallback_stem,
            };
            let max_head = if slice.len() >= 3 { 36 } else { 70 };
            let head_trunc: String = headline.chars().take(max_head).collect();
            draw_centered_text(
                &mut ops,
                "F3",
                if slice.len() == 1 { 13.0 } else { 10.5 },
                cx,
                title_y,
                palette.ink_primary,
                &head_trunc,
            );

            let mut sub_parts: Vec<String> = Vec::new();
            if date_str.is_some() {
                if let Some(pl) = place_str {
                    sub_parts.push(pl);
                }
            }
            if let Some(m) = &entry.meta {
                if !m.people.is_empty() {
                    sub_parts.push(m.people.join(", "));
                }
                if let Some(cap) = m.caption.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                    sub_parts.push(cap.to_string());
                }
            }
            if !sub_parts.is_empty() {
                let max_sub = if slice.len() >= 3 { 42 } else { 96 };
                let sub_trunc: String = sub_parts.join(" - ").chars().take(max_sub).collect();
                draw_centered_text(
                    &mut ops,
                    "F4",
                    if slice.len() == 1 { 10.5 } else { 8.5 },
                    cx,
                    sub_y,
                    palette.ink_secondary,
                    &sub_trunc,
                );
            }
        }

        // Alternating folio number (even left, odd right)
        let folio_x = if page_num % 2 == 0 { 56.0 } else { 540.0 };
        ops.push_str(&format!(
            "{:.3} {:.3} {:.3} rg BT /F1 8.5 Tf {:.1} 28 Td ({:02}) Tj ET\n",
            palette.ink_tertiary.0,
            palette.ink_tertiary.1,
            palette.ink_tertiary.2,
            folio_x,
            page_num
        ));

        let content_id = add_obj(
            &mut objects,
            format!("<< /Length {} >>\nstream\n{}\nendstream", ops.len(), ops).into_bytes(),
        );
        let xobj_dict = if xobj_refs.is_empty() {
            String::new()
        } else {
            format!(" /XObject << {} >>", xobj_refs.join(" "))
        };
        let page_id = add_obj(
            &mut objects,
            format!(
                "<< /Type /Page /Parent {} 0 R /MediaBox [0 0 612 792] /Resources << /Font << {} >>{} >> /Contents {} 0 R >>",
                pages_id, font_dict, xobj_dict, content_id
            )
            .into_bytes(),
        );
        page_ids.push(page_id);
        idx += chunk_size;
    }

    let kids: Vec<String> = page_ids.iter().map(|id| format!("{} 0 R", id)).collect();
    objects[catalog_id - 1] = format!("<< /Type /Catalog /Pages {} 0 R >>", pages_id).into_bytes();
    objects[pages_id - 1] = format!(
        "<< /Type /Pages /Kids [{}] /Count {} >>",
        kids.join(" "),
        page_ids.len()
    )
    .into_bytes();

    let mut file = File::create(destination).map_err(|e| e.to_string())?;
    let mut offsets: Vec<usize> = Vec::with_capacity(objects.len() + 1);
    let mut written: usize = 0;

    let header = b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
    file.write_all(header).map_err(|e| e.to_string())?;
    written += header.len();
    offsets.push(0);

    for (i, body) in objects.iter().enumerate() {
        offsets.push(written);
        let prefix = format!("{} 0 obj\n", i + 1);
        file.write_all(prefix.as_bytes()).map_err(|e| e.to_string())?;
        written += prefix.len();
        file.write_all(body).map_err(|e| e.to_string())?;
        written += body.len();
        let suffix = b"\nendobj\n";
        file.write_all(suffix).map_err(|e| e.to_string())?;
        written += suffix.len();
    }

    let xref_offset = written;
    let xref_header = format!("xref\n0 {}\n0000000000 65535 f \n", objects.len() + 1);
    file.write_all(xref_header.as_bytes())
        .map_err(|e| e.to_string())?;
    for off in offsets.iter().skip(1) {
        let entry = format!("{:010} 00000 n \n", off);
        file.write_all(entry.as_bytes()).map_err(|e| e.to_string())?;
    }

    let trailer = format!(
        "trailer\n<< /Size {} /Root {} 0 R >>\nstartxref\n{}\n%%EOF\n",
        objects.len() + 1,
        catalog_id,
        xref_offset
    );
    file.write_all(trailer.as_bytes())
        .map_err(|e| e.to_string())?;

    Ok(SouvenirBookResultDTO {
        output_path: Some(destination.to_string_lossy().to_string()),
        page_count: page_ids.len(),
        photo_count: entries.len(),
        cancelled: false,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{Rgb, RgbImage};

    #[test]
    fn generates_valid_multipage_pdf_souvenir_album_with_embedded_jpegs() {
        let tmp = std::env::temp_dir().join(format!(
            "verso-pdf-rust-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&tmp).unwrap();

        let p1 = tmp.join("p1.png");
        let p2 = tmp.join("p2.png");
        let p3 = tmp.join("p3.png");
        RgbImage::from_pixel(200, 150, Rgb([40, 120, 190]))
            .save(&p1)
            .unwrap();
        RgbImage::from_pixel(200, 150, Rgb([190, 90, 60]))
            .save(&p2)
            .unwrap();
        RgbImage::from_pixel(200, 150, Rgb([70, 150, 95]))
            .save(&p3)
            .unwrap();

        let out_pdf = tmp.join("souvenir.pdf");
        let library = PhotoLibrary::new(None, tmp.join("undo"), tmp.join("index.sqlite"));
        let res = export_souvenir_book_pdf_rust(
            &SouvenirBookPayloadDTO {
                file_paths: vec![
                    p1.to_string_lossy().to_string(),
                    p2.to_string_lossy().to_string(),
                ],
                title: "Vacances 1985".to_string(),
                subtitle: Some("Gaspésie".to_string()),
                layout: "onePerPage".to_string(),
                theme: Some("appleWhite".to_string()),
                language: Some("fr".to_string()),
                sort_chronologically: Some(true),
                output_path: Some(out_pdf.to_string_lossy().to_string()),
            },
            &out_pdf,
            &library,
        )
        .unwrap();

        assert_eq!(res.page_count, 3); // 1 cover + 2 photo pages
        assert_eq!(res.photo_count, 2);
        let raw = std::fs::read(&out_pdf).unwrap();
        assert!(raw.starts_with(b"%PDF-1.4"));
        assert!(raw.ends_with(b"%%EOF\n"));

        let mosaic_pdf = tmp.join("mosaic.pdf");
        let res_mosaic = export_souvenir_book_pdf_rust(
            &SouvenirBookPayloadDTO {
                file_paths: vec![
                    p1.to_string_lossy().to_string(),
                    p2.to_string_lossy().to_string(),
                    p3.to_string_lossy().to_string(),
                ],
                title: "Galerie Famille".to_string(),
                subtitle: None,
                layout: "mosaicGrid".to_string(),
                theme: Some("museumDark".to_string()),
                language: Some("en".to_string()),
                sort_chronologically: Some(true),
                output_path: Some(mosaic_pdf.to_string_lossy().to_string()),
            },
            &mosaic_pdf,
            &library,
        )
        .unwrap();
        assert_eq!(res_mosaic.page_count, 2); // 1 triptych cover + 1 3-photo mosaic spread

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
