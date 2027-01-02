//! One undo reverts one action, the latest one, whatever it changed.

use super::*;
use crate::metadata_engine::MetadataEdit;
use crate::rules::{ActionLabel, Steps};

struct Family {
    archive: Archive,
    photos: [String; 2],
}

impl Family {
    fn new() -> Self {
        let archive = Archive::new(&["Lac/a.jpg", "Lac/b.jpg"]);
        let photos = ["a.jpg", "b.jpg"].map(|name| {
            let photo = archive.root.join("Lac").join(name);
            fs::copy(Path::new(env!("CARGO_MANIFEST_DIR")).join("fixtures/camera.jpg"), &photo).unwrap();
            photo.to_string_lossy().to_string()
        });
        Self { archive, photos }
    }

    /// Every action has its own date.
    fn wait() {
        std::thread::sleep(std::time::Duration::from_millis(3));
    }

    fn tell_story(&self, photos: &[usize], caption: &str) {
        Self::wait();
        let edit = |index: &usize| MetadataEdit {
            path: PathBuf::from(&self.photos[*index]),
            patch: serde_json::from_value(json!({ "caption": caption })).unwrap(),
        };
        let edits: Vec<MetadataEdit> = photos.iter().map(edit).collect();
        let done = self.archive.book.edit_photos(|library| library.apply(&edits, caption)).unwrap();
        assert!(done.iter().all(|outcome| outcome.error.is_none()), "{done:?}");
    }

    fn call(&self, command: &str, payload: Value) {
        Self::wait();
        self.archive.call(command, payload);
    }

    fn caption(&self, photo: usize) -> Option<String> {
        let file = (PathBuf::from(&self.photos[photo]), String::new());
        self.archive.book.library.read_again(vec![file]).remove(0).caption
    }

    fn steps(&self) -> (Option<ActionLabel>, Option<ActionLabel>) {
        let Steps { undo, redo, .. } = self.archive.book.steps();
        (undo, redo)
    }

    fn undo(&self) -> Value {
        self.archive.undo()
    }

    fn redo(&self) -> Value {
        self.archive.redo()
    }

    fn albums(&self) -> Vec<(String, usize)> {
        self.archive.book.read(|state| {
            state.albums.iter().map(|album| (album.name.clone(), album.photos.len())).collect()
        })
    }
}

#[test]
fn one_undo_takes_back_an_event_with_its_dates_and_its_album() {
    let family = Family::new();
    family.tell_story(&[0, 1], "Au lac");
    let album = json!({ "name": "Lac", "filePaths": family.photos, "completesLast": true });
    family.call("createAlbum", album);
    let answer = json!({ "filePaths": family.photos, "isSameEvent": true, "completesLast": true });
    family.call("answerEvent", answer);
    let state = || {
        let answers = family.archive.book.library.index.event_answers().unwrap().len();
        (family.caption(1), family.albums().len(), answers)
    };
    let done = (Some("Au lac".to_string()), 1, 2);
    assert_eq!((state(), family.steps()), (done.clone(), (Some(ActionLabel::Details), None)));
    family.undo();
    assert_eq!((state().1, state().2, family.steps()), (0, 0, (None, Some(ActionLabel::Details))));
    assert_ne!(state().0, done.0);
    family.redo();
    assert_eq!((state(), family.steps()), (done, (Some(ActionLabel::Details), None)));
}

