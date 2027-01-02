//! Names that a person gives in the Finder, or in the file explorer of Windows.

use super::*;
use crate::rules::arrivals::DiskChange;

fn rename(archive: &Archive, from: &str, to: &str) {
    let to = archive.root.join(to);
    fs::create_dir_all(to.parent().unwrap()).unwrap();
    fs::rename(archive.root.join(from), to).unwrap();
}

/// What the system reports after something changed in these folders.
fn tell(archive: &Archive, folders: &[&str]) {
    let changes: Vec<DiskChange> = folders.iter().map(|folder| changed(archive.root.join(folder))).collect();
    archive.book.disk_changed(&changes);
}

fn album_of(archive: &Archive) -> Vec<String> {
    archive.book.read(|state| state.albums[0].photos.clone())
}

/// With the separators of the system, as it reports them.
fn path(archive: &Archive, file: &str) -> String {
    archive.rule().folder(file).to_string_lossy().to_string()
}

#[test]
fn a_folder_with_a_new_name_keeps_its_photos_as_they_are() {
    let archive = Archive::new(&["Noel/mamie.jpg", "Noel/sapin.jpg", "Noel/Soir/table.jpg"]);
    archive.add(&["Noel/new.jpg"]);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names("Noel"), ["Noel-1.jpg", "mamie.jpg", "sapin.jpg"]);
    let photo = path(&archive, "Noel/mamie.jpg");
    archive.call("createAlbum", json!({ "name": "Hiver", "filePaths": [photo] }));

    rename(&archive, "Noel", "Noel 1985");
    tell(&archive, &["", "Noel 1985", "Noel 1985/Soir"]);
    assert_eq!(archive.names("Noel 1985"), ["Noel-1.jpg", "mamie.jpg", "sapin.jpg"]);
    assert_eq!(archive.names("Noel 1985/Soir"), ["table.jpg"]);
    assert_eq!(album_of(&archive), [path(&archive, "Noel 1985/mamie.jpg")]);

    // New photos still get a number, and the earlier action can still be undone.
    archive.add(&["Noel 1985/late.jpg"]);
    tell(&archive, &["Noel 1985"]);
    assert_eq!(archive.names("Noel 1985"), ["Noel 1985-1.jpg", "Noel-1.jpg", "mamie.jpg", "sapin.jpg"]);
    (0..3).for_each(|_| _ = archive.undo());
    assert_eq!(archive.names("Noel 1985"), ["late.jpg", "mamie.jpg", "new.jpg", "sapin.jpg"]);
}

#[test]
fn a_photo_with_a_new_name_keeps_it() {
    let archive = Archive::new(&["Noel/IMG_1.jpg"]);
    archive.add(&["Noel/IMG_2.jpg"]);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names("Noel"), ["IMG_1.jpg", "Noel-1.jpg"]);

    rename(&archive, "Noel/IMG_1.jpg", "Noel/Mamie au piano.jpg");
    rename(&archive, "Noel/Noel-1.jpg", "Noel/Le sapin.jpg");
    tell(&archive, &["Noel"]);
    assert_eq!(archive.names("Noel"), ["Le sapin.jpg", "Mamie au piano.jpg"]);
    archive.call("scanRuleNow", json!({}));
    assert_eq!(archive.names("Noel"), ["Le sapin.jpg", "Mamie au piano.jpg"]);
}

#[test]
fn names_given_while_verso_is_closed_or_on_pause_are_kept_too() {
    let archive = Archive::new(&["Noel/mamie.jpg", "Lac/quai.jpg"]);
    archive.call("setGlobalPause", json!({ "paused": true }));
    rename(&archive, "Noel", "Noel 1985");
    tell(&archive, &["", "Noel 1985"]);
    archive.call("setGlobalPause", json!({ "paused": false }));

    rename(&archive, "Lac", "Lac Brome");
    let reopened = Archive::open(&archive.base);
    reopened.catch_up();
    for folder in ["Noel 1985", "Lac Brome"] {
        reopened.disk_changed(&[changed(archive.root.join(folder))]);
    }
    reopened.scan_rule(&archive.rule_id);
    assert_eq!(archive.names("Noel 1985"), ["mamie.jpg"]);
    assert_eq!(archive.names("Lac Brome"), ["quai.jpg"]);
}

#[test]
fn a_photo_dragged_to_another_folder_arrives_there_like_a_new_one() {
    let archive = Archive::new(&["Noel/a.jpg", "Lac/Lac-1.jpg"]);
    archive.add(&["Noel/b.jpg"]);
    archive.call("scanRuleNow", json!({}));
    let album = json!({ "name": "Choix", "filePaths": [path(&archive, "Noel/Noel-1.jpg")] });
    archive.call("createAlbum", album);

    rename(&archive, "Noel/a.jpg", "Lac/a.jpg");
    rename(&archive, "Noel/Noel-1.jpg", "Lac/Noel-1.jpg");
    tell(&archive, &["Noel", "Lac"]);
    // The old one keeps its name. The other one had a number, and gets one of its new folder.
    assert_eq!(archive.names("Lac"), ["Lac-1.jpg", "Lac-2.jpg", "a.jpg"]);
    assert_eq!(album_of(&archive), [path(&archive, "Lac/Lac-2.jpg")]);
}

