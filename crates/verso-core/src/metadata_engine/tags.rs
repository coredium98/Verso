//! Translation between a Verso metadata patch and the exact tags stored in a file.

use super::error::{EditError, ErrorCode};
use crate::metadata::{FaceRegion, GPSCoordinate, MediaMetadataDTO, MediaMetadataPatch};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

/// Value of one tag. `Absent` is explicit, so undo can remove a tag that did not exist before.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", content = "value", rename_all = "camelCase")]
pub enum TagValue {
    Absent,
    Text(String),
    List(Vec<String>),
    Struct(Value),
}

pub type TagMap = BTreeMap<String, TagValue>;

const DATE_EXIF: &str = "ExifIFD:DateTimeOriginal";
const DATE_SUBSEC: &str = "ExifIFD:SubSecTimeOriginal";
const DATE_OFFSET: &str = "ExifIFD:OffsetTimeOriginal";
const DATE_XMP_EXIF: &str = "XMP-exif:DateTimeOriginal";
const DATE_XMP: &str = "XMP-photoshop:DateCreated";
const DATE_IPTC: &str = "IPTC:DateCreated";
const TIME_IPTC: &str = "IPTC:TimeCreated";
const GPS_LAT: &str = "GPS:GPSLatitude";
const GPS_LAT_REF: &str = "GPS:GPSLatitudeRef";
const GPS_LON: &str = "GPS:GPSLongitude";
const GPS_LON_REF: &str = "GPS:GPSLongitudeRef";
const GPS_ALT: &str = "GPS:GPSAltitude";
const GPS_ALT_REF: &str = "GPS:GPSAltitudeRef";
const GPS_XMP_LAT: &str = "XMP-exif:GPSLatitude";
const GPS_XMP_LON: &str = "XMP-exif:GPSLongitude";
const GPS_XMP_ALT: &str = "XMP-exif:GPSAltitude";
const CAPTION_XMP: &str = "XMP-dc:Description-x-default";
const CAPTION_EXIF: &str = "IFD0:ImageDescription";
const CAPTION_IPTC: &str = "IPTC:Caption-Abstract";
const PEOPLE: &str = "XMP-iptcExt:PersonInImage";
const KEYWORDS_XMP: &str = "XMP-dc:Subject";
const KEYWORDS_IPTC: &str = "IPTC:Keywords";
const REGIONS: &str = "XMP-mwg-rs:RegionInfo";
/// Two face boxes closer than this share of their size are the same face.
const DUPLICATE_FACE_OVERLAP: f64 = 0.35;
const IPTC_CHARSET: &str = "IPTC:CodedCharacterSet";
/// ISO 2022 escape sequence that declares UTF-8.
const IPTC_UTF8: &str = "\u{1b}%G";
const IMAGE_SIZE: &str = "Composite:ImageSize";
const ORIENTATION_EXIF: &str = "IFD0:Orientation";
const ORIENTATION_XMP: &str = "XMP-tiff:Orientation";
const ORIENTATION_HEIF: &str = "QuickTime:Rotation";

/// Metadata blocks a container can hold.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ContainerSupport {
    pub exif: bool,
    pub iptc: bool,
    pub heif: bool,
}

impl ContainerSupport {
    pub fn for_extension(extension: &str) -> Self {
        match extension.to_ascii_lowercase().as_str() {
            "heic" | "heif" | "hif" | "avif" => Self {
                exif: true,
                iptc: false,
                heif: true,
            },
            "png" | "webp" | "jxl" => Self {
                exif: true,
                iptc: false,
                heif: false,
            },
            "mp4" | "mov" | "m4v" | "avi" | "mkv" | "webm" | "gif" => Self {
                exif: false,
                iptc: false,
                heif: false,
            },
            _ => Self {
                exif: true,
                iptc: true,
                heif: false,
            },
        }
    }
}

