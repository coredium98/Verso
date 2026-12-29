//! The questionnaire as a PDF: lines for a pencil, with fields on them for a screen.

use super::answers::{Answers, Field};
use super::{Labels, Sheet, SheetPhoto};
use lopdf::{decode_text_string, dictionary, text_string, Dictionary, Document, Object, ObjectId, Stream};
use std::fmt::Write;

/// US Letter, like the photo book.
const PAGE: (f64, f64) = (612.0, 792.0);
const MARGIN: f64 = 42.0;
const WIDTH: f64 = PAGE.0 - 2.0 * MARGIN;
const LINE: f64 = 25.0;
const STORY_LINES: usize = 3;
const FACES_PER_COLUMN: usize = 8;
const GAP: f64 = 14.0;

const READ_ONLY: i64 = 1;
const MULTILINE: i64 = 1 << 12;
const PRINTED: i64 = 1 << 2;
const HIDDEN: i64 = 1 << 1;

impl Field {
    /// A dot would mean a field inside another one.
    fn name(self) -> String {
        match self {
            Self::Code => "code".into(),
            Self::Key => "key".into(),
            Self::From => "from".into(),
            Self::Face(photo, face) => format!("photo{photo}-face{face}"),
            Self::Others(photo) => format!("photo{photo}-others"),
            Self::When(photo) => format!("photo{photo}-when"),
            Self::Place(photo) => format!("photo{photo}-where"),
            Self::Story(photo) => format!("photo{photo}-story"),
        }
    }

    fn named(name: &str) -> Option<Self> {
        match name {
            "code" => return Some(Self::Code),
            "key" => return Some(Self::Key),
            "from" => return Some(Self::From),
            _ => {}
        }
        let (photo, part) = name.strip_prefix("photo")?.split_once('-')?;
        let photo = photo.parse().ok()?;
        match part {
            "others" => Some(Self::Others(photo)),
            "when" => Some(Self::When(photo)),
            "where" => Some(Self::Place(photo)),
            "story" => Some(Self::Story(photo)),
            _ => Some(Self::Face(photo, part.strip_prefix("face")?.parse().ok()?)),
        }
    }
}

pub fn write(sheet: &Sheet) -> Result<Vec<u8>, String> {
    let mut document = Document::with_version("1.7");
    let pages = document.new_object_id();
    let font = |name: &str| {
        dictionary! {
            "Type" => "Font",
            "Subtype" => "Type1",
            "BaseFont" => name,
            "Encoding" => "WinAnsiEncoding",
        }
    };
    let regular = document.add_object(font("Helvetica"));
    let bold = document.add_object(font("Helvetica-Bold"));
    let fonts = dictionary! { "Helv" => regular, "Bold" => bold };

    let mut fields: Vec<Object> = Vec::new();
    let mut kids: Vec<Object> = Vec::new();
    for (index, photo) in sheet.photos.iter().enumerate() {
        let page = document.new_object_id();
        let mut drawn = Drawing { page, ..Drawing::default() };
        drawn.page(index + 1, photo, sheet);
        let image = Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "Width" => i64::from(photo.picture.width),
                "Height" => i64::from(photo.picture.height),
                "ColorSpace" => "DeviceRGB",
                "BitsPerComponent" => 8,
                "Filter" => "DCTDecode",
            },
            photo.picture.jpeg.clone(),
        );
        let image = document.add_object(image.with_compression(false));
        let content = document.add_object(Stream::new(Dictionary::new(), drawn.content));
        let widgets: Vec<Object> =
            drawn.widgets.into_iter().map(|widget| document.add_object(widget).into()).collect();
        document.objects.insert(
            page,
            Object::Dictionary(dictionary! {
                "Type" => "Page",
                "Parent" => pages,
                "MediaBox" => vec![0.into(), 0.into(), 612.into(), 792.into()],
                "Resources" => dictionary! {
                    "Font" => fonts.clone(),
                    "XObject" => dictionary! { "Photo" => image },
                },
                "Contents" => content,
                "Annots" => widgets.clone(),
            }),
        );
        fields.extend(widgets);
        kids.push(page.into());
    }
    let count = kids.len() as i64;
    document.objects.insert(
        pages,
        Object::Dictionary(dictionary! { "Type" => "Pages", "Kids" => kids, "Count" => count }),
    );
    let form = document.add_object(dictionary! {
        "Fields" => fields,
        "NeedAppearances" => true,
        "DR" => dictionary! { "Font" => fonts },
        "DA" => Object::string_literal("/Helv 12 Tf 0 g"),
    });
    let catalog = document.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages,
        "AcroForm" => form,
        "Lang" => Object::string_literal(sheet.labels.language),
        "ViewerPreferences" => dictionary! { "DisplayDocTitle" => true },
    });
    let information = document.add_object(dictionary! { "Title" => text_string(sheet.labels.title) });
    document.trailer.set("Root", catalog);
    document.trailer.set("Info", information);
    let mut bytes = Vec::new();
    document.save_to(&mut bytes).map_err(|error| error.to_string())?;
    Ok(bytes)
}

