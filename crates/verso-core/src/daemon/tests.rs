//! The commands of the interface, on real photos.

use super::*;
use crate::local_faces::face_model;
use crate::test_pictures::save_portrait;
use crate::naming::RuleTargetMode;
use crate::safe_file::canonical;
use crate::thumbnails::open_upright;
use serde_json::json;
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

fn write_real_png(path: &Path, width: u32, height: u32) {
    let img: image::ImageBuffer<image::Rgba<u8>, Vec<u8>> =
        image::ImageBuffer::from_fn(width, height, |x, y| {
            image::Rgba([(x % 255) as u8, (y % 255) as u8, 160, 255])
        });
    img.save(path).unwrap();
}

#[test]
fn dispatches_rule_lifecycle_renames_undo_and_two_phase_media_listing() {
    let tmp = std::env::temp_dir().join(format!("verso-daemon-test-{}", std::process::id()));
    let _ = fs::remove_dir_all(&tmp);
    let root = tmp.join("Archive");
    let sub = root.join("vacances 1985");
    fs::create_dir_all(&sub).unwrap();
    write_real_png(&sub.join("existing.png"), 40, 30);

    let daemon = Arc::new(VersoDaemon::new(
        Some(tmp.join("state.json")),
        tmp.join("index.sqlite"),
    ));

    let rule_id = daemon.rules.add_folder(&root, RuleTargetMode::Subfolders).unwrap();
    daemon.rules.call("updateRule", &json!({ "ruleID": rule_id, "isEnabled": true })).unwrap().unwrap();

    let noop: Arc<dyn Fn(MediaMetadataBatchEventDTO) + Send + Sync> = Arc::new(|_| {});

    // Capitalize subfolder ("vacances 1985" -> "Vacances 1985")
    let cap_preview = daemon
        .dispatch(
            "previewCapitalizeFolders",
            json!({ "ruleID": rule_id }),
            Arc::clone(&noop),
        )
        .unwrap();
    assert_eq!(cap_preview["totalFolders"], 1);

    let after_cap = daemon
        .dispatch(
            "executeCapitalizeFolders",
            json!({ "ruleID": rule_id, "syncFilenames": true }),
            Arc::clone(&noop),
        )
        .unwrap();
    assert_eq!(
        after_cap["rules"][0]["discoveredSubfolders"][0]["folderName"],
        "Vacances 1985"
    );

    // Drop a real PNG photo after baseline and scanRuleNow -> stamps Vacances 1985-1.png
    let cap_sub = root.join("Vacances 1985");
    write_real_png(&cap_sub.join("  new   drop .png"), 80, 60);

    let _ = daemon
        .dispatch(
            "executeWhitespaceCleanup",
            json!({ "ruleID": rule_id }),
            Arc::clone(&noop),
        )
        .unwrap();
    assert!(cap_sub.join("new drop.png").is_file());

    let scanned = daemon
        .dispatch(
            "scanRuleNow",
            json!({ "ruleID": rule_id }),
            Arc::clone(&noop),
        )
        .unwrap();
    assert!(cap_sub.join("Vacances 1985-1.png").is_file());
    assert!(!scanned["recentActivity"].as_array().unwrap().is_empty());

    // Phase-1 fastOnly media listing
    let batches = Arc::new(Mutex::new(Vec::new()));
    let batches_clone = Arc::clone(&batches);
    let phase1 = daemon
        .dispatch(
            "listFolderMedia",
            json!({
                "ruleID": rule_id,
                "fastOnly": true
            }),
            Arc::new(move |evt| {
                batches_clone.lock().unwrap().push(evt);
            }),
        )
        .unwrap();
    assert_eq!(phase1.as_array().unwrap().len(), 2);

    // Undo latest batch restores "new drop.png"
    let _ = daemon
        .dispatch("undoLatestAction", json!({}), Arc::clone(&noop))
        .unwrap();
    assert!(cap_sub.join("new drop.png").is_file());

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
fn startup_ai_indexer_populates_sqlite_and_feeds_people_and_scan_insights() {
    let tmp = std::env::temp_dir().join(format!(
        "verso-daemon-ai-test-{}",
        std::time::SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let root = tmp.join("Album");
    let sub = root.join("1985");
    fs::create_dir_all(&sub).unwrap();

    let p1 = sub.join("family_01.png");
    let p2 = sub.join("family_02.png");
    save_portrait(&p1, [70, 145, 225]);
    save_portrait(&p2, [70, 145, 225]);

    let daemon = Arc::new(VersoDaemon::new(
        Some(tmp.join("state.json")),
        tmp.join("index.sqlite"),
    ));
    let rule_id = daemon.rules.add_folder(&root, RuleTargetMode::Subfolders).unwrap();

    let progress_events = Arc::new(Mutex::new(Vec::new()));
    let pe_clone = Arc::clone(&progress_events);
    daemon.photo_indexer.set_listener(Arc::new(move |evt| {
        pe_clone.lock().unwrap().push(evt);
    }));

    daemon.photo_indexer.run(&daemon.watched_folders(), std::time::Duration::ZERO);

    let noop: Arc<dyn Fn(MediaMetadataBatchEventDTO) + Send + Sync> = Arc::new(|_| {});
    let prog = daemon
        .dispatch("getAIIndexProgress", json!({}), Arc::clone(&noop))
        .unwrap();
    assert_eq!(prog["processedCount"], 2);
    assert_eq!(prog["totalCount"], 2);
    assert_eq!(prog["isIndexing"], false);
    assert!(!progress_events.lock().unwrap().is_empty());

    let detected = daemon
        .dispatch(
            "detectFaces",
            json!({ "filePath": p1.to_string_lossy().to_string() }),
            Arc::clone(&noop),
        )
        .unwrap();
    assert_eq!(detected.as_array().unwrap().len(), 1);

    let people = daemon
        .dispatch(
            "analyzeFolderPeople",
            json!({ "ruleID": rule_id, "relativeSubfolderPath": "1985" }),
            Arc::clone(&noop),
        )
        .unwrap();
    assert_eq!(people["isBiometricModelLoaded"], true);
    assert_eq!(people["engineName"], face_model().id);
    assert_eq!(people["groups"].as_array().unwrap().len(), 1);

    let photos = daemon.inspect_rule(&rule_id, Some("1985"));
    let scans = json!(daemon.rules.analyze_scans(&photos).unwrap());
    let p1_key = canonical(&p1)
        .unwrap_or_else(|_| p1.clone())
        .to_string_lossy()
        .to_string();
    assert!(scans["insights"][&p1_key]["sceneTags"]
        .as_array()
        .unwrap()
        .iter()
        .any(|t| t == "sky"));
    assert!(scans["insights"][&p1_key]["sharpnessScore"]
        .as_f64()
        .unwrap_or(0.0)
        > 10.0);
    assert_eq!(scans["duplicateGroups"].as_array().unwrap().len(), 1);

    let similar = daemon
        .dispatch(
            "findVisuallySimilarPhotos",
            json!({
                "ruleID": rule_id,
                "anchorFilePath": p1_key,
                "relativeSubfolderPath": "1985",
                "minSimilarityPct": 70
            }),
            Arc::clone(&noop),
        )
        .unwrap();
    assert_eq!(similar["matches"].as_array().unwrap().len(), 1);
    assert!(similar["matches"][0]["similarityPct"].as_i64().unwrap_or(0) >= 95);

    let paused = daemon
        .dispatch(
            "setAIIndexPaused",
            json!({ "paused": true }),
            Arc::clone(&noop),
        )
        .unwrap();
    assert_eq!(paused["isPaused"], true);

    let cleared = daemon
        .dispatch("clearAIIndex", json!({}), Arc::clone(&noop))
        .unwrap();
    assert_eq!(cleared["indexedPhotoCount"], 0);

    // The protection of the originals blocks changes while permitting archival CSV/JSON inventory export
    let locked = daemon
        .dispatch("setMasterFilesLocked", json!({ "locked": true }), Arc::clone(&noop))
        .unwrap();
    assert_eq!(locked["masterFilesLocked"], true);

    let blocked_meta = daemon
        .dispatch(
            "applyMetadataBatch",
            json!({ "filePaths": [p1_key], "patch": { "city": "Montréal" } }),
            Arc::clone(&noop),
        )
        .unwrap();
    assert_eq!(blocked_meta["updatedCount"], 0);
    assert_eq!(blocked_meta["failedCount"], 1);
    assert!(blocked_meta["firstError"].as_str().is_some());

    let inv_dir = tmp.join("InventoryOut");
    let inv = daemon
        .dispatch(
            "exportArchivalInventory",
            json!({ "ruleID": rule_id, "outputDirectory": inv_dir.to_string_lossy().to_string() }),
            Arc::clone(&noop),
        )
        .unwrap();
    assert_eq!(inv["cancelled"], false);
    assert_eq!(inv["photoCount"], 2);
    assert!(inv_dir.join("Verso-Inventory.csv").is_file());
    assert!(inv_dir.join("Verso-Inventory.json").is_file());

    let _ = fs::remove_dir_all(&tmp);
}

struct Archive {
    base: PathBuf,
    root: PathBuf,
    daemon: Arc<VersoDaemon>,
    rule_id: String,
}

impl Archive {
    fn new(label: &str) -> Self {
        let temporary = canonical(&std::env::temp_dir()).unwrap();
        let base = temporary.join(format!("verso-{label}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let root = base.join("Photos");
        fs::create_dir_all(&root).unwrap();
        let daemon = Self::start(&base);
        let rule_id = daemon.rules.add_folder(&root, RuleTargetMode::Subfolders).unwrap();
        let numbered = json!({ "ruleID": rule_id, "isEnabled": true, "autoNormalizeSubfolders": true });
        daemon.rules.call("updateRule", &numbered).unwrap().unwrap();
        Self {
            rule_id,
            base,
            root,
            daemon,
        }
    }

    fn start(base: &Path) -> Arc<VersoDaemon> {
        Arc::new(VersoDaemon::new(
            Some(base.join("config/state.json")),
            base.join("cache/index.sqlite"),
        ))
    }

    fn photo(&self, name: &str) -> String {
        let path = self.root.join(name);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/camera.jpg");
        fs::copy(fixture, &path).unwrap();
        path.to_string_lossy().to_string()
    }

    fn call(&self, command: &str, payload: Value) -> Value {
        let result = self.daemon.dispatch(command, payload, Arc::new(|_| {}));
        result.unwrap_or_else(|error| panic!("{command}: {error}"))
    }
}

impl Drop for Archive {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.base);
    }
}

#[test]
fn approving_a_face_keeps_people_and_keywords_and_one_undo_reverts_the_group() {
    let archive = Archive::new("faces");
    let photo = archive.photo("1964/a.jpg");
    archive.call(
        "applyMetadataBatch",
        json!({ "filePaths": [photo], "patch": { "people": ["Jeanne"], "city": "Québec" } }),
    );
    let face = json!({ "id": "1", "name": "Paul", "x": 0.5, "y": 0.5, "width": 0.1,
                       "height": 0.1, "source": "vision" });
    let approved = archive.call(
        "approveFaceSuggestions",
        json!({ "approvals": [{ "filePath": photo, "faceRegion": face }], "undoGroupID": "review" }),
    );
    assert_eq!(approved["updatedItems"][0]["people"], json!(["Jeanne", "Paul"]));
    assert_eq!(approved["updatedItems"][0]["city"], "Québec");
    assert_eq!(approved["updatedItems"][0]["relativeFolder"], "1964");
    archive.call(
        "applyMetadataBatch",
        json!({ "filePaths": [photo], "patch": { "caption": "Noël" }, "undoGroupID": "review" }),
    );

    let undone = archive.call("undoMetadataBatch", json!({}));
    let item = &undone["updatedItems"][0];
    assert_eq!(item["people"], json!(["Jeanne"]));
    assert_eq!(item["faceRegions"], json!([]));
    assert_eq!(item["caption"], Value::Null);
    assert_eq!(undone["canUndoMetadata"], true);
}

#[test]
fn the_master_lock_blocks_every_metadata_command() {
    let archive = Archive::new("lock");
    let photo = archive.photo("a.jpg");
    archive.call(
        "applyMetadataBatch",
        json!({ "filePaths": [photo], "patch": { "caption": "avant" } }),
    );
    let before = fs::read(&photo).unwrap();
    archive.call("setMasterFilesLocked", json!({ "locked": true }));
    let face = json!({ "id": "1", "name": "Paul", "x": 0.5, "y": 0.5, "width": 0.1,
                       "height": 0.1, "source": "vision" });
    for (command, payload) in [
        ("applyMetadataBatch", json!({ "filePaths": [photo], "patch": { "city": "x" } })),
        ("rotateMediaLossless", json!({ "filePaths": [photo], "degreesClockwise": 90 })),
        (
            "approveFaceSuggestions",
            json!({ "approvals": [{ "filePath": photo, "faceRegion": face }] }),
        ),
        ("undoMetadataBatch", json!({})),
    ] {
        let result = archive.call(command, payload);
        assert_eq!(result["updatedCount"], 0, "{command}");
        assert!(result["firstError"].is_string(), "{command}");
        assert_eq!(fs::read(&photo).unwrap(), before, "{command}");
    }
}

#[test]
fn exporting_next_to_the_originals_never_replaces_them() {
    let archive = Archive::new("export");
    let photo = archive.photo("a.jpg");
    archive.call(
        "applyMetadataBatch",
        json!({ "filePaths": [photo],
                "patch": { "city": "Québec", "exifDateString": "1995:07:14 12:00:00" } }),
    );
    archive.call("rotateMediaLossless", json!({ "filePaths": [photo], "degreesClockwise": 90 }));
    let original = fs::read(&photo).unwrap();
    for format in ["original", "jpeg"] {
        let result = archive.call(
            "exportPhotosNormalized",
            json!({ "filePaths": [photo], "format": format, "alignFilesystemDates": true,
                    "destinationDirectory": archive.root.to_string_lossy() }),
        );
        assert_eq!(result["exportedCount"], 1, "{result}");
    }
    assert_eq!(fs::read(&photo).unwrap(), original);
    assert_eq!(fs::read(archive.root.join("a (2).jpg")).unwrap(), original);

    // Both copies carry the date of the photo: a day of July 1995, in every time zone.
    for name in ["a (2).jpg", "a (3).jpg"] {
        let modified = fs::metadata(archive.root.join(name)).unwrap().modified().unwrap();
        let day = modified.duration_since(UNIX_EPOCH).unwrap().as_secs() / 86_400;
        assert!((9_324..=9_326).contains(&day), "{name}: {day}");
    }

    // The converted copy is upright and keeps the metadata.
    let converted = archive.root.join("a (3).jpg");
    assert_eq!(image::image_dimensions(&converted).unwrap(), (48, 64));
    assert_eq!(open_upright(&converted).unwrap().width(), 48);
    let item = archive.call(
        "inspectMedia",
        json!({ "filePath": converted.to_string_lossy() }),
    );
    assert_eq!(item["city"], "Québec");
}

#[test]
fn capitalizing_folders_keeps_their_settings_baseline_and_undo() {
    let archive = Archive::new("capitalize");
    let photo = archive.photo("noël/vieux scan.jpg");
    archive.call(
        "setSubfolderOverride",
        json!({ "ruleID": archive.rule_id, "relativePath": "noël",
                "customPrefix": "Fête", "isPaused": true }),
    );
    archive.call(
        "applyMetadataBatch",
        json!({ "filePaths": [photo], "patch": { "caption": "x" } }),
    );
    archive.call("executeCapitalizeFolders", json!({ "ruleID": archive.rule_id }));

    let rule = archive.daemon.rules.rule(&archive.rule_id).unwrap();
    assert_eq!(rule.subfolder_overrides["Noël"].custom_prefix, "Fête");
    assert!(rule.subfolder_overrides["Noël"].is_paused);
    let undone = archive.call("undoMetadataBatch", json!({}));
    assert_eq!(undone["updatedCount"], 1);
    // A Mac lists `ë` as two letters.
    let folder = undone["updatedItems"][0]["relativeFolder"].as_str().unwrap();
    assert_eq!(unicode_normalization::UnicodeNormalization::nfc(folder).collect::<String>(), "Noël");
}

#[test]
fn long_actions_stay_whole_in_the_history_and_survive_a_restart() {
    let archive = Archive::new("history");
    for index in 0..300 {
        write_real_png(&archive.root.join(format!("  scan {index}.png")), 2, 2);
    }
    archive.call("executeWhitespaceCleanup", json!({ "ruleID": archive.rule_id }));
    assert!(archive.root.join("scan 299.png").exists());

    let restarted = Archive::start(&archive.base);
    restarted
        .dispatch("undoLatestAction", json!({}), Arc::new(|_| {}))
        .unwrap();
    let restored = fs::read_dir(&archive.root)
        .unwrap()
        .flatten()
        .filter(|entry| entry.file_name().to_string_lossy().starts_with("  scan"))
        .count();
    assert_eq!(restored, 300);
}

#[test]
fn new_subfolders_cannot_leave_the_watched_folder() {
    let archive = Archive::new("escape");
    archive.call("updateRule", json!({ "ruleID": archive.rule_id, "autoNormalizeSubfolders": false }));
    archive.call(
        "createSubfolder",
        json!({ "ruleID": archive.rule_id, "folderName": "../dehors" }),
    );
    assert!(!archive.base.join("dehors").exists());
}

#[test]
fn undo_follows_the_order_of_renames_and_edits_and_respects_the_lock() {
    let archive = Archive::new("undo-order");
    let photo = archive.photo("  scan.jpg");
    let edit = |path: &str, caption: &str| {
        let payload = json!({ "filePaths": [path], "patch": { "caption": caption } });
        assert_eq!(archive.call("applyMetadataBatch", payload)["updatedCount"], 1);
        std::thread::sleep(std::time::Duration::from_millis(5));
    };
    edit(&photo, "first");
    archive.call("executeWhitespaceCleanup", json!({ "ruleID": archive.rule_id }));
    std::thread::sleep(std::time::Duration::from_millis(5));
    let renamed = archive.root.join("scan.jpg");
    edit(&renamed.to_string_lossy(), "second");

    archive.call("setMasterFilesLocked", json!({ "locked": true }));
    assert_eq!(archive.call("undoLatestAction", json!({}))["metadata"]["updatedCount"], 0);
    archive.call("setMasterFilesLocked", json!({ "locked": false }));

    let kinds: Vec<Value> = (0..4)
        .map(|_| archive.call("undoLatestAction", json!({}))["kind"].clone())
        .collect();
    assert_eq!(kinds, ["metadata", "rename", "metadata", "none"]);
    assert!(Path::new(&photo).exists());
}

#[test]
fn redo_follows_the_order_of_what_was_undone_and_stops_at_a_new_action() {
    let archive = Archive::new("redo-order");
    let photo = archive.photo("  scan.jpg");
    let renamed = archive.root.join("scan.jpg");
    let pause = || std::thread::sleep(std::time::Duration::from_millis(5));
    let edit = |path: &str, caption: &str| {
        let payload = json!({ "filePaths": [path], "patch": { "caption": caption } });
        assert_eq!(archive.call("applyMetadataBatch", payload)["updatedCount"], 1);
        pause();
    };
    let kinds = |command: &str, count: usize| -> Vec<Value> {
        (0..count).map(|_| archive.call(command, json!({}))["kind"].clone()).collect()
    };
    let caption = || {
        let found = archive.call("inspectMedia", json!({ "filePath": renamed }));
        found["caption"].as_str().map(str::to_string)
    };
    edit(&photo, "first");
    archive.call("executeWhitespaceCleanup", json!({ "ruleID": archive.rule_id }));
    pause();
    edit(&renamed.to_string_lossy(), "second");

    assert_eq!(kinds("redoLatestAction", 1), ["none"]);
    assert_eq!(kinds("undoLatestAction", 3), ["metadata", "rename", "metadata"]);
    assert!(Path::new(&photo).exists());
    assert_eq!(kinds("redoLatestAction", 4), ["metadata", "rename", "metadata", "none"]);
    assert_eq!(caption().as_deref(), Some("second"));

    // What was done again can be undone again.
    assert_eq!(kinds("undoLatestAction", 2), ["metadata", "rename"]);
    assert_eq!(kinds("redoLatestAction", 1), ["rename"]);
    assert_eq!(caption().as_deref(), Some("first"));

    // A new action takes the place of what was undone, also once it is undone itself.
    edit(&renamed.to_string_lossy(), "third");
    assert_eq!(kinds("redoLatestAction", 1), ["none"]);
    assert_eq!(kinds("undoLatestAction", 1), ["metadata"]);
    assert_eq!(kinds("redoLatestAction", 2), ["metadata", "none"]);
    assert_eq!(caption().as_deref(), Some("third"));

    archive.call("undoLatestAction", json!({}));
    archive.call("setMasterFilesLocked", json!({ "locked": true }));
    assert_eq!(archive.call("redoLatestAction", json!({}))["metadata"]["updatedCount"], 0);
    assert_eq!(caption().as_deref(), Some("first"));
}

#[test]
fn a_photo_that_is_no_longer_a_favorite_has_its_stars_again() {
    let archive = Archive::new("favorites");
    let (rated, plain) = (archive.photo("rated.jpg"), archive.photo("plain.jpg"));
    let edit = |paths: &[&str], patch: Value| {
        let payload = json!({ "filePaths": paths, "patch": patch });
        assert_eq!(archive.call("applyMetadataBatch", payload)["failedCount"], 0);
    };
    let stars = |path: &str| {
        archive.call("inspectMedia", json!({ "filePath": path }))["rating"].as_u64().unwrap_or(0)
    };
    edit(&[&rated], json!({ "rating": 3 }));
    edit(&[&rated, &plain], json!({ "favorite": true }));
    edit(&[&rated], json!({ "favorite": true }));
    assert_eq!((stars(&rated), stars(&plain)), (5, 5));

    archive.call("renamePhoto", json!({ "filePath": rated, "name": "Rose" }));
    let renamed = archive.root.join("Rose.jpg").to_string_lossy().to_string();
    edit(&[&renamed, &plain], json!({ "favorite": false }));
    assert_eq!((stars(&renamed), stars(&plain)), (3, 0));
    // It is not a favorite: its stars stay.
    edit(&[&renamed], json!({ "favorite": false }));
    assert_eq!(stars(&renamed), 3);
}

#[cfg(any(target_os = "macos", windows))]
mod merging {
    use super::*;

    impl Archive {
        fn describe(&self, photo: &str, patch: Value) {
            let edited = self.call("applyMetadataBatch", json!({ "filePaths": [photo], "patch": patch }));
            assert_eq!(edited["updatedCount"], 1, "{edited}");
            std::thread::sleep(std::time::Duration::from_millis(5));
        }

        fn inspect(&self, photo: &str) -> Value {
            self.call("inspectMedia", json!({ "filePath": photo }))
        }

        fn merge(&self, groups: Value) -> Value {
            self.call("mergeDuplicates", json!({ "groups": groups }))
        }

        fn undo(&self) -> Value {
            let undone = self.call("undoLatestAction", json!({}));
            assert!(undone["snapshot"]["lastError"].is_null(), "{undone}");
            undone["kind"].clone()
        }
    }

    fn exist(photos: &[&String]) -> Vec<bool> {
        photos.iter().map(|photo| Path::new(photo).exists()).collect()
    }

    #[test]
    fn several_groups_merge_at_once_and_one_undo_brings_everything_back() {
        let archive = Archive::new("merge-groups");
        let [best, copy, worn] = ["1985/a.jpg", "1985/b.jpg", "Autres/c.jpg"].map(|name| archive.photo(name));
        let [lake, lake_copy] = ["Lac/a.jpg", "Lac/b.jpg"].map(|name| archive.photo(name));
        archive.describe(&best, json!({ "people": ["Rose"], "caption": "Noël" }));
        archive.describe(&copy, json!({ "people": ["Paul"], "caption": "Chez Paul", "rating": 4 }));
        archive.describe(&worn, json!({ "city": "Magog", "country": "Canada" }));
        archive.call("createAlbum", json!({ "name": "Noëls", "filePaths": [copy] }));
        let album = || archive.call("getSnapshot", json!({}))["albums"][0]["id"].as_str().unwrap().to_string();
        let in_album = || -> Vec<PathBuf> {
            let listed = archive.call("listFolderMedia", json!({ "ruleID": album() }));
            listed.as_array().unwrap().iter().map(|photo| photo["filePath"].as_str().unwrap().into()).collect()
        };
        let before = archive.inspect(&best);

        let groups = json!([
            { "keep": [best], "leave": [copy, worn] },
            { "keep": [lake], "leave": [lake_copy] },
        ]);
        let plans = archive.call("planDuplicateMerges", json!({ "groups": groups }));
        assert_eq!(plans[0]["isReady"], true, "{plans}");
        assert_eq!(plans[0]["added"].as_array().unwrap().len(), 4, "{plans}");
        assert_eq!(plans[1]["added"], json!([]));

        let merged = archive.merge(groups);
        assert!(merged["lastError"].is_null(), "{merged}");
        let check_merged = || {
            assert_eq!(exist(&[&best, &copy, &worn, &lake, &lake_copy]), [true, false, false, true, false]);
            let kept = archive.inspect(&best);
            assert_eq!(kept["people"], json!(["Rose", "Paul"]));
            assert_eq!(kept["caption"], "Noël\nChez Paul");
            assert_eq!((&kept["city"], &kept["rating"]), (&json!("Magog"), &json!(4)));
            assert_eq!(in_album(), [Path::new(&best)]);
        };
        check_merged();

        assert_eq!(archive.undo(), "rename");
        assert_eq!(exist(&[&best, &copy, &worn, &lake, &lake_copy]), [true; 5]);
        let after = archive.inspect(&best);
        for field in ["people", "caption", "city", "country", "rating"] {
            assert_eq!(after[field], before[field], "{field}");
        }
        assert_eq!(in_album(), [Path::new(&copy)]);

        let redone = archive.call("redoLatestAction", json!({}));
        assert!(redone["snapshot"]["lastError"].is_null(), "{redone}");
        check_merged();
        assert_eq!(archive.call("redoLatestAction", json!({}))["kind"], "none");
        // What was done before is still there to undo, one action at a time.
        assert_eq!([archive.undo(), archive.undo(), archive.undo()], ["rename", "rename", "metadata"]);
        assert!(archive.inspect(&worn)["city"].is_null());
        assert_eq!(archive.inspect(&copy)["people"], json!(["Paul"]));
    }

    #[test]
    fn copies_that_contradict_each_other_wait_for_an_answer() {
        let archive = Archive::new("merge-question");
        let [kept, copy] = ["a.jpg", "b.jpg"].map(|name| archive.photo(name));
        archive.describe(&kept, json!({ "exifDateString": "1987:12:25 12:00:00" }));
        archive.describe(&copy, json!({ "exifDateString": "1985:12:25 12:00:00", "people": ["Oncle Armand"] }));
        let group = json!({ "keep": [kept], "leave": [copy] });
        let waiting = archive.merge(json!([group]));
        assert!(waiting["lastError"].is_null() && exist(&[&copy]) == [true], "{waiting}");
        assert_eq!(archive.inspect(&kept)["people"], json!([]));

        let mut answered = group;
        answered["answers"] = json!([{ "kind": "date", "text": "1985-12-25" }]);
        archive.call("setMasterFilesLocked", json!({ "locked": true }));
        assert!(archive.merge(json!([answered]))["lastError"].is_string() && exist(&[&copy]) == [true]);
        archive.call("setMasterFilesLocked", json!({ "locked": false }));
        assert!(archive.merge(json!([answered]))["lastError"].is_null() && exist(&[&copy]) == [false]);
        let found = archive.inspect(&kept);
        assert!(found["captureDateRaw"].as_str().unwrap().starts_with("1985:12:25"), "{found}");
        assert_eq!(found["people"], json!(["Oncle Armand"]));
        archive.undo();
        assert!(archive.inspect(&kept)["captureDateRaw"].as_str().unwrap().starts_with("1987:12:25"));
    }

    #[test]
    fn photos_that_may_be_different_are_pointed_out() {
        let archive = Archive::new("merge-different");
        let [kept, copy] = ["a.jpg", "b.jpg"].map(|name| archive.photo(name));
        let edited = archive.root.join("d.jpg");
        let mut picture = image::open(&kept).unwrap().to_rgb8();
        let (width, height) = picture.dimensions();
        for (x, y) in (0..width / 4).flat_map(|x| (0..height / 4).map(move |y| (x, y))) {
            let point = picture.get_pixel_mut(width / 2 + x, height / 2 + y);
            point.0 = point.0.map(|value| value.wrapping_add(128));
        }
        picture.save(&edited).unwrap();
        // Saved again, the points are not the same any more.
        let again = |name: &str| {
            let path = archive.root.join(name);
            image::open(&kept).unwrap().to_rgb8().save(&path).unwrap();
            path.to_string_lossy().to_string()
        };
        let (saved_again, next) = (again("e.jpg"), again("c.jpg"));
        // Two seconds later: a blink would not be seen in the picture.
        archive.describe(&kept, json!({ "exifDateString": "2020:01:02 03:04:05" }));
        archive.describe(&copy, json!({ "exifDateString": "2020:01:02 03:04:06" }));
        archive.describe(&next, json!({ "exifDateString": "2020:01:02 03:04:07" }));
        let likeness = |keep: &[&str], leave: &str| {
            let groups = json!([{ "keep": keep, "leave": [leave] }]);
            let plans = archive.call("planDuplicateMerges", json!({ "groups": groups }));
            ["isExact", "mayDiffer"].map(|key| plans[0][key].as_bool().unwrap())
        };
        // The same points are the same photo, whatever the files say.
        assert_eq!(likeness(&[&kept], &copy), [true, false]);
        assert_eq!(likeness(&[&kept], &saved_again), [false, false]);
        assert_eq!(likeness(&[&kept], &next), [false, true]);
        assert_eq!(likeness(&[&kept], &edited.to_string_lossy()), [false, true]);
        // One of the photos that stay is enough.
        assert_eq!(likeness(&[&next, &kept], &copy), [true, false]);
    }

    #[test]
    fn a_copy_stays_when_its_details_cannot_go_in_the_other_photo() {
        let archive = Archive::new("merge-failure");
        let (kept, copy) = (archive.root.join("a.bmp"), archive.photo("b.jpg"));
        image::open(&copy).unwrap().save(&kept).unwrap();
        let kept = kept.to_string_lossy().to_string();
        let [lake, lake_copy] = ["Lac/a.jpg", "Lac/b.jpg"].map(|name| archive.photo(name));
        archive.describe(&copy, json!({ "people": ["Rose"] }));
        let merged = archive.merge(json!([
            { "keep": [kept], "leave": [copy] },
            { "keep": [lake], "leave": [lake_copy] },
        ]));
        assert!(merged["lastError"].as_str().unwrap().contains("a.bmp"), "{merged}");
        // The other group does not wait for this one.
        assert_eq!(exist(&[&kept, &copy, &lake, &lake_copy]), [true, true, true, false]);
        assert_eq!(archive.inspect(&copy)["people"], json!(["Rose"]));
        archive.undo();
        assert_eq!(exist(&[&lake_copy]), [true]);
    }

    #[test]
    fn the_voice_of_a_copy_goes_beside_the_photo_that_stays() {
        let archive = Archive::new("merge-voice");
        let [kept, copy, other] = ["a.jpg", "b.jpg", "c.jpg"].map(|name| archive.photo(name));
        let voice = |photo: &str| Path::new(photo).with_extension("m4a");
        fs::write(voice(&copy), "the story of Rose").unwrap();
        fs::write(voice(&other), "the story of Paul").unwrap();
        let groups = json!([{ "keep": [kept], "leave": [copy, other] }]);
        let plan = &archive.call("planDuplicateMerges", json!({ "groups": groups }))[0];
        assert_eq!(plan["added"], json!([{ "kind": "voice", "text": "b.jpg" }]));
        assert_eq!(plan["lost"], json!([{ "kind": "voice", "text": "c.jpg" }]));
        assert!(archive.merge(groups)["lastError"].is_null());
        assert_eq!(fs::read_to_string(voice(&kept)).unwrap(), "the story of Rose");
        assert!(!voice(&copy).exists() && !voice(&other).exists());
        archive.undo();
        assert!(!voice(&kept).exists());
        assert_eq!(fs::read_to_string(voice(&copy)).unwrap(), "the story of Rose");
        assert_eq!(fs::read_to_string(voice(&other)).unwrap(), "the story of Paul");
    }
}

/// The programs themselves depend on the computer.
#[test]
fn a_program_that_the_person_hides_leaves_the_menu() {
    let archive = Archive::new("programs");
    let photo = json!({ "filePaths": ["photo.jpg"] });
    let list = || archive.call("getPhotoApps", json!({ "looksForNew": true }));
    let first = list();
    assert_eq!(first["newAppID"], Value::Null, "what was there before is not news");
    let apps = first["apps"].as_array().unwrap();
    assert!(!cfg!(windows) || !apps.is_empty(), "Windows always has one");
    for app in apps {
        archive.call("showPhotoApp", json!({ "appID": app["id"], "isShown": false }));
    }
    assert!(list()["apps"].as_array().unwrap().iter().all(|app| app["isShown"] == false));
    assert_eq!(list()["editorID"], Value::Null);
    assert_eq!(archive.call("listPhotoApps", photo), json!([]));
}