/// Tags that must be read before `patch` is applied, both to plan the write and to undo it.
pub fn tags_for_patch(patch: &MediaMetadataPatch, support: ContainerSupport) -> Vec<&'static str> {
    let mut tags = Vec::new();
    if patch
        .exif_date_string
        .as_deref()
        .is_some_and(|d| !d.trim().is_empty())
    {
        tags.extend([DATE_XMP, DATE_XMP_EXIF]);
        if support.exif {
            tags.extend([DATE_EXIF, DATE_SUBSEC, DATE_OFFSET]);
        }
        if support.iptc {
            tags.extend([DATE_IPTC, TIME_IPTC]);
        }
    }
    if patch.gps.is_some() {
        tags.extend([GPS_XMP_LAT, GPS_XMP_LON, GPS_XMP_ALT]);
        if support.exif {
            tags.extend([
                GPS_LAT,
                GPS_LAT_REF,
                GPS_LON,
                GPS_LON_REF,
                GPS_ALT,
                GPS_ALT_REF,
            ]);
        }
    }
    for (value, xmp, iptc) in place_fields(patch) {
        if value.is_some() {
            tags.push(xmp);
            if support.iptc {
                tags.push(iptc);
            }
        }
    }
    if patch.caption.is_some() {
        tags.push(CAPTION_XMP);
        if support.exif {
            tags.push(CAPTION_EXIF);
        }
        if support.iptc {
            tags.push(CAPTION_IPTC);
        }
    }
    if touches_people(patch) {
        tags.extend([PEOPLE, KEYWORDS_XMP, REGIONS]);
        if support.iptc {
            tags.push(KEYWORDS_IPTC);
        }
    }
    if support.iptc && tags.iter().any(|tag| tag.starts_with("IPTC:")) {
        tags.push(IPTC_CHARSET);
    }
    tags
}

fn touches_people(patch: &MediaMetadataPatch) -> bool {
    patch.people.is_some() || patch.face_regions.is_some() || patch.added_face_regions.is_some()
}

/// Faces after the edit, or `None` when the patch does not touch them.
fn resulting_faces(patch: &MediaMetadataPatch, before: &TagMap) -> Option<Vec<FaceRegion>> {
    if patch.face_regions.is_none() && patch.added_face_regions.is_none() {
        return None;
    }
    let mut faces = patch
        .face_regions
        .clone()
        .unwrap_or_else(|| face_regions_in(before));
    for added in patch.added_face_regions.iter().flatten() {
        match faces.iter_mut().find(|face| same_place(face, added)) {
            Some(existing) => existing.name = added.name.clone(),
            None => faces.push(added.clone()),
        }
    }
    Some(faces)
}

fn same_place(a: &FaceRegion, b: &FaceRegion) -> bool {
    (a.x - b.x).abs() < (a.width + b.width) * DUPLICATE_FACE_OVERLAP
        && (a.y - b.y).abs() < (a.height + b.height) * DUPLICATE_FACE_OVERLAP
}

fn place_fields(patch: &MediaMetadataPatch) -> [(&Option<String>, &'static str, &'static str); 4] {
    [
        (&patch.city, "XMP-photoshop:City", "IPTC:City"),
        (&patch.state, "XMP-photoshop:State", "IPTC:Province-State"),
        (
            &patch.country,
            "XMP-photoshop:Country",
            "IPTC:Country-PrimaryLocationName",
        ),
        (
            &patch.sublocation,
            "XMP-iptcCore:Location",
            "IPTC:Sub-location",
        ),
    ]
}

/// Tags that describe a photo to the user, in the order in which they are preferred.
pub const DETAIL_TAGS: &[&str] = &[
    DATE_EXIF,
    "ExifIFD:CreateDate",
    DATE_XMP_EXIF,
    DATE_XMP,
    "IFD0:ModifyDate",
    "IFD0:Make",
    "IFD0:Model",
    GPS_LAT,
    GPS_LAT_REF,
    GPS_LON,
    GPS_LON_REF,
    GPS_ALT,
    GPS_ALT_REF,
    GPS_XMP_LAT,
    GPS_XMP_LON,
    GPS_XMP_ALT,
    "XMP-photoshop:City",
    "IPTC:City",
    "XMP-photoshop:State",
    "IPTC:Province-State",
    "XMP-photoshop:Country",
    "IPTC:Country-PrimaryLocationName",
    "XMP-iptcCore:Location",
    "IPTC:Sub-location",
    CAPTION_XMP,
    CAPTION_IPTC,
    CAPTION_EXIF,
    PEOPLE,
    KEYWORDS_XMP,
    KEYWORDS_IPTC,
    REGIONS,
    IMAGE_SIZE,
];

