//! These tests drive the real bundled ExifTool on real files.
//! Run `node scripts/fetch-exiftool.mjs` once before running them.

use super::*;
use crate::metadata::{FaceRegion, GPSCoordinate, PersonChange};
use std::sync::atomic::AtomicU32;

static NEXT: AtomicU32 = AtomicU32::new(0);

struct Workspace {
    dir: PathBuf,
    engine: MetadataEngine,
}

impl Workspace {
    fn new() -> Self {
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir()
            .join(format!("verso-engine-{}-{id}", std::process::id()))
            .join("Été à l'île (photos)");
        fs::create_dir_all(&dir).unwrap();
        let engine = Self::engine_for(&dir);
        Self { dir, engine }
    }

    fn engine_for(dir: &Path) -> MetadataEngine {
        let command = ExifToolCommand::locate(&ExifToolCommand::bundled_directories())
            .expect("run `node scripts/fetch-exiftool.mjs` before the tests");
        MetadataEngine::new(Some(command), dir.join("undo"))
    }

    fn photo(&self, name: &str) -> PathBuf {
        let path = self.dir.join(name);
        let extension = path.extension().unwrap().to_str().unwrap();
        match extension {
            "heic" | "jpg" => {
                let fixture = Path::new(env!("CARGO_MANIFEST_DIR"))
                    .join("fixtures")
                    .join(format!("camera.{extension}"));
                fs::copy(fixture, &path).unwrap();
            }
            _ => image::RgbImage::from_fn(64, 48, |x, y| image::Rgb([x as u8, y as u8, 90]))
                .save(&path)
                .unwrap(),
        }
        path
    }

    fn read(&self, path: &Path, tags: &[&str]) -> TagMap {
        let mut session = ExifToolSession::start(self.engine.command.as_ref().unwrap()).unwrap();
        read_tags(&mut session, path, tags).unwrap()
    }

    fn text(&self, path: &Path, tag: &str) -> Option<String> {
        match self.read(path, &[tag]).remove(tag) {
            Some(TagValue::Text(value)) => Some(value),
            Some(TagValue::List(values)) => Some(values.join("|")),
            _ => None,
        }
    }

    fn apply(&self, path: &Path, patch: MediaMetadataPatch, group: &str) {
        let edit = MetadataEdit {
            path: path.to_path_buf(),
            patch,
        };
        assert_success(&self.engine.apply(&[edit], group));
    }
}

impl Drop for Workspace {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(self.dir.parent().unwrap());
    }
}

fn assert_success(outcomes: &[FileOutcome]) {
    assert!(!outcomes.is_empty());
    for outcome in outcomes {
        assert_eq!(outcome.error, None, "{}", outcome.path.display());
    }
}

fn caption(text: &str) -> MediaMetadataPatch {
    MediaMetadataPatch {
        caption: Some(text.into()),
        ..Default::default()
    }
}

fn full_patch() -> MediaMetadataPatch {
    MediaMetadataPatch {
        exif_date_string: Some("1964:07:12 12:00:00".into()),
        gps: Some(GPSCoordinate {
            latitude: -46.81228,
            longitude: 71.21454,
            altitude: Some(98.7),
        }),
        city: Some("Québec".into()),
        state: Some("Québec".into()),
        country: Some("Canada".into()),
        sublocation: Some("Château Frontenac".into()),
        caption: Some("Noël chez grand-maman\nDeuxième ligne, avec \\ et | et [crochets]".into()),
        people: Some(vec!["Jeanne Côté".into(), "Émile".into()]),
        ..Default::default()
    }
}

fn face(name: &str, x: f64) -> FaceRegion {
    FaceRegion {
        id: name.into(),
        name: name.into(),
        x,
        y: 0.4,
        width: 0.1,
        height: 0.2,
        source: "manual".into(),
    }
}

/// Every tag the engine may touch, plus camera notes it must never lose.
const WATCHED: &[&str] = &[
    "ExifIFD:DateTimeOriginal",
    "ExifIFD:SubSecTimeOriginal",
    "ExifIFD:OffsetTimeOriginal",
    "XMP-photoshop:DateCreated",
    "GPS:GPSLatitude",
    "GPS:GPSLatitudeRef",
    "GPS:GPSLongitude",
    "GPS:GPSLongitudeRef",
    "GPS:GPSAltitude",
    "XMP-photoshop:City",
    "XMP-dc:Description-x-default",
    "IFD0:ImageDescription",
    "XMP-iptcExt:PersonInImage",
    "XMP-dc:Subject",
    "XMP-mwg-rs:RegionInfo",
    "Apple:ContentIdentifier",
];

