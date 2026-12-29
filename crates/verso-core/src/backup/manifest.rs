//! What the backup knows about its copies. It stays with them, on their disk.

use super::Source;
use crate::naming::name_key;
use crate::safe_file::free_path;
use crate::state_store::StateStore;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

pub const FILE_NAME: &str = "Verso-Backup.json";
const SETTINGS_NAME: &str = "Verso-Settings";

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Manifest {
    /// The folder for earlier versions, named in the language of the first run.
    pub archive_name: String,
    pub folders: Vec<KeptFolder>,
    /// The file with the settings of each computer, by owner.
    pub settings: BTreeMap<String, String>,
    /// By path in the backup, with `/` on every system.
    pub files: BTreeMap<String, Copy>,
}

/// The place of a watched folder in the backup.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KeptFolder {
    pub id: String,
    pub owner: String,
    pub source: PathBuf,
    pub name: String,
}

/// The original when it was copied. The dates of the copy are not compared: some disks round them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Copy {
    pub size: u64,
    pub modified_ns: i128,
    pub sha256: String,
}

/// True when this computer already made copies there.
pub fn belongs_to(root: &Path, owner: &str) -> bool {
    let manifest: Option<Manifest> = StateStore::new(root.join(FILE_NAME)).load();
    manifest.is_some_and(|manifest| manifest.folders.iter().any(|kept| kept.owner == owner))
}

/// The list is on a disk that others can change: it never leads to another file.
fn is_settings_name(name: &str) -> bool {
    name.starts_with(SETTINGS_NAME) && name.ends_with(".json") && !name.contains(['/', '\\'])
}

/// The files with settings, whoever wrote them.
pub fn settings_files(root: &Path) -> Vec<PathBuf> {
    let entries = fs::read_dir(root).into_iter().flatten().flatten().map(|entry| entry.path());
    let name = |path: &PathBuf| path.file_name().unwrap_or_default().to_string_lossy().into_owned();
    let mut files: Vec<PathBuf> = entries.filter(|path| is_settings_name(&name(path))).collect();
    files.sort_unstable();
    files
}

impl Manifest {
    /// Where the settings of this computer go. Those of another one stay: a new computer that
    /// continues the backup still needs the albums of the old one.
    pub fn settings_file(&mut self, owner: &str, root: &Path) -> PathBuf {
        let known = self.settings.get(owner).filter(|name| is_settings_name(name));
        let name = known.cloned().unwrap_or_else(|| {
            // Versions before 1.28 did not say whose file it is.
            let is_alone = self.settings.is_empty()
                && self.folders.iter().all(|kept| kept.owner == owner);
            if is_alone {
                return format!("{SETTINGS_NAME}.json");
            }
            let free = free_path(root, SETTINGS_NAME, "json");
            free.file_name().unwrap_or_default().to_string_lossy().into_owned()
        });
        self.settings.insert(owner.to_string(), name.clone());
        root.join(name)
    }

    /// Where a watched folder goes. A folder that was removed from Verso and added again finds its
    /// copies. Two folders with the same name, or two computers, never share a place.
    pub fn name_for(&mut self, source: &Source, owner: &str, root: &Path) -> String {
        let same_id = self.folders.iter().position(|kept| kept.id == source.id);
        let known = same_id.or_else(|| {
            let is_same = |kept: &KeptFolder| kept.owner == owner && kept.source == source.folder;
            self.folders.iter().position(is_same)
        });
        if let Some(kept) = known.map(|index| &mut self.folders[index]) {
            kept.id.clone_from(&source.id);
            kept.source.clone_from(&source.folder);
            return kept.name.clone();
        }
        let own = source.folder.file_name().map(|name| name.to_string_lossy().into_owned());
        // The root of a disk has no name.
        let own = own.unwrap_or_else(|| "Photos".to_string());
        let is_taken = |name: &str| {
            let is_same = |other: &str| name_key(other) == name_key(name);
            is_same(&self.archive_name)
                || self.folders.iter().any(|kept| is_same(&kept.name))
                || root.join(name).symlink_metadata().is_ok()
        };
        let mut name = own.clone();
        let mut number = 2;
        while is_taken(&name) {
            name = format!("{own} ({number})");
            number += 1;
        }
        self.folders.push(KeptFolder {
            id: source.id.clone(),
            owner: owner.to_string(),
            source: source.folder.clone(),
            name: name.clone(),
        });
        name
    }
}
