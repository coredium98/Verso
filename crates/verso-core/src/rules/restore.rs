//! What comes back from the backup, as the interface shows it: photos, albums and settings.

use super::backup::BackupReport;
use super::find_photo::Wanted;
use super::model::{RecordKind, RenameRecord};
use super::{restore_settings, RuleBook};
use crate::backup::{date_of, Lost, Restored, Stop};
use crate::metadata::capture_date;
use crate::naming::{classify_media, same_name, MediaKind};
use crate::parallel;
use crate::same_picture::{is_exact, look_of};
use crate::sidecar;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// Photos of the backup that are not in the watched folders anymore.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LostPhotos {
    /// The latest first.
    pub moments: Vec<LostMoment>,
    /// Where the person can look by themselves.
    pub earlier_folder: Option<PathBuf>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LostMoment {
    pub id: String,
    /// The backup that noticed it, in local time. `None` since the latest backup.
    pub date: Option<String>,
    /// Photos that are perhaps already there, edited. The person compares them.
    pub is_uncertain: bool,
    pub count: usize,
    /// The first ones only.
    pub files: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct RestoreRequest {
    pub moments: Vec<String>,
}

/// The photos that are perhaps already there, whatever the date.
const UNCERTAIN: &str = "uncertain";

/// Opening more lost photos to compare them would take too long. So many of them left together, and
/// were not edited one by one.
const MAX_COMPARED: usize = 500;

const READERS: usize = 4;

/// Enough to recognize them.
const MAX_LISTED: usize = 200;

impl RuleBook {
    pub(super) fn lost_photos(&self) -> Result<LostPhotos, String> {
        let is_english = self.is_english();
        let mut moments: Vec<LostMoment> = Vec::new();
        for lost in self.find_lost()? {
            let id = moment_of(&lost);
            if moments.last().is_none_or(|moment| moment.id != id) {
                moments.push(LostMoment {
                    date: date_of(id),
                    is_uncertain: id == UNCERTAIN,
                    id: id.to_string(),
                    count: 0,
                    files: Vec::new(),
                });
            }
            if let Some(moment) = moments.last_mut() {
                moment.count += 1;
                if moment.files.len() < MAX_LISTED {
                    moment.files.push(present(&lost, is_english));
                }
            }
        }
        Ok(LostPhotos { moments, earlier_folder: self.backup.earlier_folder() })
    }

    /// Puts the photos of these moments back at their place, under the name they had when it is free.
    pub(super) fn restore_photos(&self, request: &RestoreRequest) -> Result<BackupReport, String> {
        let mut lost = self.find_lost()?;
        lost.retain(|lost| request.moments.iter().any(|id| id == moment_of(lost)));
        // Without this, Verso would number them like new photos.
        self.update(|state| {
            for lost in &lost {
                let (Some(folder), Some(name)) = (lost.target.parent(), lost.target.file_name()) else {
                    continue;
                };
                let rule = state.rule_for_folder(folder);
                let Some((id, relative)) = rule.map(|(rule, relative)| (rule.id.clone(), relative)) else {
                    continue;
                };
                if let Some(rule) = state.rule_mut(&id) {
                    rule.protect(&relative, [name.to_string_lossy().into_owned()]);
                }
            }
        });
        self.explain(self.backup.put_back(lost))
    }

    pub fn restore_everything(&self, folder: &Path) -> Result<BackupReport, String> {
        let name = if self.is_english() { "Restored Photos" } else { "Photos restaurées" };
        self.explain(self.backup.copy_everything_to(folder, name, &self.backup_sources()))
    }

    /// The uncertain ones are the last.
    fn find_lost(&self) -> Result<Vec<Lost>, String> {
        let renamed = self.read(|state| renamed(&state.recent_activity));
        let renamed_to = |path: &Path| {
            let places = renamed.get(path).into_iter().flatten();
            places.filter(|place| place.is_file()).cloned().collect()
        };
        let lost = self.backup.find_lost(&self.backup_sources(), renamed_to);
        let mut lost = lost.map_err(|problem| self.in_language(&problem))?;
        self.note_resemblances(&mut lost)?;
        lost.sort_by_key(|lost| lost.resembles.is_some());
        Ok(lost)
    }

    /// Another program can rename a photo, then change it. Nothing proves that it is the same one:
    /// the person decides.
    fn note_resemblances(&self, lost: &mut [Lost]) -> Result<(), String> {
        let is_photo = |path: &Path| {
            let name = path.file_name().unwrap_or_default().to_string_lossy();
            classify_media(&name) == MediaKind::Photo
        };
        let compared = lost.iter().enumerate();
        let compared = compared.filter(|(_, lost)| lost.resembles.is_none() && is_photo(&lost.copy));
        let compared: Vec<(usize, PathBuf)> =
            compared.take(MAX_COMPARED).map(|(index, lost)| (index, lost.copy.clone())).collect();
        let read = parallel::map(&compared, READERS, |(_, copy)| {
            let taken = capture_date(copy).filter(|date| is_exact(date));
            // The date is enough, and much faster to read.
            let look = if taken.is_none() { look_of(copy) } else { None };
            (taken, look)
        });
        let wanted: Vec<Wanted> = compared
            .iter()
            .zip(read)
            .map(|((_, copy), (taken, look))| {
                let name = copy.file_name().unwrap_or_default().to_string_lossy().into_owned();
                Wanted { name, taken, look }
            })
            .collect();
        for ((index, _), found) in compared.iter().zip(self.find_resembling(&wanted)?) {
            lost[*index].resembles = found;
        }
        // What belongs to a photo stays with it.
        let followed = lost.iter().filter(|lost| lost.resembles.is_some());
        let followed: HashMap<PathBuf, Option<PathBuf>> = followed
            .flat_map(|photo| {
                let companions = sidecar::companions(&photo.copy).into_iter();
                companions.map(|companion| (companion, photo.resembles.clone()))
            })
            .collect();
        for lost in lost {
            if let Some(resembles) = followed.get(&lost.copy) {
                lost.resembles.clone_from(resembles);
            }
        }
        Ok(())
    }
}

fn moment_of(lost: &Lost) -> &str {
    if lost.resembles.is_some() { UNCERTAIN } else { &lost.moment }
}

/// The place that a photo had, the name that it gets when that place is taken, and the photo that
/// it could be.
fn present(lost: &Lost, is_english: bool) -> String {
    let name = |path: &Path| path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let mut text = lost.key.clone();
    let target = name(&lost.target);
    if !same_name(&target, lost.key.rsplit('/').next().unwrap_or_default()) {
        text += &format!(" → {target}");
    }
    if let Some(other) = &lost.resembles {
        let folder = other.parent().map(name).unwrap_or_default();
        let other = format!("{folder}/{}", name(other));
        text += &if is_english {
            format!(" — looks like “{other}”")
        } else {
            format!(" — ressemble à « {other} »")
        };
    }
    text
}

/// Where the files that had a name are now. A camera uses its names again, so several files can have
/// had the same one.
pub(super) fn renamed(activity: &[RenameRecord]) -> HashMap<PathBuf, Vec<PathBuf>> {
    let mut names: HashMap<PathBuf, Vec<PathBuf>> = HashMap::new();
    let is_one_action = |a: &RenameRecord, b: &RenameRecord| a.batch_id.is_some() && a.batch_id == b.batch_id;
    // The oldest first. In one action, two photos can exchange their names.
    for action in activity.chunk_by(is_one_action).rev() {
        let followed: Vec<_> = action
            .iter()
            .map(|record| {
                let from = record.original_path();
                let mut earlier = names.remove(&from).unwrap_or_default();
                earlier.push(from);
                (record, earlier)
            })
            .collect();
        for (record, earlier) in followed {
            // A photo in the trash is lost.
            if record.kind != RecordKind::Trash {
                names.insert(record.current_path(), earlier);
            }
        }
    }
    let mut places: HashMap<PathBuf, Vec<PathBuf>> = HashMap::new();
    for (place, earlier) in names {
        for name in earlier {
            places.entry(name).or_default().push(place.clone());
        }
    }
    places
}

pub(super) fn describe(restored: &Restored, is_english: bool) -> String {
    if let Some(settings) = &restored.settings {
        return restore_settings::describe(settings, is_english);
    }
    let Restored { count, present_count, folder, .. } = restored;
    let mut text = match (folder.as_ref().map(|folder| folder.display()), is_english) {
        (None, true) => format!("Photos put back at their place: {count}."),
        (None, false) => format!("Photos remises à leur place : {count}."),
        (Some(folder), true) => format!("Files copied to “{folder}”: {count}."),
        (Some(folder), false) => format!("Fichiers copiés dans « {folder} » : {count}."),
    };
    if *present_count > 0 {
        text += &if is_english {
            format!(" Already there: {present_count}.")
        } else {
            format!(" Déjà là : {present_count}.")
        };
    }
    text
}

pub(super) fn restoration_stopped(stop: Stop, detail: &str, is_english: bool) -> String {
    let (english, french) = match stop {
        Stop::Cancelled => (
            "Restoration stopped. Start it again to bring back the others.",
            "Restauration arrêtée. Recommencez pour ramener les autres.",
        ),
        Stop::DiskFull => (
            "The restoration stopped: there is not enough space. Free some, then start again.",
            "La restauration s'est arrêtée : il n'y a pas assez d'espace. Libérez-en, puis recommencez.",
        ),
        Stop::Disconnected => (
            "The restoration stopped: a disk was disconnected. Connect it, then start again.",
            "La restauration s'est arrêtée : un disque a été débranché. Branchez-le, puis recommencez.",
        ),
        Stop::Failed if is_english => return format!("The restoration could not finish: {detail}"),
        Stop::Failed => return format!("La restauration n'a pas pu se terminer : {detail}"),
    };
    if is_english { english } else { french }.to_string()
}

