use crate::core::metadata::{inspect_media_file, MetadataCache};
use image::imageops::FilterType;
use image::{DynamicImage, GenericImageView, ImageFormat};
use serde::{Deserialize, Serialize};
use std::fs::File;
use std::io::{Cursor, Write};
use std::path::Path;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SouvenirBookPayloadDTO {
    pub file_paths: Vec<String>,
    pub title: String,
    pub subtitle: Option<String>,
    pub layout: String,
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

fn pdf_escape_ascii(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        let mapped = match ch {
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'É' | 'È' | 'Ê' | 'Ë' => 'E',
            'à' | 'â' | 'ä' => 'a',
            'À' | 'Â' | 'Ä' => 'A',
            'î' | 'ï' => 'i',
            'ô' | 'ö' => 'o',
            'ù' | 'û' | 'ü' => 'u',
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

fn load_jpeg_for_pdf(path: &Path, max_side: u32) -> Option<(Vec<u8>, u32, u32)> {
    let img = image::open(path).ok()?;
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

/// Pure zero-dependency PDF 1.4 writer embedding JPEG photo spreads + cover page for Windows/cross-platform parity.
pub fn export_souvenir_book_pdf_rust(
    payload: &SouvenirBookPayloadDTO,
    destination: &Path,
    cache: Option<&MetadataCache>,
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

    let mut objects: Vec<Vec<u8>> = Vec::new();
    let add_obj = |objs: &mut Vec<Vec<u8>>, body: Vec<u8>| -> usize {
        objs.push(body);
        objs.len() // 1-based PDF object ID
    };

    // Reserve IDs 1 (Catalog), 2 (Pages), 3 (Helvetica), 4 (Helvetica-Bold)
    let catalog_id = add_obj(&mut objects, Vec::new());
    let pages_id = add_obj(&mut objects, Vec::new());
    let font_regular_id = add_obj(
        &mut objects,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_vec(),
    );
    let font_bold_id = add_obj(
        &mut objects,
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>".to_vec(),
    );

    let mut page_ids: Vec<usize> = Vec::new();

    // Cover page
    let cover_title = pdf_escape_ascii(if payload.title.trim().is_empty() {
        "Album Verso"
    } else {
        payload.title.trim()
    });
    let cover_sub = pdf_escape_ascii(&format!(
        "{}{} photo(s)",
        payload
            .subtitle
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .map(|s| format!("{} - ", s.trim()))
            .unwrap_or_default(),
        valid_paths.len()
    ));
    let cover_stream = format!(
        "0.980 0.973 0.961 rg 0 0 612 792 re f \
         0.78 0.11 0.38 rg 72 540 64 3 re f \
         0.11 0.11 0.13 rg BT /F2 28 Tf 72 480 Td ({}) Tj ET \
         0.34 0.36 0.40 rg BT /F1 14 Tf 72 440 Td ({}) Tj ET \
         0.50 0.52 0.56 rg BT /F1 10 Tf 72 48 Td (Verso - Archive locale) Tj ET",
        cover_title, cover_sub
    );
    let cover_content_id = add_obj(
        &mut objects,
        format!(
            "<< /Length {} >>\nstream\n{}\nendstream",
            cover_stream.len(),
            cover_stream
        )
        .into_bytes(),
    );
    let cover_page_id = add_obj(
        &mut objects,
        format!(
            "<< /Type /Page /Parent {} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 {} 0 R /F2 {} 0 R >> >> /Contents {} 0 R >>",
            pages_id, font_regular_id, font_bold_id, cover_content_id
        )
        .into_bytes(),
    );
    page_ids.push(cover_page_id);

    let per_page = if payload.layout == "twoPerPage" { 2 } else { 1 };
    let mut page_num = 1usize;

    for chunk in valid_paths.chunks(per_page) {
        page_num += 1;
        let mut xobj_refs: Vec<String> = Vec::new();
        let mut ops = String::from("0.980 0.973 0.961 rg 0 0 612 792 re f\n");

        for (slot_idx, fp) in chunk.iter().enumerate() {
            let p = Path::new(fp);
            let meta = inspect_media_file(p, String::new(), cache);
            let (box_x, box_y, box_w, box_h, text_y) = if per_page == 1 {
                (54.0f64, 240.0f64, 504.0f64, 490.0f64, 210.0f64)
            } else if slot_idx == 0 {
                (54.0, 500.0, 504.0, 240.0, 476.0)
            } else {
                (54.0, 140.0, 504.0, 240.0, 116.0)
            };

            if let Some((jpeg_bytes, iw, ih)) = load_jpeg_for_pdf(p, 1280) {
                let mut img_obj = format!(
                    "<< /Type /XObject /Subtype /Image /Width {} /Height {} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length {} >>\nstream\n",
                    iw,
                    ih,
                    jpeg_bytes.len()
                )
                .into_bytes();
                img_obj.extend_from_slice(&jpeg_bytes);
                img_obj.extend_from_slice(b"\nendstream");
                let img_id = add_obj(&mut objects, img_obj);
                let img_name = format!("Im{}", slot_idx + 1);
                xobj_refs.push(format!("/{} {} 0 R", img_name, img_id));

                let scale = (box_w / (iw.max(1) as f64)).min(box_h / (ih.max(1) as f64));
                let dw = (iw as f64) * scale;
                let dh = (ih as f64) * scale;
                let dx = box_x + (box_w - dw) / 2.0;
                let dy = box_y + (box_h - dh) / 2.0;
                ops.push_str(&format!(
                    "q {:.2} 0 0 {:.2} {:.2} {:.2} cm /{} Do Q\n",
                    dw, dh, dx, dy, img_name
                ));
            }

            let filename = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("photo");
            let mut header_parts = Vec::new();
            if let Some(m) = &meta {
                if let Some(d) = &m.capture_date_raw {
                    if d.len() >= 4 {
                        header_parts.push(d.chars().take(10).collect::<String>().replace(':', "-"));
                    }
                }
                let place_parts: Vec<&str> = [
                    m.sublocation.as_deref(),
                    m.city.as_deref(),
                    m.country.as_deref(),
                ]
                .into_iter()
                .flatten()
                .filter(|s| !s.trim().is_empty())
                .collect();
                if !place_parts.is_empty() {
                    header_parts.push(place_parts.join(", "));
                }
            }
            let header_joined = if header_parts.is_empty() {
                filename.to_string()
            } else {
                header_parts.join(" - ")
            };
            let header = pdf_escape_ascii(&header_joined);
            ops.push_str(&format!(
                "0.13 0.14 0.16 rg BT /F2 12 Tf 54 {:.2} Td ({}) Tj ET\n",
                text_y, header
            ));

            if let Some(m) = &meta {
                let mut caption_parts = Vec::new();
                if !m.people.is_empty() {
                    caption_parts.push(m.people.join(", "));
                }
                if let Some(cap) = m.caption.as_deref().filter(|s| !s.trim().is_empty()) {
                    caption_parts.push(cap.trim().to_string());
                }
                if !caption_parts.is_empty() {
                    let line = pdf_escape_ascii(&caption_parts.join(" - "));
                    let truncated: String = line.chars().take(110).collect();
                    ops.push_str(&format!(
                        "0.30 0.32 0.36 rg BT /F1 10 Tf 54 {:.2} Td ({}) Tj ET\n",
                        text_y - 18.0,
                        truncated
                    ));
                }
            }
        }

        ops.push_str(&format!(
            "0.50 0.52 0.56 rg BT /F1 10 Tf 530 26 Td ({}) Tj ET\n",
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
                "<< /Type /Page /Parent {} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 {} 0 R /F2 {} 0 R >>{} >> /Contents {} 0 R >>",
                pages_id, font_regular_id, font_bold_id, xobj_dict, content_id
            )
            .into_bytes(),
        );
        page_ids.push(page_id);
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
        photo_count: valid_paths.len(),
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
        RgbImage::from_pixel(200, 150, Rgb([40, 120, 190]))
            .save(&p1)
            .unwrap();
        RgbImage::from_pixel(200, 150, Rgb([190, 90, 60]))
            .save(&p2)
            .unwrap();

        let out_pdf = tmp.join("souvenir.pdf");
        let res = export_souvenir_book_pdf_rust(
            &SouvenirBookPayloadDTO {
                file_paths: vec![
                    p1.to_string_lossy().to_string(),
                    p2.to_string_lossy().to_string(),
                ],
                title: "Vacances 1985".to_string(),
                subtitle: Some("Gaspésie".to_string()),
                layout: "onePerPage".to_string(),
                output_path: Some(out_pdf.to_string_lossy().to_string()),
            },
            &out_pdf,
            None,
        )
        .unwrap();

        assert_eq!(res.page_count, 3); // 1 cover + 2 photo pages
        assert_eq!(res.photo_count, 2);
        let raw = std::fs::read(&out_pdf).unwrap();
        assert!(raw.starts_with(b"%PDF-1.4"));
        assert!(raw.ends_with(b"%%EOF\n"));

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
