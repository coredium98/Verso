use super::*;
use crate::metadata_engine::ExifToolCommand;
use crate::photo_index::{EventAnswer, 
    PhotoAnalysis, PhotoScan, PhotoStamp, PrintedDatesChoice, PrintedDatesTrust,
};
use serde_json::{json, Value};
use std::fs;
use std::sync::atomic::{AtomicBool, Ordering};

mod finder_names;
mod history;

struct Archive {
    base: PathBuf,
    root: PathBuf,
    book: RuleBook,
    rule_id: String,
}

impl Archive {
    /// A watched folder that already holds `files`.
    fn new(files: &[&str]) -> Self {
        Self::with_mode(files, RuleTargetMode::Subfolders)
    }

    fn with_mode(files: &[&str], mode: RuleTargetMode) -> Self {
        let temporary = canonical(&std::env::temp_dir()).unwrap();
        let base = crate::safe_file::temporary_sibling(&temporary.join("rules"));
        let root = base.join("Photos");
        fs::create_dir_all(&root).unwrap();
        for file in files {
            write(&root.join(file));
        }
        let book = Self::open(&base);
        let rule_id = book.add_folder(&root, mode).unwrap();
        let archive = Self { base, root, book, rule_id };
        archive.call("updateRule", json!({ "isEnabled": true, "autoNormalizeSubfolders": true }));
        archive
    }

    fn open(base: &Path) -> RuleBook {
        let exiftool = ExifToolCommand::locate(&ExifToolCommand::bundled_directories());
        let library = PhotoLibrary::new(exiftool, base.join("undo"), base.join("index.sqlite"));
        RuleBook::new(Some(base.join("state.json")), Arc::new(library), "en")
    }

    fn add(&self, files: &[&str]) {
        files.iter().for_each(|file| write(&self.root.join(file)));
    }

    fn call(&self, command: &str, mut payload: Value) -> Value {
        payload["ruleID"] = json!(self.rule_id);
        let answer = self.book.call(command, &payload).expect(command);
        answer.unwrap_or_else(|error| panic!("{error}"))
    }

    /// Answers the kind of action, and what it gives.
    fn undo(&self) -> Value {
        self.book.call_from_host("undoLatest", &json!({})).unwrap().unwrap()
    }

    fn redo(&self) -> Value {
        self.book.call_from_host("redoLatest", &json!({})).unwrap().unwrap()
    }

    fn rule(&self) -> FolderRule {
        self.book.rule(&self.rule_id).unwrap()
    }

    fn names(&self, folder: &str) -> Vec<String> {
        files::read_folder(&self.root.join(folder)).unwrap()
    }
}

impl Drop for Archive {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.base);
    }
}

fn write(file: &Path) {
    fs::create_dir_all(file.parent().unwrap()).unwrap();
    fs::write(file, file.to_string_lossy().as_bytes()).unwrap();
}

#[test]
fn new_photos_continue_the_numbers_of_the_folder_in_natural_order() {
    let archive = Archive::new(&["Noël/Fête_007.jpg", "Noël/Fête_008.jpg", "Noël/old.jpg"]);
    archive.add(&["Noël/new10.jpg", "Noël/new9.jpg", "Noël/notes.txt", "Noël/copy.jpg.part"]);
    fs::write(archive.root.join("Noël/empty.jpg"), "").unwrap();
    let snapshot = archive.call("scanRuleNow", json!({}));
    let expected = [
        "Fête_007.jpg", "Fête_008.jpg", "Fête_009.jpg", "Fête_010.jpg", "copy.jpg.part",
        "empty.jpg", "notes.txt", "old.jpg",
    ];
    assert_eq!(archive.names("Noël"), expected);
    let nine = fs::read_to_string(archive.root.join("Noël/Fête_009.jpg")).unwrap();
    assert!(nine.ends_with("new9.jpg"));
    let activity = &snapshot["recentActivity"][0];
    assert_eq!(activity["newFilename"], "Fête_010.jpg");
    assert_eq!(activity["sequenceNumber"], 10);
    assert!(activity["destinationPath"].as_str().unwrap().ends_with("Fête_010.jpg"));
    let folder = &snapshot["rules"][0]["discoveredSubfolders"][0];
    assert_eq!(folder["nextSequencePreview"], "Fête_011");
    // `old.jpg` and `empty.jpg`.
    assert_eq!(folder["unnumberedFileCount"], 2);
}

#[test]
fn undone_files_are_not_numbered_again() {
    let archive = Archive::new(&["Lot/a.jpg"]);
    archive.add(&["Lot/b.jpg", "Lot/c.jpg"]);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names("Lot"), ["Lot-1.jpg", "Lot-2.jpg", "a.jpg"]);
    archive.undo();
    let snapshot = archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names("Lot"), ["a.jpg", "b.jpg", "c.jpg"]);
    assert_eq!(snapshot["recentActivity"], json!([]));
    assert_eq!(snapshot["lastError"], Value::Null);
}

#[test]
fn a_cleared_list_can_still_be_undone() {
    let archive = Archive::new(&["Lot/x.txt"]);
    archive.add(&["Lot/a.jpg", "Lot/b.jpg"]);
    archive.call("scanRuleNow", json!({}));
    let cleared = archive.call("clearActivity", json!({}));
    assert_eq!(cleared["recentActivity"], json!([]));
    assert_eq!(cleared["undoableCount"], 2);

    // The list stays empty when Verso opens again, then only shows what is new.
    let again = Archive::open(&archive.base);
    assert!(again.snapshot().recent_activity.is_empty());
    archive.add(&["Lot/c.jpg"]);
    let scanned = archive.call("scanRuleNow", json!({}));
    assert_eq!(scanned["recentActivity"].as_array().unwrap().len(), 1);

    archive.undo();
    archive.undo();
    let undone = archive.call("getSnapshot", json!({}));
    assert_eq!(archive.names("Lot"), ["a.jpg", "b.jpg", "c.jpg", "x.txt"]);
    assert_eq!(undone["undoableCount"], 0);
}

#[test]
fn an_undo_gives_back_the_folder_that_is_gone_or_a_free_name() {
    let archive = Archive::new(&["Lot/x.txt", "Autre/y.txt"]);
    archive.add(&["Lot/b.jpg"]);
    archive.call("scanRuleNow", json!({}));
    archive.add(&["Lot/b.jpg"]);
    let undone = archive.call("undoRename", json!({}));
    assert_eq!(undone["lastError"], Value::Null);
    assert_eq!(archive.names("Lot"), ["b (2).jpg", "b.jpg", "x.txt"]);

    let photo = archive.root.join("Lot/b.jpg").to_string_lossy().to_string();
    archive.call("movePhotos", json!({ "filePaths": [photo], "relativePath": "Autre" }));
    fs::remove_dir_all(archive.root.join("Lot")).unwrap();
    archive.book.undo_latest();
    assert_eq!(archive.call("getSnapshot", json!({}))["lastError"], Value::Null);
    assert_eq!(archive.names("Lot"), ["b.jpg"]);
}

#[test]
fn a_new_prefix_keeps_the_names_of_the_photos_already_there() {
    let archive = Archive::new(&["Lot/x.txt"]);
    archive.add(&["Lot/a.jpg"]);
    archive.call("scanRuleNow", json!({}));
    archive.add(&["Lot/b.jpg"]);
    let settings = json!({ "relativePath": "Lot", "customPrefix": "Été", "isPaused": false,
                           "counterScopeOverride": null });
    archive.call("setSubfolderOverride", settings);
    archive.add(&["Lot/c.jpg"]);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names("Lot"), ["Lot-1.jpg", "b.jpg", "x.txt", "Été-1.jpg"]);

    archive.call("removeSubfolderOverride", json!({ "relativePath": "Lot" }));
    assert_eq!(archive.rule().subfolder_overrides["Lot"].custom_prefix, "");
}

#[test]
fn a_typed_prefix_that_verso_would_find_stays_automatic() {
    let archive = Archive::new(&["Noël/Fête-1.jpg", "Noël/Fête-2.jpg"]);
    let choose = |prefix: &str| {
        let settings = json!({ "relativePath": "Noël", "customPrefix": prefix, "isPaused": false });
        archive.call("setSubfolderOverride", settings)["rules"][0]["discoveredSubfolders"][0].clone()
    };
    for (typed, custom, effective) in [
        (" Fête ", "", "Fête"), ("Noël", "Noël", "Noël"), ("Fête", "", "Fête"), ("", "", "Fête"),
    ] {
        let folder = choose(typed);
        assert_eq!([&folder["customPrefix"], &folder["effectivePrefix"]], [custom, effective], "{typed}");
    }
    let direct = Archive::with_mode(&["a.jpg"], RuleTargetMode::DirectFolder);
    direct.call("updateRule", json!({ "customPrefix": "Rome" }));
    assert_eq!(direct.rule().custom_prefix, "Rome");
    direct.call("updateRule", json!({ "customPrefix": "Photos" }));
    assert_eq!(direct.rule().custom_prefix, "");
}

#[test]
fn the_files_without_a_number_are_the_ones_that_a_folder_counts() {
    let archive = Archive::new(&["Lot/Lot-1.jpg", "Lot/a.jpg", "Lot/notes.txt", "Lot/Deep/b.jpg", "c.jpg"]);
    let shown = |relative: Option<&str>| {
        let request = json!({ "relativeSubfolderPath": relative, "onlyUnnumbered": true });
        let sections = archive.call("viewPhotos", request)["sections"].clone();
        let paths = sections.as_array().unwrap().iter().flat_map(|part| part["filePaths"].as_array().unwrap().clone());
        paths.map(|path| Path::new(path.as_str().unwrap()).file_name().unwrap().to_str().unwrap().to_string())
            .collect::<Vec<_>>()
    };
    let snapshot = archive.call("getSnapshot", json!({}));
    assert_eq!(snapshot["rules"][0]["discoveredSubfolders"][0]["unnumberedFileCount"], 1);
    assert_eq!(shown(Some("Lot")), ["a.jpg"]);
    assert_eq!(shown(None), ["c.jpg"]);
    assert!(shown(Some("../Photos")).is_empty());
}

#[test]
fn a_paused_subfolder_and_a_protected_library_are_left_alone() {
    let archive = Archive::new(&["Lot/x.txt", "Photos.photoslibrary/originals/x.txt"]);
    archive.add(&["Lot/a.jpg", "Photos.photoslibrary/originals/a.jpg"]);
    let settings = json!({ "relativePath": "Lot", "customPrefix": "", "isPaused": true });
    let snapshot = archive.call("setSubfolderOverride", settings);
    assert_eq!(snapshot["rules"][0]["discoveredSubfolders"].as_array().unwrap().len(), 1);
    archive.call("scanRuleNow", json!({}));
    archive.call("setMasterFilesLocked", json!({ "locked": true }));
    let locked = archive.call("executeNumberExisting", json!({}));
    assert!(locked["lastError"].as_str().unwrap().contains("Protect Original Files"));
    assert_eq!(archive.names("Lot"), ["a.jpg", "x.txt"]);
    assert_eq!(archive.names("Photos.photoslibrary/originals"), ["a.jpg", "x.txt"]);
}

#[test]
fn series_get_a_name_that_the_next_photos_use() {
    let archive = Archive::new(&["Lot/A-1.jpg", "Lot/A-2.jpg", "Lot/B-1.jpg", "Lot/B-2.jpg"]);
    let request = json!({ "relativeSubfolderPath": "Lot", "mode": "combine", "targetPrefix": "Noël" });
    let preview = archive.call("previewSeriesAction", request.clone());
    assert_eq!(preview["totalFiles"], 4);
    archive.call("executeSeriesAction", request);
    archive.add(&["Lot/new.jpg"]);
    archive.call("scanRuleNow", json!({}));
    let expected = ["Noël-1.jpg", "Noël-2.jpg", "Noël-3.jpg", "Noël-4.jpg", "Noël-5.jpg"];
    assert_eq!(archive.names("Lot"), expected);
    assert_eq!(archive.rule().subfolder_overrides["Lot"].custom_prefix, "Noël");
}

#[test]
fn space_cleanup_shows_the_clearest_example_and_keeps_files_protected() {
    let archive = Archive::new(&["Lot/ a  b.jpg", "Lot/ long name.jpg", "root  file.jpg"]);
    let preview = archive.call("previewWhitespaceCleanup", json!({}));
    assert_eq!([&preview["totalFiles"], &preview["affectedDirectories"]], [3, 2]);
    let leading = json!({ "originalFilename": " long name.jpg", "cleanedFilename": "long name.jpg" });
    assert_eq!(preview["categories"][0]["sample"], leading);

    archive.call("executeWhitespaceCleanup", json!({ "kinds": ["leading"] }));
    assert_eq!(archive.names("Lot"), ["a  b.jpg", "long name.jpg"]);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names("Lot"), ["a  b.jpg", "long name.jpg"]);
}

#[test]
fn photos_at_the_root_go_where_the_person_decides() {
    let archive = Archive::new(&["Chalet/Chalet-1.jpg", "Ski/ski.txt"]);
    archive.add(&["chalet.jpg", "mariage.jpg", "ski.txt", "xy.jpg"]);
    let preview = archive.call("previewRootInbox", json!({}));
    let groups: Vec<_> = preview["groups"].as_array().unwrap().iter()
        .map(|group| group["displayKeyword"].as_str().unwrap()).collect();
    assert_eq!(groups, ["mariage", "xy"]);
    archive.call("applyRootInboxRouting", json!({ "decisions": [
        { "normalizedKeyword": "mariage", "filenames": ["mariage.jpg", "../state.json"],
          "mode": "createAndMove", "targetSubfolder": "../mariage léa", "rememberRoute": true },
        { "normalizedKeyword": "xy", "filenames": ["xy.jpg"], "mode": "moveToExisting",
          "targetSubfolder": "../..", "rememberRoute": true },
    ] }));
    assert_eq!(archive.names("Mariage léa"), ["Mariage léa-1.jpg"]);
    assert_eq!(archive.names(""), ["chalet.jpg", "ski.txt", "xy.jpg"]);
    assert_eq!(archive.rule().saved_inbox_routes.len(), 1);
    assert!(archive.base.join("state.json").exists());

    archive.add(&["mariage.jpg"]);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names("Mariage léa"), ["Mariage léa-1.jpg", "Mariage léa-2.jpg"]);
    assert_eq!(archive.names("Chalet"), ["Chalet-1.jpg", "Chalet-2.jpg"]);

    // A wrong folder is seen, then forgotten: the next photo waits again.
    let remembered = || archive.call("getSnapshot", json!({}))["rules"][0]["rememberedFolders"].clone();
    assert_eq!(remembered(), json!({ "mariage": "Mariage léa" }));
    archive.call("forgetInboxFolder", json!({ "word": "mariage" }));
    assert_eq!(remembered(), json!({}));
    archive.add(&["mariage.jpg"]);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names(""), ["mariage.jpg", "ski.txt", "xy.jpg"]);
}

