use super::pass::make_parent_inside;
use super::*;
use crate::safe_file::{canonical, temporary_sibling};
use crate::rules::now_ms;
use std::fs;
use std::time::{Duration, Instant, SystemTime};

struct Home {
    base: PathBuf,
    photos: PathBuf,
    disk: PathBuf,
    backup: Arc<Backup>,
}

fn job(sources: Vec<Source>, checks_everything: bool, is_automatic: bool) -> Job {
    Job { sources, settings: b"{}".into(), language: "en".into(), checks_everything, is_automatic }
}

impl Home {
    fn new() -> Self {
        let temporary = canonical(&std::env::temp_dir()).unwrap();
        let base = temporary_sibling(&temporary.join("backup"));
        let (photos, disk) = (base.join("Photos"), base.join("Disk"));
        fs::create_dir_all(&photos).unwrap();
        fs::create_dir_all(&disk).unwrap();
        let home = Self { backup: Self::open(&base), base, photos, disk };
        home.backup.choose(&home.disk, &home.sources()).unwrap();
        home
    }

    fn open(base: &Path) -> Arc<Backup> {
        Arc::new(Backup::new(Some(base.join("photo-backup.json"))))
    }

    fn sources(&self) -> Vec<Source> {
        vec![Source { id: "rule-1".into(), folder: self.photos.clone() }]
    }

    fn write(&self, name: &str, content: &str) {
        let file = self.photos.join(name);
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::write(file, content).unwrap();
    }

    fn run_with(&self, sources: Vec<Source>, checks_everything: bool) -> Outcome {
        self.finish(job(sources, checks_everything, false))
    }

    fn finish(&self, job: Job) -> Outcome {
        self.backup.start(job).unwrap();
        let start = Instant::now();
        while self.backup.status(&[]).progress.is_some() {
            assert!(start.elapsed() < Duration::from_secs(20), "the backup did not end");
            thread::sleep(Duration::from_millis(5));
        }
        self.backup.status(&[]).last.unwrap()
    }

    fn run(&self) -> Outcome {
        self.run_with(self.sources(), false)
    }

    fn check(&self) -> Outcome {
        self.run_with(self.sources(), true)
    }

    fn root(&self) -> PathBuf {
        self.disk.join(FOLDER_NAME)
    }

    /// Each file under a folder of the backup, with what it contains.
    fn copies(&self, folder: &str) -> Vec<String> {
        let root = self.root().join(folder);
        let files = walkdir::WalkDir::new(&root).sort_by_file_name().into_iter().flatten();
        let files = files.filter(|entry| entry.file_type().is_file());
        files
            .map(|entry| {
                let name = entry.path().strip_prefix(&root).unwrap().to_string_lossy();
                let name = name.replace('\\', "/");
                format!("{name}={}", fs::read_to_string(entry.path()).unwrap())
            })
            .collect()
    }

    /// The same, without the date of the run.
    fn earlier(&self) -> Vec<String> {
        let copies = self.copies("Earlier versions").into_iter();
        copies.map(|copy| copy.split_once('/').unwrap().1.to_string()).collect()
    }
}

impl Drop for Home {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.base);
    }
}

#[test]
fn copies_every_file_once_and_only_what_changed_after() {
    let home = Home::new();
    home.write("1964/Noël.jpg", "tree");
    home.write("1964/Noël.xmp", "story");
    home.write("empty.txt", "");
    home.write(".hidden", "x");
    home.write("Old.photoslibrary/inside.jpg", "x");
    let first = home.run();
    assert_eq!((first.copied_count, first.safe_count, first.missing_count), (3, 3, 0));
    assert_eq!((first.stop, first.archived_count), (None, 0));
    let copies = ["1964/Noël.jpg=tree", "1964/Noël.xmp=story", "empty.txt="];
    assert_eq!(home.copies("Photos"), copies);
    assert!(home.root().join("Verso-Settings.json").is_file());
    let date = |path: PathBuf| fs::metadata(path).unwrap().modified().unwrap();
    let (original, copy) = (home.photos.join("empty.txt"), home.root().join("Photos/empty.txt"));
    assert_eq!(date(original), date(copy));

    let again = home.run();
    assert_eq!((again.copied_count, again.safe_count), (0, 3));
    home.write("1964/Noël.jpg", "a better scan");
    let changed = home.run();
    assert_eq!((changed.copied_count, changed.safe_count, changed.archived_count), (1, 3, 1));
    assert_eq!(home.copies("Photos")[0], "1964/Noël.jpg=a better scan");
    assert_eq!(home.earlier(), ["Photos/1964/Noël.jpg=tree"]);
}