#[derive(Default)]
struct Drawing {
    page: ObjectId,
    content: Vec<u8>,
    widgets: Vec<Dictionary>,
}

impl Drawing {
    fn page(&mut self, number: usize, photo: &SheetPhoto, sheet: &Sheet) {
        let labels = sheet.labels;
        let right = PAGE.0 - MARGIN;
        let mut top = PAGE.1 - MARGIN - 14.0;
        self.text(labels.title, MARGIN, top, "Bold", 18.0);
        let counter = format!("{} {number} / {}", labels.photo, sheet.photos.len());
        self.text(&counter, right - width_of(&counter, 11.0), top, "Helv", 11.0);
        if number == 1 {
            top -= 20.0;
            self.text(labels.intro, MARGIN, top, "Helv", 11.0);
            top -= LINE + 2.0;
            self.answer(labels.from, Field::From, (MARGIN, top, WIDTH));
            let hidden = [(Field::Code, labels.code, &sheet.code), (Field::Key, labels.key, &sheet.key)];
            for (field, label, value) in hidden {
                self.widget(field, (0.0, 0.0, 1.0, 1.0), label, READ_ONLY, HIDDEN);
                if let Some(widget) = self.widgets.last_mut() {
                    widget.set("V", text_string(value));
                }
            }
        }
        top -= 12.0;

        // From the bottom, so that the photo takes all the space that is left.
        let mut bottom = MARGIN - 14.0;
        let footer = format!("{}   {}{} {}", labels.how_on_paper, labels.code, labels.colon, sheet.code);
        self.text(&footer, MARGIN, bottom, "Helv", 8.0);
        bottom += 22.0;
        bottom += self.story(labels, number, bottom) + 6.0;
        let half = (WIDTH - GAP) / 2.0;
        self.answer(labels.when, Field::When(number), (MARGIN, bottom, half));
        self.answer(labels.place, Field::Place(number), (MARGIN + half + GAP, bottom, half));
        bottom += LINE;
        self.answer(labels.others, Field::Others(number), (MARGIN, bottom, WIDTH));
        bottom += LINE;
        bottom = self.names(labels, number, photo.faces.len(), bottom);
        if !photo.known_people.is_empty() {
            let known = format!("{}{} {}", labels.already_named, labels.colon, photo.known_people.join(", "));
            self.text(&fitting(&known, WIDTH, 10.0), MARGIN, bottom, "Helv", 10.0);
            bottom += 14.0;
        }
        self.photo(photo, (MARGIN, bottom + 4.0, WIDTH, top - bottom - 4.0));
    }

    /// The lines for the names, down each column in turn. Returns the height that is still free.
    fn names(&mut self, labels: &Labels, number: usize, count: usize, bottom: f64) -> f64 {
        if count == 0 {
            return bottom;
        }
        let columns = count.div_ceil(FACES_PER_COLUMN).max(2);
        let rows = count.div_ceil(columns);
        let width = (WIDTH - GAP * (columns - 1) as f64) / columns as f64;
        for index in 0..count {
            let left = MARGIN + (index / rows) as f64 * (width + GAP);
            let y = bottom + (rows - 1 - index % rows) as f64 * LINE;
            let face = index + 1;
            let label = if columns > 2 { face.to_string() } else { format!("{} {face}", labels.face) };
            self.answer(&label, Field::Face(number, face), (left, y, width));
        }
        bottom + rows as f64 * LINE
    }