#[test]
fn photos_left_at_the_top_of_the_folder_are_not_asked_about_again() {
    let archive = Archive::new(&["Ski/Ski-1.jpg"]);
    archive.add(&["mariage.jpg", "xy.jpg"]);
    let counts = || {
        let rule = archive.call("getSnapshot", json!({}))["rules"][0].clone();
        (rule["rootInboxCount"].as_u64().unwrap(), rule["rootStayingCount"].as_u64().unwrap())
    };
    let decide = |mode: &str, folder: &str, remembers: bool| {
        archive.call("applyRootInboxRouting", json!({ "decisions": [
            { "normalizedKeyword": "mariage", "filenames": ["mariage.jpg"], "mode": mode,
              "targetSubfolder": folder, "rememberRoute": remembers },
        ] }));
    };
    assert_eq!(counts(), (2, 0));
    decide("skip", "", false);
    assert_eq!(counts(), (2, 0));
    decide("skip", "", true);
    assert_eq!(counts(), (1, 1));
    // The next ones too, even when a subfolder has their name.
    archive.add(&["mariage 2.jpg", "Mariage/Mariage-1.jpg"]);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(counts(), (1, 2));
    let groups = archive.call("previewRootInbox", json!({}))["groups"].clone();
    assert_eq!(groups[0]["staysHere"], true);
    assert!(groups[1].get("staysHere").is_none());
    // Another choice ends it.
    decide("moveToExisting", "Mariage", false);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(counts(), (1, 0));
    assert!(archive.rule().saved_inbox_routes.is_empty());
}

#[test]
fn without_numbers_only_the_places_chosen_for_good_are_followed() {
    let archive = Archive::new(&["Ski/a.jpg", "Plage/b.jpg"]);
    archive.call("updateRule", json!({ "isEnabled": false }));
    archive.add(&["Ski 7.jpg", "mer.jpg", "IMG_0412.jpg"]);
    let waiting = || archive.call("getSnapshot", json!({}))["rules"][0]["rootInboxCount"].clone();
    archive.call("scanRuleNow", json!({}));
    assert_eq!(waiting(), 3);
    let groups = archive.call("previewRootInbox", json!({}))["groups"].clone();
    let found: Vec<_> = groups.as_array().unwrap().iter().map(|group| {
        (group["suggestedExistingSubfolder"].as_str(), group["suggestedNewFolderName"].as_str().unwrap())
    }).collect();
    // A camera says nothing about the photos.
    assert_eq!(found, [(None, ""), (None, "Mer"), (Some("Ski"), "Ski")]);

    archive.call("applyRootInboxRouting", json!({ "decisions": [
        { "normalizedKeyword": "mer", "filenames": ["mer.jpg"], "mode": "moveToExisting",
          "targetSubfolder": "Plage", "rememberRoute": true },
    ] }));
    archive.add(&["mer 9.jpg"]);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names("Plage"), ["b.jpg", "mer 9.jpg", "mer.jpg"]);
    assert_eq!(waiting(), 2);
}

#[test]
fn numbers_start_with_the_photos_that_come_after() {
    let archive = Archive::new(&["Lot/a.jpg"]);
    archive.call("updateRule", json!({ "isEnabled": false }));
    archive.add(&["Lot/Mariage de Rose.jpg"]);
    archive.call("updateRule", json!({ "isEnabled": true }));
    archive.add(&["Lot/new.jpg"]);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names("Lot"), ["Lot-1.jpg", "Mariage de Rose.jpg", "a.jpg"]);
}

#[test]
fn new_folders_get_a_clean_name_and_keep_their_settings() {
    let archive = Archive::new(&["été/vieux/été.txt", "été/été-1.jpg"]);
    let settings = json!({ "relativePath": "été/vieux", "customPrefix": "V", "isPaused": false });
    archive.call("setSubfolderOverride", settings);
    archive.add(&["été/new.jpg", "été/vieux/new.jpg"]);
    let snapshot = archive.call("scanRuleNow", json!({}));
    let folders = snapshot["rules"][0]["discoveredSubfolders"].as_array().unwrap();
    let paths: Vec<_> = folders.iter().map(|folder| folder["relativePath"].as_str().unwrap()).collect();
    assert_eq!(paths, ["Été", "Été/Vieux"]);
    assert_eq!(archive.names("Été/Vieux"), ["V-1.jpg", "été.txt"]);
    assert_eq!(archive.names("Été"), ["été-1.jpg", "été-2.jpg"]);
}

#[test]
fn a_folder_is_watched_once_and_system_folders_are_refused() {
    let archive = Archive::with_mode(&["a.jpg"], RuleTargetMode::DirectFolder);
    let again = archive.book.add_folder(&archive.root, RuleTargetMode::Subfolders);
    assert_eq!(again.as_ref(), Some(&archive.rule_id));
    let home = dirs::home_dir().unwrap();
    assert_eq!(archive.book.add_folder(&home, RuleTargetMode::Subfolders), None);
    assert!(archive.book.snapshot().last_error.unwrap().contains("cannot use this whole folder"));
    archive.add(&["b.jpg"]);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names(""), ["Photos-1.jpg", "a.jpg"]);
}

#[test]
fn a_moved_folder_keeps_its_rule_and_its_history() {
    let archive = Archive::new(&["Lot/x.txt"]);
    archive.add(&["Lot/a.jpg"]);
    archive.call("scanRuleNow", json!({}));
    let moved = archive.base.join("Archives");
    fs::rename(&archive.root, &moved).unwrap();
    assert!(archive.book.snapshot().rules[0].needs_permission);
    archive.book.relocate_folder(&archive.rule_id, &moved);
    archive.book.undo_latest_action();
    assert!(moved.join("Lot/a.jpg").exists());
}

#[test]
fn an_invalid_request_is_refused_with_a_reason() {
    let archive = Archive::new(&[]);
    let answer = archive.book.call("setGlobalPause", &json!({ "paused": "yes" })).unwrap();
    assert!(answer.unwrap_err().starts_with("Invalid setGlobalPause request"));
    assert!(archive.book.call("detectFaces", &json!({})).is_none());
}

#[test]
fn a_state_saved_by_version_1_11_5_on_windows_is_kept() {
    let archive = Archive::new(&["noël/a.jpg", "b.jpg"]);
    let folder = |path: &str| archive.root.join(path).to_string_lossy().to_string();
    let rule = json!({
        "id": "rule-1", "folderPath": folder(""), "isEnabled": true, "targetMode": "subfolders",
        "customPrefix": "", "separator": "_", "zeroPadDigits": 3, "counterScope": "perFolder",
        "mediaFilter": "photosOnly", "lowercaseExtension": true, "includeNestedSubfolders": true,
        "autoNormalizeSubfolders": false, "knownPrefixes": ["Vieux"], "ignoredRootPrefixes": ["x_"],
        "savedInboxRoutes": { "noel": "noël" },
        "subfolderOverrides": {
            "noël": { "customPrefix": "Fête", "isPaused": true, "counterScopeOverride": null }
        },
        "baselineByDir": { folder(""): ["b.jpg"], folder("noël"): ["a.jpg"] }
    });
    let record = json!({
        "id": "act-1", "ruleID": "rule-1", "directoryPath": folder("noël"),
        "originalFilename": "z.jpg", "newFilename": "Fête_001.jpg", "appliedPrefix": "Fête",
        "sequenceNumber": 1, "timestamp": "2026-12-01T00:00:00.000Z",
        "destinationPath": folder("noël/Fête_001.jpg"), "batchID": "batch-1"
    });
    let state = json!({
        "isGloballyPaused": true, "masterFilesLocked": true, "launchAtLoginEnabled": false,
        "showMenuBarExtra": true, "uiLanguage": "en", "lastError": null,
        "rules": [rule], "recentActivity": [record]
    });
    fs::write(archive.base.join("state.json"), state.to_string()).unwrap();

    let book = Archive::open(&archive.base);
    let rule = book.rule("rule-1").unwrap();
    let settings = &rule.subfolder_overrides["noël"];
    assert_eq!(settings.custom_prefix, "Fête");
    assert!(settings.is_paused && settings.baseline_filenames.contains("a.jpg"));
    assert!(rule.baseline_filenames.contains("b.jpg"));
    assert_eq!((rule.separator.as_str(), rule.zero_pad_digits), ("_", 3));
    book.read(|state| {
        assert!(state.is_globally_paused && state.master_files_locked);
        assert_eq!(state.latest_action()[0].id, "act-1");
    });

    // Saved in the new form, then read again.
    book.report(None);
    book.call("setGlobalPause", &json!({ "paused": false })).unwrap().unwrap();
    let saved = fs::read_to_string(archive.base.join("state.json")).unwrap();
    assert!(!saved.contains("baselineByDir"));
    assert_eq!(Archive::open(&archive.base).rule("rule-1"), Some(rule));
}

fn changed(path: PathBuf) -> DiskChange {
    DiskChange { path, includes_subfolders: false }
}

#[test]
fn photos_are_numbered_when_the_disk_changes_and_unfinished_ones_wait() {
    let archive = Archive::new(&["Chalet/Chalet-1.jpg"]);
    archive.add(&["Chalet/new.jpg", "Chalet/next.jpg.part"]);
    let wait = archive.book.disk_changed(&[changed(archive.root.join("Chalet/new.jpg"))]);
    assert_eq!(archive.names("Chalet"), ["Chalet-1.jpg", "Chalet-2.jpg", "next.jpg.part"]);
    let wait = wait.expect("the unfinished file is checked again");

    fs::rename(archive.root.join("Chalet/next.jpg.part"), archive.root.join("Chalet/next.jpg")).unwrap();
    std::thread::sleep(wait);
    assert_eq!(archive.book.look_again(), None);
    assert_eq!(archive.names("Chalet"), ["Chalet-1.jpg", "Chalet-2.jpg", "Chalet-3.jpg"]);
}

#[test]
fn only_photos_edited_by_another_program_are_listed_again() {
    let archive = Archive::new(&["Lac/Lac-1.nef"]);
    let photo = archive.root.join("Lac/Lac-1.nef");
    let sidecar = archive.root.join("Lac/Lac-1.xmp");
    let key = |path: &Path| {
        archive.book.disk_changed(&[changed(path.to_path_buf())]);
        archive.book.snapshot().rules[0].files_key.clone()
    };
    let unread = key(&photo);
    let read = || archive.book.library.read(vec![(photo.clone(), String::new())]);
    // Nothing says that this photo could be read.
    let mut known = read();
    known[0].metadata_loaded = true;
    archive.book.library.index.save_metadata(&known).unwrap();
    assert_eq!(key(&photo), unread);

    fs::write(&photo, "edited").unwrap();
    let edited = key(&photo);
    assert_ne!(edited, unread);
    let mut known = read();
    known[0].metadata_loaded = true;
    archive.book.library.index.save_metadata(&known).unwrap();
    assert_eq!(key(&photo), edited);

    fs::write(&sidecar, "<x/>").unwrap();
    assert_ne!(key(&sidecar), edited);
}

#[test]
fn lost_details_and_links_still_lead_to_the_changed_folders() {
    let archive = Archive::new(&["1990/Lac/Lac-1.jpg"]);
    archive.add(&["1990/Lac/new.jpg"]);
    let change = DiskChange { path: archive.root.clone(), includes_subfolders: true };
    assert_eq!(archive.book.disk_changed(&[change]), None);
    assert_eq!(archive.names("1990/Lac"), ["Lac-1.jpg", "Lac-2.jpg"]);

    #[cfg(unix)]
    {
        let link = archive.base.join("link");
        std::os::unix::fs::symlink(&archive.root, &link).unwrap();
        let path = link.to_string_lossy().to_string();
        archive.book.update_rule(&archive.rule_id, |rule| rule.folder_path = path);
        archive.add(&["1990/Lac/late.jpg"]);
        archive.book.disk_changed(&[changed(archive.root.join("1990/Lac"))]);
        assert_eq!(archive.names("1990/Lac"), ["Lac-1.jpg", "Lac-2.jpg", "Lac-3.jpg"]);
    }
}

#[test]
fn nothing_is_renamed_during_a_pause_or_when_originals_are_protected() {
    let archive = Archive::new(&["Chalet/Chalet-1.jpg"]);
    archive.add(&["Chalet/new.jpg"]);
    let change = [changed(archive.root.join("Chalet"))];
    for (command, on, off) in [
        ("setGlobalPause", json!({ "paused": true }), json!({ "paused": false })),
        ("setMasterFilesLocked", json!({ "locked": true }), json!({ "locked": false })),
    ] {
        archive.call(command, on);
        assert_eq!(archive.book.disk_changed(&change), None);
        assert_eq!(archive.names("Chalet"), ["Chalet-1.jpg", "new.jpg"]);
        archive.call(command, off);
    }
    archive.book.disk_changed(&change);
    assert_eq!(archive.names("Chalet"), ["Chalet-1.jpg", "Chalet-2.jpg"]);
}

#[test]
fn the_state_of_the_previous_mac_version_is_kept_whole() {
    let file = concat!(env!("CARGO_MANIFEST_DIR"), "/../../shared/fixtures/state-mac-1.11.5.json");
    let saved: Value = serde_json::from_slice(&fs::read(file).unwrap()).unwrap();
    let mut state: AppState = serde_json::from_value(saved.clone()).unwrap();
    state.upgrade();
    let mut kept = serde_json::to_value(&state).unwrap();

    /// Files and prefixes are sets: only their order can differ.
    fn sort(value: &mut Value) {
        match value {
            Value::Array(items) => {
                items.iter_mut().for_each(sort);
                if items.iter().all(Value::is_string) {
                    items.sort_by_key(Value::to_string);
                }
            }
            Value::Object(fields) => fields.values_mut().for_each(sort),
            _ => {}
        }
    }
    let mut saved = saved;
    sort(&mut saved);
    sort(&mut kept);
    assert_eq!(kept.as_object_mut().unwrap().remove("launchAtLoginEnabled"), Some(json!(false)));
    assert_eq!(
        kept.as_object_mut().unwrap().remove("preferences"),
        Some(json!({
            "appearance": "system", "accentColor": "system", "textScale": "normal",
            "highContrast": false, "checksForUpdates": true
        }))
    );
    assert_eq!(kept, saved);
}

#[test]
fn a_change_of_one_preference_keeps_the_others_and_is_saved() {
    let archive = Archive::new(&[]);
    archive.call("setPreferences", json!({ "appearance": "dark", "checksForUpdates": false }));
    let snapshot = archive.call("setPreferences", json!({ "textScale": "large", "accentColor": "green" }));
    let expected = json!({
        "appearance": "dark", "accentColor": "green", "textScale": "large",
        "highContrast": false, "checksForUpdates": false
    });
    assert_eq!(snapshot["preferences"], expected);

    for unknown in [json!({ "appearance": "sepia" }), json!({ "accentColor": "sepia" })] {
        assert!(archive.book.call("setPreferences", &unknown).unwrap().is_err());
    }
    let host = Archive::open(&archive.base).call_from_host("hostState", &json!({}));
    assert_eq!(host.unwrap().unwrap()["preferences"], expected);
}