#[test]
fn actions_on_albums_are_undone_in_their_turn() {
    let family = Family::new();
    let before = family.caption(0);
    family.tell_story(&[0], "Mamie");
    family.call("createAlbum", json!({ "name": "Hiver", "filePaths": family.photos }));
    let id = family.archive.book.read(|state| state.albums[0].id.clone());
    family.call("removePhotosFromAlbum", json!({ "albumID": id, "filePaths": [family.photos[0]] }));
    family.call("renameAlbum", json!({ "albumID": id, "name": "Noël" }));
    family.call("removeAlbum", json!({ "albumID": id }));
    assert!(family.albums().is_empty());

    use ActionLabel::*;
    let expected = [
        (RemoveAlbum, vec![("Noël", 1)]),
        (RenameAlbum, vec![("Hiver", 1)]),
        (RemoveFromAlbum, vec![("Hiver", 2)]),
        (CreateAlbum, vec![]),
    ];
    for (label, albums) in &expected {
        assert_eq!(family.steps().0, Some(*label));
        family.undo();
        let albums: Vec<(String, usize)> = albums.iter().map(|(name, count)| (name.to_string(), *count)).collect();
        assert_eq!(family.albums(), albums);
        assert_eq!(family.caption(0).as_deref(), Some("Mamie"));
    }
    assert_eq!(family.steps(), (Some(Details), Some(CreateAlbum)));
    family.undo();
    assert_eq!(family.caption(0), before);

    assert_eq!(family.steps(), (None, Some(Details)));
    (0..5).for_each(|_| _ = family.redo());
    assert!(family.albums().is_empty());
    assert_eq!(family.caption(0).as_deref(), Some("Mamie"));
    assert_eq!(family.steps(), (Some(RemoveAlbum), None));
}

#[test]
fn a_folder_that_is_not_watched_anymore_comes_back_with_its_settings() {
    let family = Family::new();
    let rule = family.archive.rule();
    family.tell_story(&[0], "Mamie");
    family.call("removeRule", json!({}));
    assert!(family.archive.book.rule(&rule.id).is_none());
    // Also after the app was closed.
    let book = Archive::open(&family.archive.base);
    assert_eq!(book.steps().undo, Some(ActionLabel::StopWatching));
    book.undo_latest();
    assert_eq!(book.rule(&rule.id), Some(rule));
    assert_eq!(book.steps().undo, Some(ActionLabel::Details));
}

#[test]
fn a_photo_that_is_gone_does_not_block_the_undo_of_the_others() {
    let family = Family::new();
    let before = family.caption(1);
    family.tell_story(&[1], "first");
    family.tell_story(&[0, 1], "both");
    fs::remove_file(&family.photos[0]).unwrap();

    let outcomes = family.undo();
    let failed = outcomes["outcomes"].as_array().unwrap().iter().filter(|outcome| !outcome["error"].is_null());
    assert_eq!(failed.count(), 1, "{outcomes}");
    assert_eq!(family.caption(1).as_deref(), Some("first"));
    family.undo();
    assert_eq!(family.caption(1), before);

    family.redo();
    assert_eq!(family.caption(1).as_deref(), Some("first"));
    family.redo();
    assert_eq!(family.caption(1).as_deref(), Some("both"));
}

#[test]
fn photos_on_a_disk_that_is_away_wait_for_it() {
    let family = Family::new();
    let before = family.caption(0);
    family.tell_story(&[0], "Mamie");
    let away = family.archive.base.join("away");
    fs::rename(&family.archive.root, &away).unwrap();
    family.undo();
    assert_eq!(family.steps().0, Some(ActionLabel::Details));
    fs::rename(&away, &family.archive.root).unwrap();
    family.undo();
    assert_eq!(family.caption(0), before);
}

#[test]
fn two_requests_at_once_undo_two_actions_in_order() {
    let family = Family::new();
    let before = family.caption(0);
    family.tell_story(&[0], "Mamie");
    family.call("createAlbum", json!({ "name": "Hiver", "filePaths": family.photos }));
    family.tell_story(&[0], "Mamie et Paul");
    std::thread::scope(|scope| {
        for _ in 0..2 {
            scope.spawn(|| family.undo());
        }
    });
    assert!(family.albums().is_empty());
    assert_eq!(family.caption(0).as_deref(), Some("Mamie"));
    family.undo();
    assert_eq!(family.caption(0), before);
}