/// Fills the descriptive fields of `dto` from the tags of its file.
pub fn describe(tags: &TagMap, dto: &mut MediaMetadataDTO) {
    let first = |names: &[&str]| {
        names
            .iter()
            .filter_map(|name| tag_text(tags, name))
            .find(|value| !value.trim().is_empty())
            .map(str::to_string)
    };
    let number = |name: &str| tag_text(tags, name).and_then(|value| value.parse::<f64>().ok());

    dto.capture_date_raw = first(&[
        DATE_EXIF,
        "ExifIFD:CreateDate",
        DATE_XMP_EXIF,
        DATE_XMP,
        "IFD0:ModifyDate",
    ]);
    dto.camera_make = first(&["IFD0:Make"]);
    dto.camera_model = first(&["IFD0:Model"]);
    dto.city = first(&["XMP-photoshop:City", "IPTC:City"]);
    dto.state = first(&["XMP-photoshop:State", "IPTC:Province-State"]);
    dto.country = first(&["XMP-photoshop:Country", "IPTC:Country-PrimaryLocationName"]);
    dto.sublocation = first(&["XMP-iptcCore:Location", "IPTC:Sub-location"]);
    dto.caption = first(&[CAPTION_XMP, CAPTION_IPTC, CAPTION_EXIF]);
    dto.people = people_in(tags);
    dto.face_regions = face_regions_in(tags);

    let signed = |value: &str, reference: &str, negative: &str| {
        let is_negative = tag_text(tags, reference).is_some_and(|r| r.starts_with(negative));
        number(value).map(|v| if is_negative { -v.abs() } else { v })
    };
    dto.gps = match (
        signed(GPS_LAT, GPS_LAT_REF, "S"),
        signed(GPS_LON, GPS_LON_REF, "W"),
    ) {
        (Some(latitude), Some(longitude)) => Some(GPSCoordinate {
            latitude,
            longitude,
            altitude: signed(GPS_ALT, GPS_ALT_REF, "1"),
        }),
        _ => number(GPS_XMP_LAT)
            .zip(number(GPS_XMP_LON))
            .map(|(latitude, longitude)| GPSCoordinate {
                latitude,
                longitude,
                altitude: number(GPS_XMP_ALT),
            }),
    };
    if let Some((width, height)) = tag_text(tags, IMAGE_SIZE).and_then(|s| s.split_once(' ')) {
        dto.pixel_width = width.parse().ok().or(dto.pixel_width);
        dto.pixel_height = height.parse().ok().or(dto.pixel_height);
    }
}