#[test]
fn copies_follow_renamed_photos_even_when_the_numbers_shift() {
    let home = Home::new();
    for number in 1..=4 {
        let name = format!("Lac-{number}.jpg");
        home.write(&name, &format!("photo {number}"));
        // Only the content of these photos is different.
        let file = fs::File::options().write(true).open(home.photos.join(name)).unwrap();
        file.set_modified(SystemTime::UNIX_EPOCH + Duration::from_secs(1_000_000)).unwrap();
    }
    home.write("Camp/tente.jpg", "tent");
    home.run();
    for number in (1..=4).rev() {
        let name = |number| home.photos.join(format!("Lac-{number}.jpg"));
        fs::rename(name(number), name(number + 1)).unwrap();
    }
    fs::rename(home.photos.join("Camp/tente.jpg"), home.photos.join("TENTE.jpg")).unwrap();
    fs::remove_dir(home.photos.join("Camp")).unwrap();
    let outcome = home.run();
    assert_eq!((outcome.copied_count, outcome.moved_count, outcome.archived_count), (0, 5, 0));
    let expected = [
        "Lac-2.jpg=photo 1", "Lac-3.jpg=photo 2", "Lac-4.jpg=photo 3", "Lac-5.jpg=photo 4",
        "TENTE.jpg=tent",
    ];
    assert_eq!(home.copies("Photos"), expected);
    assert!(!home.root().join("Photos/Camp").exists());
    assert_eq!(home.earlier(), [""; 0]);

    // Two photos exchange their names.
    let name = |name: &str| home.photos.join(name);
    fs::rename(name("Lac-2.jpg"), name("x.jpg")).unwrap();
    fs::rename(name("Lac-3.jpg"), name("Lac-2.jpg")).unwrap();
    fs::rename(name("x.jpg"), name("Lac-3.jpg")).unwrap();
    let outcome = home.check();
    assert_eq!((outcome.moved_count, outcome.suspect_count, outcome.archived_count), (2, 0, 0));
    assert_eq!(home.copies("Photos")[..2], ["Lac-2.jpg=photo 2", "Lac-3.jpg=photo 1"]);

    // Only the case changes.
    fs::rename(home.photos.join("TENTE.jpg"), home.photos.join("tente.jpg")).unwrap();
    assert_eq!(home.run().moved_count, 1);
    assert_eq!(home.copies("Photos")[4], "tente.jpg=tent");
}

#[test]
fn a_deleted_photo_stays_with_the_earlier_versions() {
    let home = Home::new();
    home.write("a.jpg", "a");
    home.write("b.jpg", "b");
    home.run();
    fs::remove_file(home.photos.join("a.jpg")).unwrap();
    assert_eq!(home.run().archived_count, 1);
    assert_eq!((home.copies("Photos"), home.earlier()), (vec!["b.jpg=b".into()], vec!["Photos/a.jpg=a".into()]));

    // The disk of the photos is not connected: nothing moves in the backup.
    fs::rename(&home.photos, home.base.join("Away")).unwrap();
    let outcome = home.run();
    assert_eq!((outcome.archived_count, outcome.missing[0].reason), (0, Reason::FolderMissing));
    assert_eq!(home.copies("Photos"), ["b.jpg=b"]);
}