#[test]
fn a_new_app_for_photos_is_told_once_and_can_edit_them() {
    let archive = Archive::new(&[]);
    let app = |name: &str, is_for_photos: bool| {
        json!({ "id": format!("/Apps/{name}"), "name": name, "isDefault": false, "isForPhotos": is_for_photos })
    };
    let arrange = |apps: &[Value]| {
        archive.call("arrangePhotoApps", json!({ "apps": apps, "looksForNew": true }))
    };
    let (viewer, photomator, photoshop) = (app("Viewer", false), app("Photomator", true), app("Photoshop", true));

    // What was there before Verso is not news. One app made for photos needs no question.
    let first = arrange(&[viewer.clone(), photomator.clone()]);
    assert_eq!((&first["newAppID"], &first["editorID"]), (&Value::Null, &json!("/Apps/Photomator")));

    let all = [viewer.clone(), photomator.clone(), photoshop, app("Chat", false)];
    let second = arrange(&all);
    assert_eq!(second["newAppID"], "/Apps/Photoshop");
    assert_eq!(second["editorID"], "/Apps/Photomator", "the new one is only offered");
    assert_eq!(arrange(&all)["newAppID"], Value::Null, "it is only told once");

    archive.call("showPhotoApp", json!({ "appID": "/Apps/Photoshop", "isShown": false }));
    let hidden = arrange(&all);
    assert_eq!((&hidden["apps"][2]["isShown"], &hidden["editorID"]), (&json!(false), &json!("/Apps/Photomator")));
    archive.call("choosePhotoEditor", json!({ "appID": "/Apps/Photoshop" }));
    let chosen = arrange(&all);
    assert_eq!((&chosen["apps"][2]["isShown"], &chosen["editorID"]), (&json!(true), &json!("/Apps/Photoshop")));

    // The app that was chosen is gone, and the other one takes its place.
    assert_eq!(arrange(&[viewer, photomator])["editorID"], "/Apps/Photomator");
    archive.call("choosePhotoEditor", json!({ "appID": null }));
    assert_eq!(arrange(&all)["editorID"], Value::Null);

    let other = Archive::new(&[]);
    let both = other.call("arrangePhotoApps", json!({ "apps": all, "looksForNew": true }));
    assert_eq!(both["editorID"], Value::Null, "Verso does not choose between two apps");

    archive.call("addPhotoApp", json!({ "appID": "/Apps/Old Editor" }));
    let host = Archive::open(&archive.base).call_from_host("hostState", &json!({})).unwrap().unwrap();
    assert_eq!(host["photoApps"]["added"], json!(["/Apps/Old Editor"]));
}

#[test]
fn the_host_adds_folders_and_keeps_its_permission_to_open_them() {
    let archive = Archive::new(&[]);
    let other = archive.base.join("Scans");
    fs::create_dir_all(&other).unwrap();
    let host = |command: &str, payload: Value| {
        archive.book.call_from_host(command, &payload).expect(command).unwrap()
    };
    let folder = json!({ "path": other, "targetMode": "directFolder", "bookmarkData": "AQI=" });
    let id = host("addFolder", folder);
    let moved = archive.base.join("Moved");
    fs::rename(&other, &moved).unwrap();
    host("saveFolderAccess", json!({ "ruleID": id, "path": moved, "bookmarkData": "Aw==" }));

    let state = host("hostState", json!(null));
    let added = &state["folders"][1];
    assert_eq!((&added["id"], &added["bookmarkData"]), (&id, &json!("Aw==")));
    assert_eq!(added["path"], json!(moved));
    assert!(archive.book.call("addFolder", &json!({})).is_none(), "the interface cannot do this");
}

#[test]
fn a_direct_folder_says_when_a_photo_of_a_folder_inside_changes() {
    let archive = Archive::with_mode(&["a.jpg", "Old/Deep/b.jpg"], RuleTargetMode::DirectFolder);
    let key = || archive.call("getSnapshot", json!({}))["rules"][0]["filesKey"].clone();
    let before = key();
    assert_eq!(before, key());
    fs::remove_file(archive.root.join("Old/Deep/b.jpg")).unwrap();
    assert_ne!(before, key());
}

#[test]
fn a_name_that_a_person_chose_keeps_its_extension_and_is_never_numbered() {
    let archive = Archive::new(&["Noël/Noël-1.jpg", "Noël/Noël-2.jpg"]);
    let rename = |file: &str, name: &str| {
        let path = archive.root.join("Noël").join(file);
        archive.call("renamePhoto", json!({ "filePath": path, "name": name }))["lastError"].clone()
    };
    assert_eq!(rename("Noël-2.jpg", " Grand-maman/1.JPG "), Value::Null);
    assert_eq!(archive.names("Noël"), ["Grand-maman1.jpg", "Noël-1.jpg"]);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names("Noël"), ["Grand-maman1.jpg", "Noël-1.jpg"]);
    assert!(rename("Noël-1.jpg", "Grand-maman1").as_str().unwrap().contains("already exists"));
    assert!(rename("Noël-1.jpg", " .. ").as_str().unwrap().contains("cannot be used"));
    assert!(rename("absent.jpg", "x").as_str().unwrap().contains("no longer"));
    archive.undo();
    assert_eq!(archive.names("Noël"), ["Noël-1.jpg", "Noël-2.jpg"]);
}

#[test]
fn moved_photos_get_the_next_numbers_and_one_undo_brings_them_back() {
    let archive = Archive::new(&["Noël/Noël-1.jpg", "Été/scan2.jpg", "Été/scan10.jpg"]);
    let paths = ["scan10.jpg", "scan2.jpg"].map(|name| archive.root.join("Été").join(name));
    let request = json!({ "filePaths": paths, "relativePath": "Noël" });
    let snapshot = archive.call("movePhotos", request.clone());
    assert_eq!(archive.names("Noël"), ["Noël-1.jpg", "Noël-2.jpg", "Noël-3.jpg"]);
    assert!(archive.names("Été").is_empty());
    let second = fs::read_to_string(archive.root.join("Noël/Noël-2.jpg")).unwrap();
    assert!(second.ends_with("scan2.jpg"));
    assert_eq!(snapshot["recentActivity"][0]["kind"], "move");
    archive.undo();
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names("Noël"), ["Noël-1.jpg"]);
    assert_eq!(archive.names("Été"), ["scan10.jpg", "scan2.jpg"]);

    archive.call("setMasterFilesLocked", json!({ "locked": true }));
    archive.call("movePhotos", request);
    archive.call("trashPhotos", json!({ "filePaths": paths }));
    assert_eq!(archive.names("Été"), ["scan10.jpg", "scan2.jpg"]);
}

#[test]
fn a_move_can_be_done_again_and_keeps_its_number() {
    let archive = Archive::new(&["Noël/Noël-1.jpg", "Été/scan2.jpg", "Été/scan10.jpg"]);
    let paths: Vec<_> = ["scan2.jpg", "scan10.jpg"].map(|name| archive.root.join("Été").join(name)).into();
    archive.call("movePhotos", json!({
        "ruleID": archive.rule_id, "filePaths": paths, "relativePath": "Noël"
    }));
    let moved = archive.names("Noël");
    assert_eq!(moved.len(), 3);
    archive.undo();
    assert_eq!(archive.names("Noël"), ["Noël-1.jpg"]);
    archive.redo();
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names("Noël"), moved);
    assert!(archive.names("Été").is_empty());

    // The name is taken in the meantime: the photo stays, and the message says why.
    archive.undo();
    write(&archive.root.join("Noël").join(&moved[1]));
    write(&archive.root.join("Noël").join(&moved[2]));
    archive.redo();
    assert_eq!(archive.names("Été"), ["scan10.jpg", "scan2.jpg"]);
    let snapshot = archive.call("getSnapshot", json!({}));
    assert!(snapshot["lastError"].as_str().unwrap().contains(&moved[1]));
}

#[cfg(any(target_os = "macos", windows))]
#[test]
fn a_photo_in_the_trash_comes_back_with_undo() {
    let archive = Archive::new(&["Noël/Noël-1.jpg", "Noël/Noël-2.jpg"]);
    let path = archive.root.join("Noël/Noël-1.jpg");
    let outside = archive.base.join("outside.jpg");
    write(&outside);
    let snapshot = archive.call("trashPhotos", json!({ "filePaths": [outside, path] }));
    assert!(snapshot["lastError"].as_str().unwrap().contains("outside.jpg"));
    assert!(outside.exists());
    assert_eq!(archive.names("Noël"), ["Noël-2.jpg"]);
    assert_eq!(snapshot["recentActivity"][0]["kind"], "trash", "{snapshot}");
    let trashed = snapshot["recentActivity"][0]["destinationPath"].as_str().unwrap().to_string();
    assert!(Path::new(&trashed).exists());
    archive.undo();
    assert_eq!(archive.names("Noël"), ["Noël-1.jpg", "Noël-2.jpg"]);
    assert!(!Path::new(&trashed).exists());

    archive.redo();
    assert_eq!(archive.names("Noël"), ["Noël-2.jpg"]);
    archive.undo();
    assert_eq!(archive.names("Noël"), ["Noël-1.jpg", "Noël-2.jpg"]);
}

/// A Mac lists `é` as two letters.
fn in_one_piece(text: &str) -> String {
    unicode_normalization::UnicodeNormalization::nfc(text).collect()
}

/// The names of the photos in an album, with the folder to show.
fn album_photos(archive: &Archive, id: &Value) -> Vec<String> {
    let files = archive.book.list_media(id.as_str().unwrap(), None, true).into_iter();
    files.map(|(path, folder)| {
        in_one_piece(&format!("{folder}: {}", path.file_name().unwrap().to_string_lossy()))
    }).collect()
}

#[test]
fn an_album_follows_its_photos_and_is_kept_after_a_restart() {
    let archive = Archive::new(&["Lac/a.jpg", "Lac/b.jpg", "Noël/c.jpg"]);
    let path = |file: &str| archive.root.join(file);
    let chosen = json!([path("Lac/a.jpg"), path("Noël/c.jpg"), path("Lac/a.jpg")]);
    let request = json!({ "name": " Mamie ", "filePaths": chosen });
    let snapshot = archive.call("createAlbum", request);
    let album = &snapshot["albums"][0];
    assert_eq!((&album["name"], &album["photoCount"]), (&json!("Mamie"), &json!(2)));
    let id = album["id"].clone();
    assert_eq!(album_photos(&archive, &id), ["Photos/Lac: a.jpg", "Photos/Noël: c.jpg"]);

    archive.call("renamePhoto", json!({ "filePath": path("Lac/a.jpg"), "name": "Été" }));
    archive.call("movePhotos", json!({ "filePaths": [path("Noël/c.jpg")], "relativePath": "Lac" }));
    let photos = album_photos(&archive, &id);
    assert_eq!(photos.len(), 2, "{photos:?}");
    assert!(photos.iter().all(|photo| photo.starts_with("Photos/Lac: ")), "{photos:?}");
    archive.undo();
    assert_eq!(album_photos(&archive, &id), ["Photos/Lac: Été.jpg", "Photos/Noël: c.jpg"]);

    // A folder renamed by Verso.
    fs::rename(path("Lac"), path("Lac Noir")).unwrap();
    archive.book.follow_moved_folders(&[(path("Lac"), path("Lac Noir"))]);
    assert_eq!(album_photos(&archive, &id)[0], "Photos/Lac Noir: Été.jpg");
    // A photo that was sent to Apple Photos is still known there under its new name.
    let host = |command, payload| archive.book.call_from_host(command, &payload).unwrap().unwrap();
    host("rememberApplePhoto", json!({ "path": path("Lac Noir/Été.jpg"), "id": "A1" }));
    archive.call("renamePhoto", json!({ "filePath": path("Lac Noir/Été.jpg"), "name": "Hiver" }));
    let asked = json!([path("Lac Noir/Hiver.jpg"), path("Lac Noir/Été.jpg")]);
    let known = host("sentToApplePhotos", asked);
    assert_eq!(known, json!({ path("Lac Noir/Hiver.jpg").to_str().unwrap(): "A1" }));
    let reopened = Archive::open(&archive.base);
    assert_eq!(reopened.list_media(id.as_str().unwrap(), None, true).len(), 2);
}

#[test]
fn an_album_is_changed_and_removed_without_touching_the_photos() {
    let archive = Archive::new(&["Lac/a.jpg", "Lac/b.jpg"]);
    let path = |file: &str| archive.root.join(file);
    let outside = archive.base.join("outside.jpg");
    write(&outside);
    let snapshot = archive.call("createAlbum", json!({ "name": "A", "filePaths": [outside] }));
    let id = snapshot["albums"][0]["id"].clone();
    assert_eq!(snapshot["albums"][0]["photoCount"], 0);
    // Only photos of watched folders are shown.
    assert!(album_photos(&archive, &id).is_empty());

    let both = json!([path("Lac/a.jpg"), path("Lac/b.jpg")]);
    let added = archive.call("addPhotosToAlbum", json!({ "albumID": id, "filePaths": both }));
    assert_eq!(added["albums"][0]["photoCount"], 2);
    // The same path can be written in two ways, as with `/` and `\` on Windows.
    let again = json!({ "albumID": id, "filePaths": [path("Lac/./a.jpg")] });
    let unchanged = archive.call("addPhotosToAlbum", again.clone());
    assert_eq!(unchanged["albums"][0]["photoCount"], 2);
    let one = again;
    let removed = archive.call("removePhotosFromAlbum", one);
    assert_eq!(removed["albums"][0]["photoCount"], 1);
    assert_ne!(added["albums"][0]["filesKey"], removed["albums"][0]["filesKey"]);
    archive.call("renameAlbum", json!({ "albumID": id, "name": "  " }));
    let renamed = archive.call("renameAlbum", json!({ "albumID": id, "name": "B" }));
    assert_eq!(renamed["albums"][0]["name"], "B");
    assert_eq!(archive.call("removeAlbum", json!({ "albumID": id }))["albums"], json!([]));
    assert_eq!(archive.names("Lac"), ["a.jpg", "b.jpg"]);
}