/// Computes the final value of every touched tag from the values currently in the file.
pub fn plan_patch(
    patch: &MediaMetadataPatch,
    before: &TagMap,
    support: ContainerSupport,
) -> Result<TagMap, EditError> {
    let mut plan = TagMap::new();
    let mut set = |tag: &str, value: TagValue| {
        plan.insert(tag.to_string(), value);
    };

    if let Some(date) = patch.exif_date_string.as_deref().map(str::trim) {
        if !date.is_empty() {
            let (day, time) = split_exif_date(date)?;
            set(DATE_XMP, TagValue::Text(format!("{day} {time}")));
            if support.exif {
                set(DATE_EXIF, TagValue::Text(format!("{day} {time}")));
                // These describe the previous date and would silently shift the new one.
                set(DATE_SUBSEC, TagValue::Absent);
                set(DATE_OFFSET, TagValue::Absent);
                set(DATE_XMP_EXIF, TagValue::Absent);
            } else {
                set(DATE_XMP_EXIF, TagValue::Text(format!("{day} {time}")));
            }
            if support.iptc {
                set(DATE_IPTC, TagValue::Text(day));
                set(TIME_IPTC, TagValue::Text(time));
            }
        }
    }

    if let Some(gps) = &patch.gps {
        if !(-90.0..=90.0).contains(&gps.latitude) || !(-180.0..=180.0).contains(&gps.longitude) {
            return Err(invalid("GPS coordinates are out of range"));
        }
        let altitude = gps.altitude.filter(|a| a.is_finite());
        if support.exif {
            set(GPS_LAT, number(gps.latitude.abs()));
            set(
                GPS_LAT_REF,
                text(if gps.latitude < 0.0 { "S" } else { "N" }),
            );
            set(GPS_LON, number(gps.longitude.abs()));
            set(
                GPS_LON_REF,
                text(if gps.longitude < 0.0 { "W" } else { "E" }),
            );
            set(
                GPS_ALT,
                altitude.map_or(TagValue::Absent, |a| number(a.abs())),
            );
            set(
                GPS_ALT_REF,
                altitude.map_or(TagValue::Absent, |a| text(if a < 0.0 { "1" } else { "0" })),
            );
            set(GPS_XMP_LAT, TagValue::Absent);
            set(GPS_XMP_LON, TagValue::Absent);
            set(GPS_XMP_ALT, TagValue::Absent);
        } else {
            set(GPS_XMP_LAT, number(gps.latitude));
            set(GPS_XMP_LON, number(gps.longitude));
            set(GPS_XMP_ALT, altitude.map_or(TagValue::Absent, number));
        }
    }

    for (value, xmp, iptc) in place_fields(patch) {
        if let Some(value) = value {
            set(xmp, text(value));
            if support.iptc {
                set(iptc, text(value));
            }
        }
    }

    if let Some(caption) = &patch.caption {
        set(CAPTION_XMP, text(caption));
        if support.exif {
            set(CAPTION_EXIF, text(caption));
        }
        if support.iptc {
            set(CAPTION_IPTC, text(caption));
        }
    }

    if touches_people(patch) {
        let previous = people_in(before);
        let mut people = match &patch.people {
            Some(list) => unique_names(list.iter().map(String::as_str)),
            None => previous.clone(),
        };
        if let Some(regions) = resulting_faces(patch, before) {
            people = unique_names(
                people
                    .iter()
                    .map(String::as_str)
                    .chain(regions.iter().map(|r| r.name.as_str())),
            );
            set(REGIONS, merge_regions(&regions, before.get(REGIONS)));
        }
        set(PEOPLE, list(people.clone()));
        set(
            KEYWORDS_XMP,
            list(merge_keywords(before.get(KEYWORDS_XMP), &previous, &people)),
        );
        if support.iptc {
            set(
                KEYWORDS_IPTC,
                list(merge_keywords(
                    before.get(KEYWORDS_IPTC),
                    &previous,
                    &people,
                )),
            );
        }
    }

    // Declare UTF-8 only when Verso creates the IPTC block: changing the declaration of an
    // existing block would garble the accents of values Verso does not rewrite.
    let writes_iptc = plan
        .iter()
        .any(|(tag, value)| tag.starts_with("IPTC:") && *value != TagValue::Absent);
    let had_iptc = before
        .iter()
        .any(|(tag, value)| tag.starts_with("IPTC:") && *value != TagValue::Absent);
    if writes_iptc && !had_iptc {
        plan.insert(IPTC_CHARSET.to_string(), text(IPTC_UTF8));
    }
    Ok(plan)
}

pub fn rotation_tags(support: ContainerSupport) -> Vec<&'static str> {
    if support.heif {
        vec![ORIENTATION_HEIF, ORIENTATION_EXIF, ORIENTATION_XMP]
    } else {
        vec![ORIENTATION_EXIF, ORIENTATION_XMP]
    }
}