#[test]
fn every_photo_format_receives_the_whole_patch_and_undo_restores_it() {
    let space = Workspace::new();
    let photos = ["a.heic", "b.jpg", "c.png", "d.tif", "e.webp"].map(|name| space.photo(name));
    let before: Vec<TagMap> = photos.iter().map(|p| space.read(p, WATCHED)).collect();
    let edits: Vec<MetadataEdit> = photos
        .iter()
        .map(|path| MetadataEdit {
            path: path.clone(),
            patch: full_patch(),
        })
        .collect();

    assert_success(&space.engine.apply(&edits, "batch"));
    for path in &photos {
        let label = path.display();
        let text = |tag: &str| space.text(path, tag).unwrap_or_default();
        assert_eq!(
            text("ExifIFD:DateTimeOriginal"),
            "1964:07:12 12:00:00",
            "{label}"
        );
        assert_eq!(text("ExifIFD:SubSecTimeOriginal"), "", "{label}");
        assert_eq!(text("ExifIFD:OffsetTimeOriginal"), "", "{label}");
        let latitude: f64 = text("GPS:GPSLatitude").parse().unwrap();
        assert!((latitude - 46.81228).abs() < 1e-5, "{label}");
        assert_eq!(text("GPS:GPSLatitudeRef"), "S", "{label}");
        assert_eq!(text("GPS:GPSLongitudeRef"), "E", "{label}");
        assert_eq!(text("XMP-photoshop:City"), "Québec", "{label}");
        assert_eq!(
            text("XMP-dc:Description-x-default"),
            full_patch().caption.unwrap(),
            "{label}"
        );
        assert_eq!(
            text("XMP-iptcExt:PersonInImage"),
            "Jeanne Côté|Émile",
            "{label}"
        );
    }

    assert_success(&space.engine.undo_latest(|_| false));
    for (path, before) in photos.iter().zip(&before) {
        assert_eq!(&space.read(path, WATCHED), before, "{}", path.display());
    }
    assert!(!space.engine.can_undo());
}

#[test]
fn editing_the_caption_keeps_every_other_value() {
    let space = Workspace::new();
    for name in ["a.heic", "b.jpg"] {
        let path = space.photo(name);
        space.apply(&path, full_patch(), "first");
        let before = space.read(&path, WATCHED);
        space.apply(&path, caption("Nouvelle légende"), "second");
        let mut after = space.read(&path, WATCHED);
        for tag in ["XMP-dc:Description-x-default", "IFD0:ImageDescription"] {
            assert_eq!(
                after[tag],
                TagValue::Text("Nouvelle légende".into()),
                "{name}"
            );
            after.insert(tag.into(), before[tag].clone());
        }
        assert_eq!(after, before, "{name}");
        assert!(matches!(
            after["Apple:ContentIdentifier"],
            TagValue::Text(_)
        ));
    }
}

#[test]
fn added_texts_follow_the_caption_of_the_photo_once() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    let add = |texts: &[&str]| MediaMetadataPatch {
        added_captions: texts.iter().map(|text| text.to_string()).collect(),
        ..Default::default()
    };
    let read = || space.text(&path, "XMP-dc:Description-x-default");
    space.apply(&path, add(&["Vers 1962"]), "1");
    assert_eq!(read().as_deref(), Some("Vers 1962"));
    space.apply(&path, caption("Au lac."), "2");
    space.apply(&path, add(&["Au lac.", " Il pleuvait. ", "Vers 1962"]), "3");
    assert_eq!(read().as_deref(), Some("Au lac.\nIl pleuvait.\nVers 1962"));
    space.apply(&path, add(&["Vers 1962"]), "4");
    assert_eq!(read().as_deref(), Some("Au lac.\nIl pleuvait.\nVers 1962"));
    // The last one changed nothing: there is nothing to undo in it.
    assert_success(&space.engine.undo_latest(|_| false));
    assert_eq!(read().as_deref(), Some("Au lac."));
}

#[test]
fn another_date_takes_away_the_note_of_the_previous_one() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    let date = |exif: &str, note: Option<&str>| MediaMetadataPatch {
        exif_date_string: Some(exif.to_string()),
        added_captions: note.iter().map(|text| text.to_string()).collect(),
        ..Default::default()
    };
    let read = || space.text(&path, "XMP-dc:Description-x-default");
    space.apply(&path, caption("Au lac en été 1974."), "1");
    space.apply(&path, date("1974:07:01 12:00:00", Some("Été 1974")), "2");
    assert_eq!(read().as_deref(), Some("Au lac en été 1974.\nÉté 1974"));
    space.apply(&path, date("1962:01:01 12:00:00", Some("Vers 1962")), "3");
    assert_eq!(read().as_deref(), Some("Au lac en été 1974.\nVers 1962"));
    space.apply(&path, date("1962:05:12 12:00:00", None), "4");
    assert_eq!(read().as_deref(), Some("Au lac en été 1974."));
    assert_success(&space.engine.undo_latest(|_| false));
    assert_eq!(read().as_deref(), Some("Au lac en été 1974.\nVers 1962"));
    let impossible = MetadataEdit { path: path.clone(), patch: date("1978:13:45 12:00:00", None) };
    let refused = space.engine.apply(&[impossible], "5");
    assert!(refused[0].error.is_some());
}

#[test]
fn undo_goes_back_several_actions_and_survives_a_restart() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    for text in ["un", "deux", "trois"] {
        space.apply(&path, caption(text), text);
    }
    let restarted = Workspace::engine_for(&space.dir);
    for expected in [Some("deux"), Some("un"), None] {
        assert_success(&restarted.undo_latest(|_| false));
        assert_eq!(
            space.text(&path, "XMP-dc:Description-x-default").as_deref(),
            expected
        );
    }
    assert!(restarted.undo_latest(|_| false).is_empty());
}