#[test]
fn a_photo_sorted_by_itself_goes_back_and_stays_there() {
    let archive = Archive::new(&["Chalet/Chalet-1.jpg", "Chalet quai.jpg"]);
    archive.add(&["Chalet neige.jpg"]);
    archive.book.disk_changed(&[changed(archive.root.join("Chalet neige.jpg"))]);
    // The photo that was there first does not move.
    assert_eq!(archive.names(""), ["Chalet quai.jpg"]);
    assert_eq!(archive.names("Chalet"), ["Chalet-1.jpg", "Chalet-2.jpg"]);
    assert_eq!(archive.book.steps().undo, Some(ActionLabel::Move));
    archive.undo();
    archive.book.disk_changed(&[changed(archive.root.clone())]);
    assert_eq!(archive.names(""), ["Chalet neige.jpg", "Chalet quai.jpg"]);
    assert_eq!(archive.names("Chalet"), ["Chalet-1.jpg"]);
    // The person can still sort both.
    let waiting = archive.call("getSnapshot", json!({}));
    assert_eq!(waiting["rules"][0]["rootInboxCount"], 2);
    let flat = Archive::new(&["Chalet quai.jpg"]);
    assert_eq!(flat.call("getSnapshot", json!({}))["rules"][0]["rootInboxCount"], 0);
}

#[test]
fn folders_get_their_small_letters_back() {
    let archive = Archive::new(&["chalet/soir/soir-1.jpg", "chalet/chalet-1.jpg"]);
    archive.book.update(|state| state.rules[0].include_nested_subfolders = true);
    archive.book.capitalize_folders(&archive.rule_id, true);
    let folders = || {
        let mut names = files::child_folders(&archive.root);
        names.extend(files::child_folders(&archive.root.join("chalet")));
        names
    };
    assert_eq!(folders(), ["Chalet", "Soir"]);
    assert_eq!(archive.names("Chalet/Soir"), ["Soir-1.jpg"]);
    archive.undo();
    assert_eq!(folders(), ["chalet", "soir"]);
    assert_eq!(archive.names("chalet/soir"), ["soir-1.jpg"]);
    assert_eq!(archive.names("chalet"), ["chalet-1.jpg"]);
    archive.redo();
    assert_eq!(folders(), ["Chalet", "Soir"]);
    assert_eq!(archive.names("Chalet"), ["Chalet-1.jpg"]);
}

#[test]
fn an_album_only_counts_the_photos_that_it_shows() {
    let family = Family::new();
    family.call("createAlbum", json!({ "name": "Hiver", "filePaths": family.photos }));
    let count = || family.archive.book.snapshot().albums[0].photo_count;
    assert_eq!(count(), Some(2));
    fs::remove_file(&family.photos[0]).unwrap();
    assert_eq!(count(), Some(1));
}

#[test]
fn the_years_of_a_person_are_undone_and_those_of_the_others_stay() {
    let family = Family::new();
    let births = || family.archive.book.read(|state| state.birth_years.clone().into_iter().collect::<Vec<_>>());
    family.call("setBirthYear", json!({ "name": "Rose", "year": 1931 }));
    family.call("setBirthYears", json!({ "people": [{ "name": "Rose", "year": 1932 }, { "name": "Paul", "year": 1960 }] }));
    assert_eq!(family.steps().0, Some(ActionLabel::LifeYears));
    family.undo();
    assert_eq!(births(), [("rose".to_string(), 1931)]);
    family.redo();
    assert_eq!(births(), [("paul".to_string(), 1960), ("rose".to_string(), 1932)]);

    family.call("setDeathYear", json!({ "name": "Rose", "year": 2001 }));
    family.undo();
    assert!(family.archive.book.read(|state| state.death_years.is_empty()));
    assert_eq!(births().len(), 2);

    // The same answer again is not an action.
    family.call("setBirthYear", json!({ "name": "Paul", "year": 1960 }));
    assert_eq!(family.steps().1, Some(ActionLabel::LifeYears), "Nothing new: the redo stays");
}
