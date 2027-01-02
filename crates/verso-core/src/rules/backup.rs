//! The second copy of the watched folders, as the interface shows it.

use super::restore::{describe, restoration_stopped};
use super::{now_ms, Problem, RuleBook};
use crate::backup::{
    BackupStatus, Job, Missing, News, Options, Outcome, Progress, Reason, Source, Stop,
};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupReport {
    pub folder: Option<PathBuf>,
    /// No copy is kept here, and the person did not say that there is one elsewhere.
    pub is_missing: bool,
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

/// Something that the person should know, in their language.
#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Notice {
    pub text: String,
    pub files: Vec<String>,
}

impl RuleBook {
    pub(super) fn backup_sources(&self) -> Vec<Source> {
        self.read(|state| {
            let rules = state.rules.iter();
            rules.map(|rule| Source { id: rule.id.clone(), folder: rule.root().into() }).collect()
        })
    }

    pub(super) fn is_english(&self) -> bool {
        self.read(|state| state.ui_language == "en")
    }

    pub fn backup_report(&self) -> BackupReport {
        let status = self.backup.status(&self.backup_sources());
        let notices = notices(&status, self.is_english());
        let has_other_copy = || self.library.index.dismissed().is_ok_and(|keys| keys.contains("backup"));
        BackupReport {
            is_missing: status.folder.is_none() && !has_other_copy(),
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

    pub(super) fn stop_backup(&self) -> BackupReport {
        self.backup.stop();
        self.backup_report()
    }

    pub(super) fn explain(&self, done: Result<(), Problem>) -> Result<BackupReport, String> {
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

fn explain_missing(missing: &Missing, is_english: bool) -> String {
    let (english, french) = match missing.reason {
        Reason::OnlyInCloud => ("only in the cloud", "seulement dans le nuage"),
        Reason::FolderMissing => ("folder not found", "dossier introuvable"),
        Reason::FolderUnreadable => ("folder that cannot be read", "dossier impossible à lire"),
        Reason::ChangedMeanwhile => ("changed during the copy", "modifié pendant la copie"),
        Reason::NotCopied => ("not copied", "non copié"),
        Reason::Shortcut => ("shortcut, not the photo itself", "raccourci, pas la photo elle-même"),
        Reason::Damaged => ("damaged copy", "copie abîmée"),
    };
    let reason = if is_english { english } else { french };
    let detail = Some(&missing.detail).filter(|detail| !detail.is_empty());
    let detail = detail.map(|detail| format!(" ({detail})")).unwrap_or_default();
    format!("{} — {reason}{detail}", missing.path.display())
}
