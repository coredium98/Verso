//! The questionnaire as one web page, which works without a connection and sends nothing by itself.

use super::{Answers, Labels, Sheet, SheetPhoto};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use serde_json::{json, Value};
use std::fmt::Write;

const TEMPLATE: &str = include_str!("page.html");
/// What comes before the words of the page, in the template.
const WORDS: &str = "<script type=\"application/json\" id=\"words\">";

pub fn write(sheet: &Sheet) -> String {
    let labels = sheet.labels;
    let photos: String =
        sheet.photos.iter().enumerate().map(|(index, photo)| section(index + 1, photo, labels)).collect();
    let words = json!({
        "title": labels.title,
        "code": sheet.code,
        "codeLabel": labels.code,
        "key": sheet.key,
        "keyLabel": labels.key,
        "colon": labels.colon,
        "fileName": format!("{} - {}.txt", labels.file_name, sheet.code),
        "copied": labels.copied,
        "saved": labels.saved,
    });
    // Inside a script, only this character could end it.
    let words = words.to_string().replace('<', "\\u003c");
    let mut page = String::with_capacity(TEMPLATE.len() + photos.len());
    let mut rest = TEMPLATE;
    while let Some((before, after)) = rest.split_once("{{") {
        let (name, after) = after.split_once("}}").unwrap_or((after, ""));
        page.push_str(before);
        match name {
            "photos" => page.push_str(&photos),
            "words" => page.push_str(&words),
            _ => page.push_str(&escape(word(labels, name))),
        }
        rest = after;
    }
    page.push_str(rest);
    page
}

/// The code and the key of a page that Verso made. The answers are not in it: a browser keeps them.
pub fn read(text: &str) -> Option<Answers> {
    let (_, words) = text.split_once(WORDS)?;
    let words: Value = serde_json::from_str(words.split_once("</script>")?.0).ok()?;
    let word = |name: &str| words[name].as_str().unwrap_or_default().to_string();
    Some(Answers { code: word("code"), key: word("key"), ..Answers::default() })
}

fn word(labels: &Labels, name: &str) -> &'static str {
    match name {
        "language" => labels.language,
        "title" => labels.title,
        "intro" => labels.intro,
        "how" => labels.how_on_page,
        "needsBrowser" => labels.needs_browser,
        "from" => labels.from,
        "save" => labels.save,
        "send" => labels.send,
        "copy" => labels.copy,
        _ => "",
    }
}

fn section(number: usize, photo: &SheetPhoto, labels: &Labels) -> String {
    let title = format!("{} {number}", labels.photo);
    let mut html = format!(
        "<section data-photo=\"{title}\">\n<h2>{title}</h2>\n<figure><img alt=\"{title}\" width=\"{}\" height=\"{}\" style=\"height:auto\" src=\"data:image/jpeg;base64,{}\">",
        photo.picture.width,
        photo.picture.height,
        STANDARD.encode(&photo.picture.jpeg)
    );
    for (index, face) in photo.faces.iter().enumerate() {
        let face_number = index + 1;
        let _ = write!(
            html,
            "<button type=\"button\" class=\"face\" data-field=\"p{number}f{face_number}\" aria-label=\"{} {face_number}\" style=\"left:{:.2}%;top:{:.2}%;width:{:.2}%;height:{:.2}%\"><span>{face_number}</span></button>",
            labels.face,
            face.x * 100.0,
            face.y * 100.0,
            face.width * 100.0,
            face.height * 100.0
        );
    }
    html.push_str("</figure>\n");
    if !photo.known_people.is_empty() {
        let names = escape(&photo.known_people.join(", "));
        let _ = writeln!(html, "<p class=\"quiet\">{}{} {names}</p>", labels.already_named, labels.colon);
    }
    html.push_str("<div class=\"pair\">\n");
    for face in 1..=photo.faces.len() {
        let label = format!("{} {face}", labels.face);
        let _ = writeln!(
            html,
            "<label>{label}<input id=\"p{number}f{face}\" data-label=\"{label}\" autocomplete=\"off\"></label>"
        );
    }
    let _ = writeln!(
        html,
        "</div>\n<label>{0}<input data-label=\"{0}\" autocomplete=\"off\"></label>\n<div class=\"pair\"><label>{1}<input data-label=\"{1}\" placeholder=\"{2}\" autocomplete=\"off\"></label>\n<label>{3}<input data-label=\"{3}\" autocomplete=\"off\"></label></div>\n<label>{4}<textarea data-label=\"{4}\" rows=\"3\"></textarea></label>\n</section>",
        labels.others, labels.when, labels.when_example, labels.place, labels.story
    );
    html
}

fn escape(text: &str) -> String {
    let mut escaped = String::with_capacity(text.len());
    for letter in text.chars() {
        match letter {
            '&' => escaped.push_str("&amp;"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '"' => escaped.push_str("&quot;"),
            other => escaped.push(other),
        }
    }
    escaped
}