#[test]
fn a_complete_check_repairs_a_copy_and_reports_a_photo_that_changed_by_itself() {
    let home = Home::new();
    home.write("good.jpg", "good");
    home.write("copy.jpg", "copy");
    home.write("photo.jpg", "photo");
    home.run();
    assert_eq!(home.check().safe_count, 3);

    fs::write(home.root().join("Photos/copy.jpg"), "c0py").unwrap();
    let photo = home.photos.join("photo.jpg");
    let date = fs::metadata(&photo).unwrap().modified().unwrap();
    fs::write(&photo, "ph0to").unwrap();
    fs::File::options().write(true).open(&photo).unwrap().set_modified(date).unwrap();
    // The size and the date say nothing.
    assert_eq!(home.run().copied_count, 0);

    let outcome = home.check();
    assert_eq!((outcome.repaired_count, outcome.suspect_count, outcome.safe_count), (1, 1, 3));
    assert_eq!(outcome.suspects, [photo]);
    assert_eq!(home.copies("Photos"), ["copy.jpg=copy", "good.jpg=good", "photo.jpg=ph0to"]);
    // The content that was good before is still there.
    assert_eq!(home.earlier(), ["Photos/copy.jpg=c0py", "Photos/photo.jpg=photo"]);
    let last = home.check();
    assert_eq!((last.repaired_count, last.suspect_count, last.archived_count), (0, 0, 0));
}

#[test]
fn an_interrupted_backup_recognizes_what_it_already_copied() {
    let home = Home::new();
    home.write("a.jpg", "a");
    home.write("b.jpg", "b");
    home.run();
    for list in ["Verso-Backup.json", "Verso-Backup.backup.json"] {
        let _ = fs::remove_file(home.root().join(list));
    }
    fs::create_dir_all(home.root().join(".verso-partial")).unwrap();
    fs::write(home.root().join(".verso-partial/half.jpg"), "h").unwrap();
    // The place of the folder is taken by copies that nothing describes: they stay as they are.
    let outcome = home.run();
    assert_eq!((outcome.copied_count, outcome.archived_count), (2, 0));
    assert_eq!(home.copies("Photos"), home.copies("Photos (2)"));
    assert!(!home.root().join(".verso-partial").exists());

    // Copied, but the list was not saved since.
    home.write("c.jpg", "c");
    fs::copy(home.photos.join("c.jpg"), home.root().join("Photos (2)/c.jpg")).unwrap();
    let outcome = home.run();
    assert_eq!((outcome.copied_count, outcome.safe_count, outcome.archived_count), (0, 3, 0));
}

#[test]
fn folders_never_share_a_place_and_a_folder_added_again_finds_its_copies() {
    let home = Home::new();
    home.write("a.jpg", "a");
    let other = home.base.join("Other/Photos");
    fs::create_dir_all(other.join("Inside")).unwrap();
    fs::write(other.join("Inside/b.jpg"), "b").unwrap();
    let source = |id: &str, folder: &Path| Source { id: id.into(), folder: folder.into() };
    let sources = vec![
        source("1", &home.photos),
        source("2", &other),
        source("3", &other.join("Inside")),
    ];
    assert_eq!(home.run_with(sources, false).copied_count, 2);
    assert_eq!(home.copies("Photos"), ["a.jpg=a"]);
    assert_eq!(home.copies("Photos (2)"), ["Inside/b.jpg=b"]);

    let again = home.run_with(vec![source("4", &other)], false);
    assert_eq!((again.copied_count, again.safe_count), (0, 1));
    // A folder that Verso does not watch anymore keeps its copies.
    assert_eq!(home.copies("Photos"), ["a.jpg=a"]);

    // Listing the first folder does not find the second one.
    let hidden = home.photos.join(".archive/Scans");
    fs::create_dir_all(&hidden).unwrap();
    fs::write(hidden.join("c.jpg"), "c").unwrap();
    home.run_with(vec![source("1", &home.photos), source("5", &hidden)], false);
    assert_eq!(home.copies("Scans"), ["c.jpg=c"]);
}

#[test]
fn a_protected_photo_gets_a_copy_that_can_still_move() {
    let home = Home::new();
    home.write("a.jpg", "a");
    let original = home.photos.join("a.jpg");
    let mut permissions = fs::metadata(&original).unwrap().permissions();
    let writable = permissions.clone();
    permissions.set_readonly(true);
    fs::set_permissions(&original, permissions).unwrap();
    assert_eq!(home.run().copied_count, 1);
    fs::set_permissions(&original, writable).unwrap();
    fs::rename(&original, home.photos.join("b.jpg")).unwrap();
    assert_eq!(home.run().moved_count, 1);
}

