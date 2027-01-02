//! New files made from photos, and the files and folders that the person chooses. The originals
//! never change.

use super::request::Request;
use super::VersoDaemon;
use crate::inventory_export::{export_archival_inventory_rust, ArchivalInventoryResultDTO};
use crate::rules::{answer, Answer, AnswerSource, NewQuestionnaire, WrittenQuestionnaire};
use crate::safe_file::free_path;
use crate::scan_restoration::{
    preview_photo_restoration_rust, save_restored_photo_copy_rust, split_flatbed_scan_rust,
    SaveRestoredCopyResultDTO, SplitFlatbedScanResultDTO,
};
use crate::souvenir_pdf::{
    export_souvenir_book_pdf_rust, SouvenirBookPayloadDTO, SouvenirBookResultDTO,
};
use crate::thumbnails::open_upright;
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

const DEFAULT_STRENGTH: f64 = 0.75;

impl VersoDaemon {
    pub(super) fn export_command(&self, command: &str, request: Request) -> Option<Answer> {
        let file_path = || request.text("filePath");
        let strength =
            || request.0.get("strength").and_then(Value::as_f64).unwrap_or(DEFAULT_STRENGTH);
        Some(match command {
            "splitFlatbedScan" => {
                let split = || split_flatbed_scan_rust(&file_path(), &self.library, &self.rules.language());
                let parts = |made: &Result<SplitFlatbedScanResultDTO, String>| {
                    made.iter().flat_map(|made| &made.created_files).map(PathBuf::from).collect()
                };
                self.rules.making_copies(split, parts).and_then(answer)
            }
            "previewPhotoRestoration" => {
                preview_photo_restoration_rust(&file_path(), strength()).and_then(answer)
            }
            "saveRestoredPhotoCopy" => {
                let language = self.rules.language();
                let save =
                    || save_restored_photo_copy_rust(&file_path(), strength(), &self.library, &language);
                let copy = |made: &Result<SaveRestoredCopyResultDTO, String>| {
                    made.iter().map(|made| PathBuf::from(&made.output_path)).collect()
                };
                self.rules.making_copies(save, copy).and_then(|made| {
                    // It has its copy: it is not offered again. The copy matters more than this.
                    let _ = self.index().dismiss(&[format!("color_cast:{}", file_path())]);
                    answer(made)
                })
            }
            "saveCroppedCopy" => serde_json::from_value(request.0.clone())
                .map_err(|error| error.to_string())
                .and_then(|asked| answer(self.rules.save_cropped_copy(&asked)?)),
            "exportSouvenirBookPdf" => self.export_souvenir_book(request),
            "exportArchivalInventory" => self.export_inventory(request),
            "exportPhotosNormalized" => self.export_photos(request),
            "importContacts" => self.import_contacts(request),
            "createQuestionnaire" => self.create_questionnaire(request),
            "readQuestionnaire" => self.read_questionnaire(request),
            "chooseBackupFolder" => self.choose_backup_folder(request),
            "restoreEverything" => self.restore_everything(request),
            _ => return None,
        })
    }

    fn export_souvenir_book(&self, request: Request) -> Answer {
        let book: SouvenirBookPayloadDTO =
            serde_json::from_value(request.0.clone()).map_err(|error| error.to_string())?;
        let target = match &book.output_path {
            Some(path) if !path.is_empty() => Some(PathBuf::from(path)),
            Some(_) => ask_where_to_save_pdf(""),
            None => ask_where_to_save_pdf(&book.title),
        };
        let Some(target) = target else {
            return answer(SouvenirBookResultDTO {
                output_path: None,
                page_count: 0,
                photo_count: 0,
                cancelled: true,
            });
        };
        answer(export_souvenir_book_pdf_rust(&book, &target, &self.library)?)
    }

    fn export_inventory(&self, request: Request) -> Answer {
        let Some(folder) = requested_folder(request, "outputDirectory") else {
            return answer(ArchivalInventoryResultDTO {
                csv_path: None,
                json_path: None,
                photo_count: 0,
                cancelled: true,
            });
        };
        let rule_id = request.optional_text("ruleID");
        let is_wanted = |id: &str| rule_id.as_deref().is_none_or(|wanted| wanted == id);
        let folders: Vec<String> = self.rules.read(|state| {
            state.rules.iter().map(|rule| rule.id.clone()).filter(|id| is_wanted(id)).collect()
        });
        let subfolder = request.optional_text("relativeSubfolderPath");
        let mut items = Vec::new();
        let mut seen = HashSet::new();
        for folder in folders {
            let found = self.inspect_rule(&folder, subfolder.as_deref()).into_iter();
            items.extend(found.filter(|item| seen.insert(item.file_path.clone())));
        }
        answer(export_archival_inventory_rust(&items, &folder)?)
    }

