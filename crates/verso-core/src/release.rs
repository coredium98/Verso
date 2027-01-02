//! Whether GitHub has a newer version of Verso that this computer can install.

use serde::{Deserialize, Serialize};
use std::process::Command;

const RELEASES_PAGE: &str = "https://github.com/coredium98/Verso/releases";
/// The file that a person opens to install Verso on this system.
const INSTALLER: &str =
    if cfg!(target_os = "macos") { "Verso-macOS-arm64.dmg" } else { "Verso-Windows-x64-setup.exe" };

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
    assets: Vec<File>,
}

#[derive(Debug, Deserialize)]
struct File {
    name: String,
    browser_download_url: String,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct NewRelease {
    pub version: String,
    /// The installer itself: one click downloads it.
    pub url: String,
}

impl ReleaseRequest {
    /// `None` when the version that runs is the latest one, or while the installer of the next one is
    /// not there yet.
    pub fn newer(self) -> Option<NewRelease> {
        let tag = self.release.tag_name?;
        let version = tag.trim().trim_start_matches(['v', 'V']);
        if numbers(version)? <= numbers(&self.current)? {
            return None;
        }
        let installer = self.release.assets.into_iter().find(|file| file.name == INSTALLER)?;
        let url = Some(installer.browser_download_url).filter(|url| is_from_project(url))?;
        Some(NewRelease { version: version.into(), url })
    }
}

fn is_from_project(url: &str) -> bool {
    url.strip_prefix(RELEASES_PAGE).is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
}

/// Opens a page or a file of the releases in the browser of the person. Nothing else can be opened.
pub fn open_in_browser(url: &str) {
    if is_from_project(url) {
        let program = if cfg!(windows) { "explorer.exe" } else { "open" };
        let _ = Command::new(program).arg(url).spawn();
    }
}

/// `1.50` is the same version as `1.50.0`. What follows a hyphen does not count.
pub(crate) fn numbers(version: &str) -> Option<[u32; 3]> {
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

    fn address(name: &str) -> String {
        format!("{RELEASES_PAGE}/download/v2.0.0/{name}")
    }

    fn read(current: &str, tag: &str, files: &[(&str, &str)]) -> Option<NewRelease> {
        let assets = files.iter().map(|(name, url)| {
            serde_json::json!({ "name": name, "browser_download_url": url, "size": 1 })
        });
        let release = serde_json::json!({ "tag_name": tag, "assets": assets.collect::<Vec<_>>() });
        let request = serde_json::json!({ "current": current, "release": release });
        serde_json::from_value::<ReleaseRequest>(request).unwrap().newer()
    }

    #[test]
    fn finds_a_newer_version() {
        let newer = |current: &str, tag: &str| {
            read(current, tag, &[(INSTALLER, &address(INSTALLER))]).map(|release| release.version)
        };
        assert_eq!(newer("1.9.0", "v1.10.0").as_deref(), Some("1.10.0"));
        assert_eq!(newer("1.50", "2.0-beta.1").as_deref(), Some("2.0-beta.1"));
        for tag in ["v1.50.0", "1.49.9", "nightly", ""] {
            assert_eq!(newer("1.50", tag), None, "{tag}");
        }
    }

    #[test]
    fn a_version_is_announced_once_this_computer_can_install_it() {
        let (sums, url) = (address("SHA256SUMS-macos.txt"), address(INSTALLER));
        let found = read("1.0.0", "v2.0.0", &[("SHA256SUMS-macos.txt", &sums), (INSTALLER, &url)]);
        assert_eq!(found.unwrap().url, url);
        // The files arrive some minutes after the release.
        assert_eq!(read("1.0.0", "v2.0.0", &[]), None);
        assert_eq!(read("1.0.0", "v2.0.0", &[("SHA256SUMS-macos.txt", &sums)]), None);
        for other in ["https://example.com/verso", "https://github.com/coredium98/Verso/releases.evil"] {
            assert_eq!(read("1.0.0", "v2.0.0", &[(INSTALLER, other)]), None, "{other}");
        }
    }
}