/// Rotates by changing the orientation tag only, so the compressed picture is never touched.
pub fn plan_rotation(
    degrees_clockwise: i64,
    before: &TagMap,
    support: ContainerSupport,
) -> Result<TagMap, EditError> {
    let quarter_turns = degrees_clockwise.rem_euclid(360) / 90;
    if degrees_clockwise % 90 != 0 {
        return Err(invalid("Rotation must be a multiple of 90 degrees"));
    }
    if !support.exif {
        return Err(EditError::new(
            ErrorCode::RotationUnsupported,
            "This file type has no orientation tag",
        ));
    }
    let mut plan = TagMap::new();
    if support.heif {
        // HEIF stores counter-clockwise quarter turns in the container; viewers ignore EXIF.
        let Some(current) = tag_text(before, ORIENTATION_HEIF).and_then(|v| v.parse::<i64>().ok())
        else {
            return Err(EditError::new(
                ErrorCode::RotationUnsupported,
                "This HEIC file has no rotation property",
            ));
        };
        let next = (current - quarter_turns).rem_euclid(4);
        plan.insert(ORIENTATION_HEIF.into(), text(&next.to_string()));
        if tag_text(before, ORIENTATION_EXIF).is_some() {
            let exif = ["1", "8", "3", "6"][next as usize];
            plan.insert(ORIENTATION_EXIF.into(), text(exif));
        }
    } else {
        let mut orientation = tag_text(before, ORIENTATION_EXIF)
            .and_then(|v| v.parse::<u8>().ok())
            .filter(|v| (1..=8).contains(v))
            .unwrap_or(1);
        for _ in 0..quarter_turns {
            orientation = match orientation {
                1 => 6,
                6 => 3,
                3 => 8,
                8 => 1,
                2 => 7,
                7 => 4,
                4 => 5,
                _ => 2,
            };
        }
        plan.insert(ORIENTATION_EXIF.into(), text(&orientation.to_string()));
    }
    if tag_text(before, ORIENTATION_XMP).is_some() {
        plan.insert(ORIENTATION_XMP.into(), TagValue::Absent);
    }
    Ok(plan)
}

/// ExifTool arguments that assign every value of `plan`.
pub fn assignment_arguments(plan: &TagMap) -> Vec<String> {
    let mut args = Vec::with_capacity(plan.len());
    for (tag, value) in plan {
        match value {
            TagValue::Absent => args.push(format!("-{tag}=")),
            TagValue::Text(value) => args.push(format!("-{tag}={value}")),
            TagValue::List(values) if values.is_empty() => args.push(format!("-{tag}=")),
            TagValue::List(values) => {
                args.extend(values.iter().map(|value| format!("-{tag}={value}")))
            }
            TagValue::Struct(value) => args.push(format!("-{tag}={}", serialize_struct(value))),
        }
    }
    args
}

/// ExifTool writes the default language as `-x-default` but reads and reports it without suffix.
pub fn reading_name(tag: &str) -> &str {
    tag.trim_end_matches("-x-default")
}

/// Converts one file object from ExifTool's JSON output, adding `Absent` for missing tags.
pub fn parse_tags(object: &Value, requested: &[&str]) -> TagMap {
    requested
        .iter()
        .map(|tag| {
            let value = match object.get(reading_name(tag)) {
                None | Some(Value::Null) => TagValue::Absent,
                Some(Value::Array(items)) => TagValue::List(items.iter().map(plain_text).collect()),
                Some(value @ Value::Object(_)) => TagValue::Struct(value.clone()),
                Some(value) if is_list_tag(tag) => TagValue::List(vec![plain_text(value)]),
                Some(value) => TagValue::Text(plain_text(value)),
            };
            (tag.to_string(), value)
        })
        .collect()
}

/// Compares values as stored, tolerating rational rounding and the length limits of legacy IPTC.
pub fn values_match(tag: &str, expected: &TagValue, actual: &TagValue) -> bool {
    match (normalized(expected), normalized(actual)) {
        (TagValue::Text(a), TagValue::Text(b)) => texts_match(tag, &a, &b),
        (TagValue::List(a), TagValue::List(b)) => {
            a.len() == b.len() && a.iter().zip(&b).all(|(x, y)| texts_match(tag, x, y))
        }
        (TagValue::Struct(a), TagValue::Struct(b)) => structs_match(&a, &b),
        (a, b) => a == b,
    }
}

fn normalized(value: &TagValue) -> TagValue {
    match value {
        TagValue::Text(text) if text.trim().is_empty() => TagValue::Absent,
        TagValue::List(items) if items.is_empty() => TagValue::Absent,
        other => other.clone(),
    }
}