    fn choose_backup_folder(&self, request: Request) -> Answer {
        match requested_folder(request, "folderPath") {
            Some(folder) => answer(self.rules.choose_backup_folder(&folder)?),
            None => answer(self.rules.backup_report()),
        }
    }

    fn restore_everything(&self, request: Request) -> Answer {
        match requested_folder(request, "folderPath") {
            Some(folder) => answer(self.rules.restore_everything(&folder)?),
            None => answer(self.rules.backup_report()),
        }
    }

    fn import_contacts(&self, request: Request) -> Answer {
        let sent = request.optional_text("filePath").map(PathBuf::from);
        let ask = || rfd::FileDialog::new().add_filter("vCard, CSV", &["vcf", "csv"]).pick_file();
        match sent.or_else(ask) {
            Some(file) => answer(self.rules.import_contacts(&file)?),
            None => answer(self.rules.contact_list()),
        }
    }

    fn create_questionnaire(&self, request: Request) -> Answer {
        let asked: NewQuestionnaire =
            serde_json::from_value(request.0.clone()).map_err(|error| error.to_string())?;
        match requested_folder(request, "folder") {
            Some(folder) => answer(self.rules.write_questionnaire(&asked, &folder)?),
            None => answer(WrittenQuestionnaire::default()),
        }
    }

    /// Without a text, a file or a code, the person chooses the file. Nothing when they cancel.
    fn read_questionnaire(&self, request: Request) -> Answer {
        let mut source: AnswerSource =
            serde_json::from_value(request.0.clone()).map_err(|error| error.to_string())?;
        if source.is_missing() {
            let dialog = rfd::FileDialog::new().add_filter("TXT, PDF, HTML", &["txt", "pdf", "html"]);
            source.file_path = dialog.pick_file();
            if source.is_missing() {
                return answer(());
            }
        }
        answer(self.rules.read_questionnaire(&source)?)
    }

    fn export_photos(&self, request: Request) -> Answer {
        let paths: Vec<PathBuf> = request.list("filePaths");
        let folder = if paths.is_empty() {
            None
        } else {
            requested_folder(request, "destinationDirectory")
        };
        let mut failures = Vec::new();
        if let Some(folder) = &folder {
            let _ = fs::create_dir_all(folder);
            let exports = paths.iter().map(|path| self.export_photo(path, folder, request));
            failures.extend(exports.filter_map(Result::err));
        }
        let exported_count = if folder.is_some() { paths.len() - failures.len() } else { 0 };
        Ok(json!({
            "exportedCount": exported_count,
            "failedCount": failures.len(),
            "destinationDirectory": folder.map(|folder| folder.to_string_lossy().into_owned()),
            "firstError": failures.first()
        }))
    }

    fn export_photo(&self, source: &Path, folder: &Path, request: Request) -> Result<(), String> {
        if !source.is_file() {
            return Err(format!("File not found: {}", source.display()));
        }
        let part = |text: Option<&std::ffi::OsStr>, default: &str| {
            text.and_then(|text| text.to_str()).unwrap_or(default).to_string()
        };
        let stem = part(source.file_stem(), "photo");
        let target = if request.text("format").eq_ignore_ascii_case("original") {
            let target = free_path(folder, &stem, &part(source.extension(), "jpg"));
            fs::copy(source, &target).map_err(|error| error.to_string())?;
            self.library.carry_sidecar(source, &target)?;
            target
        } else {
            let target = free_path(folder, &stem, "jpg");
            let max_dimension = request.number("maxDimensionPx").map(|max| max as u32);
            self.export_jpeg(source, &target, max_dimension)?;
            target
        };
        if request.flag("alignFilesystemDates") {
            self.library.align_file_date(&target)?;
        }
        Ok(())
    }

    fn export_jpeg(&self, source: &Path, target: &Path, max: Option<u32>) -> Result<(), String> {
        let mut picture = open_upright(source).ok_or("This photo format cannot be converted")?;
        if let Some(max) = max.filter(|max| *max >= 400) {
            if picture.width() > max || picture.height() > max {
                picture = picture.resize(max, max, image::imageops::FilterType::Lanczos3);
            }
        }
        self.library.save_jpeg_copy(source, &picture, target)
    }
}

/// The folder sent with the command, or the one that the person chooses now.
fn requested_folder(request: Request, key: &str) -> Option<PathBuf> {
    let sent = request.optional_text(key).map(PathBuf::from);
    sent.or_else(|| rfd::FileDialog::new().pick_folder())
}

fn ask_where_to_save_pdf(title: &str) -> Option<PathBuf> {
    let title = title.trim().replace(['/', '\\'], "-");
    let name = if title.is_empty() { "Album-Verso" } else { &title };
    let dialog = rfd::FileDialog::new().add_filter("PDF", &["pdf"]);
    dialog.set_file_name(format!("{name}.pdf")).save_file()
}
