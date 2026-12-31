use super::super::testing::{face, photo, TestIndex, MODEL};
use super::*;
use std::path::Path;

fn path_in(folder: &str, name: &str) -> String {
    Path::new(folder).join(name).to_string_lossy().into_owned()
}

fn scan(text: &str) -> PhotoScan {
    PhotoScan {
        dhash: Some(u64::MAX - 1),
        ocr_text: Some(text.into()),
        scene_tags: vec!["beach".into()],
        sharpness: Some(42.0),
        feature_print: vec![0.5, -0.25],
        ..Default::default()
    }
}

#[test]
fn keeps_an_analysis_until_the_photo_or_the_model_changes() {
    let mut test = TestIndex::new();
    test.save("/a.jpg", scan("old text"), vec![face(0.2, &[1.0, 0.0]), face(0.6, &[0.0, 1.0])]);
    test.reopen();

    let stamp = PhotoStamp::from(&photo("/a.jpg"));
    let outdated = |model: &str, stamp: &PhotoStamp| {
        let stamps = [stamp.clone(), PhotoStamp::from(&photo("/new.jpg"))];
        test.index.outdated(model, &stamps).unwrap()
    };
    assert_eq!(outdated(MODEL, &stamp), ["/new.jpg"]);
    let modified_ms = stamp.modified_ms + 1;
    assert_eq!(outdated(MODEL, &PhotoStamp { modified_ms, ..stamp.clone() }), ["/new.jpg"]);
    let modified_ms = stamp.modified_ms + 2;
    assert_eq!(outdated(MODEL, &PhotoStamp { modified_ms, ..stamp.clone() }).len(), 2);
    assert_eq!(outdated(MODEL, &PhotoStamp { file_size: 1, ..stamp.clone() }).len(), 2);
    assert_eq!(outdated("other", &stamp).len(), 2);

    let mut expected = scan("old text");
    expected.feature_print.clear();
    assert_eq!(test.index.scans(&["/a.jpg"]).unwrap()["/a.jpg"], expected);
    assert_eq!(test.index.feature_prints(&["/a.jpg"]).unwrap()["/a.jpg"], [0.5, -0.25]);
    let faces = test.index.faces(MODEL, &["/a.jpg", "/new.jpg"]).unwrap();
    assert_eq!(faces["/a.jpg"], [face(0.2, &[1.0, 0.0]), face(0.6, &[0.0, 1.0])]);

    // Nothing of the previous picture is left after a new analysis.
    test.save("/a.jpg", PhotoScan::default(), Vec::new());
    assert_eq!(test.index.scans(&["/a.jpg"]).unwrap()["/a.jpg"], PhotoScan::default());
    assert!(test.index.faces(MODEL, &["/a.jpg"]).unwrap().is_empty());
}

#[test]
fn follows_renamed_files_and_folders_with_the_refused_suggestions() {
    let test = TestIndex::new();
    let old = path_in("Été", "a.jpg");
    let sibling = path_in("Été 2", "a.jpg");
    let replaced = path_in("Noël", "b.jpg");
    test.save(&old, scan("kept"), vec![face(0.2, &[1.0, 0.0])]);
    test.save(&sibling, scan("sibling"), Vec::new());
    test.save(&replaced, scan("replaced"), vec![face(0.6, &[0.0, 1.0])]);
    let keys = |path: &str| {
        [format!("ocr_date:{path}"), format!("cluster:{path}:20:40"), format!("face:{path}:1:2:a:b")]
    };
    test.index.dismiss(&keys(&old)).unwrap();

    let renames = [
        (PathBuf::from("Été"), PathBuf::from("Noël")),
        (Path::new("Noël").join("a.jpg"), Path::new("Noël").join("b.jpg")),
    ];
    test.index.follow_renames(&renames).unwrap();

    let all = [old.as_str(), &sibling, &replaced];
    let scans = test.index.scans(&all).unwrap();
    assert_eq!(scans.len(), 2);
    assert_eq!(scans[&replaced].ocr_text.as_deref(), Some("kept"));
    assert_eq!(scans[&sibling].ocr_text.as_deref(), Some("sibling"));
    assert_eq!(test.index.faces(MODEL, &all).unwrap()[&replaced], [face(0.2, &[1.0, 0.0])]);
    assert_eq!(test.index.stats(MODEL).unwrap().indexed_face_count, 1);
    assert_eq!(test.index.dismissed().unwrap(), HashSet::from(keys(&replaced)));
}

