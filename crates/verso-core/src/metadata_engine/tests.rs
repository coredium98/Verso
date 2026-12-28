//! These tests drive the real bundled ExifTool on real files.
//! Run `node scripts/fetch-exiftool.mjs` once before running them.

use super::*;
use crate::metadata::{FaceRegion, GPSCoordinate};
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

    assert_success(&space.engine.undo_latest());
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
fn undo_goes_back_several_actions_and_survives_a_restart() {
    let space = Workspace::new();
    let path = space.photo("a.jpg");
    for text in ["un", "deux", "trois"] {
        space.apply(&path, caption(text), text);
    }
    let restarted = Workspace::engine_for(&space.dir);
    for expected in [Some("deux"), Some("un"), None] {
        assert_success(&restarted.undo_latest());
        assert_eq!(
            space.text(&path, "XMP-dc:Description-x-default").as_deref(),
            expected
        );
    }
    assert!(restarted.undo_latest().is_empty());
}

#[test]
fn edits_of_one_group_are_undone_together() {
    let space = Workspace::new();
    let (a, b) = (space.photo("a.jpg"), space.photo("b.png"));
    space.apply(&a, caption("un"), "review-1");
    space.apply(&b, caption("deux"), "review-1");
    space.apply(&a, caption("trois"), "review-1");
    assert_eq!(space.engine.undo_latest().len(), 2);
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

    let outcomes = space.engine.undo_latest();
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
            ["Jeanne Côté", "Émile", "Luc", "Lucie"],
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
    assert_success(&space.engine.undo_latest());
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
    assert_eq!(space.engine.undo_latest().len(), 60);
}