#[test]
fn a_smart_album_looks_in_every_watched_folder_once() {
    let archive = Archive::new(&["Lac/a.jpg", "Noël/c.jpg"]);
    archive.book.add_folder(&archive.root.join("Lac"), RuleTargetMode::DirectFolder).unwrap();
    let search = json!({ "text": "mamie", "tokens": [], "filter": "favorites" });
    let snapshot = archive.call("createAlbum", json!({ "name": "Mamie", "search": search }));
    let album = &snapshot["albums"][0];
    assert_eq!((&album["search"], &album["photoCount"]), (&search, &json!(null)));
    assert_eq!(album_photos(&archive, &album["id"]), ["Photos/Lac: a.jpg", "Photos/Noël: c.jpg"]);
    let folder = archive.book.list_media(&archive.rule_id, Some("../"), true);
    assert!(folder.is_empty());

    // The album can look for something else, and one undo brings back its first search.
    let other = json!({ "text": "papi", "tokens": [], "filter": "all" });
    let changed = archive.call("changeAlbumSearch", json!({ "albumID": album["id"], "search": other }));
    assert_eq!(changed["albums"][0]["search"], other);
    assert_eq!(changed["steps"]["undo"], "changeAlbumSearch");
    archive.undo();
    assert_eq!(archive.call("getSnapshot", json!({}))["albums"][0]["search"], search);
    // An album of chosen photos never becomes a search.
    let chosen = archive.call("createAlbum", json!({ "name": "B", "filePaths": [] }));
    let chosen = chosen["albums"].as_array().unwrap().last().unwrap()["id"].clone();
    let same = archive.call("changeAlbumSearch", json!({ "albumID": chosen, "search": other }));
    assert_eq!(same["albums"].as_array().unwrap().last().unwrap()["search"], json!(null));
}

#[test]
fn an_undated_photo_gets_a_period_that_births_make_shorter() {
    let files = ["Lac/1.jpg", "Lac/2.jpg", "Lac/3.jpg", "Lac/x.jpg"];
    let archive = Archive::new(&files);
    let paths = files.map(|file| archive.root.join(file));
    let listed = paths.iter().map(|path| (path.clone(), String::new())).collect();
    let mut photos = archive.book.library.read(listed);
    for (photo, year) in photos.iter_mut().zip([1980, 1982, 1984]) {
        photo.capture_date_raw = Some(format!("{year}:07:02 09:00:00"));
    }
    photos[3].people = vec!["Rose".into()];
    photos.iter_mut().for_each(|photo| photo.metadata_loaded = true);
    archive.book.library.index.save_metadata(&photos).unwrap();

    let ask = || archive.call("estimatePhotoDate", json!({ "filePath": paths[3] }));
    let found = ask();
    assert!(found["period"]["earliestYear"].as_i64().unwrap() < 1983, "{found}");
    assert_eq!(found["people"], json!([{ "name": "Rose", "birthYear": null, "deathYear": null }]));
    let snapshot = archive.call("setBirthYear", json!({ "name": " Rose ", "year": 1983 }));
    assert_eq!(snapshot["birthYears"], json!({ "rose": 1983 }));
    let found = ask();
    assert!(found["period"]["earliestYear"].as_i64().unwrap() >= 1983, "{found}");
    archive.call("setBirthYear", json!({ "name": "rose", "year": null }));
    assert_eq!(ask()["people"][0]["birthYear"], json!(null));
    let snapshot = archive.call("setDeathYear", json!({ "name": "Rose", "year": 1981 }));
    assert_eq!((&snapshot["birthYears"], &snapshot["deathYears"]), (&json!({}), &json!({ "rose": 1981 })));
    let found = ask();
    assert!(found["period"]["latestYear"].as_i64().unwrap() <= 1981, "{found}");

    // The person refused the period of this photo.
    let key = format!("pred_era:{}", paths[3].display());
    archive.book.library.index.dismiss(&[key]).unwrap();
    assert_eq!(ask(), json!(null));
}

#[test]
fn takes_the_births_of_the_contacts_and_asks_only_when_in_doubt() {
    let archive = Archive::new(&["1.jpg", "2.jpg", "contacts.csv"]);
    let table = "Name,Birthday\nJean Roy,1930-01-02\nJean Roy,1961-01-02\nPaul Roy,1999-01-02\n";
    fs::write(archive.root.join("contacts.csv"), table).unwrap();
    let list = archive.book.import_contacts(&archive.root.join("contacts.csv")).unwrap();
    assert_eq!((list.count, list.birth_year_count), (3, 3));
    let mut photos = archive.book.library.recall(archive.book.list_media(&archive.rule_id, None, true));
    photos[0].people = ["Maman", "Jean Roy", "Inconnu"].map(String::from).into();
    photos[0].capture_date_raw = Some("1955:07:01 12:00:00".into());
    photos[1].people = vec!["Paul Roy".into()];
    photos.iter_mut().for_each(|photo| photo.metadata_loaded = true);
    archive.book.library.index.save_metadata(&photos).unwrap();

    // The Mac sends its own contacts, which are not kept.
    let mac = json!({
        "contacts": [{ "name": "Louise Tremblay", "nickname": "", "birthYear": 1932 }],
        "relations": [{ "words": ["Mother", "mère"], "name": "Louise Tremblay" }],
        "canAsk": false,
    });
    let unknown = ["Inconnu"];
    let expected = json!({ "canAsk": false, "unknown": unknown, "people": [
        { "name": "Jean Roy", "photoYear": 1955, "choices": [
            { "year": 1930, "contact": "Jean Roy" }, { "year": 1961, "contact": "Jean Roy" },
        ] },
    ], "withoutYear": [], "taken": [
        { "name": "Maman", "year": 1932, "contact": "Louise Tremblay" },
        { "name": "Paul Roy", "year": 1999, "contact": "Paul Roy" },
    ] });
    assert_eq!(archive.call("findBirthYears", mac), expected);

    archive.call("setBirthYear", json!({ "name": "Paul Roy", "year": null }));
    archive.call("setBirthYears", json!({ "people": [{ "name": "Jean Roy", "year": 1930 }] }));
    archive.call("setDeathYear", json!({ "name": "Paul Roy", "year": 1980 }));
    let births = archive.book.read(|state| state.birth_years.clone());
    assert_eq!(births, [("jean roy".to_string(), 1930), ("maman".to_string(), 1932)].into());
    let answer = |can_ask: bool, unknown: &[&str]| {
        json!({ "canAsk": can_ask, "unknown": unknown, "people": [], "withoutYear": [], "taken": [] })
    };
    let unknown = answer(true, &["Inconnu", "Paul Roy"]);
    assert_eq!(archive.call("findBirthYears", json!({ "canAsk": true })), unknown);
    // The contact who was born after the death is someone else. The people without a birth year are
    // still told when Verso cannot ask for contacts, such as on Windows.
    let nobody = |unknown: &[&str]| answer(false, unknown);
    assert_eq!(archive.call("findBirthYears", json!({})), nobody(&["Inconnu", "Paul Roy"]));

    archive.call("setDeathYear", json!({ "name": "Paul Roy", "year": null }));
    archive.book.library.index.dismiss(&["birth:paul roy".into(), "birth_unknown:inconnu".into()]).unwrap();
    assert_eq!(archive.call("findBirthYears", json!({})), nobody(&[]));
    let known = json!({ "contacts": [{ "name": "Inconnu", "nickname": "", "birthYear": 1950 }] });
    let taken = json!([{ "name": "Inconnu", "year": 1950, "contact": "Inconnu" }]);
    assert_eq!(archive.call("findBirthYears", known)["taken"], taken);
    // Nothing is left to look for in the contacts of the Mac.
    assert_eq!(archive.call("findBirthYears", json!({ "canAsk": true })), nobody(&[]));
    let asked = archive.book.call("findBirthYears", &json!({ "names": ["Paul Roy"] })).unwrap().unwrap();
    assert_eq!(asked["people"][0]["choices"][0]["year"], 1999);
}

#[test]
fn the_contacts_never_replace_what_the_person_wrote() {
    let archive = Archive::new(&["1.jpg", "2.jpg"]);
    let mut photos = archive.book.library.recall(archive.book.list_media(&archive.rule_id, None, true));
    photos[0].people = ["Maman", "Rose Roy", "Zoé Roy", "Tante Lou"].map(String::from).into();
    photos[1].people = vec!["Paul Roy".into()];
    photos[1].capture_date_raw = Some("1955:07:01 12:00:00".into());
    photos.iter_mut().for_each(|photo| photo.metadata_loaded = true);
    archive.book.library.index.save_metadata(&photos).unwrap();
    archive.call("setBirthYear", json!({ "name": "Rose Roy", "year": 1940 }));

    let contacts = |louise: i32| json!({ "faceModel": "test", "contacts": [
        { "name": "Louise Tremblay", "nickname": "", "birthYear": louise },
        { "name": "Rose Roy", "nickname": "", "birthYear": 1941 },
        { "name": "Paul Roy", "nickname": "", "birthYear": 1999 },
        { "name": "Zoé Roy", "nickname": "", "birthYear": null },
    ] });
    let births = || archive.book.read(|state| state.birth_years.clone().into_iter().collect::<Vec<_>>());
    let of = |name: &str, year| (name.to_string(), year);
    // Nobody is taken for a contact with another name, and a photo is older than this Paul Roy.
    let list = archive.call("useContacts", contacts(1952));
    assert_eq!((&list["years"], births()), (&json!([]), vec![of("rose roy", 1940)]));
    let found = archive.call("findFolderTodo", contacts(1952))["births"].clone();
    assert_eq!(found["people"][0]["photoYear"], 1955);
    assert_eq!(found["withoutYear"], json!([{ "name": "Zoé Roy", "contact": "Zoé Roy" }]));

    // Once the person says who it is, the contact is followed, also when it is corrected.
    archive.call("linkContact", json!({ "name": "Maman", "contact": "Louise Tremblay" }));
    for year in [1952, 1953] {
        let list = archive.call("useContacts", contacts(year));
        assert_eq!(list["years"], json!([{ "name": "Maman", "year": year, "contact": "Louise Tremblay" }]));
        assert_eq!(births(), [of("maman", year), of("rose roy", 1940)]);
    }
    // Undo is for what the person did: here, the choice of the contact. Its year leaves and comes back with it.
    archive.undo();
    archive.call("useContacts", contacts(1953));
    assert_eq!(births(), [of("rose roy", 1940)]);
    archive.redo();
    archive.call("useContacts", contacts(1953));
    assert_eq!(births(), [of("maman", 1953), of("rose roy", 1940)]);

    // A year that is corrected or erased by hand stays so, until the contact is chosen again.
    for year in [Some(1950), None] {
        archive.call("setBirthYear", json!({ "name": "Maman", "year": year }));
        archive.call("useContacts", contacts(1953));
        assert_eq!(archive.book.read(|state| state.birth_years.get("maman").copied()), year);
    }
    archive.call("linkContact", json!({ "name": "Maman", "contact": "Louise Tremblay" }));
    archive.call("useContacts", contacts(1953));
    assert!(births().contains(&of("maman", 1953)));

    // The wrong contact was chosen: its year leaves with it, and comes back with Undo.
    let known = || archive.call("getKnownPerson", json!({ "name": "Maman" }));
    assert_eq!((&known()["birthYear"], &known()["contact"]), (&json!(1953), &json!("Louise Tremblay")));
    archive.call("linkContact", json!({ "name": "Maman", "contact": "Zoé Roy" }));
    assert_eq!((&known()["birthYear"], &known()["contact"]), (&json!(null), &json!("Zoé Roy")));
    archive.undo();
    assert_eq!((&known()["birthYear"], &known()["contact"]), (&json!(1953), &json!("Louise Tremblay")));
    archive.redo();
    assert_eq!((&known()["birthYear"], &known()["contact"]), (&json!(null), &json!("Zoé Roy")));
    archive.undo();

    // The first choice can be taken back too, with the year that it gave. The contacts do not bring it back.
    archive.call("setBirthYear", json!({ "name": "Paul Roy", "year": 1930 }));
    archive.call("linkContact", json!({ "name": "Tante Lou", "contact": "Louise Tremblay" }));
    archive.call("useContacts", contacts(1953));
    assert!(births().contains(&of("tante lou", 1953)));
    archive.undo();
    archive.call("useContacts", contacts(1953));
    let aunt = archive.call("getKnownPerson", json!({ "name": "Tante Lou" }));
    assert_eq!((&aunt["birthYear"], &aunt["contact"]), (&json!(null), &json!(null)));
    assert!(births().contains(&of("paul roy", 1930)), "Only the latest answer is taken back");
}

#[test]
fn an_action_that_works_does_not_repeat_an_earlier_problem() {
    let archive = Archive::new(&["1.jpg"]);
    let other = Problem::Other { detail: "The disk was full".into() };
    for (command, request) in [
        ("createAlbum", json!({ "name": "Rose", "filePaths": [] })),
        ("setBirthYear", json!({ "name": "Rose", "year": 1940 })),
    ] {
        archive.book.report(Some(other.clone()));
        assert_eq!(archive.call(command, request)["lastError"], json!(null), "{command}");
    }
}

#[test]
fn a_corrected_spelling_keeps_the_years_of_a_person() {
    let archive = Archive::new(&["1.jpg", "2.jpg"]);
    let mut photos = archive.book.library.recall(archive.book.list_media(&archive.rule_id, None, true));
    photos[0].people = ["Hélène Roy", "Paul Roy"].map(String::from).into();
    photos[1].people = vec!["Helene Roy".into()];
    photos.iter_mut().for_each(|photo| photo.metadata_loaded = true);
    archive.book.library.index.save_metadata(&photos).unwrap();
    archive.call("setBirthYear", json!({ "name": "Helene Roy", "year": 1940 }));
    archive.call("setDeathYear", json!({ "name": "Helene Roy", "year": 1999 }));

    let unknown = || archive.call("findBirthYears", json!({}))["unknown"].clone();
    assert_eq!(unknown(), json!(["Paul Roy"]));
    let lives = archive.book.read(|state| state.lives());
    assert_eq!((lives.births["hélène roy"], lives.deaths["hélène roy"]), (1940, 1999));
    // Erased under one spelling, it does not come back from the other one.
    archive.call("setBirthYear", json!({ "name": "Hélène Roy", "year": null }));
    assert_eq!(unknown().as_array().unwrap().len(), 3);
    assert_eq!(archive.call("getKnownPeople", json!({})).as_array().unwrap().len(), 3);
}

