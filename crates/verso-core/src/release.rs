//! Whether GitHub has a newer version of Verso.

use serde::{Deserialize, Serialize};

const RELEASES_PAGE: &str = "https://github.com/coredium98/Verso/releases";

#[derive(Debug, Deserialize)]
pub struct ReleaseRequest {
    /// The version that runs.
    current: String,
    /// What GitHub answers about the latest release.
    release: LatestRelease,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct LatestRelease {
    tag_name: Option<String>,
    html_url: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct NewRelease {
    pub version: String,
    pub url: String,
}

impl ReleaseRequest {
    /// `None` when the version that runs is the latest one.
    pub fn newer(self) -> Option<NewRelease> {
        let tag = self.release.tag_name?;
        let version = tag.trim().trim_start_matches(['v', 'V']);
        if numbers(version)? <= numbers(&self.current)? {
            return None;
        }
        // The address is opened in the browser of the person: only a page of this project.
        let url = self.release.html_url.filter(|url| url.starts_with(RELEASES_PAGE));
        Some(NewRelease { version: version.into(), url: url.unwrap_or_else(|| RELEASES_PAGE.into()) })
    }
}

/// `1.50` is the same version as `1.50.0`. What follows a hyphen does not count.
fn numbers(version: &str) -> Option<[u32; 3]> {
    let parts: Vec<_> = version.trim().split('-').next()?.split('.').collect();
    let mut numbers = [0; 3];
    if !(2..=3).contains(&parts.len()) {
        return None;
    }
    for (number, part) in numbers.iter_mut().zip(parts) {
        *number = part.parse().ok()?;
    }
    Some(numbers)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn newer(current: &str, tag: &str) -> Option<String> {
        let release = LatestRelease { tag_name: Some(tag.into()), html_url: None };
        ReleaseRequest { current: current.into(), release }.newer().map(|release| release.version)
    }

    #[test]
    fn finds_a_newer_version() {
        assert_eq!(newer("1.9.0", "v1.10.0").as_deref(), Some("1.10.0"));
        assert_eq!(newer("1.50", "2.0-beta.1").as_deref(), Some("2.0-beta.1"));
        for tag in ["v1.50.0", "1.49.9", "nightly", ""] {
            assert_eq!(newer("1.50", tag), None, "{tag}");
        }
    }

    #[test]
    fn only_opens_a_page_of_the_project() {
        let found = |url: &str| {
            let release = LatestRelease { tag_name: Some("2.0.0".into()), html_url: Some(url.into()) };
            ReleaseRequest { current: "1.0.0".into(), release }.newer().unwrap().url
        };
        let page = format!("{RELEASES_PAGE}/tag/v2.0.0");
        assert_eq!(found(&page), page);
        assert_eq!(found("https://example.com/verso"), RELEASES_PAGE);
    }
}
