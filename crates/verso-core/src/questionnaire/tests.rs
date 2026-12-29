use super::*;

fn region(x: f64) -> FaceRegion {
    FaceRegion {
        id: format!("face {x}"),
        name: String::new(),
        x,
        y: 0.2,
        width: 0.1,
        height: 0.2,
        source: "test".into(),
    }
}

fn sheet(language: &str, face_count: usize) -> Sheet {
    let picture = image::RgbImage::from_pixel(120, 80, image::Rgb([90, 120, 150]));
    let mut jpeg = std::io::Cursor::new(Vec::new());
    picture.write_to(&mut jpeg, image::ImageFormat::Jpeg).unwrap();
    let photo = |known: &[&str]| SheetPhoto {
        picture: Picture { jpeg: jpeg.get_ref().clone(), width: 120, height: 80 },
        faces: (0..face_count).map(|index| region(index as f64 / 40.0)).collect(),
        known_people: known.iter().map(|name| name.to_string()).collect(),
    };
    let photos = vec![photo(&["Zoé <b>", "Луиза"]), photo(&[])];
    Sheet { labels: Labels::of(language), code: "K7Q2".into(), photos }
}

#[test]
fn reads_the_text_of_the_page_inside_an_email_and_in_both_languages() {
    let text = "Allo !\nVoici : tout ce que je sais.\n\n\
        > C'est qui ?\n> Réponses de : Tante Zoé\n>\n> Photo 1\n> Visage 2 : Paul Côté\n\
        > Quand : été 1962\n> Histoire : Le lac: gelé.\n>     Quand : on patinait.\n\
        > Photo 2\n> Where: Percé\n> Other people:   Léo, Anne\n>\n> Code : k7q2\n\nZoé\nPhoto prise par moi";
    let answers = Answers::from_text(text);
    assert_eq!((answers.code.as_str(), answers.from.as_str()), ("K7Q2", "Tante Zoé"));
    let first = &answers.photos[&1];
    assert_eq!(first.faces.iter().collect::<Vec<_>>(), [(&2, &"Paul Côté".to_string())]);
    assert_eq!(first.when, "été 1962");
    assert_eq!(first.story, "Le lac: gelé.\nQuand : on patinait.");
    let second = PhotoAnswer {
        place: "Percé".into(),
        others: "Léo, Anne".into(),
        ..PhotoAnswer::default()
    };
    assert_eq!(answers.photos[&2], second);
    assert!(Answers::from_text("Bonjour\nPhoto 1\nCode : K7Q2").is_empty());
}

#[test]
fn the_page_is_complete_and_shows_names_as_text() {
    for language in ["fr", "en"] {
        let page = sheet(language, 3).page();
        assert!(!page.contains("{{"));
        assert!(page.contains("Zoé &lt;b&gt;, Луиза"));
        assert_eq!(page.matches("class=\"face\"").count(), 6);
        // The position of a face is its center.
        assert!(page.contains(".face { position: absolute; transform: translate(-50%, -50%);"));
        assert_eq!(page.matches("data-label=\"").count(), 1 + 2 * (3 + 4));
        assert!(!page.contains("http:") && !page.contains("https:"));
    }
}

#[test]
fn a_filled_pdf_gives_its_answers_back() {
    use lopdf::{text_string, Document, Object};
    for face_count in [0, 1, MAX_FACES] {
        let bytes = sheet("fr", face_count).pdf().unwrap();
        let empty = Answers::read(&bytes);
        assert_eq!((empty.code.as_str(), empty.is_empty()), ("K7Q2", true));

        let mut filled = Document::load_mem(&bytes).unwrap();
        assert_eq!(filled.get_pages().len(), 2);
        for object in filled.objects.values_mut() {
            let Object::Dictionary(field) = object else { continue };
            let name = field.get(b"T").ok().and_then(|name| lopdf::decode_text_string(name).ok());
            let value = match name.as_deref() {
                Some("from") => "Zoé",
                Some("photo2-story") => "Une ligne\rune autre — « œuf »",
                Some("photo2-face1") => "Луиза",
                _ => continue,
            };
            field.set("V", text_string(value));
        }
        let mut saved = Vec::new();
        filled.save_to(&mut saved).unwrap();
        let answers = Answers::read(&saved);
        assert_eq!(answers.from, "Zoé");
        assert_eq!(answers.photos.keys().collect::<Vec<_>>(), [&2]);
        assert_eq!(answers.photos[&2].story, "Une ligne\nune autre — « œuf »");
        assert_eq!(answers.photos[&2].faces.len(), face_count.min(1));
    }
    assert!(Answers::read(b"%PDF-1.7 broken").is_empty());
}

#[test]
fn codes_are_short_and_never_repeat() {
    let all = Questionnaires::new(None);
    let code = all.new_code(1_800_000_000_000);
    assert_eq!(code.len(), 9);
    let made = Questionnaire { code: code.clone(), created_at: String::new(), photos: Vec::new() };
    all.add(made).unwrap();
    assert_ne!(all.new_code(1_800_000_000_000), code);
}