#[test]
fn edits_of_one_group_are_undone_together() {
    let space = Workspace::new();
    let (a, b) = (space.photo("a.jpg"), space.photo("b.png"));
    space.apply(&a, caption("un"), "review-1");
    space.apply(&b, caption("deux"), "review-1");
    space.apply(&a, caption("trois"), "review-1");
    assert_eq!(space.engine.undo_latest(|_| false).len(), 2);
    for path in [&a, &b] {
        assert_eq!(space.text(path, "XMP-dc:Description-x-default"), None);
    }
}

#[test]
fn undo_follows_renamed_files_and_leaves_photos_edited_elsewhere_alone() {
    let space = Workspace::new();
    let (a, b) = (space.photo("a.jpg"), space.photo("b.jpg"));
    for path in [&a, &b] {
        space.apply(path, caption("Verso"), "group");
    }
    let renamed = space.dir.join("1964 - 1.jpg");
    fs::rename(&a, &renamed).unwrap();
    space.engine.follow_renames(&[(a, renamed.clone())]);
    let other = Workspace::engine_for(&space.dir.join("other"));
    let edit = MetadataEdit {
        path: b.clone(),
        patch: caption("Autre logiciel"),
    };
    assert_success(&other.apply(&[edit], "other"));

    let outcomes = space.engine.undo_latest(|_| false);
    let failed: Vec<_> = outcomes.iter().filter(|o| o.error.is_some()).collect();
    assert_eq!(failed.len(), 1);
    assert_eq!(failed[0].path, b);
    let code = failed[0].error.as_ref().unwrap().code;
    assert_eq!(code, ErrorCode::ChangedElsewhere);
    assert_eq!(space.text(&renamed, "XMP-dc:Description-x-default"), None);
    assert_eq!(
        space.text(&b, "XMP-dc:Description-x-default").as_deref(),
        Some("Autre logiciel")
    );
}

#[test]
fn people_changes_keep_other_keywords_and_other_regions() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    let mut session = ExifToolSession::start(space.engine.command.as_ref().unwrap()).unwrap();
    let mut args: Vec<String> = [
        "-overwrite_original",
        "-struct",
        "-charset",
        "filename=utf8",
        "-XMP-iptcExt:PersonInImage=Paul",
        "-XMP-dc:Subject=vacances",
        "-XMP-dc:Subject=Paul",
        "-XMP-mwg-rs:RegionInfo={AppliedToDimensions={W=64,H=48,Unit=pixel},RegionList=[{Area={X=0.1,Y=0.1,W=0.1,H=0.1,Unit=normalized},Name=Rex,Type=Pet}]}",
    ]
    .map(String::from)
    .to_vec();
    args.push(path.to_str().unwrap().into());
    session.execute(&args).unwrap();

    let patch = MediaMetadataPatch {
        face_regions: Some(vec![face("Jean, dit [Ti-Jean]", 0.5), face("", 0.8)]),
        ..Default::default()
    };
    space.apply(&path, patch, "faces");
    assert_eq!(
        space.text(&path, "XMP-iptcExt:PersonInImage").as_deref(),
        Some("Paul|Jean, dit [Ti-Jean]")
    );
    assert_eq!(
        space.text(&path, "XMP-dc:Subject").as_deref(),
        Some("vacances|Paul|Jean, dit [Ti-Jean]")
    );
    let TagValue::Struct(info) =
        &space.read(&path, &["XMP-mwg-rs:RegionInfo"])["XMP-mwg-rs:RegionInfo"]
    else {
        panic!("face regions are missing");
    };
    let regions = info["RegionList"].as_array().unwrap();
    assert_eq!(regions.len(), 3);
    assert_eq!(regions[0]["Name"], "Jean, dit [Ti-Jean]");
    assert_eq!(regions[2]["Name"], "Rex");

    let patch = MediaMetadataPatch {
        people: Some(vec!["Luc".into()]),
        ..Default::default()
    };
    space.apply(&path, patch, "people");
    assert_eq!(
        space.text(&path, "XMP-dc:Subject").as_deref(),
        Some("vacances|Luc")
    );
}

#[test]
fn a_date_and_a_place_are_taken_away_in_every_format() {
    let space = Workspace::new();
    let names = ["a.heic", "b.jpg", "c.png", "d.tif", "e.webp"];
    let empty = || Some(String::new());
    let erased = MediaMetadataPatch {
        removes_date: true,
        removes_position: true,
        city: empty(),
        state: empty(),
        country: empty(),
        sublocation: empty(),
        ..Default::default()
    };
    let paths = names.map(|name| space.photo(name));
    let describe = || {
        let mut items: Vec<_> = paths
            .iter()
            .map(|path| crate::metadata::fast_media_summary(path, String::new()).unwrap())
            .collect();
        space.engine.describe(&mut items);
        items
    };
    let edits = |patch: &MediaMetadataPatch| {
        paths.each_ref().map(|path| MetadataEdit { path: path.clone(), patch: patch.clone() })
    };
    assert_success(&space.engine.apply(&edits(&full_patch()), "all"));
    assert_success(&space.engine.apply(&edits(&erased), "erase"));
    for item in describe() {
        assert!(item.capture_date_raw.is_none() && item.gps.is_none(), "{}", item.filename);
        assert!(item.place_names().is_empty(), "{}", item.filename);
        assert_eq!(item.caption, full_patch().caption, "{}", item.filename);
    }
    assert_success(&space.engine.undo_latest(|_| false));
    for item in describe() {
        assert_eq!(item.capture_date_raw.as_deref(), Some("1964:07:12 12:00:00"), "{}", item.filename);
        assert!(item.gps.is_some() && item.city.as_deref() == Some("Québec"), "{}", item.filename);
    }
}

