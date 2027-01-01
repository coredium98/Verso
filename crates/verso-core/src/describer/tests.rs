use super::caption::{read, Facts};
use super::download::{Download, Interruption, ModelFile};
use super::*;
use crate::metadata::{FaceRegion, MediaMetadataDTO};
use sha2::{Digest, Sha256};
use std::io::{BufRead, BufReader, Seek, SeekFrom, Write};
use std::net::TcpListener;
use std::time::{Duration, Instant};

fn facts(people: &[&str], place: Option<&str>) -> Facts {
    Facts {
        people: people.iter().map(|name| name.to_string()).collect(),
        place: place.map(str::to_string),
        ..Facts::default()
    }
}

#[test]
fn an_answer_gives_one_clean_sentence() {
    let answer = "\n\n<think>\n\n</think>\n\n« deux enfants jouent\ndans la neige. »\n\n\n";
    assert_eq!(read(answer).as_deref(), Some("Deux enfants jouent dans la neige."));
    assert_eq!(read("A dog runs. It hol").as_deref(), Some("A dog runs."), "the end was cut");
    assert_eq!(read("Un chien court dans"), None);
    assert_eq!(read("<think>\n\n</think>"), None);
}

#[test]
fn a_caption_says_only_the_names_that_were_told() {
    let known = facts(&["Jeanne Roy", "Léo"], Some("Simon's Town"));
    let unknown = |caption: &str| known.unknown_words(caption);
    assert!(unknown("Jeanne et Léo marchent à Simon's Town, près d'un sapin de Noël.").is_empty());
    assert!(unknown("LEO marche. Jeanne sourit.").is_empty());
    assert_eq!(unknown("Jeanne et Paul marchent à Percé."), ["Paul", "Percé"]);
    assert_eq!(unknown("Louis marche avec Léo."), ["Louis"], "a name can start the sentence");
    assert_eq!(unknown("Jeanne conduit une Corvette en 1985."), ["Corvette", "1985"]);
    assert_eq!(unknown("Une mère et ses 3 enfants."), ["mère"]);
    assert_eq!(unknown("A woman with her son, and her daughter."), ["daughter"]);
    assert_eq!(unknown("Deux个 enfants."), ["Deux个"]);
    assert!(facts(&["Tante Rose"], None).unknown_words("Tante Rose sourit.").is_empty());
}

#[test]
fn what_is_typed_comes_before_what_the_photo_says() {
    let face = |name: &str, x: f64| FaceRegion {
        id: name.into(),
        name: name.into(),
        x,
        y: 0.5,
        width: 0.1,
        height: 0.1,
        source: String::new(),
    };
    let photo = MediaMetadataDTO {
        people: vec!["Anne".into(), "Gilles".into()],
        face_regions: vec![face("Anne", 0.8), face("Gilles", 0.2)],
        city: Some("Percé".into()),
        country: Some("Canada".into()),
        relative_folder: "1985 - Famille Tremblay".into(),
        ..MediaMetadataDTO::default()
    };
    let known = Facts::of(&photo, &[], " ");
    assert_eq!(known.people, ["Gilles", "Anne"]);
    assert!(known.is_left_to_right);
    let question = known.question("fr", &[]);
    assert!(question.request.ends_with("Personnes, de gauche à droite : Gilles, Anne. Lieu : Percé, Canada."));
    assert!(!question.request.contains("Tremblay"), "a folder does not say who is in the photo");

    let typed = Facts::of(&photo, &["Anne".into(), "Rose".into()], "Gaspé");
    assert_eq!(typed.people, ["Anne", "Rose"]);
    assert!(!typed.is_left_to_right, "nobody showed where Rose is");
    let question = typed.question("en", &["Paul".into()]);
    assert_eq!(question.request, "Describe this photo. People: Anne, Rose. Place: Gaspé.");
    assert!(question.rules.ends_with("Never write these words: Paul."));
}

/// Gives a file of this computer over HTTP, like the site of the model. It hangs up after `most`
/// bytes of each answer.
fn serve(file: PathBuf, most: u64, knows_ranges: bool) -> String {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}/model", listener.local_addr().unwrap());
    std::thread::spawn(move || {
        for connection in listener.incoming() {
            let Ok(mut connection) = connection else { return };
            let lines = BufReader::new(connection.try_clone().unwrap()).lines().map_while(Result::ok);
            let request: Vec<String> = lines.take_while(|line| !line.is_empty()).collect();
            let start = request.iter().find_map(|line| {
                let range = line.to_lowercase();
                range.strip_prefix("range: bytes=")?.trim_end_matches('-').parse::<u64>().ok()
            });
            let start = start.filter(|_| knows_ranges);
            let mut file = fs::File::open(&file).unwrap();
            let size = file.metadata().unwrap().len();
            let from = file.seek(SeekFrom::Start(start.unwrap_or(0))).unwrap();
            let status = if start.is_some() { "206 Partial Content" } else { "200 OK" };
            let length = size - from;
            let head = format!("HTTP/1.1 {status}\r\nContent-Length: {length}\r\nConnection: close\r\n\r\n");
            let _ = connection.write_all(head.as_bytes());
            let _ = std::io::copy(&mut std::io::Read::take(file, most), &mut connection);
        }
    });
    address
}

