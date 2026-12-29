//! The key of a questionnaire: enough to recognize its photos on another computer. It says how
//! they are named and what they look like, never in which folder they are.

use super::{Question, MAX_FACES, MAX_PHOTOS};
use crate::metadata::FaceRegion;
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

#[derive(Serialize, Deserialize)]
struct KeptPhoto {
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    taken: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    look: Option<u64>,
    /// Center, width and height.
    #[serde(default)]
    faces: Vec<[f64; 4]>,
}

pub fn write(photos: &[Question]) -> String {
    let short = |number: f64| (number * 10_000.0).round() / 10_000.0;
    let keep = |photo: &Question| KeptPhoto {
        name: photo.path.file_name().unwrap_or_default().to_string_lossy().into_owned(),
        taken: photo.taken.clone(),
        look: photo.look,
        faces: photo.faces.iter().map(|f| [f.x, f.y, f.width, f.height].map(short)).collect(),
    };
    let photos: Vec<KeptPhoto> = photos.iter().map(keep).collect();
    STANDARD.encode(serde_json::to_vec(&photos).unwrap_or_default())
}

/// The photos behind a key. Their path is only a name until they are found. Someone else can have
/// changed the file, so everything is checked.
pub fn read(key: &str) -> Option<Vec<Question>> {
    let photos: Vec<KeptPhoto> = serde_json::from_slice(&STANDARD.decode(key).ok()?).ok()?;
    if photos.is_empty() || photos.len() > MAX_PHOTOS {
        return None;
    }
    let question = |(index, photo): (usize, KeptPhoto)| {
        let is_inside = |side: &f64| (0.0..=1.0).contains(side);
        if photo.faces.len() > MAX_FACES || !photo.faces.iter().flatten().all(is_inside) {
            return None;
        }
        let region = |(position, [x, y, width, height]): (usize, [f64; 4])| FaceRegion {
            id: format!("photo{index}#{position}"),
            name: String::new(),
            x,
            y,
            width,
            height,
            source: "questionnaire".into(),
        };
        Some(Question {
            path: PathBuf::from(Path::new(&photo.name).file_name()?),
            taken: photo.taken,
            look: photo.look,
            faces: photo.faces.into_iter().enumerate().map(region).collect(),
        })
    };
    photos.into_iter().enumerate().map(question).collect()
}