#[test]
fn describing_photos_returns_what_was_written_in_every_format() {
    let space = Workspace::new();
    let names = ["a.heic", "b.jpg", "c.png", "d.tif", "e.webp"];
    let mut patch = full_patch();
    patch.added_face_regions = Some(vec![face("Jeanne Côté", 0.3), face("Luc", 0.7)]);
    let edits = names.map(|name| MetadataEdit {
        path: space.photo(name),
        patch: patch.clone(),
    });
    assert_success(&space.engine.apply(&edits, "all"));
    // The second approval of the same face renames it instead of adding a duplicate.
    let rename = MediaMetadataPatch {
        added_face_regions: Some(vec![face("Lucie", 0.71)]),
        ..Default::default()
    };
    for edit in &edits {
        space.apply(&edit.path, rename.clone(), "rename");
    }

    let mut items: Vec<_> = edits
        .iter()
        .map(|edit| crate::metadata::fast_media_summary(&edit.path, String::new()).unwrap())
        .collect();
    space.engine.describe(&mut items);
    for item in items {
        let name = &item.filename;
        assert_eq!(
            item.capture_date_raw.as_deref(),
            Some("1964:07:12 12:00:00"),
            "{name}"
        );
        assert_eq!(item.city.as_deref(), Some("Québec"), "{name}");
        assert_eq!(item.caption, full_patch().caption, "{name}");
        assert_eq!(
            item.people,
            ["Jeanne Côté", "Émile", "Lucie"],
            "{name}"
        );
        let faces: Vec<_> = item.face_regions.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(faces, ["Jeanne Côté", "Lucie"], "{name}");
        let gps = item.gps.expect(name);
        assert!((gps.latitude + 46.81228).abs() < 1e-5, "{name}");
        assert!((gps.altitude.unwrap() - 98.7).abs() < 0.01, "{name}");
        assert_eq!(
            (item.pixel_width, item.pixel_height),
            (Some(64), Some(48)),
            "{name}"
        );
    }
}

#[test]
fn undo_follows_a_renamed_folder() {
    let space = Workspace::new();
    let folder = space.dir.join("noël");
    fs::create_dir(&folder).unwrap();
    let path = folder.join("a.jpg");
    fs::rename(space.photo("a.jpg"), &path).unwrap();
    space.apply(&path, caption("x"), "one");
    let renamed = space.dir.join("Noël 1964");
    fs::rename(&folder, &renamed).unwrap();
    space.engine.follow_renames(&[(folder, renamed.clone())]);
    assert_success(&space.engine.undo_latest(|_| false));
    assert_eq!(
        space.text(&renamed.join("a.jpg"), "XMP-dc:Description-x-default"),
        None
    );
}

#[test]
fn creation_date_is_kept_and_read_only_photos_are_refused() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    let created = fs::metadata(&path).unwrap().created().unwrap();
    std::thread::sleep(std::time::Duration::from_millis(50));
    space.apply(&path, caption("x"), "one");
    assert_eq!(fs::metadata(&path).unwrap().created().unwrap(), created);

    let mut permissions = fs::metadata(&path).unwrap().permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&path, permissions.clone()).unwrap();
    let edit = MetadataEdit {
        path: path.clone(),
        patch: caption("y"),
    };
    assert!(space.engine.apply(&[edit], "two")[0].error.is_some());
    #[allow(clippy::permissions_set_readonly_false)]
    permissions.set_readonly(false);
    fs::set_permissions(&path, permissions).unwrap();
}

#[cfg(target_os = "macos")]
#[test]
fn photos_locked_in_the_finder_are_refused_without_leaving_a_copy() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    let set_flag = |flag: &str| {
        let status = std::process::Command::new("/usr/bin/chflags")
            .arg(flag)
            .arg(&path)
            .status();
        assert!(status.unwrap().success());
    };
    set_flag("uchg");
    let edit = MetadataEdit {
        path: path.clone(),
        patch: caption("x"),
    };
    let outcome = space.engine.apply(&[edit], "one");
    set_flag("nouchg");
    assert_eq!(
        outcome[0].error.as_ref().unwrap().code,
        ErrorCode::FileLocked
    );
    let hidden = |e: &fs::DirEntry| e.file_name().to_string_lossy().starts_with(".verso");
    assert!(!fs::read_dir(&space.dir)
        .unwrap()
        .flatten()
        .any(|e| hidden(&e)));
}