#[test]
fn forgets_deleted_photos_but_not_those_of_a_disconnected_disk() {
    let test = TestIndex::new();
    let (kept, deleted) = (path_in("root", "a.jpg"), path_in("root", "b.jpg"));
    let elsewhere = path_in("root 2", "c.jpg");
    for path in [&kept, &deleted, &elsewhere] {
        test.save(path, scan("x"), vec![face(0.2, &[1.0, 0.0])]);
    }
    let root = Path::new("root");
    test.index.forget_missing(root, &[]).unwrap();
    assert_eq!(test.index.stats(MODEL).unwrap().indexed_photo_count, 3);
    test.index.forget_missing(root, &[&kept]).unwrap();
    let left = test.index.scans(&[&kept, &deleted, &elsewhere]).unwrap();
    assert!(left.contains_key(&kept) && left.contains_key(&elsewhere) && left.len() == 2);
    assert_eq!(test.index.stats(MODEL).unwrap().indexed_face_count, 2);
}

#[test]
fn an_edit_that_keeps_the_picture_does_not_need_a_new_analysis() {
    let test = TestIndex::new();
    fs::create_dir_all(&test.folder).unwrap();
    let files = ["current.jpg", "outdated.jpg"].map(|name| test.folder.join(name));
    for file in &files {
        fs::write(file, "photo").unwrap();
    }
    let mut stamps = files.each_ref().map(|file| PhotoStamp::read(file));
    stamps[1].file_size += 1;
    for photo in stamps.clone() {
        let analysis = PhotoAnalysis { photo, scan: scan("x"), faces: Vec::new(), look: None, setting: None };
        test.index.save(MODEL, &[analysis]).unwrap();
    }
    test.index.keep_through_edit(&files, || {
        for file in &files {
            fs::write(file, "photo with a caption").unwrap();
        }
    });
    let stamps = files.each_ref().map(|file| PhotoStamp::read(file));
    assert_eq!(test.index.outdated(MODEL, &stamps).unwrap(), [stamps[1].path.clone()]);
}

#[test]
fn clearing_removes_the_files_and_the_index_still_works() {
    let test = TestIndex::new();
    test.save("/a.jpg", scan("private"), vec![face(0.2, &[1.0, 0.0])]);
    test.index.dismiss(&["ocr_date:/a.jpg".into()]).unwrap();
    assert!(test.index.stats(MODEL).unwrap().database_size_bytes > 0);
    test.index.clear().unwrap();
    assert_eq!(fs::read_dir(&test.folder).unwrap().count(), 0);
    let stats = test.index.stats(MODEL).unwrap();
    assert_eq!((stats.indexed_photo_count, stats.dismissed_suggestion_count), (0, 0));
}

#[test]
fn an_unreadable_file_is_set_aside_and_others_cannot_read_the_index() {
    let test = TestIndex::new();
    fs::create_dir_all(&test.folder).unwrap();
    fs::write(&test.index.file, "not a database, but long enough to be read as one".repeat(50))
        .unwrap();
    test.save("/a.jpg", scan("x"), Vec::new());
    assert_eq!(test.index.stats(MODEL).unwrap().indexed_photo_count, 1);
    assert!(damaged_file(&test.index.file).exists());
    #[cfg(unix)]
    for file in database_files(&test.index.file) {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(&file).unwrap().permissions().mode();
        assert_eq!(mode & 0o077, 0, "{}", file.display());
    }
}

#[test]
fn recalls_the_metadata_of_unchanged_files_wherever_they_are() {
    let mut test = TestIndex::new();
    let unread = |path: &str| {
        let photo = photo(path);
        MediaMetadataDTO { metadata_loaded: false, pixel_width: None, pixel_height: None, ..photo }
    };
    let recall = |test: &TestIndex, item: MediaMetadataDTO| {
        let mut items = [item];
        test.index.recall_metadata(&mut items).unwrap();
        let [item] = items;
        item
    };
    let (old, new) = (path_in("1964", "a.jpg"), path_in("1965", "b.jpg"));
    let read = MediaMetadataDTO { people: vec!["Zoé".into()], ..photo(&old) };
    test.index.save_metadata(&[read.clone(), unread("/unread.jpg")]).unwrap();
    test.reopen();
    assert_eq!(recall(&test, unread(&old)), read);
    assert_eq!(recall(&test, unread("/unread.jpg")), unread("/unread.jpg"));

    let changed = MediaMetadataDTO { file_size_bytes: 1, ..unread(&old) };
    assert_eq!(recall(&test, changed.clone()), changed);

    let renames = [
        (PathBuf::from("1964"), PathBuf::from("1965")),
        (Path::new("1965").join("a.jpg"), PathBuf::from(&new)),
    ];
    test.index.follow_renames(&renames).unwrap();
    let moved = MediaMetadataDTO { is_cloud_evicted: true, ..unread(&new) };
    let expected =
        MediaMetadataDTO { people: read.people, is_cloud_evicted: true, ..photo(&new) };
    assert_eq!(recall(&test, moved), expected);
    assert_eq!(recall(&test, unread(&old)), unread(&old));

    test.index.forget_missing(Path::new("1965"), &["other.jpg"]).unwrap();
    assert_eq!(recall(&test, unread(&new)), unread(&new));
}