    /// A label, then a line to write on that is also a field.
    fn answer(&mut self, label: &str, field: Field, (left, y, width): (f64, f64, f64)) {
        self.text(label, left, y + 4.0, "Bold", 11.0);
        let start = left + width_of(label, 11.0) + 10.0;
        self.line(start, y, left + width);
        self.widget(field, (start, y + 1.0, left + width, y + LINE - 5.0), label, 0, PRINTED);
    }

    fn story(&mut self, labels: &Labels, number: usize, bottom: f64) -> f64 {
        let height = STORY_LINES as f64 * LINE;
        self.text(labels.story, MARGIN, bottom + height - LINE + 4.0, "Bold", 11.0);
        let start = MARGIN + width_of(labels.story, 11.0) + 10.0;
        let end = MARGIN + WIDTH;
        for line in 0..STORY_LINES {
            self.line(start, bottom + line as f64 * LINE, end);
        }
        let area = (start, bottom + 1.0, end, bottom + height - 5.0);
        self.widget(Field::Story(number), area, labels.story, MULTILINE, PRINTED);
        height
    }

    fn photo(&mut self, photo: &SheetPhoto, (left, bottom, width, height): (f64, f64, f64, f64)) {
        let size = (f64::from(photo.picture.width.max(1)), f64::from(photo.picture.height.max(1)));
        let scale = (width / size.0).min(height / size.1).max(0.0);
        let (wide, high) = (size.0 * scale, size.1 * scale);
        let (x, y) = (left + (width - wide) / 2.0, bottom + (height - high) / 2.0);
        self.draw(format_args!("q {wide:.2} 0 0 {high:.2} {x:.2} {y:.2} cm /Photo Do Q\n"));
        for (index, face) in photo.faces.iter().enumerate() {
            let center = (x + face.x * wide, y + (1.0 - face.y) * high);
            let radius = (face.width * wide).max(face.height * high) / 2.0;
            // White over black shows on every photo.
            self.circle(center, radius, "3 w 0 G", "S");
            self.circle(center, radius, "1.4 w 1 G", "S");
            let badge = (center.0, (center.1 - radius).max(y + 7.0));
            self.circle(badge, 7.5, "0 g", "f");
            let label = (index + 1).to_string();
            let start = badge.0 - width_of(&label, 9.0) / 2.0;
            self.draw(format_args!(
                "BT 1 g /Bold 9 Tf {start:.2} {:.2} Td ({label}) Tj ET 0 g\n",
                badge.1 - 3.2
            ));
        }
    }

    fn circle(&mut self, (x, y): (f64, f64), radius: f64, style: &str, paint: &str) {
        // Distance of the control points that makes four curves look like a circle.
        let pull = radius * 0.5523;
        self.draw(format_args!(
            "{style} {:.2} {y:.2} m {:.2} {:.2} {:.2} {:.2} {x:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {y:.2} c {:.2} {:.2} {:.2} {:.2} {x:.2} {:.2} c {:.2} {:.2} {:.2} {:.2} {:.2} {y:.2} c {paint}\n",
            x + radius,
            x + radius, y + pull, x + pull, y + radius, y + radius,
            x - pull, y + radius, x - radius, y + pull, x - radius,
            x - radius, y - pull, x - pull, y - radius, y - radius,
            x + pull, y - radius, x + radius, y - pull, x + radius,
        ));
    }

    fn line(&mut self, from: f64, y: f64, to: f64) {
        self.draw(format_args!("0.6 w 0.55 G {from:.2} {y:.2} m {to:.2} {y:.2} l S\n"));
    }

    fn text(&mut self, text: &str, x: f64, y: f64, font: &str, size: f64) {
        self.draw(format_args!("BT 0 g /{font} {size} Tf {x:.2} {y:.2} Td ("));
        for byte in windows_letters(text) {
            if matches!(byte, b'(' | b')' | b'\\') {
                self.content.push(b'\\');
            }
            self.content.push(byte);
        }
        self.content.extend_from_slice(b") Tj ET\n");
    }

    fn draw(&mut self, commands: std::fmt::Arguments) {
        let mut text = String::new();
        let _ = text.write_fmt(commands);
        self.content.extend_from_slice(text.as_bytes());
    }