fn texts_match(tag: &str, expected: &str, actual: &str) -> bool {
    let (expected, actual) = (expected.trim(), actual.trim());
    if expected == actual {
        return true;
    }
    if tag.starts_with("GPS:") || tag.starts_with("XMP-exif:GPS") {
        if let (Ok(a), Ok(b)) = (expected.parse::<f64>(), actual.parse::<f64>()) {
            return (a - b).abs() < 1e-5;
        }
    }
    if tag == TIME_IPTC {
        return actual.starts_with(expected);
    }
    // IPTC fields have fixed maximum lengths. XMP always carries the complete text.
    tag.starts_with("IPTC:") && !actual.is_empty() && {
        let kept: String = actual.trim_end_matches('\u{FFFD}').to_string();
        expected.starts_with(&kept) || !expected.is_ascii()
    }
}

fn structs_match(expected: &Value, actual: &Value) -> bool {
    match (expected, actual) {
        (Value::Object(a), Value::Object(b)) => {
            a.len() == b.len()
                && a.iter()
                    .all(|(key, value)| b.get(key).is_some_and(|other| structs_match(value, other)))
        }
        (Value::Array(a), Value::Array(b)) => {
            a.len() == b.len() && a.iter().zip(b).all(|(x, y)| structs_match(x, y))
        }
        (a, b) => {
            let (a, b) = (plain_text(a), plain_text(b));
            a == b
                || matches!((a.parse::<f64>(), b.parse::<f64>()), (Ok(x), Ok(y)) if (x - y).abs() < 1e-5)
        }
    }
}

fn is_list_tag(tag: &str) -> bool {
    matches!(tag, PEOPLE | KEYWORDS_XMP | KEYWORDS_IPTC)
}

fn plain_text(value: &Value) -> String {
    match value {
        Value::String(text) => text.clone(),
        other => other.to_string(),
    }
}

fn text(value: &str) -> TagValue {
    if value.trim().is_empty() {
        TagValue::Absent
    } else {
        TagValue::Text(value.to_string())
    }
}

fn number(value: f64) -> TagValue {
    TagValue::Text(format!("{value}"))
}

fn list(values: Vec<String>) -> TagValue {
    if values.is_empty() {
        TagValue::Absent
    } else {
        TagValue::List(values)
    }
}

pub fn tag_text<'a>(tags: &'a TagMap, tag: &str) -> Option<&'a str> {
    match tags.get(tag) {
        Some(TagValue::Text(value)) => Some(value),
        _ => None,
    }
}

fn tag_list<'a>(tags: &'a TagMap, tag: &str) -> &'a [String] {
    match tags.get(tag) {
        Some(TagValue::List(values)) => values,
        _ => &[],
    }
}

/// Named or unnamed faces stored as MWG regions. Coordinates are the centre of each face.
pub fn face_regions_in(tags: &TagMap) -> Vec<FaceRegion> {
    let Some(TagValue::Struct(info)) = tags.get(REGIONS) else {
        return Vec::new();
    };
    let regions = info.get("RegionList").and_then(Value::as_array);
    regions
        .into_iter()
        .flatten()
        .enumerate()
        .filter(|(_, region)| {
            let kind = region.get("Type").and_then(Value::as_str);
            kind.is_none_or(|kind| kind == "Face")
        })
        .filter_map(|(index, region)| {
            let area = region.get("Area")?;
            let coordinate = |key: &str| plain_text(area.get(key)?).parse::<f64>().ok();
            Some(FaceRegion {
                id: format!("xmp-{}", index + 1),
                name: region.get("Name").map(plain_text).unwrap_or_default(),
                x: coordinate("X")?,
                y: coordinate("Y")?,
                width: coordinate("W")?,
                height: coordinate("H")?,
                source: "xmp".into(),
            })
        })
        .collect()
}

/// People recorded in a file. Files written by earlier versions only stored them as keywords.
pub fn people_in(tags: &TagMap) -> Vec<String> {
    let people = tag_list(tags, PEOPLE);
    let source = if !people.is_empty() {
        people
    } else if !tag_list(tags, KEYWORDS_IPTC).is_empty() {
        tag_list(tags, KEYWORDS_IPTC)
    } else {
        tag_list(tags, KEYWORDS_XMP)
    };
    unique_names(source.iter().map(String::as_str))
}