#[test]
fn rotation_never_changes_the_compressed_picture() {
    let space = Workspace::new();
    let turns = |name: &str, tag: &str, expected: [&str; 4]| {
        let path = space.photo(name);
        for value in expected {
            assert_success(&space.engine.rotate(&[path.clone()], 90, value));
            assert_eq!(space.text(&path, tag).as_deref(), Some(value), "{name}");
        }
        path
    };
    turns("a.heic", "QuickTime:Rotation", ["3", "2", "1", "0"]);
    let jpeg = turns("b.jpg", "IFD0:Orientation", ["6", "3", "8", "1"]);
    let pixels = |path: &Path| image::open(path).unwrap().to_rgb8().into_raw();
    assert_eq!(pixels(&jpeg), pixels(&space.photo("c.jpg")));
    assert!(space.engine.rotate(&[jpeg], 45, "bad")[0].error.is_some());
}

#[test]
fn a_failed_edit_leaves_the_file_untouched_and_nothing_to_undo() {
    let space = Workspace::new();
    let broken = space.dir.join("broken.jpg");
    fs::write(&broken, b"this is not a picture").unwrap();
    let edits = [&broken, &space.dir.join("missing.jpg")].map(|path| MetadataEdit {
        path: path.clone(),
        patch: caption("x"),
    });
    let outcomes = space.engine.apply(&edits, "broken");
    assert!(outcomes[0].error.is_some());
    assert_eq!(
        outcomes[1].error.as_ref().unwrap().code,
        ErrorCode::FileMissing
    );
    assert_eq!(fs::read(&broken).unwrap(), b"this is not a picture");
    assert!(!space.engine.can_undo());
    let leftovers = fs::read_dir(&space.dir)
        .unwrap()
        .flatten()
        .filter(|entry| entry.file_name().to_string_lossy().starts_with(".verso"))
        .count();
    assert_eq!(leftovers, 0);
}

#[test]
fn a_large_batch_reports_one_result_per_photo_in_order() {
    let space = Workspace::new();
    let edits: Vec<MetadataEdit> = (0..60)
        .map(|index| MetadataEdit {
            path: space.photo(&format!("{index}.jpg")),
            patch: caption(&format!("photo {index}")),
        })
        .collect();
    let outcomes = space.engine.apply(&edits, "large");
    assert_success(&outcomes);
    for (index, outcome) in outcomes.iter().enumerate() {
        assert_eq!(outcome.path, edits[index].path);
    }
    assert_eq!(
        space
            .text(&edits[59].path, "XMP-dc:Description-x-default")
            .as_deref(),
        Some("photo 59")
    );
    assert_eq!(space.engine.undo_latest(|_| false).len(), 60);
}

#[test]
fn the_day_of_a_scan_is_not_the_date_of_the_photo() {
    let space = Workspace::new();
    let path = space.photo("scan.tif");
    let mut session = ExifToolSession::start(space.engine.command.as_ref().unwrap()).unwrap();
    let scanned = "2019:03:02 10:00:00".to_string();
    let dates = [tags::DATE_CREATED_EXIF, tags::DATE_MODIFIED_EXIF];
    let dates = dates.map(|tag| (tag.to_string(), TagValue::Text(scanned.clone())));
    replace_verified(&mut session, &path, &TagMap::from(dates), || Ok(())).unwrap();
    assert_eq!(space.described(&path).capture_date_raw, None);
}

fn stars(rating: u8) -> MediaMetadataPatch {
    MediaMetadataPatch { rating: Some(rating), ..Default::default() }
}

impl Workspace {
    /// A photo like those of a camera. ExifTool sees a TIFF, as in most RAW formats.
    fn raw_photo(&self, name: &str) -> PathBuf {
        let tiff = self.photo("raw.tif");
        self.apply(&tiff, MediaMetadataPatch { caption: Some("CAMERA".into()), ..stars(2) }, "camera");
        self.engine.forget_latest();
        let path = self.dir.join(name);
        fs::rename(tiff, &path).unwrap();
        path
    }

    fn described(&self, path: &Path) -> MediaMetadataDTO {
        let mut items = [MediaMetadataDTO {
            file_path: path.to_string_lossy().into(),
            ..Default::default()
        }];
        self.engine.describe(&mut items);
        items[0].clone()
    }
}

impl MetadataEngine {
    fn forget_latest(&self) {
        let journal = lock(&self.journal);
        let group = journal.done.latest_group().unwrap();
        journal.done.finish(&group, &[]).unwrap();
    }
}

#[test]
fn stars_use_the_field_that_photo_programs_share() {
    let space = Workspace::new();
    for name in ["a.jpg", "b.heic", "c.png", "d.tif"] {
        let path = space.photo(name);
        space.apply(&path, stars(4), name);
        assert_eq!(space.text(&path, tags::RATING).as_deref(), Some("4"), "{name}");
        assert_eq!(space.text(&path, tags::RATING_EXIF), None, "{name}");
        assert_eq!(space.described(&path).rating, Some(4), "{name}");
        space.engine.undo_latest(|_| false);
        assert_eq!(space.described(&path).rating, None, "{name}");
    }
    let refused = MetadataEdit { path: space.photo("e.jpg"), patch: stars(6) };
    assert!(space.engine.apply(&[refused], "six")[0].error.is_some());
}

