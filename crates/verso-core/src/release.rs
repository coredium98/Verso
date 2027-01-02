//! Whether GitHub has a newer version of Verso that this computer can install.

use serde::{Deserialize, Serialize};
use std::process::Command;

const RELEASES_PAGE: &str = "https://github.com/coredium98/Verso/releases";
/// The file that a person opens to install Verso on this system.
const INSTALLER: &str =
    if cfg!(target_os = "macos") { "Verso-macOS-arm64.dmg" } else { "Verso-Windows-x64-setup.exe" };

/// The file that replaces the app that is installed.
const UPDATE: &str = if cfg!(target_os = "macos") { "Verso-macOS-arm64.zip" } else { INSTALLER };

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
    #[serde(default)]
    size: u64,
    /// `sha256:` and the checksum that GitHub computed. Older releases have none.
    digest: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct NewRelease {
    pub version: String,
    /// The installer itself: one click downloads it.
    pub url: String,
    /// `None` when Verso could not check what it downloads.
    pub update: Option<UpdateFile>,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct UpdateFile {
    pub url: String,
    pub size: u64,
    pub sha256: String,
}

impl File {
    fn checked(&self) -> Option<UpdateFile> {
        let sha256 = self.digest.as_deref()?.strip_prefix("sha256:")?;
        let is_sum = sha256.len() == 64 && sha256.bytes().all(|byte| byte.is_ascii_hexdigit());
        let is_right = is_sum && self.size > 0 && is_from_project(&self.browser_download_url);
        is_right.then(|| UpdateFile {
            url: self.browser_download_url.clone(),
            size: self.size,
            sha256: sha256.to_ascii_lowercase(),
        })
    }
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
        let file = |name: &str| self.release.assets.iter().find(|file| file.name == name);
        let url = Some(file(INSTALLER)?.browser_download_url.clone()).filter(|url| is_from_project(url))?;
        Some(NewRelease { version: version.into(), url, update: file(UPDATE).and_then(File::checked) })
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

    #[test]
    fn an_app_only_replaces_itself_with_a_file_that_it_can_check() {
        let update = |url: &str, digest: serde_json::Value| {
            let installer = serde_json::json!({ "name": INSTALLER, "browser_download_url": address(INSTALLER) });
            let file = serde_json::json!({ "name": UPDATE, "browser_download_url": url, "size": 7, "digest": digest });
            let assets = if UPDATE == INSTALLER { vec![file] } else { vec![installer, file] };
            let release = serde_json::json!({ "tag_name": "v2.0.0", "assets": assets });
            let request = serde_json::json!({ "current": "1.0.0", "release": release });
            serde_json::from_value::<ReleaseRequest>(request).unwrap().newer().and_then(|found| found.update)
        };
        let (url, sum) = (address(UPDATE), "A1".repeat(32));
        let found = update(&url, format!("sha256:{sum}").into()).unwrap();
        assert_eq!((found.url, found.size, found.sha256), (url.clone(), 7, sum.to_lowercase()));
        for digest in [serde_json::Value::Null, "sha256:12".into(), format!("sha512:{sum}").into()] {
            assert_eq!(update(&url, digest), None);
        }
        assert_eq!(update("https://example.com/verso.zip", format!("sha256:{sum}").into()), None);
    }
}