#[test]
fn one_answer_serves_the_printed_dates_of_a_folder() {
    let files = ["Lac/1.jpg", "Lac/2.jpg", "Lac/3.jpg", "Lac/Été/1.jpg", "Lac/Été/2.jpg", "Lac/Été/3.jpg"];
    let archive = Archive::new(&files);
    let listed = archive.book.list_media(&archive.rule_id, None, true).into_iter();
    let photos: Vec<PathBuf> = listed.map(|(path, _)| path).collect();
    let analyses: Vec<PhotoAnalysis> = photos.iter().map(|path| PhotoAnalysis {
        photo: PhotoStamp::read(path),
        scan: PhotoScan { ocr_date_raw: Some("5 7 94".into()), ..Default::default() },
        faces: Vec::new(),
        look: None,
        setting: None,
    }).collect();
    archive.book.library.index.save("model", &analyses).unwrap();

    let ask = || archive.call("findFolderTodo", json!({ "faceModel": "test" }));
    let found = ask()["printedDates"].clone();
    assert_eq!((&found[0]["order"], &found[0]["trust"]), (&json!("unknown"), &json!(null)), "{found}");
    assert_eq!(found[0]["days"][0]["datesISO"], json!(["1994-07-05", "1994-05-07"]));
    assert_eq!(found[0]["days"][0]["doubts"], json!([{ "kind": "twoReadings" }]));
    let folder = found[0]["folderPath"].clone();
    let answer = |choice: Value| {
        let mut request = choice;
        request["folderPath"] = folder.clone();
        archive.call("setPrintedDatesChoice", request);
    };
    let dates = || {
        let known = archive.book.library.recall(archive.book.list_media(&archive.rule_id, None, true));
        let insights = archive.book.analyze_scans(&known).unwrap().insights;
        [&photos[0], &photos[3]].map(|path| {
            let insight = &insights[path.to_str().unwrap()];
            (insight.suggested_date_iso.clone(), insight.other_date_iso.is_some())
        })
    };
    let day = |date: &str| Some(date.to_string());
    assert_eq!(dates(), [(day("1994-07-05"), true), (day("1994-07-05"), true)]);

    answer(json!({ "order": "monthFirst" }));
    assert_eq!(dates(), [(day("1994-05-07"), false), (day("1994-07-05"), true)]);
    // The subfolder keeps its own question.
    answer(json!({ "trust": "no", "order": "monthFirst" }));
    assert_eq!(dates(), [(None, false), (day("1994-07-05"), true)]);
    let (waiting, answered) = (ask()["printedDates"].clone(), ask()["answeredPrintedDates"].clone());
    assert_eq!((&waiting[0]["trust"], &answered[0]["trust"]), (&json!(null), &json!("no")));

    // The answer follows the folder, and can be taken back.
    archive.book.update(|state| {
        state.follow_moved_folders(&[(archive.root.join("Lac"), archive.root.join("Lake"))]);
    });
    let moved = archive.book.read(|state| state.printed_dates());
    assert_eq!(moved.into_keys().collect::<Vec<_>>(), [archive.root.join("Lake")]);
    archive.book.update(|state| {
        state.follow_moved_folders(&[(archive.root.join("Lake"), archive.root.join("Lac"))]);
    });
    answer(json!({}));
    assert_eq!(dates()[0], (day("1994-07-05"), true));
    assert!(archive.book.read(|state| state.printed_dates().is_empty()));
}

#[test]
fn the_sidecar_of_a_raw_photo_follows_it_everywhere() {
    let files = ["Noël/IMG_7.CR2", "Noël/IMG_7.xmp", "Été/scan1.jpg"];
    let archive = Archive::new(&files);
    let exists = |file: &str| archive.root.join(file).is_file();
    // A sidecar never gets a number of its own.
    assert_eq!(archive.names("Noël"), ["IMG_7.CR2"]);

    let path = archive.root.join("Noël/IMG_7.CR2");
    archive.call("renamePhoto", json!({ "filePath": path, "name": "Sapin" }));
    assert!(exists("Noël/Sapin.CR2") && exists("Noël/Sapin.xmp") && !exists("Noël/IMG_7.xmp"));

    let path = archive.root.join("Noël/Sapin.CR2");
    archive.call("movePhotos", json!({ "filePaths": [path], "relativePath": "Été" }));
    let names = archive.names("Été");
    let moved = names.iter().find(|name| name.ends_with(".CR2")).unwrap();
    assert!(exists(&format!("Été/{}", moved.replace(".CR2", ".xmp"))), "{names:?}");
    archive.undo();
    assert!(exists("Noël/Sapin.CR2") && exists("Noël/Sapin.xmp"));
}

#[cfg(any(target_os = "macos", windows))]
#[test]
fn a_raw_photo_and_its_sidecar_come_back_from_the_trash_together() {
    let archive = Archive::new(&["Noël/IMG_8.CR2", "Noël/IMG_8.xmp"]);
    let path = archive.root.join("Noël/IMG_8.CR2");
    let snapshot = archive.call("trashPhotos", json!({ "filePaths": [path] }));
    assert_eq!(snapshot["recentActivity"][0]["originalFilename"], "IMG_8.CR2", "{snapshot}");
    assert!(fs::read_dir(archive.root.join("Noël")).unwrap().next().is_none());
    archive.undo();
    let snapshot = archive.call("getSnapshot", json!({}));
    assert!(snapshot["lastError"].is_null(), "{snapshot}");
    assert!(path.is_file() && path.with_extension("xmp").is_file());
}

#[test]
fn the_voice_of_a_photo_follows_it_everywhere() {
    let archive = Archive::new(&["Lac/IMG_1.jpg", "Lac/IMG_2.jpg", "Été/IMG_1.heic", "Été/IMG_1.m4a"]);
    let exists = |file: &str| archive.root.join(file).is_file();
    let recording = archive.root.with_extension("recording.m4a");
    fs::write(&recording, "Mamie raconte").unwrap();
    let photo = archive.root.join("Lac/IMG_1.jpg");
    assert!(archive.book.keep_voice(&photo, &recording));
    assert_eq!(archive.names("Lac"), ["IMG_1.jpg", "IMG_2.jpg"], "a voice is not a photo");

    let voice = archive.call("getPhotoVoice", json!({ "filePath": photo }));
    assert_eq!(voice, json!({ "path": photo.with_extension("m4a"), "sound": null }));
    let voice = archive.call("getPhotoVoice", json!({ "filePath": photo, "withSound": true }));
    assert_eq!(voice["sound"], "data:audio/mp4;base64,TWFtaWUgcmFjb250ZQ==");
    let silent = archive.root.join("Lac/IMG_2.jpg");
    let voice = archive.call("getPhotoVoice", json!({ "filePath": silent, "withSound": true }));
    assert_eq!(voice, json!({ "path": null, "sound": null }));

    archive.call("renamePhoto", json!({ "filePath": photo, "name": "Quai" }));
    assert!(exists("Lac/Quai.jpg") && exists("Lac/Quai.m4a") && !exists("Lac/IMG_1.m4a"));
    let snapshot = archive.call("renamePhoto", json!({ "filePath": silent, "name": "Quai" }));
    assert!(!snapshot["lastError"].is_null());
    archive.undo();
    assert!(exists("Lac/IMG_1.jpg") && exists("Lac/IMG_1.m4a"));

    // The other photo named IMG_1 keeps its own voice.
    archive.call("movePhotos", json!({ "filePaths": [photo], "relativePath": "Été" }));
    let names = archive.names("Été");
    let moved = names.iter().find(|name| name.ends_with(".jpg")).unwrap();
    let moved = archive.root.join("Été").join(moved).with_extension("m4a");
    assert_eq!(fs::read(moved).unwrap(), b"Mamie raconte", "{names:?}");
    assert!(exists("Été/IMG_1.m4a"));
    fs::remove_file(recording).unwrap();
}

#[test]
fn a_voice_is_refused_outside_the_watched_folders_and_when_originals_are_protected() {
    let archive = Archive::new(&["Lac/a.jpg", "Lac/b.mov"]);
    let recording = archive.root.with_extension("refused.m4a");
    fs::write(&recording, "voice").unwrap();
    let keep = |photo: &Path| {
        let is_kept = archive.book.keep_voice(photo, &recording);
        let error = archive.call("getSnapshot", json!({}))["lastError"].to_string();
        assert!(is_kept || error.contains("refused.m4a"), "{error}");
        is_kept
    };
    assert!(!keep(&archive.root.with_extension("jpg")));
    assert!(!keep(&archive.root.join("Lac/b.mov")));
    archive.call("setMasterFilesLocked", json!({ "locked": true }));
    assert!(!keep(&archive.root.join("Lac/a.jpg")));
    assert_eq!(fs::read_dir(archive.root.join("Lac")).unwrap().count(), 2);
    fs::remove_file(recording).unwrap();
}

#[cfg(any(target_os = "macos", windows))]
#[test]
fn a_voice_in_the_trash_comes_back_alone_or_with_its_photo() {
    let archive = Archive::new(&["Lac/a.jpg", "Lac/a.m4a"]);
    let photo = archive.root.join("Lac/a.jpg");
    let voice = photo.with_extension("m4a");
    for command in ["removePhotoVoice", "trashPhotos"] {
        let payload = json!({ "filePath": photo, "filePaths": [photo] });
        let snapshot = archive.call(command, payload);
        assert!(snapshot["lastError"].is_null() && !voice.exists(), "{snapshot}");
        assert_eq!(photo.exists(), command == "removePhotoVoice");
        archive.undo();
    let snapshot = archive.call("getSnapshot", json!({}));
        assert!(snapshot["lastError"].is_null(), "{snapshot}");
        assert!(photo.is_file() && voice.is_file());
    }
}