    fn widget(&mut self, field: Field, area: (f64, f64, f64, f64), label: &str, kind: i64, shown: i64) {
        let side = Object::Real;
        self.widgets.push(dictionary! {
            "Type" => "Annot",
            "Subtype" => "Widget",
            "FT" => "Tx",
            "T" => text_string(&field.name()),
            "TU" => text_string(label),
            "Rect" => vec![side(area.0), side(area.1), side(area.2), side(area.3)],
            "DA" => Object::string_literal("/Helv 12 Tf 0 g"),
            "Ff" => kind,
            "F" => shown,
            "P" => self.page,
        });
    }
}

/// Close enough to place a word. The exact widths of the font would only matter for a paragraph.
fn width_of(text: &str, size: f64) -> f64 {
    text.chars()
        .map(|letter| match letter {
            ' ' | '\'' | '.' | ',' | ':' | 'i' | 'l' | 'j' | 't' | 'f' | 'r' | '/' => 0.31,
            'm' | 'w' | 'M' | 'W' => 0.86,
            letter if letter.is_uppercase() => 0.70,
            _ => 0.565,
        })
        .sum::<f64>()
        * size
}

fn fitting(text: &str, width: f64, size: f64) -> String {
    if width_of(text, size) <= width {
        return text.to_string();
    }
    let mut short: Vec<char> = text.chars().collect();
    while !short.is_empty() && width_of(&short.iter().collect::<String>(), size) > width - size {
        short.pop();
    }
    short.into_iter().chain(['…']).collect()
}

/// Windows-1252, the encoding of the fonts that every reader has.
fn windows_letters(text: &str) -> Vec<u8> {
    text.chars()
        .map(|letter| match letter {
            'Œ' => 0x8C,
            'œ' => 0x9C,
            'Š' => 0x8A,
            'š' => 0x9A,
            'Ž' => 0x8E,
            'ž' => 0x9E,
            '‘' => 0x91,
            '’' => 0x92,
            '“' => 0x93,
            '”' => 0x94,
            '–' => 0x96,
            '—' => 0x97,
            '…' => 0x85,
            letter => match u8::try_from(u32::from(letter)) {
                Ok(byte @ (0x20..=0x7E | 0xA0..=0xFF)) => byte,
                _ => b'?',
            },
        })
        .collect()
}

/// Reads the fields of a PDF that someone filled. Nothing for a file that is not one of ours.
pub fn read(bytes: &[u8]) -> Answers {
    let Ok(document) = Document::load_mem(bytes) else {
        return Answers::default();
    };
    let form = document.catalog().ok().and_then(|catalog| dictionary_in(&document, catalog, b"AcroForm"));
    let mut found = Vec::new();
    if let Some(form) = form {
        collect(&document, form, b"Fields", "", 0, &mut found);
    }
    Answers::collect(found)
}

fn dictionary_in<'a>(document: &'a Document, parent: &'a Dictionary, key: &[u8]) -> Option<&'a Dictionary> {
    let (_, object) = document.dereference(parent.get(key).ok()?).ok()?;
    object.as_dict().ok()
}

/// Apps can save a field inside another one, which holds the start of its name.
fn collect(
    document: &Document,
    parent: &Dictionary,
    children: &[u8],
    prefix: &str,
    depth: usize,
    found: &mut Vec<(Field, String)>,
) {
    const DEEPEST: usize = 8;
    let children = parent.get(children).ok().and_then(|children| document.dereference(children).ok());
    let children = children.and_then(|(_, children)| children.as_array().ok());
    for child in children.into_iter().flatten() {
        let Ok((_, Object::Dictionary(field))) = document.dereference(child) else {
            continue;
        };
        let text = |key: &[u8]| {
            let (_, value) = document.dereference(field.get(key).ok()?).ok()?;
            decode_text_string(value).ok()
        };
        let name = match text(b"T") {
            Some(own) if prefix.is_empty() => own,
            Some(own) => format!("{prefix}.{own}"),
            None => prefix.to_string(),
        };
        if let (Some(known), Some(value)) = (Field::named(&name), text(b"V")) {
            found.push((known, value.replace("\r\n", "\n").replace('\r', "\n")));
        }
        if depth < DEEPEST {
            collect(document, field, b"Kids", &name, depth + 1, found);
        }
    }
}