#[test]
fn refuses_a_place_that_would_mix_photos_and_copies() {
    let home = Home::new();
    let name = "Photos".to_string();
    let inside = home.backup.choose(&home.photos, &home.sources());
    assert_eq!(inside, Err(Problem::BackupInWatchedFolder { name }));
    let watched = [Source { id: "1".into(), folder: home.root().join("Photos") }];
    assert!(home.backup.choose(&home.disk, &watched).is_err());
    let around = home.disk.join("../Photos");
    assert!(home.backup.choose(&around, &home.sources()).is_err());
    let absent = home.backup.choose(&home.base.join("Absent"), &home.sources());
    assert!(matches!(absent, Err(Problem::BackupDiskMissing { .. })));
    // The folder of the backup itself is the same place.
    fs::create_dir(home.root()).unwrap();
    home.backup.choose(&home.root(), &home.sources()).unwrap();
    home.write("a.jpg", "a");
    home.run();
    assert_eq!(home.copies("Photos"), ["a.jpg=a"]);

    let status = Home::open(&home.base).status(&home.sources());
    assert!(status.is_connected && status.is_same_disk && status.completed_at.is_some());
    fs::remove_dir_all(home.root()).unwrap();
    let job = job(home.sources(), false, false);
    assert!(matches!(home.backup.start(job), Err(Problem::BackupDiskMissing { .. })));
}

#[test]
fn a_stopped_backup_continues_where_it_was() {
    let home = Home::new();
    let content = "x".repeat(200_000);
    for number in 0..300 {
        home.write(&format!("{number}.jpg"), &format!("{number}{content}"));
    }
    let job = job(home.sources(), false, false);
    home.backup.start(job).unwrap();
    let start = SystemTime::now();
    while home.backup.status(&[]).progress.is_some_and(|progress| progress.done_count < 3) {
        assert!(start.elapsed().unwrap() < Duration::from_secs(20));
    }
    home.backup.stop();
    while home.backup.status(&[]).progress.is_some() {
        thread::sleep(Duration::from_millis(2));
    }
    let status = home.backup.status(&[]);
    let stopped = status.last.unwrap();
    assert_eq!((stopped.stop, status.completed_at), (Some(Stop::Cancelled), None));
    assert!((3..300).contains(&stopped.copied_count), "{}", stopped.copied_count);
    let next = home.run();
    assert_eq!((next.copied_count + stopped.copied_count, next.safe_count), (300, 300));
}

#[test]
fn the_folder_of_a_disk_that_just_left_is_not_made_again() {
    let home = Home::new();
    let root = home.base.join("Backup");
    let away = home.base.join("Away");
    let photo = root.join("Photos").join("1978/".repeat(40)).join("a.jpg");
    for round in 0..100 {
        fs::create_dir(&root).unwrap();
        let leaves = thread::spawn({
            let (root, away) = (root.clone(), away.clone());
            move || {
                thread::sleep(Duration::from_micros(97 * round));
                while fs::rename(&root, &away).is_err() {}
            }
        });
        while !leaves.is_finished() {
            let _ = make_parent_inside(&root, &photo);
            let _ = fs::remove_dir_all(root.join("Photos"));
        }
        leaves.join().unwrap();
        assert!(!root.exists());
        fs::remove_dir_all(&away).unwrap();
    }
}

/// Windows does not rename a folder while one of its files is open.
#[cfg(unix)]
#[test]
fn a_disk_that_leaves_is_not_blamed_on_the_photos() {
    let home = Home::new();
    let content = "x".repeat(200_000);
    for number in 0..300 {
        home.write(&format!("{number}.jpg"), &format!("{number}{content}"));
    }
    let job = job(home.sources(), false, false);
    home.backup.start(job).unwrap();
    while home.backup.status(&[]).progress.is_some_and(|progress| progress.done_count < 3) {
        thread::sleep(Duration::from_millis(1));
    }
    let away = home.base.join("Away");
    fs::rename(home.root(), &away).unwrap();
    while home.backup.status(&[]).progress.is_some() {
        thread::sleep(Duration::from_millis(2));
    }
    let left = home.backup.status(&[]).last.unwrap();
    assert_eq!((left.stop, left.missing_count), (Some(Stop::Disconnected), 0));
    assert!(!home.root().exists());
    fs::rename(&away, home.root()).unwrap();
    let next = home.run();
    assert_eq!((next.safe_count, next.archived_count), (300, 0));
    assert_eq!(home.copies("Photos").len(), 300);
}

