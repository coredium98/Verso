//! File choosers, the clipboard and other programs, for the Windows app. The Mac app answers these
//! commands itself, and offers what is refused here.

use super::request::Request;
use super::VersoDaemon;
use crate::naming::RuleTargetMode;
use crate::open_with;
use crate::places::search_places;
use crate::rules::{answer, Answer};
use serde_json::{json, Value};
use std::process::Command;
use std::sync::Arc;

impl VersoDaemon {
    pub(super) fn system_command(
        self: &Arc<Self>,
        command: &str,
        request: Request,
    ) -> Option<Answer> {
        Some(match command {
            "ping" => Ok(json!({ "ok": true, "runtime": "tauri-rust" })),
            "setWindowTitle" | "openPrivacySettings" => Ok(json!({ "ok": true })),
            "pickAndAddFolder" => self.pick_and_add_folders(request),
            "reauthorizeFolder" => {
                if let Some(folder) = rfd::FileDialog::new().pick_folder() {
                    self.rules.relocate_folder(&request.text("ruleID"), &folder);
                }
                answer(self.rules.snapshot())
            }
            "quickLookMedia" => {
                open_file(&request.text("filePath"));
                Ok(json!({ "ok": true }))
            }
            "listPhotoApps" => answer(open_with::apps_for(&request.list("filePaths"))),
            "openPhotosWith" => {
                let app = request.optional_text("appID");
                open_with::open(&request.list("filePaths"), app.as_deref())
                    .map(|()| json!({ "ok": true }))
            }
            "revealInFinder" => {
                reveal(&request.text("path"));
                Ok(json!({ "ok": true }))
            }
            "copyToClipboard" => {
                if let Ok(mut clipboard) = arboard::Clipboard::new() {
                    let _ = clipboard.set_text(request.text("text"));
                }
                Ok(json!({ "ok": true }))
            }
            "searchPlaces" => {
                let language = request.optional_text("language");
                let language = language.as_deref().unwrap_or("fr");
                answer(search_places(&request.text("query"), language))
            }
            "sendToApplePhotos" => Err("Apple Photos is only on the Mac.".into()),
            "searchContacts" => answer(self.rules.search_contacts(&request.text("query"))),
            "createContact" => Ok(refuse_contact(request)),
            "startVoiceDictation" => Ok(json!({
                "started": false,
                "keepsVoice": false,
                "error": "Native offline voice dictation requires macOS Speech framework or Windows Speech Recognition."
            })),
            "stopVoiceDictation" => Ok(json!({ "transcript": "", "isVoiceKept": false })),
            _ => return None,
        })
    }

    fn pick_and_add_folders(self: &Arc<Self>, request: Request) -> Answer {
        let target_mode = match request.text("targetMode").as_str() {
            "directFolder" => RuleTargetMode::DirectFolder,
            _ => RuleTargetMode::Subfolders,
        };
        let folders = rfd::FileDialog::new().pick_folders().unwrap_or_default();
        for folder in &folders {
            self.rules.add_folder(folder, target_mode);
        }
        if !folders.is_empty() {
            self.start_photo_indexing_if_shown();
        }
        answer(self.rules.snapshot())
    }
}

fn refuse_contact(request: Request) -> Value {
    let [given, family, nickname] =
        ["givenName", "familyName", "nickname"].map(|key| request.text(key));
    let full_name = format!("{} {}", given.trim(), family.trim());
    let full_name = full_name.trim();
    json!({
        "created": false,
        "alreadyExists": false,
        "displayName": if full_name.is_empty() { nickname.trim() } else { full_name },
        "contactIdentifier": null,
        "error": "Apple Contacts creation is only available on macOS."
    })
}

fn start(program: &str, arguments: &[&str]) {
    let _ = Command::new(program).args(arguments).spawn();
}

fn open_file(path: &str) {
    if path.is_empty() {
    } else if cfg!(windows) {
        start("explorer.exe", &[path]);
    } else if cfg!(target_os = "macos") {
        start("qlmanage", &["-p", path]);
    }
}

fn reveal(path: &str) {
    if path.is_empty() {
    } else if cfg!(windows) {
        let native = path.replace('/', "\\");
        if std::path::Path::new(path).is_file() {
            start("explorer.exe", &[&format!("/select,{native}")]);
        } else {
            start("explorer.exe", &[&native]);
        }
    } else if cfg!(target_os = "macos") {
        start("open", &["-R", path]);
    }
}
