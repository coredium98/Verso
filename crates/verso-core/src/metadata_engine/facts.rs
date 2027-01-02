//! A RAW photo and its sidecar can both answer the same question. The sidecar is right: it holds
//! what a person said after the camera made the photo.

use super::tags::*;

/// Tags that answer the same question. When the sidecar has one, the photo has no say.
const FACTS: &[&[&str]] = &[
    &[
        DATE_EXIF,
        DATE_CREATED_EXIF,
        DATE_SUBSEC,
        DATE_OFFSET,
        DATE_MODIFIED_EXIF,
        DATE_XMP_EXIF,
        DATE_XMP,
        DATE_IPTC,
        TIME_IPTC,
        DATE_VIDEO_APPLE,
        DATE_VIDEO,
    ],
    &[
        GPS_LAT, GPS_LAT_REF, GPS_LON, GPS_LON_REF, GPS_ALT, GPS_ALT_REF, GPS_XMP_LAT, GPS_XMP_LON,
        GPS_XMP_ALT,
    ],
    &["XMP-photoshop:City", "IPTC:City"],
    &["XMP-photoshop:State", "IPTC:Province-State"],
    &["XMP-photoshop:Country", "IPTC:Country-PrimaryLocationName"],
    &["XMP-iptcCore:Location", "IPTC:Sub-location"],
    &[CAPTION_XMP, CAPTION_IPTC, CAPTION_EXIF],
    &[PEOPLE],
    &[KEYWORDS_XMP, KEYWORDS_IPTC],
    &[REGIONS],
    &[RATING, RATING_EXIF, RATING_PERCENT_EXIF, RATING_PERCENT_XMP],
];

fn fact_of(tag: &str) -> &'static [&'static str] {
    FACTS.iter().find(|fact| fact.contains(&tag)).copied().unwrap_or(&[])
}

/// Every tag of a photo that can answer the same questions as `tags`.
pub fn related(tags: &[&str]) -> Vec<&'static str> {
    FACTS.iter().filter(|fact| tags.iter().any(|tag| fact.contains(tag))).copied().flatten().copied().collect()
}

/// What a photo says once its sidecar was read too.
pub fn overlay(embedded: &TagMap, sidecar: &TagMap) -> TagMap {
    let mut known = embedded.clone();
    let is_said = |tag: &&str| sidecar.get(*tag).is_some_and(|value| *value != TagValue::Absent);
    for fact in FACTS.iter().filter(|fact| fact.iter().any(|tag| is_said(&tag))) {
        for tag in *fact {
            let value = sidecar.get(*tag).cloned().unwrap_or(TagValue::Absent);
            known.insert(tag.to_string(), value);
        }
    }
    known
}

/// Removing something from the sidecar would show again what the photo says. The sidecar then
/// answers with an empty value.
pub fn answer_blanks(plan: &mut TagMap, embedded: &TagMap) {
    let is_known = |tag: &&str| embedded.get(*tag).is_some_and(|value| !is_blank(value));
    for (tag, value) in plan.iter_mut().filter(|(_, value)| is_blank(value)) {
        if tag != REGIONS && fact_of(tag).iter().any(|tag| is_known(&tag)) {
            let empty = if tag == RATING { "0" } else { "" };
            *value = TagValue::Text(empty.into());
        }
    }
}