struct Site {
    folder: PathBuf,
    content: Vec<u8>,
}

impl Site {
    fn new(name: &str) -> Self {
        let folder = std::env::temp_dir().join(format!("verso-describer-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&folder);
        fs::create_dir_all(&folder).unwrap();
        let content: Vec<u8> = (0..3_000_000_u32).map(|number| (number % 251) as u8).collect();
        fs::write(folder.join("original"), &content).unwrap();
        Self { folder, content }
    }

    fn file(&self, most: u64, knows_ranges: bool) -> ModelFile {
        let url = serve(self.folder.join("original"), most, knows_ranges);
        let sum: String = Sha256::digest(&self.content).iter().map(|byte| format!("{byte:02x}")).collect();
        let size = self.content.len() as u64;
        ModelFile { name: "model.gguf", url: url.leak(), size, sha256: sum.leak() }
    }

    fn model(&self) -> PathBuf {
        self.folder.join("model")
    }
}

impl Drop for Site {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.folder);
    }
}

#[test]
fn a_download_goes_on_after_each_cut() {
    for knows_ranges in [true, false] {
        let site = Site::new(if knows_ranges { "ranges" } else { "whole" });
        // Without ranges, the site must give everything at once.
        let file = site.file(if knows_ranges { 1_300_000 } else { u64::MAX }, knows_ranges);
        fs::create_dir_all(site.model()).unwrap();
        fs::write(site.model().join("model.gguf.part"), &site.content[..500_000]).unwrap();
        let download = Download::default();
        assert_eq!(download.run(&site.model(), &[file]), Ok(()));
        assert_eq!(download.done(), file.size);
        assert!(file.is_in(&site.model()));
        assert!(fs::read(site.model().join("model.gguf")).unwrap() == site.content);
        assert!(!site.model().join("model.gguf.part").exists());
    }
}

#[test]
fn a_wrong_file_is_never_kept() {
    let site = Site::new("wrong");
    let file = ModelFile { sha256: "0000", ..site.file(u64::MAX, true) };
    let result = Download::default().run(&site.model(), &[file]);
    assert!(matches!(result, Err(Interruption::Failed(_))));
    assert_eq!(fs::read_dir(site.model()).unwrap().count(), 0);
}

#[test]
fn a_download_needs_enough_space_and_can_be_stopped() {
    let site = Site::new("stopped");
    let file = site.file(u64::MAX, true);
    let download = Download::default();
    download.stop();
    assert_eq!(download.run(&site.model(), &[file]), Err(Interruption::Stopped));
    assert!(!file.is_in(&site.model()));

    let huge = ModelFile { size: 1 << 60, ..file };
    let result = Download::default().run(&site.model(), &[huge]);
    assert!(matches!(result, Err(Interruption::NoSpace { missing }) if missing > 0));
}

#[test]
fn the_program_that_comes_with_verso_runs_here() {
    let site = Site::new("engine");
    let describer = Describer::new(Some(site.model()), &[]);
    let status = describer.status("fr");
    assert!(status.is_available, "run `node scripts/fetch-describer.mjs` first");
    assert!(!status.is_installed && !status.is_downloading);
    assert_eq!((status.downloaded_bytes, status.problem), (0, None));
    let photo = site.folder.join("photo.png");
    image::RgbImage::from_pixel(1500, 900, image::Rgb([20, 90, 200])).save(&photo).unwrap();
    assert_eq!(describer.describe(&photo, &Facts::default(), "fr"), Err(Problem::DescriberMissing));

    // The program itself says that there is no model.
    fs::create_dir_all(site.model()).unwrap();
    let picture = Picture::of(open_upright(&photo).unwrap(), &site.model()).unwrap();
    assert_eq!(image::image_dimensions(&picture.0).unwrap().0, LONGEST_SIDE);
    let question = facts(&["Léo"], None).question("fr", &[]);
    let engine = describer.engine.as_ref().unwrap();
    let refused = engine.ask(&site.model(), &question, &|| false).unwrap_err();
    assert!(refused.contains("exit"), "{refused}");

    let started = Instant::now();
    assert_eq!(engine.ask(&site.model(), &question, &|| true), Ok(None));
    assert!(started.elapsed() < Duration::from_secs(5));
    drop(picture);
    assert!(!site.model().join(PICTURE).exists());
    assert_eq!(describer.remove(), Ok(()));
    assert!(!site.model().exists());
}