/// Asks Explorer itself, which counts from 1 to 99.
#[cfg(windows)]
#[test]
fn windows_explorer_shows_the_same_stars() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    space.apply(&path, stars(4), "four");
    let script = "$folder = (New-Object -ComObject Shell.Application).Namespace($env:VERSO_FOLDER); \
                  $folder.ParseName('a.jpg').ExtendedProperty('System.Rating')";
    let answer = std::process::Command::new("powershell")
        .args(["-NoProfile", "-Command", script])
        .env("VERSO_FOLDER", &space.dir)
        .output()
        .unwrap();
    let shown = String::from_utf8_lossy(&answer.stdout);
    assert_eq!(shown.trim(), "75", "{}", String::from_utf8_lossy(&answer.stderr));
}

#[test]
fn stars_written_by_an_older_program_never_contradict_the_new_ones() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    let mut session = ExifToolSession::start(space.engine.command.as_ref().unwrap()).unwrap();
    let older = TagMap::from([
        (tags::RATING_EXIF.to_string(), TagValue::Text("5".into())),
        (tags::RATING_PERCENT_EXIF.to_string(), TagValue::Text("99".into())),
        (tags::RATING_PERCENT_XMP.to_string(), TagValue::Text("99".into())),
    ]);
    replace_verified(&mut session, &path, &older, || Ok(())).unwrap();
    assert_eq!(space.described(&path).rating, Some(5));
    space.apply(&path, stars(3), "three");
    assert_eq!(space.text(&path, tags::RATING_EXIF).as_deref(), Some("3"));
    assert_eq!(space.text(&path, tags::RATING_PERCENT_EXIF).as_deref(), Some("50"));
    assert_eq!(space.text(&path, tags::RATING_PERCENT_XMP).as_deref(), Some("50"));
    space.apply(&path, stars(0), "none");
    assert_eq!(space.described(&path).rating, None);
}

#[test]
fn a_raw_photo_never_changes_and_its_details_go_beside_it() {
    let space = Workspace::new();
    let photo = space.raw_photo("IMG_1.nef");
    let original = fs::read(&photo).unwrap();
    let sidecar = space.dir.join("IMG_1.xmp");
    assert_eq!(space.described(&photo).caption.as_deref(), Some("CAMERA"));

    space.apply(&photo, full_patch(), "all");
    space.apply(&photo, stars(5), "stars");
    let faces = MediaMetadataPatch { face_regions: Some(vec![face("Émile", 0.3)]), ..Default::default() };
    space.apply(&photo, faces, "faces");
    assert_eq!(fs::read(&photo).unwrap(), original);
    let found = space.described(&photo);
    let expected = full_patch();
    assert_eq!(found.capture_date_raw, expected.exif_date_string);
    assert_eq!(found.caption, expected.caption);
    assert_eq!((found.city, found.sublocation), (expected.city, expected.sublocation));
    assert_eq!(found.people, expected.people.unwrap());
    assert_eq!(found.face_regions.len(), 1);
    assert_eq!(found.rating, Some(5));
    let (gps, wanted) = (found.gps.unwrap(), expected.gps.unwrap());
    assert!((gps.latitude - wanted.latitude).abs() < 1e-5, "{gps:?}");
    assert!((gps.longitude - wanted.longitude).abs() < 1e-5, "{gps:?}");

    for _ in 0..3 {
        assert!(sidecar.is_file());
        assert_success(&space.engine.undo_latest(|_| false));
    }
    assert!(!sidecar.exists());
    assert_eq!(fs::read(&photo).unwrap(), original);
    assert_eq!(space.described(&photo).rating, Some(2));
}

#[test]
fn what_is_removed_from_a_raw_photo_stays_removed() {
    let space = Workspace::new();
    let photo = space.raw_photo("a.cr2");
    space.apply(&photo, MediaMetadataPatch { caption: Some(String::new()), ..stars(0) }, "clear");
    let found = space.described(&photo);
    assert_eq!((found.caption, found.rating), (None, None));
    assert_success(&space.engine.undo_latest(|_| false));
    let found = space.described(&photo);
    assert_eq!((found.caption.as_deref(), found.rating), (Some("CAMERA"), Some(2)));
}

#[test]
fn a_sidecar_made_by_another_program_keeps_what_verso_does_not_know() {
    let space = Workspace::new();
    let photo = space.raw_photo("a.nef");
    let sidecar = space.dir.join("a.xmp");
    let settings = EMPTY_SIDECAR.replace(
        "syntax-ns#\"/>",
        "syntax-ns#\"><rdf:Description rdf:about=\"\" \
         xmlns:crs=\"http://ns.adobe.com/camera-raw-settings/1.0/\" crs:Exposure2012=\"+0.50\" \
         xmlns:xmp=\"http://ns.adobe.com/xap/1.0/\" xmp:Rating=\"4\"/></rdf:RDF>",
    );
    fs::write(&sidecar, settings).unwrap();
    assert_eq!(space.described(&photo).rating, Some(4));
    space.apply(&photo, caption("Noël"), "caption");
    assert_eq!(space.text(&sidecar, "XMP-crs:Exposure2012").as_deref(), Some("+0.50"));
    assert_eq!(space.described(&photo).caption.as_deref(), Some("Noël"));
    assert_success(&space.engine.undo_latest(|_| false));
    assert_eq!(space.text(&sidecar, "XMP-crs:Exposure2012").as_deref(), Some("+0.50"));
}

