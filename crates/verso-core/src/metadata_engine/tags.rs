//! Translation between a Verso metadata patch and the exact tags stored in a file.

use super::error::{EditError, ErrorCode};
use crate::crop::{Area, Framing};
use crate::calendar::is_day;
use crate::metadata::{is_written_date, FaceRegion, GPSCoordinate, MediaMetadataDTO, MediaMetadataPatch};
use crate::suggestions::TypedDate;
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

pub const DATE_EXIF: &str = "ExifIFD:DateTimeOriginal";
pub const DATE_CREATED_EXIF: &str = "ExifIFD:CreateDate";
pub const DATE_MODIFIED_EXIF: &str = "IFD0:ModifyDate";
pub const DATE_SUBSEC: &str = "ExifIFD:SubSecTimeOriginal";
pub const DATE_OFFSET: &str = "ExifIFD:OffsetTimeOriginal";
pub const DATE_XMP_EXIF: &str = "XMP-exif:DateTimeOriginal";
pub const DATE_XMP: &str = "XMP-photoshop:DateCreated";
/// When an Apple device filmed a video.
pub const DATE_VIDEO_APPLE: &str = "Keys:CreationDate";
/// When another camera filmed it, or when a program made the file.
pub const DATE_VIDEO: &str = "QuickTime:CreateDate";
pub const DATE_IPTC: &str = "IPTC:DateCreated";
pub const TIME_IPTC: &str = "IPTC:TimeCreated";
pub const GPS_LAT: &str = "GPS:GPSLatitude";
pub const GPS_LAT_REF: &str = "GPS:GPSLatitudeRef";
pub const GPS_LON: &str = "GPS:GPSLongitude";
pub const GPS_LON_REF: &str = "GPS:GPSLongitudeRef";
pub const GPS_ALT: &str = "GPS:GPSAltitude";
pub const GPS_ALT_REF: &str = "GPS:GPSAltitudeRef";
pub const GPS_XMP_LAT: &str = "XMP-exif:GPSLatitude";
pub const GPS_XMP_LON: &str = "XMP-exif:GPSLongitude";
pub const GPS_XMP_ALT: &str = "XMP-exif:GPSAltitude";
pub const CAPTION_XMP: &str = "XMP-dc:Description-x-default";
pub const CAPTION_EXIF: &str = "IFD0:ImageDescription";
pub const CAPTION_IPTC: &str = "IPTC:Caption-Abstract";
pub const PEOPLE: &str = "XMP-iptcExt:PersonInImage";
pub const KEYWORDS_XMP: &str = "XMP-dc:Subject";
pub const KEYWORDS_IPTC: &str = "IPTC:Keywords";
pub const REGIONS: &str = "XMP-mwg-rs:RegionInfo";
/// The stars that photo programs share: 1 to 5, 0 without a rating and -1 for a rejected photo.
pub const RATING: &str = "XMP-xmp:Rating";
/// Older places for the stars. They are kept in step when a photo has them, and never added.
pub const RATING_EXIF: &str = "IFD0:Rating";
pub const RATING_PERCENT_EXIF: &str = "IFD0:RatingPercent";
pub const RATING_PERCENT_XMP: &str = "XMP-microsoft:RatingPercent";
/// The percentages of 1 to 5 stars.
const STAR_PERCENTS: [u8; 5] = [1, 25, 50, 75, 99];
/// Two face boxes closer than this share of their size are the same face.
const DUPLICATE_FACE_OVERLAP: f64 = 0.35;
/// What other programs locate in a photo. These places are wrong once it is cropped.
const PLACED_BY_OTHERS: [&str; 7] = [
    "XMP-MP:RegionInfoMP",
    "XMP-crs:HasCrop",
    "XMP-crs:CropTop",
    "XMP-crs:CropLeft",
    "XMP-crs:CropBottom",
    "XMP-crs:CropRight",
    "XMP-crs:CropAngle",
];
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
    /// An `.xmp` file.
    pub const SIDECAR: Self = Self { exif: false, iptc: false, heif: false };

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
    if changes_date(patch) {
        tags.extend([DATE_XMP, DATE_XMP_EXIF]);
        if support.exif {
            tags.extend([DATE_EXIF, DATE_SUBSEC, DATE_OFFSET]);
        }
        if support.iptc {
            tags.extend([DATE_IPTC, TIME_IPTC]);
        }
    }
    if patch.gps.is_some() || patch.removes_position {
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
    if patch.caption.is_some() || !patch.added_captions.is_empty() || changes_date(patch) {
        tags.push(CAPTION_XMP);
        if support.exif {
            tags.push(CAPTION_EXIF);
        }
        if support.iptc {
            tags.push(CAPTION_IPTC);
        }
    }
    if patch.rating.is_some() {
        tags.extend([RATING, RATING_PERCENT_XMP]);
        if support.exif {
            tags.extend([RATING_EXIF, RATING_PERCENT_EXIF]);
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

fn changes_date(patch: &MediaMetadataPatch) -> bool {
    patch.removes_date || patch.exif_date_string.as_deref().is_some_and(|date| !date.trim().is_empty())
}

fn touches_people(patch: &MediaMetadataPatch) -> bool {
    patch.people.is_some() || !patch.added_people.is_empty() || patch.person_change.is_some() || patch.face_regions.is_some() || patch.added_face_regions.is_some()
}

/// Faces after the edit, or `None` when the patch does not touch them.
fn resulting_faces(
    patch: &MediaMetadataPatch,
    before: &TagMap,
    previous_people: &[String],
) -> Option<Vec<FaceRegion>> {
    let mut faces = patch.face_regions.clone().unwrap_or_else(|| face_regions_in(before));
    let mut is_changed = patch.face_regions.is_some() || patch.added_face_regions.is_some();
    if let (Some(people), None) = (&patch.people, &patch.face_regions) {
        // A person who was taken out of the photo is not under a face either.
        let is_in = |people: &[String], name: &str| people.iter().any(|person| same_name(person, name));
        for face in &mut faces {
            if is_in(previous_people, &face.name) && !is_in(people, &face.name) {
                face.name.clear();
                is_changed = true;
            }
        }
    }
    if let Some(change) = &patch.person_change {
        for face in faces.iter_mut().filter(|face| same_name(&face.name, &change.from)) {
            face.name.clone_from(&change.to);
            is_changed = true;
        }
    }
    if !is_changed {
        return None;
    }
    for added in patch.added_face_regions.iter().flatten() {
        match faces.iter_mut().find(|face| same_place(face, added)) {
            Some(existing) => existing.name = added.name.clone(),
            None => faces.push(added.clone()),
        }
    }
    Some(faces)
}

/// Caption after the edit, or `None` when it stays as it is.
fn resulting_caption(patch: &MediaMetadataPatch, before: &TagMap) -> Option<String> {
    if patch.added_captions.is_empty() && !changes_date(patch) {
        return patch.caption.clone();
    }
    let (kept, mut caption) = match &patch.caption {
        Some(written) => (written.trim().to_string(), written.trim().to_string()),
        None => {
            let mut photo = MediaMetadataDTO::default();
            describe(before, &mut photo);
            let kept = photo.caption.unwrap_or_default().trim().to_string();
            let date = photo.capture_date_raw.filter(|_| changes_date(patch));
            let caption = without_note(&kept, date.as_deref(), &patch.added_captions);
            (kept, caption)
        }
    };
    for added in patch.added_captions.iter().map(|text| text.trim()) {
        if !caption.contains(added) {
            let separator = if caption.is_empty() { "" } else { "\n" };
            caption = format!("{caption}{separator}{added}");
        }
    }
    if caption == kept { patch.caption.clone() } else { Some(caption) }
}

/// "Été 1974" says something false once the date is another one.
fn without_note(caption: &str, earlier_date: Option<&str>, added: &[String]) -> String {
    let Some(date) = earlier_date else { return caption.to_string() };
    let is_outdated = |line: &str| TypedDate::is_note_of(line, date) && !added.iter().any(|text| text == line);
    caption.split('\n').filter(|line| !is_outdated(line)).collect::<Vec<_>>().join("\n")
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
    DATE_XMP_EXIF,
    DATE_XMP,
    DATE_VIDEO_APPLE,
    DATE_VIDEO,
    "IFD0:Make",
    "IFD0:Model",
    "Keys:Make",
    "Keys:Model",
    "UserData:Make",
    "UserData:Model",
    "Keys:AndroidVersion",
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
    RATING,
    RATING_EXIF,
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

    // The other dates say when a print was scanned, or when a program saved the file.
    let date = |names: &[&str]| {
        names.iter().filter_map(|name| tag_text(tags, name)).find(|date| is_written_date(date))
    };
    dto.camera_make = first(&["IFD0:Make", "Keys:Make", "UserData:Make"]);
    dto.camera_model = first(&["IFD0:Model", "Keys:Model", "UserData:Model"]);
    let is_from_camera = || dto.camera_make.is_some() || first(&["Keys:AndroidVersion"]).is_some();
    // The other dates say when a print was scanned, or when a program saved the file. An old film
    // that was digitized has no camera.
    let filmed = || date(&[DATE_VIDEO_APPLE]).or_else(|| date(&[DATE_VIDEO]).filter(|_| is_from_camera()));
    dto.capture_date_raw = date(&[DATE_EXIF, DATE_XMP_EXIF, DATE_XMP])
        .map(str::to_string)
        // A film also gives its time zone.
        .or_else(|| filmed().map(|date| date.get(..19).unwrap_or(date).to_string()));
    dto.city = first(&["XMP-photoshop:City", "IPTC:City"]);
    dto.state = first(&["XMP-photoshop:State", "IPTC:Province-State"]);
    dto.country = first(&["XMP-photoshop:Country", "IPTC:Country-PrimaryLocationName"]);
    dto.sublocation = first(&["XMP-iptcCore:Location", "IPTC:Sub-location"]);
    dto.caption = first(&[CAPTION_XMP, CAPTION_IPTC, CAPTION_EXIF]);
    dto.rating = number(RATING)
        .or_else(|| number(RATING_EXIF))
        .map(f64::round)
        .filter(|stars| (1.0..=5.0).contains(stars))
        .map(|stars| stars as u8);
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

/// The change that gives another photo the same details.
pub fn as_patch(tags: &TagMap) -> MediaMetadataPatch {
    let mut found = MediaMetadataDTO::default();
    describe(tags, &mut found);
    // XMP also accepts a year alone, or a time zone after the date.
    let date = found.capture_date_raw.as_deref().and_then(|date| date.trim().get(..19));
    MediaMetadataPatch {
        exif_date_string: date.filter(|date| split_exif_date(date).is_ok()).map(String::from),
        gps: found.gps,
        city: found.city,
        state: found.state,
        country: found.country,
        sublocation: found.sublocation,
        caption: found.caption,
        rating: found.rating,
        people: Some(found.people),
        face_regions: Some(found.face_regions),
        ..Default::default()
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

    if patch.removes_date {
        let in_exif = [DATE_EXIF, DATE_SUBSEC, DATE_OFFSET].into_iter().filter(|_| support.exif);
        let in_iptc = [DATE_IPTC, TIME_IPTC].into_iter().filter(|_| support.iptc);
        for tag in [DATE_XMP, DATE_XMP_EXIF].into_iter().chain(in_exif).chain(in_iptc) {
            set(tag, TagValue::Absent);
        }
    } else if let Some(date) = patch.exif_date_string.as_deref().map(str::trim) {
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
    } else if patch.removes_position {
        let in_exif = [GPS_LAT, GPS_LAT_REF, GPS_LON, GPS_LON_REF, GPS_ALT, GPS_ALT_REF];
        let in_exif = in_exif.into_iter().filter(|_| support.exif);
        for tag in [GPS_XMP_LAT, GPS_XMP_LON, GPS_XMP_ALT].into_iter().chain(in_exif) {
            set(tag, TagValue::Absent);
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

    if let Some(caption) = &resulting_caption(patch, before) {
        set(CAPTION_XMP, text(caption));
        if support.exif {
            set(CAPTION_EXIF, text(caption));
        }
        if support.iptc {
            set(CAPTION_IPTC, text(caption));
        }
    }

    if let Some(stars) = patch.rating {
        if stars > 5 {
            return Err(invalid("A rating goes from 0 to 5 stars"));
        }
        let written = |value: u8| match stars {
            0 => TagValue::Absent,
            _ => TagValue::Text(value.to_string()),
        };
        let percent = STAR_PERCENTS[usize::from(stars.max(1)) - 1];
        set(RATING, written(stars));
        let older =
            [(RATING_EXIF, stars), (RATING_PERCENT_EXIF, percent), (RATING_PERCENT_XMP, percent)];
        for (tag, value) in older {
            if before.get(tag).is_some_and(|current| *current != TagValue::Absent) {
                set(tag, written(value));
            }
        }
    }

    if touches_people(patch) {
        let previous = people_in(before);
        let mut people = match &patch.people {
            Some(list) => unique_names(list.iter().map(String::as_str)),
            None => previous.clone(),
        };
        if let Some(change) = &patch.person_change {
            for person in people.iter_mut().filter(|person| same_name(person, &change.from)) {
                person.clone_from(&change.to);
            }
        }
        people = unique_names(people.iter().chain(&patch.added_people).map(String::as_str));
        if let Some(regions) = resulting_faces(patch, before, &previous) {
            // A face that gets another name was someone else: the earlier name leaves with it.
            if patch.people.is_none() {
                let is_under_a_face = |faces: &[FaceRegion], name: &str| faces.iter().any(|face| same_name(&face.name, name));
                let faces_before = face_regions_in(before);
                people.retain(|name| !is_under_a_face(&faces_before, name) || is_under_a_face(&regions, name));
            }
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
        vec![ORIENTATION_HEIF, ORIENTATION_EXIF, ORIENTATION_XMP, REGIONS]
    } else {
        vec![ORIENTATION_EXIF, ORIENTATION_XMP, REGIONS]
    }
}

/// True for a change that only turned a photo, with the faces in it.
pub fn is_rotation(changed: &TagMap) -> bool {
    let tags = [ORIENTATION_HEIF, ORIENTATION_EXIF, ORIENTATION_XMP];
    changed.keys().any(|tag| tags.contains(&tag.as_str()))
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
    if let Some(TagValue::Struct(info)) = before.get(REGIONS).filter(|_| quarter_turns > 0) {
        plan.insert(REGIONS.into(), TagValue::Struct(turned_regions(info, quarter_turns)));
    }
    Ok(plan)
}

/// Places describe the picture the way it is shown, so they turn with it.
fn turned_regions(info: &Value, quarter_turns: i64) -> Value {
    let mut info = info.clone();
    let swap = |sides: &mut Value| {
        let (width, height) = (sides["W"].clone(), sides["H"].clone());
        (sides["W"], sides["H"]) = (height, width);
    };
    for _ in 0..quarter_turns {
        for region in info.get_mut("RegionList").and_then(Value::as_array_mut).into_iter().flatten() {
            let Some(area) = region.get_mut("Area") else { continue };
            let side = |key: &str| plain_text(area.get(key)?).parse::<f64>().ok();
            let (Some(x), Some(y)) = (side("X"), side("Y")) else { continue };
            area["X"] = json!(coordinate(1.0 - y));
            area["Y"] = json!(coordinate(x));
            // A point has no sides.
            if area.get("W").is_some() && area.get("H").is_some() {
                swap(area);
            }
        }
        if let Some(size) = info.get_mut("AppliedToDimensions").filter(|size| size.is_object()) {
            swap(size);
        }
    }
    info
}

/// ExifTool arguments that assign every value of `plan`.
pub fn assignment_arguments(plan: &TagMap) -> Vec<String> {
    let mut args = Vec::with_capacity(plan.len());
    for (tag, value) in plan {
        match value {
            TagValue::Absent => args.push(format!("-{tag}=")),
            // Without `^`, an empty value removes the tag.
            TagValue::Text(value) if value.is_empty() && tag.starts_with("XMP-") => {
                args.push(format!("-{tag}^="))
            }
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
    if is_blank(value) { TagValue::Absent } else { value.clone() }
}

pub fn is_blank(value: &TagValue) -> bool {
    match value {
        TagValue::Absent => true,
        TagValue::Text(text) => text.trim().is_empty(),
        TagValue::List(items) => items.iter().all(|item| item.trim().is_empty()),
        TagValue::Struct(_) => false,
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

/// People recorded in a file. An ordinary keyword, like "beach", is not one of them.
pub fn people_in(tags: &TagMap) -> Vec<String> {
    unique_names(tag_list(tags, PEOPLE).iter().map(String::as_str))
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

/// Tags that must be read before [`plan_framing`].
pub fn tags_for_framing(support: ContainerSupport) -> Vec<&'static str> {
    let people = MediaMetadataPatch { people: Some(Vec::new()), ..Default::default() };
    let mut tags = tags_for_patch(&people, support);
    tags.extend(PLACED_BY_OTHERS);
    tags
}

/// Moves the faces with the picture that shows them. A person whose face was cut off is no longer
/// in the copy.
pub fn plan_framing(
    framing: &Framing,
    before: &TagMap,
    support: ContainerSupport,
) -> Result<TagMap, EditError> {
    let absent = PLACED_BY_OTHERS.map(|tag| (tag.to_string(), TagValue::Absent));
    let mut plan = TagMap::from(absent);
    let Some(TagValue::Struct(info)) = before.get(REGIONS) else {
        return Ok(plan);
    };
    let regions = info.get("RegionList").and_then(Value::as_array).into_iter().flatten();
    let (kept, lost): (Vec<_>, Vec<_>) =
        regions.map(|region| (region, moved_region(region, framing))).partition(|(_, moved)| moved.is_some());
    let name_of = |region: &Value| region.get("Name").map(plain_text).unwrap_or_default();
    let is_shown = |name: &str| kept.iter().any(|(region, _)| same_name(&name_of(region), name));
    let lost: Vec<String> = lost
        .iter()
        .map(|(region, _)| name_of(region))
        .filter(|name| !name.is_empty() && !is_shown(name))
        .collect();
    if !lost.is_empty() {
        let mut people = people_in(before);
        people.retain(|name| !lost.iter().any(|lost| same_name(lost, name)));
        let patch = MediaMetadataPatch { people: Some(people), ..Default::default() };
        plan.extend(plan_patch(&patch, before, support)?);
    }
    let regions: Vec<Value> = kept.into_iter().filter_map(|(_, moved)| moved).collect();
    let info = json!({
        "RegionList": regions,
        "AppliedToDimensions": {
            "W": framing.width.to_string(),
            "H": framing.height.to_string(),
            "Unit": "pixel",
        },
    });
    let is_empty = info["RegionList"].as_array().is_some_and(Vec::is_empty);
    plan.insert(REGIONS.into(), if is_empty { TagValue::Absent } else { TagValue::Struct(info) });
    Ok(plan)
}

fn moved_region(region: &Value, framing: &Framing) -> Option<Value> {
    let area = region.get("Area")?;
    let side = |key: &str| plain_text(area.get(key)?).parse::<f64>().ok();
    let place = Area { x: side("X")?, y: side("Y")?, width: side("W")?, height: side("H")? };
    let place = framing.place(place)?;
    let mut region = region.clone();
    let sides = [("X", place.x), ("Y", place.y), ("W", place.width), ("H", place.height)];
    for (key, value) in sides {
        region["Area"][key] = json!(coordinate(value));
    }
    Some(region)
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
    let number = |range: std::ops::Range<usize>| day.get(range).and_then(|part| part.parse::<u32>().ok()).unwrap_or(0);
    let is_real = || is_day(number(0..4) as i32, number(5..7), number(8..10));
    if shape(day, [4, 2, 2]) && shape(time, [2, 2, 2]) && is_real() {
        Ok((day.to_string(), time.to_string()))
    } else {
        Err(invalid(format!("Unsupported capture date: {date}")))
    }
}
