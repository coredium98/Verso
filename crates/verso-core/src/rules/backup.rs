//! The second copy of the watched folders, as the interface shows it.

use super::model::RecordKind;
use super::{now_ms, Problem, RuleBook};
use crate::backup::{
    date_of, BackupStatus, Job, Lost, Missing, News, Options, Outcome, Progress, Reason, Restored,
    Source, Stop,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupReport {
    pub folder: Option<PathBuf>,
    pub is_connected: bool,
    #[serde(flatten)]
    pub options: Options,
    /// Present while a run is going on.
    pub progress: Option<Progress>,
    /// The end of the latest run that was not stopped.
    pub completed_at: Option<String>,
    pub safe_count: usize,
    pub notices: Vec<Notice>,
    /// The disk has copies that can be brought back.
    pub has_copies: bool,
    /// What the latest restoration did, in the language of the person.
    pub restored: Option<String>,
}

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
pub struct LostMoment {
    pub id: String,
    /// The backup that noticed it, in local time. `None` since the latest backup.
    pub date: Option<String>,
    pub count: usize,
    /// The first ones only.
    pub files: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct RestoreRequest {
    pub moments: Vec<String>,
}

/// Enough to recognize them.
const MAX_LISTED: usize = 200;

/// Something that the person should know, in their language.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Notice {
    pub text: String,
    pub files: Vec<String>,
}

impl RuleBook {
    fn backup_sources(&self) -> Vec<Source> {
        self.read(|state| {
            let rules = state.rules.iter();
            rules.map(|rule| Source { id: rule.id.clone(), folder: rule.root().into() }).collect()
        })
    }

    fn is_english(&self) -> bool {
        self.read(|state| state.ui_language == "en")
    }

    pub fn backup_report(&self) -> BackupReport {
        let status = self.backup.status(&self.backup_sources());
        let notices = notices(&status, self.is_english());
        BackupReport {
            folder: status.folder,
            is_connected: status.is_connected,
            options: status.options,
            progress: status.progress,
            completed_at: status.completed_at,
            safe_count: status.last.map_or(0, |last| last.safe_count),
            notices,
            has_copies: status.has_copies,
            restored: status.restored.map(|restored| describe(&restored, self.is_english())),
        }
    }

    pub fn choose_backup_folder(&self, folder: &Path) -> Result<BackupReport, String> {
        self.explain(self.backup.choose(folder, &self.backup_sources()))
    }

    /// Paused folders are copied too: a pause only stops the renaming.
    pub(super) fn start_backup(&self, checks_everything: bool) -> Result<BackupReport, String> {
        self.run_backup(checks_everything, false)
    }

    pub(super) fn set_backup_options(&self, options: Options) -> Result<BackupReport, String> {
        self.explain(self.backup.set_options(options))
    }

    /// Starts a backup when it is time. True when the person has something new to read.
    pub fn back_up_if_due(&self) -> bool {
        let news = self.backup.take_news(now_ms());
        self.report_any(news.as_ref().map(|news| match news {
            News::NeedsAttention => Problem::BackupNeedsAttention,
            News::TooOld => Problem::BackupTooOld,
        }));
        if self.backup.is_due(now_ms()) {
            if let Err(error) = self.run_backup(false, true) {
                eprintln!("The automatic backup did not start: {error}");
            }
        }
        news.is_some()
    }

    /// The person wants to eject a disk. An automatic backup continues when the disk comes back.
    pub(super) fn release_backup_disk(&self, disk: &Path) {
        if self.backup_report().folder.is_some_and(|folder| folder.starts_with(disk)) {
            self.backup.stop();
        }
    }

    fn run_backup(&self, checks_everything: bool, is_automatic: bool) -> Result<BackupReport, String> {
        let settings = self.read(|state| serde_json::to_vec_pretty(state));
        let job = Job {
            sources: self.backup_sources(),
            settings: settings.map_err(|error| error.to_string())?,
            language: self.read(|state| state.ui_language.clone()),
            checks_everything,
            is_automatic,
        };
        self.explain(self.backup.start(job))
    }

    pub(super) fn lost_photos(&self) -> Result<LostPhotos, String> {
        let mut moments: Vec<LostMoment> = Vec::new();
        for lost in self.find_lost()? {
            if moments.last().is_none_or(|moment| moment.id != lost.moment) {
                moments.push(LostMoment {
                    date: date_of(&lost.moment),
                    id: lost.moment,
                    count: 0,
                    files: Vec::new(),
                });
            }
            if let Some(moment) = moments.last_mut() {
                moment.count += 1;
                if moment.files.len() < MAX_LISTED {
                    moment.files.push(lost.key);
                }
            }
        }
        Ok(LostPhotos { moments, earlier_folder: self.backup.earlier_folder() })
    }

    /// Puts the photos of these moments back at their place, under the name they had.
    pub(super) fn restore_photos(&self, request: &RestoreRequest) -> Result<BackupReport, String> {
        let mut lost = self.find_lost()?;
        lost.retain(|lost| request.moments.contains(&lost.moment));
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

    fn find_lost(&self) -> Result<Vec<Lost>, String> {
        let mut renamed: HashMap<PathBuf, PathBuf> = HashMap::new();
        self.read(|state| {
            // The latest first. A photo in the trash is lost.
            let records = state.recent_activity.iter();
            for record in records.filter(|record| record.kind != RecordKind::Trash) {
                renamed.entry(record.original_path()).or_insert_with(|| record.current_path());
            }
        });
        let was_renamed = |path: &Path| {
            let next = |path: &&PathBuf| renamed.get(*path);
            // Two photos can have exchanged their names.
            std::iter::successors(renamed.get(path), next).take(100).any(|path| path.exists())
        };
        let lost = self.backup.find_lost(&self.backup_sources(), was_renamed);
        lost.map_err(|problem| self.in_language(&problem))
    }

    pub(super) fn stop_backup(&self) -> BackupReport {
        self.backup.stop();
        self.backup_report()
    }

    fn explain(&self, done: Result<(), Problem>) -> Result<BackupReport, String> {
        done.map(|()| self.backup_report()).map_err(|problem| self.in_language(&problem))
    }
}

fn notices(status: &BackupStatus, is_english: bool) -> Vec<Notice> {
    let say = |english: String, french: String| if is_english { english } else { french };
    let mut notices = Vec::new();
    let mut add = |text: String, files: Vec<String>| notices.push(Notice { text, files });
    if status.is_same_disk {
        let text = say(
            "This copy is on the same disk as your photos. If the disk fails, both are lost.".into(),
            "Cette copie est sur le même disque que vos photos. Si ce disque tombe en panne, les deux sont perdues.".into(),
        );
        add(text, Vec::new());
    }
    if let Some(restored) = status.restored.as_ref().filter(|_| status.progress.is_none()) {
        if let Some(stop) = restored.stop {
            add(restoration_stopped(stop, &restored.stop_detail, is_english), Vec::new());
        }
        if restored.missing_count > 0 {
            let count = restored.missing_count;
            let files = restored.missing.iter().map(|missing| explain_missing(missing, is_english));
            let text = say(format!("Not restored: {count}"), format!("Non restaurées : {count}"));
            add(text, files.collect());
        }
    }
    let Some(last) = status.last.as_ref().filter(|_| status.progress.is_none()) else {
        return notices;
    };
    if let Some(stop) = last.stop {
        add(stopped(stop, last, is_english), Vec::new());
    }
    if last.missing_count > 0 {
        let count = last.missing_count;
        let files = last.missing.iter().map(|missing| explain_missing(missing, is_english));
        let text = say(format!("Not copied: {count}"), format!("Non copiés : {count}"));
        add(text, files.collect());
    }
    if last.suspect_count > 0 {
        let count = last.suspect_count;
        let files = last.suspects.iter().map(|path| path.display().to_string());
        let text = say(
            format!("Photos that may be damaged: {count}. Their content changed, but not their date. The backup keeps what they were before, with the earlier versions."),
            format!("Photos peut-être abîmées : {count}. Leur contenu a changé, mais pas leur date. La sauvegarde garde ce qu'elles étaient avant, dans les anciennes versions."),
        );
        add(text, files.collect());
    }
    if last.repaired_count > 0 {
        let count = last.repaired_count;
        let text = say(
            format!("Damaged copies made again: {count}. If this happens often, change the backup disk."),
            format!("Copies abîmées, refaites : {count}. Si cela arrive souvent, changez de disque de sauvegarde."),
        );
        add(text, Vec::new());
    }
    notices
}

fn stopped(stop: Stop, last: &Outcome, is_english: bool) -> String {
    let detail = &last.stop_detail;
    let (english, french) = match stop {
        Stop::Cancelled => (
            "Stopped. The next backup continues from there.",
            "Arrêtée. La prochaine sauvegarde continuera à partir de là.",
        ),
        Stop::DiskFull => (
            "The backup disk is full. Free some space, then start again.",
            "Le disque de sauvegarde est plein. Libérez de l'espace, puis recommencez.",
        ),
        Stop::Disconnected => (
            "The disk was disconnected. Connect it, then start again.",
            "Le disque a été débranché. Branchez-le, puis recommencez.",
        ),
        Stop::Failed if is_english => return format!("The backup could not finish: {detail}"),
        Stop::Failed => return format!("La sauvegarde n'a pas pu se terminer : {detail}"),
    };
    if is_english { english } else { french }.to_string()
}

fn describe(restored: &Restored, is_english: bool) -> String {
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

fn restoration_stopped(stop: Stop, detail: &str, is_english: bool) -> String {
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

fn explain_missing(missing: &Missing, is_english: bool) -> String {
    let (english, french) = match missing.reason {
        Reason::OnlyInCloud => ("only in the cloud", "seulement dans le nuage"),
        Reason::FolderMissing => ("folder not found", "dossier introuvable"),
        Reason::FolderUnreadable => ("folder that cannot be read", "dossier impossible à lire"),
        Reason::ChangedMeanwhile => ("changed during the copy", "modifié pendant la copie"),
        Reason::NotCopied => ("not copied", "non copié"),
        Reason::Damaged => ("damaged copy", "copie abîmée"),
    };
    let reason = if is_english { english } else { french };
    let detail = Some(&missing.detail).filter(|detail| !detail.is_empty());
    let detail = detail.map(|detail| format!(" ({detail})")).unwrap_or_default();
    format!("{} — {reason}{detail}", missing.path.display())
}