#[test]
fn a_picture_exported_from_a_raw_photo_holds_what_its_sidecar_says() {
    let space = Workspace::new();
    let photo = space.raw_photo("a.nef");
    space.apply(&photo, MediaMetadataPatch { rating: Some(5), ..full_patch() }, "all");
    let exported = space.photo("export.jpg");
    space.engine.copy_metadata(&photo, &exported).unwrap();
    let found = space.described(&exported);
    assert_eq!(found.caption, full_patch().caption);
    assert_eq!(found.capture_date_raw, full_patch().exif_date_string);
    assert_eq!(found.rating, Some(5));
    space.engine.align_file_date(&photo).unwrap();
    let modified = modified_year(&photo);
    assert_eq!(modified, 1964);
}

/// Close enough: no date of these tests is near the first of January.
fn modified_year(path: &Path) -> i64 {
    let modified = fs::metadata(path).unwrap().modified().unwrap();
    let seconds = match modified.duration_since(std::time::UNIX_EPOCH) {
        Ok(after) => after.as_secs() as i64,
        Err(before) => -(before.duration().as_secs() as i64),
    };
    1970 + seconds.div_euclid(31_556_952)
}

#[test]
fn a_photoshop_file_holds_its_own_details() {
    let space = Workspace::new();
    let path = space.dir.join("Montage.psd");
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/layers.psd");
    fs::copy(fixture, &path).unwrap();
    space.apply(&path, MediaMetadataPatch { rating: Some(5), ..full_patch() }, "all");
    assert!(!space.dir.join("Montage.xmp").exists());
    let found = space.described(&path);
    assert_eq!((found.caption, found.rating), (full_patch().caption, Some(5)));
    assert_eq!(found.people, full_patch().people.unwrap());
    assert!(found.pixel_width.is_some());
}

/// Writes with ExifTool itself, like another program would.
fn write_as_another_program(space: &Workspace, path: &Path, tags: &[&str]) {
    let mut session = ExifToolSession::start(space.engine.command.as_ref().unwrap()).unwrap();
    let options = ["-overwrite_original", "-n", "-charset", "filename=utf8"];
    let mut args: Vec<String> = options.iter().chain(tags).map(|arg| arg.to_string()).collect();
    args.push(path.to_str().unwrap().into());
    let output = session.execute(&args).unwrap();
    assert!(output.stdout.contains("1 image files updated"), "{}", output.stdout);
}

fn described(space: &Workspace, path: &Path) -> MediaMetadataDTO {
    let mut found = vec![crate::metadata::fast_media_summary(path, String::new()).unwrap()];
    space.engine.describe(&mut found);
    found.remove(0)
}

#[test]
fn named_faces_turn_with_the_photo() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    let named = FaceRegion { x: 0.2, y: 0.3, ..face("Rose", 0.2) };
    space.apply(&path, MediaMetadataPatch { face_regions: Some(vec![named]), ..Default::default() }, "face");
    let place = || {
        let face = described(&space, &path).face_regions.remove(0);
        [face.x, face.y, face.width, face.height].map(|side| (side * 100.0).round() as i32)
    };
    assert_eq!(place(), [20, 30, 10, 20]);
    assert_success(&space.engine.rotate(std::slice::from_ref(&path), 90, "right"));
    assert_eq!(place(), [70, 20, 20, 10]);
    assert!(space.engine.is_rotation(true));
    assert_success(&space.engine.rotate(std::slice::from_ref(&path), 180, "half"));
    assert_eq!(place(), [30, 80, 20, 10]);
    assert_success(&space.engine.undo_latest(|_| false));
    assert_success(&space.engine.undo_latest(|_| false));
    assert_eq!(place(), [20, 30, 10, 20]);
}

#[test]
fn ordinary_keywords_are_not_people() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    write_as_another_program(&space, &path, &["-XMP-dc:Subject=vacances", "-XMP-dc:Subject=plage"]);
    assert!(described(&space, &path).people.is_empty());
    space.apply(&path, MediaMetadataPatch { people: Some(vec!["Marie".into()]), ..Default::default() }, "people");
    assert_eq!(described(&space, &path).people, ["Marie"]);
    assert_eq!(space.text(&path, KEYWORDS).as_deref(), Some("vacances|plage|Marie"));
}

const KEYWORDS: &str = "XMP-dc:Subject";

#[test]
fn a_person_can_be_added_or_taken_out_everywhere() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    let faces = Some(vec![face("Rose", 0.2), face("Luc", 0.7)]);
    space.apply(&path, MediaMetadataPatch { face_regions: faces, ..Default::default() }, "faces");
    space.apply(&path, MediaMetadataPatch { added_people: vec!["Marie".into()], ..Default::default() }, "added");
    assert_eq!(described(&space, &path).people, ["Rose", "Luc", "Marie"]);

    let people = Some(vec!["Luc".into(), "Marie".into()]);
    space.apply(&path, MediaMetadataPatch { people, ..Default::default() }, "removed");
    let found = described(&space, &path);
    assert_eq!(found.people, ["Luc", "Marie"]);
    let names: Vec<&str> = found.face_regions.iter().map(|face| face.name.as_str()).collect();
    assert_eq!(names, ["", "Luc"]);
}