#[test]
fn starts_by_itself_when_the_disk_comes_then_once_a_day() {
    let home = Home::new();
    home.write("a.jpg", "a");
    let now = now_ms();
    assert!(!home.backup.is_due(now), "the person starts the first run");
    home.run();
    assert!(!home.backup.is_due(now + 23 * HOUR_MS));
    assert!(home.backup.is_due(now + 25 * HOUR_MS));

    // The disk leaves and comes back.
    let comes_back = |at: i64| {
        let away = home.base.join("Away");
        fs::rename(&home.disk, &away).unwrap();
        assert!(!home.backup.is_due(at));
        fs::rename(&away, &home.disk).unwrap();
        home.backup.is_due(at)
    };
    assert!(!comes_back(now + HOUR_MS / 2));
    assert!(comes_back(now + 2 * HOUR_MS));
    assert!(!home.backup.is_due(now + 2 * HOUR_MS), "it only comes once");

    // Another disk takes the same place.
    fs::rename(home.root(), home.disk.join("Mine")).unwrap();
    assert!(!home.backup.is_due(now + 25 * HOUR_MS));
    fs::create_dir(home.root()).unwrap();
    fs::write(home.root().join(manifest::FILE_NAME), r#"{"folders":[]}"#).unwrap();
    assert!(!home.backup.is_due(now + 25 * HOUR_MS));
    fs::remove_dir_all(home.root()).unwrap();
    fs::rename(home.disk.join("Mine"), home.root()).unwrap();

    home.backup.set_options(Options { is_automatic: false, includes_cloud: false }).unwrap();
    assert!(!home.backup.is_due(now + 25 * HOUR_MS));
    assert!(!Home::open(&home.base).is_due(now + 25 * HOUR_MS), "the choice is saved");
}

#[test]
fn tells_once_what_went_wrong_and_when_the_backup_is_old() {
    let home = Home::new();
    home.write("a.jpg", "photo");
    home.run();
    let now = now_ms();
    assert_eq!(home.backup.take_news(now), None);
    assert_eq!(home.backup.take_news(now + 31 * DAY_MS), Some(News::TooOld));
    assert_eq!(home.backup.take_news(now + 32 * DAY_MS), None);
    assert_eq!(home.backup.take_news(now + 39 * DAY_MS), Some(News::TooOld));

    let home = Home::new();
    home.write("a.jpg", "photo");
    home.run();
    // The content changes, but not the date.
    let file = home.photos.join("a.jpg");
    let date = fs::metadata(&file).unwrap().modified().unwrap();
    fs::write(&file, "phot0").unwrap();
    fs::File::options().write(true).open(&file).unwrap().set_modified(date).unwrap();
    assert_eq!(home.finish(job(home.sources(), true, true)).suspect_count, 1);
    assert_eq!(home.backup.take_news(now_ms()), Some(News::NeedsAttention));
    assert_eq!(home.backup.take_news(now_ms()), None);
}

impl Home {
    fn lost(&self) -> Vec<Lost> {
        self.backup.find_lost(&self.sources(), |_| Vec::new()).unwrap()
    }

    fn lost_names(&self) -> Vec<String> {
        self.lost().into_iter().map(|lost| format!("{} {}", lost.key, lost.moment == "latest")).collect()
    }

    fn wait(&self) -> Restored {
        let start = Instant::now();
        while self.backup.status(&[]).progress.is_some() {
            assert!(start.elapsed() < Duration::from_secs(20), "the restoration did not end");
            thread::sleep(Duration::from_millis(5));
        }
        self.backup.status(&[]).restored.unwrap()
    }

    fn put_back(&self) -> Restored {
        self.backup.put_back(self.lost()).unwrap();
        self.wait()
    }

    fn copy_everything_to(&self, folder: &Path) -> Restored {
        self.backup.copy_everything_to(folder, "Restored", &self.sources()).unwrap();
        self.wait()
    }

    fn photo(&self, name: &str) -> String {
        fs::read_to_string(self.photos.join(name)).unwrap()
    }
}

#[test]
fn photos_that_left_before_or_after_the_latest_backup_come_back_at_their_place() {
    let home = Home::new();
    for name in ["Lake/a.jpg", "Lake/b.jpg", "c.jpg", "d.jpg"] {
        home.write(name, &format!("photo {name}"));
    }
    home.run();
    let modified = fs::metadata(home.photos.join("Lake/a.jpg")).unwrap().modified().unwrap();
    fs::remove_dir_all(home.photos.join("Lake")).unwrap();
    home.write("d.jpg", "a longer photo d");
    home.run();
    fs::remove_file(home.photos.join("c.jpg")).unwrap();

    // macOS writes such files itself on the disks of other systems.
    let archive = fs::read_dir(home.root().join("Earlier versions")).unwrap().next().unwrap().unwrap();
    let hidden = archive.path().join("Photos/Lake/._a.jpg");
    fs::write(&hidden, "details").unwrap();

    // The earlier version of `d.jpg` is not lost: a newer one has its place.
    let expected = ["Photos/c.jpg true", "Photos/Lake/a.jpg false", "Photos/Lake/b.jpg false"];
    assert_eq!(home.lost_names(), expected);
    let restored = home.put_back();
    assert_eq!((restored.count, restored.missing_count, restored.stop), (3, 0, None));
    for name in ["Lake/a.jpg", "Lake/b.jpg", "c.jpg"] {
        assert_eq!(home.photo(name), format!("photo {name}"));
    }
    assert_eq!(home.photo("d.jpg"), "a longer photo d");
    assert_eq!(fs::metadata(home.photos.join("Lake/a.jpg")).unwrap().modified().unwrap(), modified);
    // No hidden file stays behind.
    assert_eq!(fs::read_dir(home.photos.join("Lake")).unwrap().count(), 2);
    assert!(home.lost().is_empty());
    fs::remove_file(hidden).unwrap();
    assert_eq!(home.earlier(), ["Photos/Lake/a.jpg=photo Lake/a.jpg", "Photos/Lake/b.jpg=photo Lake/b.jpg", "Photos/d.jpg=photo d.jpg"]);
}

#[test]
fn a_photo_that_only_moved_is_not_lost() {
    let home = Home::new();
    home.write("a.jpg", "one");
    home.write("b.jpg", "two");
    home.write("c.jpg", "six");
    home.run();
    fs::create_dir(home.photos.join("Trip")).unwrap();
    fs::rename(home.photos.join("a.jpg"), home.photos.join("Trip/z.jpg")).unwrap();
    // Same size, and nearly the same date as the others.
    fs::remove_file(home.photos.join("b.jpg")).unwrap();
    fs::rename(home.photos.join("c.jpg"), home.photos.join("new name.jpg")).unwrap();
    fs::write(home.photos.join("new name.jpg"), "edited").unwrap();
    assert_eq!(home.lost_names(), ["Photos/b.jpg true", "Photos/c.jpg true"]);
    let new_name = home.photos.join("new name.jpg");
    let renamed_to = |path: &Path| path.ends_with("c.jpg").then(|| new_name.clone()).into_iter().collect();
    let lost = home.backup.find_lost(&home.sources(), renamed_to).unwrap();
    assert_eq!(lost.len(), 1);
}

#[test]
fn a_photo_that_arrives_meanwhile_is_never_replaced() {
    let home = Home::new();
    home.write("a.jpg", "photo");
    home.run();
    fs::remove_file(home.photos.join("a.jpg")).unwrap();
    let lost = home.lost();
    home.write("a.jpg", "another photo");
    home.backup.put_back(lost).unwrap();
    let restored = home.wait();
    assert_eq!((restored.count, restored.missing_count), (0, 1));
    assert_eq!(home.photo("a.jpg"), "another photo");
    assert_eq!(fs::read_dir(&home.photos).unwrap().count(), 1);
}

#[test]
fn a_damaged_copy_does_not_come_back_as_a_good_photo() {
    let home = Home::new();
    home.write("a.jpg", "photo");
    home.run();
    fs::remove_file(home.photos.join("a.jpg")).unwrap();
    fs::write(home.root().join("Photos/a.jpg"), "phXto").unwrap();
    let restored = home.put_back();
    assert_eq!((restored.count, restored.missing[0].reason), (0, Reason::Damaged));
    assert_eq!(fs::read_dir(&home.photos).unwrap().count(), 0);
}

#[test]
fn a_watched_folder_that_is_away_is_not_made_again() {
    let home = Home::new();
    home.write("Lake/a.jpg", "photo");
    home.run();
    fs::remove_dir_all(home.photos.join("Lake")).unwrap();
    let lost = home.lost();
    fs::remove_dir(&home.photos).unwrap();
    assert!(home.lost().is_empty());
    home.backup.put_back(lost).unwrap();
    assert_eq!(home.wait().stop, Some(Stop::Disconnected));
    assert!(!home.photos.exists());
}

#[test]
fn another_computer_copies_everything_and_can_continue() {
    let home = Home::new();
    home.write("Lake/a.jpg", "photo a");
    home.write("b.jpg", "photo b");
    home.run();

    let new = home.base.join("New computer");
    fs::create_dir(&new).unwrap();
    let other = Home { backup: Home::open(&new), base: new.clone(), photos: new.join("None"), disk: home.disk.clone() };
    assert!(!other.backup.status(&[]).has_copies);
    other.backup.choose(&other.disk, &[]).unwrap();
    assert!(other.backup.status(&[]).has_copies);
    // The folders of the other computer are not here.
    assert!(other.backup.find_lost(&home.sources()[..0], |_| Vec::new()).unwrap().is_empty());

    let place = new.join("Restored/Photos");
    let restored = other.copy_everything_to(&new);
    assert_eq!((restored.count, restored.present_count), (2, 0));
    assert_eq!(fs::read_to_string(place.join("Lake/a.jpg")).unwrap(), "photo a");

    fs::remove_file(place.join("b.jpg")).unwrap();
    fs::write(place.join("Lake/a.jpg"), "changed since").unwrap();
    let restored = other.copy_everything_to(&new);
    assert_eq!((restored.count, restored.present_count), (2, 0));
    assert_eq!(fs::read_to_string(place.join("Lake/a.jpg")).unwrap(), "changed since");
    assert_eq!(fs::read_to_string(place.join("Lake/a (2).jpg")).unwrap(), "photo a");
    assert_eq!(other.copy_everything_to(&new).present_count, 2);
}

#[test]
fn everything_is_not_copied_into_a_watched_folder_or_into_the_backup() {
    let home = Home::new();
    home.write("Lake/a.jpg", "photo");
    home.run();
    for folder in [home.photos.clone(), home.photos.join("Lake"), home.root(), home.root().join("Photos")] {
        let refused = home.backup.copy_everything_to(&folder, "Restored", &home.sources());
        assert_eq!(refused.unwrap_err(), Problem::RestorePlaceNotUsable, "{}", folder.display());
    }
    assert_eq!(home.copies("Photos"), ["Lake/a.jpg=photo"]);
}

#[test]
fn a_list_that_points_outside_is_not_followed() {
    let home = Home::new();
    home.write("a.jpg", "photo");
    home.run();
    let list = home.root().join("Verso-Backup.json");
    let text = fs::read_to_string(&list).unwrap().replace("Photos/a.jpg", "Photos/../../escaped.jpg");
    fs::write(&list, text).unwrap();
    fs::write(home.disk.join("escaped.jpg"), "photo").unwrap();
    fs::remove_file(home.photos.join("a.jpg")).unwrap();
    assert!(home.lost().is_empty());
    let out = home.base.join("Out");
    fs::create_dir(&out).unwrap();
    assert_eq!(home.copy_everything_to(&out).count, 0);
}

/// A picture that its `seed` makes different from the others.
fn picture(seed: u32) -> image::DynamicImage {
    let shade = |x: u32, y: u32| ((x / 40 * 37 + y / 45 * 91 + seed * 53) * (seed + 7) % 251) as u8;
    let picture = image::RgbImage::from_fn(360, 360, |x, y| image::Rgb([shade(x, y); 3]));
    image::DynamicImage::ImageRgb8(picture)
}

/// A JPEG with the date that a camera wrote.
fn photo(seed: u32, date: &str) -> Vec<u8> {
    let mut jpeg = std::io::Cursor::new(Vec::new());
    picture(seed).write_to(&mut jpeg, image::ImageFormat::Jpeg).unwrap();
    // One tag that leads to the details, and one detail: the date.
    let mut exif = b"Exif\0\0II*\0\x08\0\0\0\x01\0\x69\x87\x04\0\x01\0\0\0\x1a\0\0\0\0\0\0\0".to_vec();
    exif.extend(b"\x01\0\x03\x90\x02\0\x14\0\0\0\x2c\0\0\0\0\0\0\0");
    exif.extend(date.as_bytes());
    exif.push(0);
    let length = u16::try_from(exif.len() + 2).unwrap().to_be_bytes();
    let jpeg = jpeg.into_inner();
    [&jpeg[..2], &[0xff, 0xe1], &length[..], &exif[..], &jpeg[2..]].concat()
}

#[test]
fn a_photo_whose_place_was_taken_comes_back_beside_it() {
    let home = Home::new();
    let write = |name: &str, content: &[u8]| fs::write(home.photos.join(name), content).unwrap();
    let first = photo(1, "2024:07:01 10:11:12");
    let second = photo(2, "2025:08:02 11:12:13");
    write("IMG_1.jpg", &first);
    write("IMG_1.m4a", b"the voice of the first");
    write("IMG_2.jpg", &photo(3, "2024:07:01 10:20:00"));
    home.run();
    // The camera starts again at 1, and the person edits the other photo.
    write("IMG_1.jpg", &second);
    write("IMG_1.m4a", b"another voice");
    write("IMG_2.jpg", &photo(4, "2024:07:01 10:20:00"));
    // Before the next backup, then after it.
    for moment in ["latest", "earlier"] {
        let lost = home.lost();
        let names: Vec<_> = lost.iter().map(|lost| lost.target.file_name().unwrap().to_str().unwrap()).collect();
        assert_eq!(names, ["IMG_1 (2).jpg", "IMG_1 (2).m4a"], "{moment}");
        assert!(lost.iter().all(|lost| lost.resembles.is_none()));
        assert_eq!(lost[0].moment == "latest", moment == "latest");
        home.run();
    }
    assert_eq!(home.put_back().count, 2);
    let read = |name: &str| fs::read(home.photos.join(name)).unwrap();
    assert_eq!((read("IMG_1.jpg"), read("IMG_1 (2).jpg")), (second, first));
    assert_eq!(read("IMG_1 (2).m4a"), b"the voice of the first");
    assert!(home.lost().is_empty());
}

#[test]
fn a_scan_that_was_cropped_is_shown_but_not_called_lost() {
    let home = Home::new();
    let scan = home.photos.join("Scan.jpg");
    picture(1).to_rgb8().save(&scan).unwrap();
    home.run();
    picture(1).crop_imm(40, 90, 120, 200).to_rgb8().save(&scan).unwrap();
    let lost = home.lost();
    assert_eq!(lost.len(), 1);
    assert_eq!(lost[0].resembles.as_ref(), Some(&scan));
    // Lighter, or turned, it is certainly the same one.
    picture(1).rotate90().brighten(10).to_rgb8().save(&scan).unwrap();
    assert!(home.lost().is_empty());
}

#[test]
fn each_computer_keeps_its_own_settings() {
    let home = Home::new();
    home.write("a.jpg", "photo");
    let run = |home: &Home, settings: &str| {
        home.finish(Job { settings: settings.into(), ..job(home.sources(), false, false) })
    };
    run(&home, "one");
    run(&home, "one again");
    let new = home.base.join("New computer");
    fs::create_dir_all(new.join("Photos")).unwrap();
    let other = Home { backup: Home::open(&new), base: new.clone(), photos: new.join("Photos"), disk: home.disk.clone() };
    other.backup.choose(&other.disk, &[]).unwrap();
    let states = |home: &Home| -> Vec<String> {
        let saved = home.backup.read_settings().unwrap();
        saved.states.into_iter().map(|state| String::from_utf8(state).unwrap()).collect()
    };
    assert_eq!(states(&other), ["one again"]);
    run(&other, "two");
    assert_eq!(states(&other), ["two", "one again"]);
    assert_eq!(states(&home), ["one again", "two"]);
}