#[test]
fn a_backup_is_started_followed_and_explained_from_the_interface() {
    let archive = Archive::new(&["Noël/a.jpg"]);
    let start = json!({ "checkEverything": false });
    let refused = archive.book.call("startBackup", &start).unwrap().unwrap_err();
    assert_eq!(refused, "Choose where to keep the backup first.");
    let choose = |folder: &Path| archive.book.call_from_host("useBackupFolder", &json!(folder)).unwrap();
    assert!(choose(&archive.root).unwrap_err().contains("“Photos”"));

    let disk = archive.base.join("Disk");
    fs::create_dir(&disk).unwrap();
    let chosen = choose(&disk).unwrap();
    assert_eq!((&chosen["isConnected"], &chosen["completedAt"]), (&json!(true), &Value::Null));
    archive.call("startBackup", start);
    let mut status = archive.call("getBackupStatus", json!({}));
    while !status["progress"].is_null() {
        std::thread::sleep(std::time::Duration::from_millis(5));
        status = archive.call("getBackupStatus", json!({}));
    }
    assert_eq!(status["safeCount"], 1);
    assert!(status["completedAt"].is_string());
    // The folder of this test is on the same disk.
    assert_eq!(status["notices"].as_array().unwrap().len(), 1);
    assert!(disk.join("Verso Backup/Photos/Noël/a.jpg").is_file());

    fs::remove_dir_all(archive.root.join("Noël")).unwrap();
    fs::remove_dir_all(&archive.root).unwrap();
    archive.call("startBackup", json!({ "checkEverything": true }));
    while !archive.call("getBackupStatus", json!({}))["progress"].is_null() {
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
    archive.call("setLanguage", json!({ "language": "fr" }));
    let notices = archive.call("stopBackup", json!({}))["notices"].clone();
    let mut notices = notices.as_array().unwrap().iter();
    let missing = notices.find(|notice| notice["text"] == "Non copiés : 1").unwrap();
    let options = json!({ "isAutomatic": false, "includesCloud": true });
    let status = archive.call("setBackupOptions", options);
    assert_eq!((&status["isAutomatic"], &status["includesCloud"]), (&json!(false), &json!(true)));
    let host = |command: &str, payload: Value| archive.book.call_from_host(command, &payload).unwrap();
    assert_eq!(host("backUpIfDue", Value::Null), Ok(json!(false)));
    assert_eq!(host("releaseBackupDisk", json!(archive.base)), Ok(Value::Null));
    assert!(missing["files"][0].as_str().unwrap().ends_with("Photos — dossier introuvable"));
}

#[test]
fn a_restored_photo_keeps_its_name_and_a_renamed_one_is_not_lost() {
    let archive = Archive::new(&["Lake/IMG_1.jpg", "Lake/IMG_2.jpg"]);
    let disk = archive.base.join("Disk");
    fs::create_dir(&disk).unwrap();
    let host = |command: &str, payload: Value| archive.book.call_from_host(command, &payload).unwrap();
    host("useBackupFolder", json!(disk)).unwrap();
    let wait = || loop {
        let status = archive.call("getBackupStatus", json!({}));
        if status["progress"].is_null() {
            return status;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    };
    assert_eq!(archive.call("getBackupStatus", json!({}))["hasCopies"], false);
    archive.call("startBackup", json!({ "checkEverything": false }));
    assert_eq!(wait()["hasCopies"], true);

    let photo = |name: &str| archive.root.join("Lake").join(name);
    archive.call("renamePhoto", json!({ "filePath": photo("IMG_1.jpg"), "name": "Summer" }));
    // The caption changed: the content does not say anymore that it is the same photo.
    fs::write(photo("Summer.jpg"), "with a caption").unwrap();
    fs::remove_file(photo("IMG_2.jpg")).unwrap();
    let lost = archive.call("findLostPhotos", json!({}));
    let moments = json!([{ "id": "latest", "date": null, "isUncertain": false, "count": 1, "files": ["Photos/Lake/IMG_2.jpg"] }]);
    assert_eq!((&lost["moments"], &lost["earlierFolder"]), (&moments, &Value::Null));

    archive.call("restorePhotos", json!({ "moments": [] }));
    assert_eq!(wait()["restored"], "Photos put back at their place: 0.");
    archive.call("restorePhotos", json!({ "moments": ["latest"] }));
    assert_eq!(wait()["restored"], "Photos put back at their place: 1.");
    assert!(archive.rule().protected_files("Lake").unwrap().contains("IMG_2.jpg"));

    let watched = host("restoreBackupTo", json!(archive.root)).unwrap_err();
    assert_eq!(watched, "Choose a folder that is not in Verso, outside the backup.");
    host("restoreBackupTo", json!(archive.base)).unwrap();
    assert!(wait()["restored"].as_str().unwrap().ends_with("Restored Photos”: 2."));
    assert!(archive.base.join("Restored Photos/Photos/Lake/IMG_1.jpg").is_file());
}

#[test]
fn the_answers_of_the_family_find_a_photo_that_was_renamed_since() {
    use crate::photo_index::{DetectedFace, PhotoAnalysis, PhotoScan, PhotoStamp};
    let archive = Archive::new(&["Lac/a.jpg", "Lac/b.jpg"]);
    // With the separators of the system, like the paths that Verso gives.
    let path = |file: &str| file.split('/').fold(archive.root.clone(), |path, name| path.join(name));
    image::RgbImage::new(60, 40).save(path("Lac/a.jpg")).unwrap();
    let face = |x| DetectedFace { x, y: 0.1, width: 0.1, height: 0.1, embedding: vec![1.0] };
    let analysis = PhotoAnalysis {
        photo: PhotoStamp::read(&path("Lac/a.jpg")),
        scan: PhotoScan::default(),
        faces: vec![face(0.1), face(0.6)],
        look: None,
        setting: None,
    };
    archive.book.library.index.save("model", &[analysis]).unwrap();
    let host = |command, payload| archive.book.call_from_host(command, &payload).unwrap();

    // The panel beside the photo shows them.
    let faces = |files: &[&str]| {
        let paths: Vec<PathBuf> = files.iter().map(|file| path(file)).collect();
        archive.call("suggestPhotoDetails", json!({ "filePaths": paths }))["faces"].as_array().unwrap().len()
    };
    assert_eq!((faces(&["Lac/a.jpg"]), faces(&["Lac/b.jpg"]), faces(&["Lac/a.jpg", "Lac/b.jpg"])), (2, 0, 0));

    // The second file is not a real picture.
    let photos = json!([path("Lac/a.jpg"), path("Lac/b.jpg")]);
    let folder = archive.base.join("Sent");
    fs::create_dir_all(&folder).unwrap();
    let asked = json!({ "filePaths": photos, "page": true, "pdf": true, "folder": folder });
    let written = host("writeQuestionnaire", asked).unwrap();
    assert_eq!((&written["photoCount"], &written["skippedCount"]), (&json!(1), &json!(1)));
    assert_eq!(fs::read_dir(&folder).unwrap().count(), 2);
    let made = archive.call("getQuestionnaires", json!({}));
    let code = made[0]["code"].as_str().unwrap();

    archive.call("renamePhoto", json!({ "filePath": path("Lac/a.jpg"), "name": "Été" }));
    let text = format!("Answers from: Zoé\nPhoto 1\nFace 2: Paul\nWhen: 1962\nPhoto 9\nWhere: Rome\nCode: {code}");
    let answers = host("readQuestionnaire", json!({ "text": text })).unwrap();
    assert_eq!(answers["from"], "Zoé");
    let answered = &answers["photos"][0];
    assert_eq!(in_one_piece(answered["photo"]["filename"].as_str().unwrap()), "Été.jpg");
    assert_eq!((&answered["faces"][0]["name"], &answered["faces"][1]["name"]), (&json!(""), &json!("Paul")));
    assert_eq!((&answered["faces"][1]["x"], &answered["when"]), (&json!(0.6), &json!("1962")));
    let reviewed = json!({ "photos": [answered] });
    let effect = &archive.call("reviewAnswers", reviewed)[0];
    assert_eq!((&effect["date"]["precision"], &effect["patch"]["dateText"]), (&json!("year"), &json!("1962")));
    assert_eq!(effect["patch"]["addedFaceRegions"][0]["name"], "Paul");

    // On paper, every photo of the questionnaire is there to type its answers.
    let reopened = Archive::open(&archive.base);
    let typed = reopened.call_from_host("readQuestionnaire", &json!({ "code": code })).unwrap().unwrap();
    assert_eq!(typed["photos"].as_array().unwrap().len(), 1);
    let empty = host("readQuestionnaire", json!({ "text": "Hello" })).unwrap_err();
    assert_eq!(empty, "Verso found no answers in this text.");
    let unknown = json!({ "text": "Photo 1\nWhen: 1962\nCode: ZZZ" });
    assert!(host("readQuestionnaire", unknown).unwrap_err().contains("ZZZ"));
    fs::remove_file(path("Lac/Été.jpg")).unwrap();
    assert_eq!(host("readQuestionnaire", json!({ "text": text })).unwrap()["missingCount"], 1);
}

fn picture(seed: u32, side: u32) -> image::RgbImage {
    crate::test_pictures::picture(seed).thumbnail_exact(side, side).to_rgb8()
}

#[test]
fn another_computer_reads_the_answers_and_recognizes_the_photos() {
    use crate::photo_index::{PhotoAnalysis, PhotoScan, PhotoStamp};
    let asking = Archive::new(&["Lac/a.jpg", "Lac/b.jpg", "Lac/c.jpg", "Lac/d.jpg"]);
    let names = ["a.jpg", "b.jpg", "c.jpg", "d.jpg"];
    // Scans often share a date that someone gave to all of them.
    let same_date = |archive: &Archive, files: &[PathBuf]| {
        let mut items = archive.book.read_photos(files);
        for item in &mut items {
            item.capture_date_raw = Some("1962:07:01 12:00:00".into());
        }
        archive.book.library.index.save_metadata(&items).unwrap();
    };
    for (seed, name) in names.iter().enumerate() {
        picture(seed as u32, 360).save(asking.root.join("Lac").join(name)).unwrap();
    }
    let folder = asking.base.join("Sent");
    fs::create_dir_all(&folder).unwrap();
    let photos = names.map(|name| asking.root.join("Lac").join(name));
    same_date(&asking, &photos);
    let asked = json!({ "filePaths": photos, "page": true, "folder": folder });
    let written = asking.book.call_from_host("writeQuestionnaire", &asked).unwrap().unwrap();
    let page = written["files"][0].clone();
    let made = asking.call("getQuestionnaires", json!({}));
    let code = made[0]["code"].as_str().unwrap();

    // The same name, a new name, another photo under the same name, and no photo.
    let files = ["2024/a.jpg", "2024/Summer.jpg", "2024/c.jpg"];
    let reading = Archive::new(&files);
    // The index knows a photo by its path, as the system writes it.
    let path = |file: &str| file.split('/').fold(reading.root.clone(), |path, part| path.join(part));
    picture(0, 200).save(path(files[0])).unwrap();
    picture(1, 200).save(path(files[1])).unwrap();
    picture(9, 200).save(path(files[2])).unwrap();
    same_date(&reading, &files.map(path));
    let analyses = files.map(|file| {
        let opened = image::open(path(file)).unwrap();
        let dhash = Some(crate::ai_engine::compute_dhash64_image(&opened));
        PhotoAnalysis {
            photo: PhotoStamp::read(&path(file)),
            scan: PhotoScan { dhash, ..PhotoScan::default() },
            faces: Vec::new(),
            look: None,
            setting: None,
        }
    });
    reading.book.library.index.save("model", &analyses).unwrap();
    let host = |payload| reading.book.call_from_host("readQuestionnaire", &payload).unwrap();

    let text = format!("Photo 1\nWhen: 1961\nPhoto 2\nWhen: 1962\nPhoto 3\nWhen: 1963\nCode: {code}");
    let unknown = host(json!({ "text": text })).unwrap_err();
    assert!(unknown.contains(code) && unknown.contains("the page or the PDF"));
    // The page that was sent teaches the questionnaire, ready to type what is on paper.
    let learned = host(json!({ "filePath": page })).unwrap();
    assert_eq!((learned["photos"].as_array().unwrap().len(), &learned["missingCount"]), (2, &json!(2)));
    assert_eq!(reading.call("getQuestionnaires", json!({}))[0]["code"], code);

    let answers = host(json!({ "text": text })).unwrap();
    let found = |index: usize| {
        let answered = &answers["photos"][index];
        (answered["photo"]["filename"].clone(), answered["when"].clone())
    };
    assert_eq!(found(0), (json!("a.jpg"), json!("1961")));
    assert_eq!(found(1), (json!("Summer.jpg"), json!("1962")));
    assert_eq!((&answers["photos"][2], &answers["missingCount"]), (&Value::Null, &json!(1)));

    // Now that it is known, its photos are followed, and an empty file is only an empty file.
    reading.call("renamePhoto", json!({ "filePath": path(files[1]), "name": "Winter" }));
    let renamed = host(json!({ "text": text })).unwrap();
    assert_eq!(renamed["photos"][1]["photo"]["filename"], "Winter.jpg");
    assert!(host(json!({ "filePath": page })).unwrap_err().contains("no answers"));
}

#[test]
fn many_photos_become_several_questionnaires() {
    let names: Vec<String> = (1..=51).map(|number| format!("Lac/{number:02}.jpg")).collect();
    let archive = Archive::new(&names.iter().map(String::as_str).collect::<Vec<_>>());
    for name in &names {
        image::RgbImage::new(9, 8).save(archive.root.join(name)).unwrap();
    }
    let folder = archive.base.join("Sent");
    fs::create_dir_all(&folder).unwrap();
    let photos: Vec<PathBuf> = names.iter().map(|name| archive.root.join(name)).collect();
    let ask = |photos: &[PathBuf]| {
        let asked = json!({ "filePaths": photos, "page": true, "pdf": true, "folder": folder });
        archive.book.call_from_host("writeQuestionnaire", &asked).unwrap()
    };
    let written = ask(&photos).unwrap();
    assert_eq!((&written["photoCount"], &written["skippedCount"]), (&json!(51), &json!(0)));
    assert_eq!(written["files"].as_array().unwrap().len(), 4);
    assert!(written["files"][2].as_str().unwrap().contains("Who is it 2-2 - "));
    let made = archive.call("getQuestionnaires", json!({}));
    assert_eq!((&made[0]["photoCount"], &made[1]["photoCount"]), (&json!(1), &json!(50)));
    assert_ne!(made[0]["code"], made[1]["code"]);
    let too_many = vec![photos[0].clone(); 501];
    assert!(ask(&too_many).unwrap_err().contains("500"));
}

impl Archive {
    fn finish_backup(&self) -> Value {
        loop {
            let status = self.call("getBackupStatus", json!({}));
            if status["progress"].is_null() {
                return status;
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
    }

    fn back_up(&self) {
        self.call("startBackup", json!({ "checkEverything": false }));
        assert_eq!(self.finish_backup()["notices"], json!([{
            "text": "This copy is on the same disk as your photos. If the disk fails, both are lost.",
            "files": [],
        }]));
    }
}

#[test]
fn a_photo_that_another_program_renamed_and_changed_is_not_ticked_with_the_lost_ones() {
    let archive = Archive::new(&["Lake/note.txt"]);
    let photo = |name: &str| archive.root.join("Lake").join(name);
    picture(1, 360).save(photo("IMG_1.jpg")).unwrap();
    picture(2, 360).save(photo("IMG_2.jpg")).unwrap();
    let dated = |seed, date| crate::test_pictures::photo(seed, date);
    fs::write(photo("IMG_3.jpg"), dated(3, "2024:07:01 10:11:12")).unwrap();
    fs::write(photo("IMG_4.jpg"), dated(4, "2024:07:01 10:11:12")).unwrap();
    let disk = archive.base.join("Disk");
    fs::create_dir_all(&disk).unwrap();
    archive.book.choose_backup_folder(&disk).unwrap();
    archive.back_up();
    for number in 1..=4 {
        fs::remove_file(photo(&format!("IMG_{number}.jpg"))).unwrap();
    }
    picture(1, 200).save(photo("Chalet.jpg")).unwrap();
    // No folder was opened: the index knows how they look, not when they were taken.
    let changed = [dated(3, "2024:07:01 10:11:12"), b"changed".to_vec()].concat();
    fs::write(photo("Dock.jpg"), changed).unwrap();
    // The next photo of a burst is another photo.
    fs::write(photo("Next.jpg"), dated(4, "2024:07:01 10:11:13")).unwrap();
    // The Mac or Windows analyses the new photo in the background.
    use crate::photo_index::{PhotoAnalysis, PhotoScan, PhotoStamp};
    let analyses = ["Chalet.jpg", "Dock.jpg", "Next.jpg"].map(|name| {
        let dhash = Some(crate::ai_engine::compute_dhash64_image(&image::open(photo(name)).unwrap()));
        let scan = PhotoScan { dhash, ..PhotoScan::default() };
        PhotoAnalysis { photo: PhotoStamp::read(&photo(name)), scan, faces: Vec::new(), look: None, setting: None }
    });
    archive.book.library.index.save("model", &analyses).unwrap();

    let lost = archive.call("findLostPhotos", json!({}));
    let expected = json!([
        { "id": "latest", "date": null, "isUncertain": false, "count": 2,
          "files": ["Photos/Lake/IMG_2.jpg", "Photos/Lake/IMG_4.jpg"] },
        { "id": "uncertain", "date": null, "isUncertain": true, "count": 2, "files": [
            "Photos/Lake/IMG_1.jpg — looks like “Lake/Chalet.jpg”",
            "Photos/Lake/IMG_3.jpg — looks like “Lake/Dock.jpg”",
        ] },
    ]);
    assert_eq!(lost["moments"], expected);
    archive.call("restorePhotos", json!({ "moments": ["latest"] }));
    assert_eq!(archive.finish_backup()["restored"], "Photos put back at their place: 2.");
    assert!(photo("IMG_2.jpg").is_file() && !photo("IMG_1.jpg").exists());
    archive.call("restorePhotos", json!({ "moments": ["uncertain"] }));
    archive.finish_backup();
    assert!(photo("IMG_1.jpg").is_file());
}

#[test]
fn only_lost_photos_that_one_could_be_are_opened() {
    use crate::photo_index::{PhotoAnalysis, PhotoScan, PhotoStamp};
    let archive = Archive::new(&["Lake/note.txt"]);
    let photo = |name: &str| archive.root.join("Lake").join(name);
    let analyze = |name: &str| {
        let dhash = Some(crate::ai_engine::compute_dhash64_image(&image::open(photo(name)).unwrap()));
        let scan = PhotoScan { dhash, ..PhotoScan::default() };
        let analysis = PhotoAnalysis { photo: PhotoStamp::read(&photo(name)), scan, faces: Vec::new(), look: None, setting: None };
        archive.book.library.index.save("model", &[analysis]).unwrap();
    };
    let mut lost: Vec<PathBuf> = (0..600).map(|index| archive.base.join(format!("{index}.jpg"))).collect();
    lost.iter().for_each(|path| write(path));
    let photo_of = |seed, date| crate::test_pictures::photo(seed, date);
    fs::write(&lost[599], photo_of(1, "2024:07:01 10:11:12")).unwrap();

    // Every photo of the folder has another date.
    fs::write(photo("Dated.jpg"), photo_of(2, "2023:01:02 03:04:05")).unwrap();
    analyze("Dated.jpg");
    archive.book.read_photos(&[photo("Dated.jpg")]);
    assert_eq!(archive.book.find_resembling(&lost[599..]).unwrap(), [None]);
    assert_eq!(archive.book.looks.count(), 0);

    // The last one is compared like the first ones.
    picture(1, 200).save(photo("Undated.jpg")).unwrap();
    analyze("Undated.jpg");
    let found = archive.book.find_resembling(&lost).unwrap();
    assert_eq!((&found[0], &found[599]), (&None, &Some(photo("Undated.jpg"))));
    assert_eq!(archive.book.looks.count(), 600);
    // What was opened is known, until the file changes.
    fs::write(&lost[599], photo_of(3, "2024:07:01 10:11:12")).unwrap();
    lost.drain(..599);
    assert_eq!(archive.book.find_resembling(&lost).unwrap(), [None]);
}

#[test]
fn history_knows_every_photo_that_had_a_name() {
    let archive = Archive::new(&["Lake/IMG_1.jpg", "Lake/a.jpg", "Lake/b.jpg"]);
    let path = |name: &str| archive.root.join("Lake").join(name);
    let rename = |from: &str, to: &str| {
        archive.call("renamePhoto", json!({ "filePath": path(from), "name": to }));
    };
    rename("IMG_1.jpg", "First");
    archive.add(&["Lake/IMG_1.jpg"]);
    rename("IMG_1.jpg", "Second");
    rename("First.jpg", "Oldest");
    rename("a.jpg", "c");
    rename("b.jpg", "a");
    rename("c.jpg", "b");
    let renamed = archive.book.read(|state| super::restore::renamed(&state.recent_activity));
    let mut first = renamed[&path("IMG_1.jpg")].clone();
    first.sort();
    assert_eq!(first, [path("Oldest.jpg"), path("Second.jpg")]);
    assert_eq!((&renamed[&path("a.jpg")], &renamed[&path("b.jpg")]), (&vec![path("b.jpg")], &vec![path("a.jpg")]));
}

#[test]
fn preferences_and_history_come_back_on_another_computer() {
    let old = Archive::new(&["Lake/a.jpg", "Lake/b.jpg", "Lake/c.jpg", "Lake/d.jpg", "Lake/e.jpg"]);
    let rename = |archive: &Archive, path: PathBuf, name: &str| {
        archive.call("renamePhoto", json!({ "filePath": path, "name": name }));
    };
    let lake = old.root.join("Lake");
    rename(&old, lake.join("a.jpg"), "First");
    rename(&old, lake.join("First.jpg"), "Dock");
    rename(&old, lake.join("b.jpg"), "Boat");
    rename(&old, lake.join("c.jpg"), "Undone");
    old.call("setPreferences", json!({ "appearance": "dark", "textScale": "large" }));
    old.call("setMasterFilesLocked", json!({ "locked": true }));
    let disk = old.base.join("Disk");
    fs::create_dir_all(&disk).unwrap();
    old.book.choose_backup_folder(&disk).unwrap();
    old.back_up();

    let new = Archive::new(&["Mine/z.jpg"]);
    let everything = new.base.join("Restored Photos");
    // The person deleted one photo and gave its first name back to another one.
    for name in ["Dock.jpg", "c.jpg", "d.jpg", "e.jpg"] {
        write(&everything.join("Photos").join("Lake").join(name));
    }
    new.book.add_folder(&everything, RuleTargetMode::Subfolders).unwrap();
    new.book.choose_backup_folder(&disk).unwrap();
    rename(&new, new.root.join("Mine/z.jpg"), "Newest");
    new.call("setPreferences", json!({ "appearance": "light" }));

    let restored = || new.call("restoreSettings", json!({}))["restored"].clone();
    let text = restored();
    let text = text.as_str().unwrap();
    assert!(text.contains("renamed photos in the history: 2, your preferences."), "{text}");
    let state = new.book.read(Clone::clone);
    let expected = Preferences {
        appearance: Appearance::Light,
        text_scale: super::model::TextScale::Large,
        ..Preferences::default()
    };
    assert_eq!((&state.preferences, state.master_files_locked), (&expected, true));
    let names: Vec<_> = state.recent_activity.iter().map(|record| record.new_filename.as_str()).collect();
    assert_eq!(names, ["Newest.jpg", "Dock.jpg", "First.jpg"]);
    assert_eq!(restored(), "Verso already has these albums and settings.");

    // The history of the other computer can be undone here.
    new.call("setMasterFilesLocked", json!({ "locked": false }));
    for _ in 0..3 {
        new.book.undo_latest_action();
    }
    assert!(everything.join("Photos/Lake/a.jpg").is_file() && new.root.join("Mine/z.jpg").is_file());
    assert!(new.book.read(|state| state.recent_activity.is_empty()));
}

#[test]
fn albums_and_settings_come_back_on_another_computer() {
    let old = Archive::new(&["Lake/a.jpg", "Lake/b.jpg", "Trip/c.jpg"]);
    let photo = |archive: &Archive, name: &str| archive.root.join("Lake").join(name);
    let photos = [photo(&old, "a.jpg"), photo(&old, "b.jpg")];
    old.call("createAlbum", json!({ "name": "Summer", "filePaths": photos }));
    let search = json!({ "text": "lake", "tokens": [], "filter": "all" });
    old.call("createAlbum", json!({ "name": "Lakes", "filePaths": [], "search": search }));
    old.call("setBirthYear", json!({ "name": "Rose", "year": 1931 }));
    old.call("setDeathYear", json!({ "name": "Rose", "year": 2004 }));
    old.book.update_rule(&old.rule_id, |rule| {
        rule.override_mut("Lake").custom_prefix = "Holidays".into();
        rule.override_mut("Gone").custom_prefix = "Gone".into();
        let hidden = PrintedDatesChoice { trust: Some(PrintedDatesTrust::No), order: None };
        rule.printed_dates = ["Lake", "Gone"].map(|name| (name.to_string(), hidden.clone())).into();
    });
    let disk = old.base.join("Disk");
    fs::create_dir_all(&disk).unwrap();
    old.book.choose_backup_folder(&disk).unwrap();
    old.back_up();

    // Everything was copied there, but Verso does not watch the folder yet.
    let new = Archive::new(&["Other/z.jpg"]);
    new.book.choose_backup_folder(&disk).unwrap();
    new.call("createAlbum", json!({ "name": "Mine", "filePaths": [new.root.join("Other/z.jpg")] }));
    let restored = |archive: &Archive| archive.call("restoreSettings", json!({}))["restored"].clone();
    let waiting = "Some are waiting for these folders: Photos. Add them to Verso, then start again.";
    assert_eq!(restored(&new), format!("Brought back — albums: 1, birth years: 1, death years: 1. {waiting}"));

    let everything = new.base.join("Restored Photos");
    for name in ["Lake/a.jpg", "Lake/b.jpg", "Trip/c.jpg"] {
        write(&everything.join("Photos").join(name));
    }
    let id = new.book.add_folder(&everything, RuleTargetMode::Subfolders).unwrap();
    assert_eq!(restored(&new), "Brought back — albums: 1, folders with their settings: 1.");
    let state = new.book.read(Clone::clone);
    let names: Vec<_> = state.albums.iter().map(|album| album.name.as_str()).collect();
    assert_eq!(names, ["Mine", "Lakes", "Summer"]);
    let place = everything.join("Photos").join("Lake");
    let expected = ["a.jpg", "b.jpg"].map(|name| place.join(name).to_string_lossy().into_owned());
    assert_eq!(state.albums[2].photos, expected);
    let rule = state.rules.iter().find(|rule| rule.id == id).unwrap();
    assert_eq!(rule.override_for("Photos/Lake").unwrap().custom_prefix, "Holidays");
    assert!(rule.override_for("Photos/Gone").is_none());
    assert_eq!(rule.printed_dates.keys().collect::<Vec<_>>(), ["Photos/Lake"]);
    assert_eq!((state.birth_years.len(), state.death_years.len()), (1, 1));

    // What the person changes afterwards stays.
    new.call("removePhotosFromAlbum", json!({ "albumID": state.albums[2].id, "filePaths": [expected[0]] }));
    assert_eq!(restored(&new), "Verso already has these albums and settings.");
    assert_eq!(new.book.read(|state| state.albums[2].photos.clone()), expected[1..]);
}

#[test]
fn shows_the_photos_of_a_folder_or_of_an_album() {
    let archive = Archive::new(&["1984/b10.jpg", "1984/b9.jpg", "1992/Noel.jpg"]);
    let names = |answer: &Value| -> Vec<(String, Vec<String>)> {
        let sections = answer["sections"].as_array().unwrap().iter();
        let name = |path: &Value| {
            Path::new(path.as_str().unwrap()).file_name().unwrap().to_string_lossy().to_string()
        };
        sections
            .map(|section| {
                let paths = section["filePaths"].as_array().unwrap();
                (section["folder"].as_str().unwrap().into(), paths.iter().map(name).collect())
            })
            .collect()
    };
    let all = archive.call("viewPhotos", json!({ "groupsFolders": true }));
    assert_eq!(
        names(&all),
        [
            ("1984".into(), vec!["b9.jpg".into(), "b10.jpg".into()]),
            ("1992".into(), vec!["Noel.jpg".into()]),
        ]
    );
    assert_eq!(all["counts"]["missingDate"], 3);

    let found = archive.call("viewPhotos", json!({ "search": { "text": "noël" } }));
    assert_eq!(names(&found), [(String::new(), vec!["Noel.jpg".into()])]);
    let one = archive.root.join("1984/b10.jpg");
    let among = archive.call("viewPhotos", json!({ "among": [one] }));
    assert_eq!(names(&among), [(String::new(), vec!["b10.jpg".into()])]);
    let inside = archive.call("viewPhotos", json!({ "relativeSubfolderPath": "1992" }));
    assert_eq!(names(&inside), [(String::new(), vec!["Noel.jpg".into()])]);
}

#[test]
fn never_says_that_the_originals_are_protected_when_this_was_not_saved() {
    let archive = Archive::new(&["1978/a.jpg"]);
    // Nothing can replace a folder that has the name of the settings file.
    let state_file = archive.base.join("state.json");
    fs::remove_file(&state_file).unwrap();
    fs::create_dir_all(state_file.join("in the way")).unwrap();
    let lock = json!({ "locked": true });
    let refused = archive.book.call("setMasterFilesLocked", &lock).unwrap();
    assert!(refused.is_err(), "{refused:?}");
    assert_eq!(archive.call("getMasterFilesLocked", json!({}))["masterFilesLocked"], false);

    fs::remove_dir_all(&state_file).unwrap();
    assert_eq!(archive.call("setMasterFilesLocked", lock)["masterFilesLocked"], true);
    assert!(archive.call("getSnapshot", json!({}))["lastError"].is_null());
}

#[test]
fn proposes_what_the_photos_of_a_folder_miss() {
    let files = ["Noël 1997/596295-1.jpg", "Noël 1997/596295-2.jpg", "Noël 1997/596295-3.jpg"];
    let archive = Archive::new(&files);
    let mut photos = archive.book.library.recall(archive.book.list_media(&archive.rule_id, None, true));
    photos[0].city = Some("Percé".into());
    photos[0].capture_date_raw = Some("1997:12:24 20:00:00".into());
    photos[0].people = vec!["Rose".into()];
    photos.iter_mut().for_each(|photo| photo.metadata_loaded = true);
    archive.book.library.index.save_metadata(&photos).unwrap();
    let paths: Vec<&String> = photos.iter().map(|photo| &photo.file_path).collect();

    let one = archive.call("suggestPhotoDetails", json!({ "filePaths": [paths[1]] }));
    assert_eq!((&one["date"]["source"], &one["date"]["dateText"]), (&json!("roll"), &json!("1997-12-24")));
    assert_eq!(one["neighborPlace"]["place"]["city"], "Percé");
    assert_eq!(one["dateProblem"], Value::Null);

    let todo = || archive.call("findFolderTodo", json!({ "faceModel": "test" }));
    let all = todo();
    assert_eq!(all["suggestions"]["dates"][0]["filePaths"], json!(paths[1..]));
    assert_eq!(all["suggestions"]["places"][0]["filePaths"], json!(paths[1..]));
    assert_eq!(all["safeCount"], 2 * (paths.len() - 1), "{all}");
    archive.call("answerEvent", json!({ "filePaths": paths, "isSameEvent": true }));
    let event = todo();
    assert_eq!(event["events"][0]["place"]["missing"], json!(paths[1..]));
    assert_eq!(event["events"][0]["name"], "Percé, December 24, 1997");
    assert_eq!(event["suggestions"]["places"], json!([]), "their event already gives them a place");

    let shared = archive.call("findSharedDetails", json!({ "groups": [paths, [paths[1]]] }));
    assert_eq!(shared[0]["date"]["displayLabel"], "December 24, 1997");
    assert_eq!(shared[0]["place"]["missing"], json!(paths[1..]));
    // Nothing is known of this photo alone: its folder gives the name.
    assert_eq!(shared[1], json!({ "name": "Noël 1997", "date": null, "place": null }));

    archive.call("setBirthYear", json!({ "name": "Rose", "year": 2001 }));
    let problem = json!({ "kind": "beforeBirth", "person": { "name": "Rose", "birthYear": 2001, "deathYear": null } });
    let first = archive.call("suggestPhotoDetails", json!({ "filePaths": [paths[0]] }));
    assert_eq!(first["dateProblem"], problem);
    let first_row = &todo()["rows"][0];
    assert_eq!((&first_row["kind"], &first_row["photoCount"]), (&json!("impossibleDate"), &json!(1)));
    let wrong = archive.call("viewPhotos", json!({ "slice": { "kind": "gap", "gap": "impossibleDate" } }));
    assert_eq!(wrong["sections"][0]["filePaths"], json!([paths[0]]));

    let keys: Vec<String> = paths.iter().map(|path| format!("pred_date:{path}")).collect();
    archive.book.library.index.dismiss(&keys).unwrap();
    assert_eq!(todo()["suggestions"]["dates"], json!([]));
}

#[test]
fn an_answer_given_by_mistake_is_taken_back() {
    let archive = Archive::new(&["1.jpg", "2.jpg"]);
    let index = &archive.book.library.index;
    let path = |name: &str| archive.root.join(name).to_string_lossy().to_string();
    let paths = [path("1.jpg"), path("2.jpg")];
    let refused = || {
        let mut keys: Vec<String> = index.dismissed().unwrap().into_iter().collect();
        keys.sort();
        keys
    };
    let next = || archive.book.steps().undo;

    let keys = [format!("face:{}:120:80", paths[0]), format!("ocr_date:{}", paths[1])];
    for key in &keys {
        archive.call("dismissAISuggestions", json!({ "keys": [key] }));
    }
    // A refusal that was already there is not taken back with the next one.
    archive.call("dismissAISuggestions", json!({ "keys": [keys[1]] }));
    assert_eq!((refused(), next()), (keys.to_vec(), Some(ActionLabel::Answer)));
    archive.undo();
    assert_eq!(refused(), keys[..1]);
    archive.redo();
    assert_eq!(refused(), keys);

    // The suggestion comes back for the photo where it is now.
    let moved = path("3.jpg");
    fs::rename(&paths[1], &moved).unwrap();
    archive.book.follow_renames(&[(paths[1].clone().into(), moved.clone().into())]);
    assert_eq!(refused(), [keys[0].clone(), format!("ocr_date:{moved}")]);
    archive.undo();
    archive.undo();
    assert_eq!((refused(), next()), (vec![], None));

    // One click that also made an album is one action, and one undo.
    let paths = [paths[0].clone(), moved];
    archive.call("answerEvent", json!({ "filePaths": paths, "isSameEvent": false }));
    archive.call("createAlbum", json!({ "name": "Lac", "filePaths": paths }));
    archive.call("answerEvent", json!({ "filePaths": paths, "isSameEvent": true, "completesLast": true }));
    let albums = || archive.book.read(|state| state.albums.len());
    let is_confirmed = || {
        let answers = index.event_answers().unwrap();
        paths.each_ref().map(|path| answers.get(path).map(|answer| *answer != EventAnswer::Refused))
    };
    assert_eq!(next(), Some(ActionLabel::CreateAlbum));
    archive.undo();
    assert_eq!((albums(), is_confirmed(), next()), (0, [Some(false); 2], Some(ActionLabel::Answer)));
    archive.redo();
    assert_eq!((albums(), is_confirmed(), archive.book.steps().redo), (1, [Some(true); 2], None));

    // Everything that was refused can be asked again, and this too is undone.
    archive.undo();
    archive.call("dismissAISuggestions", json!({ "keys": [keys[0]] }));
    archive.call("restoreSuggestions", json!({}));
    assert_eq!((refused(), is_confirmed()), (vec![], [None; 2]));
    archive.undo();
    assert_eq!((refused(), is_confirmed()), (vec![keys[0].clone()], [Some(false); 2]));
}

#[test]
fn a_folder_with_trusted_printed_dates_is_not_proposed_twice() {
    let archive = Archive::new(&["Lac/1.jpg", "Lac/2.jpg", "Lac/3.jpg"]);
    let listed = archive.book.list_media(&archive.rule_id, None, true).into_iter();
    let photos: Vec<PathBuf> = listed.map(|(path, _)| path).collect();
    let analyses: Vec<PhotoAnalysis> = photos.iter().map(|path| PhotoAnalysis {
        photo: PhotoStamp::read(path),
        scan: PhotoScan { ocr_date_raw: Some("25 7 94".into()), ..Default::default() },
        faces: Vec::new(),
        look: None,
        setting: None,
    }).collect();
    archive.book.library.index.save("model", &analyses).unwrap();

    let folder = archive.call("findFolderTodo", json!({ "faceModel": "test" }))["printedDates"][0]["folderPath"].clone();
    let sizes = || {
        let found = archive.call("findFolderTodo", json!({ "faceModel": "test" }));
        let groups = found["suggestions"]["dates"].as_array().unwrap().clone();
        groups.iter().map(|group| group["filePaths"].as_array().unwrap().len()).collect::<Vec<_>>()
    };
    assert!(sizes().is_empty(), "the folder has its own question");
    archive.call("setPrintedDatesChoice", json!({ "folderPath": folder, "trust": "oneByOne", "order": null }));
    assert_eq!(sizes(), [1, 1, 1]);
}

#[test]
fn reads_what_a_person_types_or_says() {
    let archive = Archive::new(&[]);
    let dates = archive.call("readDates", json!({ "texts": ["summer 1962", "the ice storm"] }));
    assert_eq!((&dates[0]["exifDateString"], &dates[1]), (&json!("1962:07:01 12:00:00"), &Value::Null));
    // An erased field takes away what the photo says.
    let text = json!({ "filePath": "", "dateText": " ", "placeText": "" });
    let edit = crate::metadata_engine::MetadataEdit { path: "a.jpg".into(), patch: serde_json::from_value(text).unwrap() };
    let erased = archive.book.read_choices(&[edit]).remove(0).patch;
    assert!(erased.removes_date && erased.removes_position && erased.exif_date_string.is_none());
    assert_eq!((erased.city.as_deref(), erased.sublocation.as_deref()), (Some(""), Some("")));

    let said = json!({ "text": "Christmas 1974 with Rose in Montréal", "knownPeople": ["Rose"] });
    let story = archive.call("readStory", said);
    assert_eq!((&story["people"], &story["place"]["city"]), (&json!(["Rose"]), &json!("Montréal")));
    assert_eq!(archive.call("findKnownPlaces", json!({ "text": "magog" }))[0]["city"], "Magog");

    let read = |patch: Value| {
        let patch = serde_json::from_value(patch).unwrap();
        let edit = crate::metadata_engine::MetadataEdit { path: PathBuf::from("a.jpg"), patch };
        let read = archive.book.read_choices(&[edit]).remove(0).patch;
        assert_eq!((&read.date_text, &read.place_text), (&None, &None));
        read
    };
    let about = read(json!({ "dateText": "about 1962", "placeText": "Percé, Québec" }));
    assert_eq!(about.exif_date_string.as_deref(), Some("1962:01:01 12:00:00"));
    assert_eq!(about.added_captions.len(), 1);
    // The museum of the previous town is not in this one.
    assert_eq!((about.city.as_deref(), about.sublocation.as_deref()), (Some("Percé"), Some("")));
    assert!(about.gps.is_some());
    // The person wrote something else: nothing is added to it.
    let written = read(json!({ "dateText": "about 1962", "placeText": " grandma's ", "caption": "At the lake" }));
    assert!(written.added_captions.is_empty());
    assert_eq!((written.city, written.sublocation.as_deref()), (None, Some("grandma's")));
    // With another place, the town of before and its position go away together.
    assert!(!written.removes_position);
    let moved = read(json!({ "placeText": "grandma's", "city": "" }));
    assert!(moved.removes_position && moved.sublocation.as_deref() == Some("grandma's"));
    assert!(read(json!({ "dateText": "1962" })).added_captions.is_empty());
    // The engine refuses this text, and then changes nothing in the photo.
    assert_eq!(read(json!({ "dateText": "the ice storm" })).exif_date_string.as_deref(), Some("the ice storm"));
}

#[test]
fn a_typed_text_waits_for_its_photos_and_follows_them() {
    let archive = Archive::new(&["Lac/a.jpg", "Lac/b.jpg", "Lac/c.jpg"]);
    let path = |name: &str| archive.root.join("Lac").join(name);
    let save = |names: &[&str], fields: Value| {
        let paths: Vec<_> = names.iter().map(|name| path(name)).collect();
        archive.call("saveDraft", json!({ "filePaths": paths, "fields": fields }));
    };
    let drafts = || archive.call("getDrafts", json!({}));
    save(&["a.jpg"], json!({ "date": "1978" }));
    save(&["a.jpg", "b.jpg"], json!({ "people": "Rose", "caption": "" }));
    // The same photos in another order: the new text takes the place of the other.
    save(&["b.jpg", "a.jpg"], json!({ "people": "Rose, Paul", "caption": "" }));
    assert_eq!(drafts().as_array().unwrap().len(), 2);
    assert_eq!(drafts()[1]["fields"], json!({ "people": "Rose, Paul", "caption": "" }));

    archive.call("renamePhoto", json!({ "filePath": path("a.jpg"), "name": "Chalet" }));
    assert_eq!(drafts()[0]["filePaths"], json!([path("Chalet.jpg")]));
    assert_eq!(drafts()[1]["filePaths"], json!([path("b.jpg"), path("Chalet.jpg")]));
    // What the person typed while Verso renamed the photo.
    save(&["a.jpg"], json!({ "date": "1979" }));
    assert_eq!(drafts()[1], json!({ "filePaths": [path("Chalet.jpg")], "fields": { "date": "1979" } }));
    // Still there after the app closes.
    assert_eq!(serde_json::to_value(Archive::open(&archive.base).drafts()).unwrap(), drafts());

    archive.undo();
    assert_eq!(drafts()[1]["filePaths"], json!([path("a.jpg")]));
    save(&["a.jpg"], json!({}));
    save(&["a.jpg", "b.jpg"], json!({}));
    assert_eq!(drafts(), json!([]));
}

#[test]
fn a_text_changed_after_a_rename_or_its_undo_finds_its_photo() {
    let archive = Archive::new(&["Lac/a.jpg", "Lac/b.jpg"]);
    let path = |name: &str| archive.root.join("Lac").join(name);
    let save = |names: &[&str], fields: Value| {
        let paths: Vec<_> = names.iter().map(|name| path(name)).collect();
        archive.call("saveDraft", json!({ "filePaths": paths, "fields": fields }));
    };
    let drafts = || archive.call("getDrafts", json!({}));
    archive.call("renamePhoto", json!({ "filePath": path("a.jpg"), "name": "c" }));
    save(&["c.jpg", "b.jpg"], json!({ "caption": "At the lake" }));
    archive.undo();
    assert_eq!(drafts()[0]["filePaths"], json!([path("a.jpg"), path("b.jpg")]));
    // The screen still has the name that was just taken back.
    save(&["c.jpg", "b.jpg"], json!({ "caption": "At the cottage" }));
    assert_eq!(
        drafts(),
        json!([{ "filePaths": [path("a.jpg"), path("b.jpg")], "fields": { "caption": "At the cottage" } }])
    );
    // Another photo had this name before: the latest one counts.
    archive.call("renamePhoto", json!({ "filePath": path("b.jpg"), "name": "c" }));
    archive.call("renamePhoto", json!({ "filePath": path("c.jpg"), "name": "d" }));
    save(&["a.jpg", "c.jpg"], json!({}));
    assert_eq!(drafts(), json!([]));
}

#[test]
fn a_text_typed_while_its_photo_is_renamed_follows_it() {
    let archive = Archive::new(&["Lac/0.jpg"]);
    let (book, folder) = (&archive.book, archive.root.join("Lac"));
    // The text can arrive at any moment of a rename.
    for round in 0..40 {
        let photo = folder.join(format!("{round}.jpg"));
        let draft = json!({ "filePaths": [photo], "fields": { "caption": round.to_string() } });
        let is_renamed = AtomicBool::new(false);
        std::thread::scope(|scope| {
            scope.spawn(|| {
                while !is_renamed.load(Ordering::Relaxed) {
                    book.save_draft(serde_json::from_value(draft.clone()).unwrap()).unwrap();
                }
            });
            book.rename_photo(&photo, &(round + 1).to_string());
            is_renamed.store(true, Ordering::Relaxed);
        });
        let kept = serde_json::to_value(book.drafts()).unwrap();
        let renamed = folder.join(format!("{}.jpg", round + 1));
        assert_eq!(kept.as_array().unwrap().len(), 1, "{kept}");
        assert_eq!(kept[0]["filePaths"], json!([renamed]));
    }
}

#[test]
fn a_sidebar_shows_the_folders_between_a_watched_folder_and_its_photos() {
    let archive = Archive::new(&["1990s/10 Noël/a.jpg", "1990s/10 Noël/b.jpg", "1990s/2 Été/c.jpg", "Divers/d.jpg"]);
    let tree = json!(archive.book.snapshot().rules[0].folder_tree);
    assert_eq!((&tree[0]["name"], &tree[0]["mediaFileCount"]), (&json!("1990s"), &json!(3)));
    assert_eq!(tree[0]["children"][0]["relativePath"], "1990s/2 Été");
    assert_eq!(tree[0]["children"][1]["name"], "10 Noël");
    assert_eq!((&tree[1]["name"], &tree[1]["children"]), (&json!("Divers"), &json!([])));
}

#[test]
fn a_face_that_is_found_again_keeps_its_name() {
    let archive = Archive::new(&[]);
    let face = |id: &str, name: &str, x: f64| {
        json!({ "id": id, "name": name, "x": x, "y": 0.5, "width": 0.2, "height": 0.2, "source": "manual" })
    };
    let request = json!({ "faces": [face("a", "Rose", 0.3)], "detected": [face("b", "", 0.32), face("c", "", 0.8)] });
    let merged = archive.call("mergeFaces", request);
    assert_eq!((&merged[0]["name"], &merged[1]["id"]), (&json!("Rose"), &json!("c")));
    assert_eq!(merged.as_array().unwrap().len(), 2);
}

#[test]
fn a_new_folder_keeps_the_names_of_its_photos_until_the_person_asks() {
    let archive = Archive::new(&["Chalet/IMG_0410.jpg", "Chalet/Paul au lac.jpg", "Chalet/20190714_153012.jpg"]);
    let everything = archive.base.join("Autres");
    write(&everything.join("été  1985/DSC00012.jpg"));
    let id = archive.book.add_folder(&everything, RuleTargetMode::Subfolders).unwrap();
    write(&everything.join("été  1985/DSC00013.jpg"));
    let change = DiskChange { path: everything.clone(), includes_subfolders: true };
    archive.book.disk_changed(&[change]);
    assert_eq!(files::read_folder(&everything.join("été  1985")).unwrap(), ["DSC00012.jpg", "DSC00013.jpg"]);

    // The ones that a person named are left alone.
    let request = json!({ "ruleID": archive.rule_id, "onlyCameraNames": true });
    let preview = archive.book.call("previewNumberExisting", &request).unwrap().unwrap();
    assert_eq!(preview["totalFiles"], 2);
    archive.call("executeNumberExisting", json!({ "onlyCameraNames": true }));
    assert_eq!(archive.names("Chalet"), ["Chalet-1.jpg", "Chalet-2.jpg", "Paul au lac.jpg"]);

    // Asked by the person, it also works in a folder that does not number its new photos.
    archive.book.call("executeNumberExisting", &json!({ "ruleID": id })).unwrap().unwrap();
    assert_eq!(files::read_folder(&everything.join("été  1985")).unwrap(), ["été  1985-1.jpg", "été  1985-2.jpg"]);
}

#[test]
fn the_names_of_a_camera_are_proposed_once_when_the_person_refuses() {
    let archive = Archive::new(&["Chalet/IMG_0410.jpg", "Chalet/Paul au lac.jpg"]);
    let found = || {
        let found = archive.book.find_camera_names(&archive.rule_id, None).unwrap();
        (serde_json::to_value(&found.samples).unwrap(), found)
    };
    let (samples, names) = found();
    assert_eq!(samples, json!([{ "originalFilename": "IMG_0410.jpg", "newFilename": "Chalet-1.jpg" }]));
    assert_eq!(names.file_paths, [archive.rule().folder("Chalet/IMG_0410.jpg").to_string_lossy()]);
    archive.book.library.index.dismiss(&[names.dismiss_key]).unwrap();
    assert!(found().1.file_paths.is_empty());
}

#[test]
fn the_welcome_comes_once_and_the_news_only_after_an_update() {
    let archive = Archive::new(&["Lake/Lake-1.jpg"]);
    let new = Archive::open(&archive.base.join("New computer"));
    let ask = |book: &RuleBook, payload: Value| book.call("getIntroduction", &payload).unwrap().unwrap();
    let call = |book: &RuleBook| book.call("introductionSeen", &json!({})).unwrap().unwrap();

    // Someone who has never used Verso.
    assert_eq!(ask(&new, json!({}))["kind"], "welcome");
    call(&new);
    assert_eq!(ask(&new, json!({})), Value::Null);
    // It stays in the Help menu, with the news.
    assert_eq!(ask(&new, json!({ "page": "welcome" }))["kind"], "welcome");
    assert_eq!(ask(&new, json!({ "page": "news" }))["kind"], "news");

    // Someone whose folders are already there only reads what changed, once.
    assert_eq!(ask(&archive.book, json!({}))["kind"], "news");
    call(&archive.book);
    assert_eq!(ask(&Archive::open(&archive.base), json!({})), Value::Null);
}