#[test]
fn someone_taken_for_someone_else_is_corrected_everywhere() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    let apply = |patch: MediaMetadataPatch, group: &str| space.apply(&path, patch, group);
    let people = || {
        let found = described(&space, &path);
        (found.people, found.face_regions.into_iter().map(|face| face.name).collect::<Vec<_>>())
    };
    let names = |names: &[&str]| names.iter().map(|name| name.to_string()).collect::<Vec<_>>();
    let faces = |names: [&str; 2]| Some(vec![face(names[0], 0.2), face(names[1], 0.7)]);
    apply(MediaMetadataPatch { people: Some(names(&["Paul"])), ..Default::default() }, "typed");
    apply(MediaMetadataPatch { face_regions: faces(["Marie", "Luc"]), ..Default::default() }, "faces");
    assert_eq!(people(), (names(&["Paul", "Marie", "Luc"]), names(&["Marie", "Luc"])));

    // On the photo. Paul has no face, and stays.
    apply(MediaMetadataPatch { face_regions: faces(["Julie", "Luc"]), ..Default::default() }, "one");
    assert_eq!(people(), (names(&["Paul", "Luc", "Julie"]), names(&["Julie", "Luc"])));
    assert_eq!(space.text(&path, KEYWORDS).as_deref(), Some("Paul|Luc|Julie"));

    // On many photos at once, with or without a face.
    let change = |from: &str, to: &str| MediaMetadataPatch {
        person_change: Some(PersonChange { from: from.into(), to: to.into() }),
        ..Default::default()
    };
    apply(change("julie", "Rose"), "many");
    apply(change("Paul", "Jean"), "no face");
    apply(change("Zoé", "Anne"), "not there");
    assert_eq!(people(), (names(&["Jean", "Luc", "Rose"]), names(&["Rose", "Luc"])));
    // Nobody knows who it is.
    apply(change("Rose", ""), "removed");
    assert_eq!(people(), (names(&["Jean", "Luc"]), names(&["", "Luc"])));
}

#[test]
fn zeros_are_not_a_date() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    let zeros = "-ExifIFD:DateTimeOriginal=0000:00:00 00:00:00";
    write_as_another_program(&space, &path, &[zeros, "-XMP-photoshop:DateCreated=1974:07:12 12:00:00"]);
    assert_eq!(described(&space, &path).capture_date_raw.as_deref(), Some("1974:07:12 12:00:00"));
    write_as_another_program(&space, &path, &[zeros, "-XMP-photoshop:DateCreated="]);
    assert_eq!(described(&space, &path).capture_date_raw, None);
}

/// The smallest film that programs accept: its header, without a picture.
fn film(space: &Workspace, name: &str) -> PathBuf {
    let atom = |kind: &[u8; 4], content: &[u8]| {
        let size = (content.len() as u32 + 8).to_be_bytes();
        [&size[..], &kind[..], content].concat()
    };
    let mut header = vec![0u8; 100];
    header[12..16].copy_from_slice(&600u32.to_be_bytes());
    header[96..].copy_from_slice(&1u32.to_be_bytes());
    let parts = [atom(b"ftyp", b"qt  \0\0\0\0qt  "), atom(b"moov", &atom(b"mvhd", &header)), atom(b"mdat", b"film")];
    let path = space.dir.join(name);
    fs::write(&path, parts.concat()).unwrap();
    path
}

#[test]
fn a_video_says_when_a_camera_filmed_it() {
    let space = Workspace::new();
    let date = |path: &Path| described(&space, path).capture_date_raw;

    let phone = film(&space, "phone.mov");
    write_as_another_program(&space, &phone, &["-Keys:CreationDate=2019:07:12 21:30:00-04:00"]);
    assert_eq!(date(&phone).as_deref(), Some("2019:07:12 21:30:00"));

    // A program made this file from an old tape. Nobody filmed it that day.
    let tape = film(&space, "tape.mov");
    write_as_another_program(&space, &tape, &["-QuickTime:CreateDate=2021:01:05 15:00:00"]);
    assert_eq!(date(&tape), None);

    let camera = film(&space, "camera.mov");
    write_as_another_program(
        &space, &camera, &["-QuickTime:CreateDate=2019:07:12 16:00:00", "-Keys:Make=Canon"],
    );
    assert!(date(&camera).is_some_and(|date| date.starts_with("2019:07:1")), "{:?}", date(&camera));

    let patch = MediaMetadataPatch { exif_date_string: Some("1988:12:25 12:00:00".into()), ..full_patch() };
    space.apply(&tape, patch, "tape");
    let found = described(&space, &tape);
    assert_eq!(found.capture_date_raw.as_deref(), Some("1988:12:25 12:00:00"));
    assert_eq!((found.people.len(), found.city.as_deref()), (2, Some("Québec")));
}