#[test]
fn only_the_case_of_a_name_can_change_too() {
    let archive = Archive::new(&["noel/mamie.jpg"]);
    archive.call("createAlbum", json!({ "name": "Hiver", "filePaths": [path(&archive, "noel/mamie.jpg")] }));
    rename(&archive, "noel", "Noel");
    rename(&archive, "Noel/mamie.jpg", "Noel/Mamie.jpg");
    tell(&archive, &["", "Noel"]);
    assert_eq!(archive.names("Noel"), ["Mamie.jpg"]);
    assert_eq!(album_of(&archive), [path(&archive, "Noel/Mamie.jpg")]);
}

#[test]
fn a_copy_is_a_new_photo_and_a_replaced_one_keeps_its_name() {
    let archive = Archive::new(&["Noel/mamie.jpg"]);
    let photo = archive.root.join("Noel/mamie.jpg");
    fs::copy(&photo, archive.root.join("Noel/mamie copie.jpg")).unwrap();
    // Many programs save beside the photo, then put the result in its place.
    let saved = archive.root.join("Noel/.saving");
    fs::write(&saved, "edited").unwrap();
    fs::rename(&saved, &photo).unwrap();
    tell(&archive, &["Noel"]);
    assert_eq!(archive.names("Noel"), ["Noel-1.jpg", "mamie.jpg"]);
    assert_eq!(fs::read_to_string(&photo).unwrap(), "edited");
}

#[test]
fn old_photos_are_protected_in_every_subfolder() {
    let files: Vec<String> = (0..600).map(|number| format!("D{number}/old.jpg")).collect();
    let archive = Archive::new(&files.iter().map(String::as_str).collect::<Vec<_>>());
    archive.add(&["D599/new.jpg"]);
    tell(&archive, &["D599"]);
    assert_eq!(archive.names("D599"), ["D599-1.jpg", "old.jpg"]);
}

#[test]
fn files_of_one_shot_get_one_number_even_a_moment_apart() {
    let archive = Archive::new(&["Lac/Lac-1.jpg"]);
    archive.add(&["Lac/DSC_1.NEF", "Lac/DSC_1.JPG", "Lac/DSC_2.JPG", "Lac/IMG_3.HEIC"]);
    tell(&archive, &["Lac"]);
    archive.add(&["Lac/IMG_3.MOV"]);
    tell(&archive, &["Lac"]);
    let expected = ["Lac-1.jpg", "Lac-2.JPG", "Lac-2.NEF", "Lac-3.JPG", "Lac-4.HEIC", "Lac-4.MOV"];
    assert_eq!(archive.names("Lac"), expected);
}

#[test]
fn a_copy_that_verso_makes_keeps_its_name() {
    let archive = Archive::new(&["Lac/Lac-1.jpg"]);
    let photo = archive.root.join("Lac/Lac-1.jpg");
    image::RgbImage::from_fn(60, 40, |x, y| image::Rgb([x as u8, y as u8, 90])).save(&photo).unwrap();
    let request = json!({
        "filePath": photo, "degrees": 0.0, "area": { "x": 0.1, "y": 0.1, "width": 0.5, "height": 0.5 },
    });
    archive.book.save_cropped_copy(&serde_json::from_value(request).unwrap()).unwrap();
    tell(&archive, &["Lac"]);
    assert_eq!(archive.names("Lac"), ["Lac-1.jpg", "Lac-1_cropped.jpg"]);
}

/// Windows writes `é` as one letter, a Mac as two. Both can be on a disk that a Mac reads.
#[test]
fn a_name_with_accents_from_another_computer_is_followed_too() {
    let archive = Archive::new(&["F\u{ea}te/No\u{eb}l.jpg"]);
    let photos = || {
        let photos = crate::metadata::list_media(&archive.root, &archive.root, true);
        photos.into_iter().map(|(path, _)| path.to_string_lossy().to_string()).collect::<Vec<_>>()
    };
    archive.call("createAlbum", json!({ "name": "Hiver", "filePaths": photos() }));
    archive.call("executeNumberExisting", json!({ "ruleID": archive.rule().id }));
    assert!(photos()[0].ends_with("-1.jpg"));
    assert_eq!(album_of(&archive), photos());

    archive.undo();
    assert!(photos()[0].ends_with("l.jpg"));
    assert_eq!(album_of(&archive), photos());

    rename(&archive, "F\u{ea}te/No\u{eb}l.jpg", "F\u{ea}te/No\u{eb}l 1985.jpg");
    tell(&archive, &["F\u{ea}te"]);
    assert!(photos()[0].ends_with("l 1985.jpg"));
    assert_eq!(album_of(&archive), photos());
}