fn unique_names<'a>(names: impl Iterator<Item = &'a str>) -> Vec<String> {
    let mut unique: Vec<String> = Vec::new();
    for name in names.map(str::trim).filter(|name| !name.is_empty()) {
        if !unique.iter().any(|kept| same_name(kept, name)) {
            unique.push(name.to_string());
        }
    }
    unique
}

fn same_name(a: &str, b: &str) -> bool {
    a.to_lowercase() == b.to_lowercase()
}

/// Keeps every keyword that is not a person Verso is replacing.
fn merge_keywords(
    current: Option<&TagValue>,
    previous_people: &[String],
    people: &[String],
) -> Vec<String> {
    let existing: &[String] = match current {
        Some(TagValue::List(values)) => values,
        _ => &[],
    };
    let kept = existing
        .iter()
        .filter(|word| !previous_people.iter().any(|person| same_name(person, word)));
    unique_names(kept.chain(people).map(String::as_str))
}

/// Replaces the face regions and keeps the others (pets, focus points, bar codes).
fn merge_regions(faces: &[FaceRegion], current: Option<&TagValue>) -> TagValue {
    let current = match current {
        Some(TagValue::Struct(value)) => Some(value),
        _ => None,
    };
    let mut regions: Vec<Value> = faces
        .iter()
        .map(|face| {
            let mut region = json!({
                "Area": {
                    "X": coordinate(face.x),
                    "Y": coordinate(face.y),
                    "W": coordinate(face.width),
                    "H": coordinate(face.height),
                    "Unit": "normalized",
                },
                "Type": "Face",
            });
            let name = face.name.trim();
            if !name.is_empty() {
                region["Name"] = json!(name);
            }
            region
        })
        .collect();
    if let Some(Value::Array(existing)) = current.and_then(|info| info.get("RegionList")) {
        regions.extend(
            existing
                .iter()
                .filter(|region| {
                    let kind = region.get("Type").and_then(Value::as_str);
                    kind.is_some_and(|kind| kind != "Face")
                })
                .cloned(),
        );
    }
    if regions.is_empty() {
        return TagValue::Absent;
    }
    let mut info = json!({ "RegionList": regions });
    if let Some(dimensions) = current.and_then(|info| info.get("AppliedToDimensions")) {
        info["AppliedToDimensions"] = dimensions.clone();
    }
    TagValue::Struct(info)
}

fn coordinate(value: f64) -> String {
    format!("{value:.5}")
}

/// Serializes to ExifTool's structure syntax, where `|` escapes the reserved characters.
fn serialize_struct(value: &Value) -> String {
    match value {
        Value::Object(fields) => {
            let inner: Vec<String> = fields
                .iter()
                .map(|(key, value)| format!("{key}={}", serialize_struct(value)))
                .collect();
            format!("{{{}}}", inner.join(","))
        }
        Value::Array(items) => {
            let inner: Vec<String> = items.iter().map(serialize_struct).collect();
            format!("[{}]", inner.join(","))
        }
        other => {
            let mut escaped = String::new();
            for (index, ch) in plain_text(other).chars().enumerate() {
                let leading_space = index == 0 && ch.is_whitespace();
                if matches!(ch, '|' | ',' | '{' | '}' | '[' | ']') || leading_space {
                    escaped.push('|');
                }
                escaped.push(ch);
            }
            escaped
        }
    }
}

fn invalid(detail: impl Into<String>) -> EditError {
    EditError::new(ErrorCode::InvalidValue, detail)
}

fn split_exif_date(date: &str) -> Result<(String, String), EditError> {
    let (day, time) = date.split_once(' ').unwrap_or((date, "12:00:00"));
    let shape = |text: &str, widths: [usize; 3]| {
        let parts: Vec<&str> = text.split(':').collect();
        parts.len() == 3
            && parts.iter().zip(widths).all(|(part, width)| {
                part.len() == width && part.bytes().all(|b| b.is_ascii_digit())
            })
    };
    if shape(day, [4, 2, 2]) && shape(time, [2, 2, 2]) {
        Ok((day.to_string(), time.to_string()))
    } else {
        Err(invalid(format!("Unsupported capture date: {date}")))
    }
}