#[test]
fn upgrades_the_second_version_without_a_new_analysis() {
    let mut test = TestIndex::new();
    test.save("/a.jpg", scan("kept"), vec![face(0.2, &[1.0, 0.0])]);
    Connection::open(&test.index.file)
        .and_then(|c| c.execute_batch("DROP TABLE metadata; DROP TABLE looks; DROP TABLE settings;
             ALTER TABLE photos DROP COLUMN text_version;
             DROP TABLE event_answers; PRAGMA user_version = 2;"))
        .unwrap();
    test.reopen();
    test.index.save_metadata(&[photo("/a.jpg")]).unwrap();
    assert_eq!(test.index.faces(MODEL, &["/a.jpg"]).unwrap()["/a.jpg"].len(), 1);
}

#[test]
fn an_older_analysis_only_misses_the_paper_and_the_clothes() {
    let mut test = TestIndex::new();
    let path = test.folder.join("print.png").to_string_lossy().into_owned();
    test.save(&path, scan("kept"), vec![face(0.2, &[1.0]), face(0.7, &[1.0])]);
    test.save("/unreadable.jpg", scan("kept"), Vec::new());
    Connection::open(&test.index.file)
        .and_then(|c| c.execute_batch("DROP TABLE looks; DROP TABLE settings;
             ALTER TABLE photos DROP COLUMN text_version;
             DROP TABLE event_answers; PRAGMA user_version = 5;"))
        .unwrap();
    test.reopen();
    let field = image::Rgb([60, 140, 70]);
    let paper = image::Rgb([240, 238, 230]);
    let print = image::RgbImage::from_fn(200, 100, |x, y| {
        if (5..195).contains(&x) && (5..95).contains(&y) { field } else { paper }
    });
    print.save(&path).unwrap();

    let paths = [path.as_str(), "/unreadable.jpg", "/never-analyzed.jpg"];
    assert_eq!(test.index.without_look(&paths).unwrap(), paths[..2]);
    paths.iter().for_each(|path| test.index.study_look(path).unwrap());
    assert!(test.index.without_look(&paths).unwrap().is_empty());
    let looks = test.index.looks(&paths).unwrap();
    assert_eq!(looks.len(), 2);
    assert!((looks[&path].border - 0.05).abs() < 0.01 && looks[&path].clothes.len() == 2);
    assert_eq!(looks["/unreadable.jpg"], super::Look::default());

    // The photo changed: its paper must be looked at again.
    test.save(&path, scan("changed"), Vec::new());
    assert_eq!(test.index.without_look(&paths).unwrap(), paths[..1]);
}

#[test]
fn a_setting_is_kept_until_the_photo_changes() {
    let test = TestIndex::new();
    test.save("/a.jpg", scan("kept"), Vec::new());
    let paths = ["/a.jpg", "/never-analyzed.jpg"];
    let missing = |model| test.index.without_setting(model, &paths).unwrap();
    assert_eq!(missing(SettingModel::Vision), paths[..1]);
    let setting = super::Setting {
        model: SettingModel::Vision,
        whole: vec![0.6, 0.8],
        step: 0.5,
        parts: vec![-128, 0, 127],
        colors: vec![1.0],
    };
    paths.iter().for_each(|path| test.index.save_setting(path, &setting).unwrap());
    assert!(missing(SettingModel::Vision).is_empty());
    // What another model saw does not help this one.
    assert_eq!(missing(SettingModel::Siglip2), paths[..1]);
    assert_eq!(test.index.settings(&paths).unwrap(), [("/a.jpg".to_string(), setting)].into());

    test.save("/a.jpg", scan("changed"), Vec::new());
    assert_eq!(missing(SettingModel::Vision), paths[..1]);
}

#[test]
fn only_undated_photos_without_a_printed_date_are_read_again() {
    let mut test = TestIndex::new();
    let printed = PhotoScan { ocr_date_raw: Some("30 7 '95".into()), ..scan("printed") };
    test.save("/printed.jpg", printed, Vec::new());
    let paths = ["/printed.jpg", "/dated.jpg", "/old.jpg", "/never-analyzed.jpg"];
    paths[1..3].iter().for_each(|path| test.save(path, scan("Au chalet"), Vec::new()));
    assert!(test.index.without_text(&paths).unwrap().is_empty());
    let before = "ALTER TABLE photos DROP COLUMN text_version; DROP TABLE event_answers; PRAGMA user_version = 8;";
    Connection::open(&test.index.file).unwrap().execute_batch(before).unwrap();
    test.reopen();
    let dated = MediaMetadataDTO {
        capture_date_raw: Some("1994:05:23 12:00:00".into()),
        ..photo("/dated.jpg")
    };
    test.index.save_metadata(&[dated, photo("/old.jpg")]).unwrap();
    assert_eq!(test.index.without_text(&paths).unwrap(), ["/old.jpg"]);

    let text = PhotoText::of(&["5 23 94".to_string()]);
    test.index.save_text("/old.jpg", &text).unwrap();
    assert!(test.index.without_text(&paths).unwrap().is_empty());
    let scans = test.index.scans(&["/old.jpg"]).unwrap();
    assert_eq!(scans["/old.jpg"].ocr_date_iso.as_deref(), Some("1994-05-23"));
    assert_eq!(scans["/old.jpg"].ocr_text.as_deref(), Some("Au chalet"));
}

#[test]
fn the_settings_read_on_a_mac_stay_when_the_model_gets_a_name() {
    let test = TestIndex::new();
    test.save("/a.jpg", scan("kept"), Vec::new());
    let setting = super::Setting { whole: vec![0.6, 0.8], ..Default::default() };
    test.index.save_setting("/a.jpg", &setting).unwrap();
    let before = "ALTER TABLE settings DROP COLUMN model;
        ALTER TABLE photos DROP COLUMN text_version;
        DROP TABLE event_answers; PRAGMA user_version = 7;";
    Connection::open(&test.index.file).unwrap().execute_batch(before).unwrap();

    let index = PhotoIndex::new(test.index.file.clone());
    assert_eq!(index.settings(&["/a.jpg"]).unwrap()["/a.jpg"], setting);
    assert!(index.without_setting(SettingModel::Vision, &["/a.jpg"]).unwrap().is_empty());
}

#[test]
fn upgrades_the_first_version_without_losing_anything() {
    let test = TestIndex::new();
    fs::create_dir_all(&test.folder).unwrap();
    // The oldest layout: the three columns added later are missing.
    Connection::open(&test.index.file)
        .unwrap()
        .execute_batch(
            "CREATE TABLE indexed_media (
                 file_path TEXT PRIMARY KEY, file_size INTEGER NOT NULL, mtime_ms INTEGER NOT NULL,
                 dhash INTEGER, suggested_rotation_deg INTEGER NOT NULL DEFAULT 0,
                 ocr_date_iso TEXT, ocr_date_raw TEXT, ocr_text TEXT,
                 scene_tags_json TEXT NOT NULL DEFAULT '[]', indexed_at_ms INTEGER NOT NULL);
             CREATE TABLE indexed_faces (
                 face_key TEXT PRIMARY KEY,
                 file_path TEXT NOT NULL REFERENCES indexed_media(file_path) ON DELETE CASCADE,
                 x REAL NOT NULL, y REAL NOT NULL, width REAL NOT NULL, height REAL NOT NULL,
                 roll_deg REAL NOT NULL DEFAULT 0, embedding_model TEXT NOT NULL,
                 embedding_dim INTEGER NOT NULL, embedding_blob BLOB NOT NULL);
             CREATE TABLE dismissed_suggestions (
                 dismiss_key TEXT PRIMARY KEY, kind TEXT NOT NULL, created_at_ms INTEGER NOT NULL);
             INSERT INTO indexed_media VALUES
                 ('/old.jpg', 1024, 1700000000000, 7, 90, NULL, NULL, 'old', '[\"beach\"]', 1);",
        )
        .unwrap();
    // A later version of Verso added the columns and analyzed two photos.
    Connection::open(&test.index.file)
        .unwrap()
        .execute_batch(
            "ALTER TABLE indexed_media ADD COLUMN sharpness_score REAL;
             ALTER TABLE indexed_media ADD COLUMN detected_color_cast TEXT;
             ALTER TABLE indexed_media ADD COLUMN feature_print_blob BLOB;
             INSERT INTO indexed_media VALUES
                 ('/faces.jpg', 1024, 1700000000000, -2, 0, NULL, NULL, NULL, '[]', 1, 3.5, 'faded',
                  x'0000003f'),
                 ('/empty.jpg', 1024, 1700000000000, 7, 0, NULL, NULL, NULL, '[]', 1, 3.5, NULL,
                  x'0000003f');
             INSERT INTO indexed_faces VALUES
                 ('b', '/faces.jpg', 0.7, 0.4, 0.1, 0.1, 0, 'arcface-r100-ane', 1, x'0000803f'),
                 ('a', '/faces.jpg', 0.2, 0.4, 0.1, 0.1, 0, 'arcface-r100-ane', 1, x'0000003f');
             INSERT INTO dismissed_suggestions VALUES ('cluster:/faces.jpg:20:40', 'face', 1);",
        )
        .unwrap();

    let stamps = ["/old.jpg", "/faces.jpg", "/empty.jpg"].map(|p| PhotoStamp::from(&photo(p)));
    // Only the photo that was never completely analyzed has to be analyzed again.
    assert_eq!(test.index.outdated(MODEL, &stamps).unwrap(), ["/old.jpg"]);
    let scans = test.index.scans(&["/old.jpg", "/faces.jpg"]).unwrap();
    assert_eq!(scans["/old.jpg"].ocr_text.as_deref(), Some("old"));
    assert_eq!(scans["/faces.jpg"].dhash, Some(u64::MAX - 1));
    let faces = &test.index.faces(MODEL, &["/faces.jpg"]).unwrap()["/faces.jpg"];
    let found: Vec<(f64, &[f32])> = faces.iter().map(|f| (f.x, f.embedding.as_slice())).collect();
    assert_eq!(found, [(0.2, &[0.5][..]), (0.7, &[1.0][..])]);
    let refused = HashSet::from(["cluster:/faces.jpg:20:40".to_string()]);
    assert_eq!(test.index.dismissed().unwrap(), refused);
}

#[test]
fn splits_refused_suggestions_around_the_path() {
    let cases = [
        ("ocr_date:/a/b.jpg", ("ocr_date:", "/a/b.jpg", "")),
        ("cluster:/a/b.jpg:12:40", ("cluster:", "/a/b.jpg", ":12:40")),
        (r"face:C:\a\b.jpg:12:40:julie", ("face:", r"C:\a\b.jpg", ":12:40:julie")),
        ("pred_date:/a/12:30.jpg", ("pred_date:", "/a/12:30.jpg", "")),
        ("other", ("", "other", "")),
    ];
    for (key, parts) in cases {
        assert_eq!(split_dismissal(key), parts);
    }
}

#[test]
fn a_confirmed_event_is_not_a_refused_one() {
    let mut test = TestIndex::new();
    let paths = |names: &[&str]| -> Vec<String> { names.iter().map(|n| path_in("Lac", n)).collect() };
    // Both answers were kept in the same way before.
    let old: Vec<String> = paths(&["old.jpg"]).iter().map(|path| format!("event:{path}")).collect();
    test.index.dismiss(&old).unwrap();
    test.index.dismiss(&["ocr_date:/a.jpg".into()]).unwrap();
    let before = "DROP TABLE event_answers; PRAGMA user_version = 9;";
    Connection::open(&test.index.file).unwrap().execute_batch(before).unwrap();
    test.reopen();
    assert_eq!(test.index.dismissed().unwrap(), ["ocr_date:/a.jpg".to_string()].into());

    test.index.answer_event(&paths(&["1.jpg", "2.jpg"]), true).unwrap();
    test.index.answer_event(&paths(&["3.jpg", "4.jpg"]), true).unwrap();
    test.index.answer_event(&paths(&["5.jpg"]), false).unwrap();
    // The last answer counts.
    test.index.answer_event(&paths(&["4.jpg"]), false).unwrap();
    assert_eq!(test.index.stats(MODEL).unwrap().dismissed_suggestion_count, 4);

    test.index.follow_renames(&[(PathBuf::from("Lac"), PathBuf::from("Chalet"))]).unwrap();
    let answers = test.index.event_answers().unwrap();
    let answer = |name: &str| answers[&path_in("Chalet", name)];
    use EventAnswer::{Confirmed, Refused, Unknown};
    assert_eq!([answer("1.jpg"), answer("2.jpg"), answer("3.jpg")], [Confirmed(1), Confirmed(1), Confirmed(2)]);
    assert_eq!([answer("4.jpg"), answer("5.jpg"), answer("old.jpg")], [Refused, Refused, Unknown]);
}
