//! The pages that welcome someone, and what is new after an update. Both apps show the same ones.
//!
//! The texts are in `introduction.json`. A version is only there when it brings something to see.

use crate::release::numbers;
use serde::{Deserialize, Serialize};

/// What an eye reads at once. The latest come first, and the others stay in the changelog.
const MOST_NEWS: usize = 4;

#[derive(Debug, Deserialize)]
struct Words {
    en: String,
    fr: String,
}

impl Words {
    fn in_language(&self, language: &str) -> String {
        if language == "en" { &self.en } else { &self.fr }.clone()
    }
}

#[derive(Debug, Deserialize)]
struct WrittenItem {
    symbol: String,
    title: Words,
    text: Words,
}

#[derive(Debug, Deserialize)]
struct WrittenPage {
    title: Words,
    note: Words,
    items: Vec<WrittenItem>,
}

#[derive(Debug, Deserialize)]
struct Version {
    version: String,
    items: Vec<WrittenItem>,
}

/// Everything that Verso can say. The latest version comes first.
#[derive(Debug, Deserialize)]
struct Written {
    welcome: Vec<WrittenPage>,
    news: Vec<Version>,
}

impl Written {
    fn read() -> Self {
        serde_json::from_str(include_str!("introduction.json")).expect("the pages are checked by a test")
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Welcome,
    News,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Item {
    /// The name of an icon, the same one on both systems.
    pub symbol: String,
    pub title: String,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Page {
    pub title: String,
    pub note: String,
    pub items: Vec<Item>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Introduction {
    pub kind: Kind,
    pub pages: Vec<Page>,
}

fn items<'a>(written: impl Iterator<Item = &'a WrittenItem>, language: &str) -> Vec<Item> {
    let item = |item: &WrittenItem| Item {
        symbol: item.symbol.clone(),
        title: item.title.in_language(language),
        text: item.text.in_language(language),
    };
    written.map(item).collect()
}

/// The pages for someone who opens Verso for the first time.
pub fn welcome(language: &str) -> Introduction {
    let page = |page: &WrittenPage| Page {
        title: page.title.in_language(language),
        note: page.note.in_language(language),
        items: items(page.items.iter(), language),
    };
    Introduction { kind: Kind::Welcome, pages: Written::read().welcome.iter().map(page).collect() }
}

/// What came after the version `seen`, up to `current`. Nothing when there is nothing to see.
pub fn news(seen: Option<&str>, current: &str, language: &str) -> Option<Introduction> {
    news_of(&Written::read().news, seen, current, language)
}

fn news_of(versions: &[Version], seen: Option<&str>, current: &str, language: &str) -> Option<Introduction> {
    let (seen, latest) = (seen.and_then(numbers), numbers(current)?);
    let is_new = |version: &&Version| {
        numbers(&version.version).is_some_and(|it| it <= latest && Some(it) > seen)
    };
    let found = versions.iter().filter(is_new).flat_map(|version| &version.items).take(MOST_NEWS);
    let items = items(found, language);
    let title = if language == "en" { "What’s New in Verso" } else { "Nouveautés de Verso" };
    let page = Page { title: title.into(), note: format!("Version {current}"), items };
    (!page.items.is_empty()).then(|| Introduction { kind: Kind::News, pages: vec![page] })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn versions(names: &[&str]) -> Vec<Version> {
        let words = |text: &str| Words { en: text.into(), fr: text.into() };
        let item = |name: &str| WrittenItem { symbol: "folder".into(), title: words(name), text: words(name) };
        names.iter().map(|name| Version { version: name.to_string(), items: vec![item(name)] }).collect()
    }

    fn titles(seen: Option<&str>, current: &str) -> Vec<String> {
        let found = news_of(&versions(&["2.0.0", "1.10.0", "1.9.0", "1.8.0", "1.7.0", "1.6.0"]), seen, current, "en");
        found.into_iter().flat_map(|found| found.pages).flat_map(|page| page.items).map(|item| item.title).collect()
    }

    #[test]
    fn the_news_are_those_that_the_person_has_not_seen() {
        assert_eq!(titles(Some("1.8.0"), "1.10.3"), ["1.10.0", "1.9.0"]);
        // A correction has nothing to show, and neither does a version that is not installed.
        assert_eq!(titles(Some("1.10.0"), "1.10.1"), [""; 0]);
        assert_eq!(titles(Some("2.0.0"), "1.10.0"), [""; 0]);
        // Someone who comes from long ago only reads the latest ones.
        assert_eq!(titles(None, "1.10.0"), ["1.10.0", "1.9.0", "1.8.0", "1.7.0"]);
    }

    #[test]
    fn every_page_is_short_and_complete_in_both_languages() {
        let written = Written::read();
        assert!(written.welcome.len() <= 3, "People want to begin");
        let versions: Vec<_> = written.news.iter().map(|news| numbers(&news.version).unwrap()).collect();
        assert!(versions.is_sorted_by(|a, b| a > b), "The latest comes first");
        assert!(versions[0] <= numbers(env!("CARGO_PKG_VERSION")).unwrap(), "This version is not out yet");
        let items = written.welcome.iter().map(|page| &page.items).chain(written.news.iter().map(|news| &news.items));
        for items in items {
            assert!((1..=MOST_NEWS).contains(&items.len()));
            for item in items {
                for (words, most) in [(&item.title, 45), (&item.text, 115)] {
                    for text in [&words.en, &words.fr] {
                        assert!((1..=most).contains(&text.chars().count()), "{text}");
                    }
                }
            }
        }
    }
}
