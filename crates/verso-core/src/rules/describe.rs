//! The sentence that Verso proposes about a photo, and the model that it needs.

use super::{Problem, RuleBook};
use crate::describer::{DescriberStatus, Facts};
use crate::suggestions::completed;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct DescribeRequest {
    file_path: PathBuf,
    /// What the person typed and did not save yet. Empty fields say nothing.
    #[serde(default)]
    people: Vec<String>,
    #[serde(default)]
    place: String,
    #[serde(default)]
    caption: String,
}

#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoDescription {
    /// `None` when Verso has nothing sure enough to propose.
    pub caption: Option<String>,
    /// The caption that the photo already has, with the description after it.
    pub completed_caption: Option<String>,
}

impl RuleBook {
    pub(super) fn describer_status(&self) -> DescriberStatus {
        self.describer.status(&self.language())
    }

    pub(super) fn download_describer(&self) -> DescriberStatus {
        self.describer.start_download();
        self.describer_status()
    }

    pub(super) fn stop_describer_download(&self) -> DescriberStatus {
        self.describer.stop_download();
        self.describer_status()
    }

    pub(super) fn remove_describer(&self) -> Result<DescriberStatus, String> {
        self.describer.remove().map_err(|problem| self.told(&problem))?;
        Ok(self.describer_status())
    }

    pub(super) fn describe_photo(&self, request: DescribeRequest) -> Result<PhotoDescription, String> {
        let Some(photo) = self.library.read(self.with_folders(vec![request.file_path])).pop() else {
            return Ok(PhotoDescription::default());
        };
        let facts = Facts::of(&photo, &request.people, &request.place);
        let described = self.describer.describe(photo.file_path.as_ref(), &facts, &self.language());
        let Some(caption) = described.map_err(|problem| self.told(&problem))? else {
            return Ok(PhotoDescription::default());
        };
        let typed = Some(request.caption).filter(|caption| !caption.trim().is_empty());
        let known = typed.or(photo.caption).unwrap_or_default();
        Ok(PhotoDescription { completed_caption: completed(known.trim(), &caption), caption: Some(caption) })
    }

    pub(super) fn stop_describing(&self) {
        self.describer.stop();
    }

    fn told(&self, problem: &Problem) -> String {
        problem.message(&self.language())
    }
}

/// On Windows, a company can copy the folder of the settings to other computers. The model is too
/// large for it.
pub(super) fn local_folder(folder: PathBuf) -> PathBuf {
    let moved = dirs::config_dir().zip(dirs::data_local_dir()).and_then(|(shared, local)| {
        Some(local.join(folder.strip_prefix(shared).ok()?))
    });
    moved.unwrap_or(folder)
}
