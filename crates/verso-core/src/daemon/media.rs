//! Lists photos and videos, and changes what they contain.

use super::request::Request;
use super::{MediaBatchListener, MediaMetadataBatchEventDTO, VersoDaemon};
use crate::metadata::{
    collect_folder_media_paths, fast_media_summary, FaceRegion, MediaMetadataDTO,
    MediaMetadataPatch,
};
use crate::metadata_engine::MetadataEdit;
use crate::rules::{answer, unique_id, Answer};
use serde::Deserialize;
use serde_json::json;
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

/// Photos read between two updates of the interface.
const PHOTOS_PER_BATCH: usize = 200;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ApprovedFace {
    file_path: String,
    face_region: FaceRegion,
}

impl VersoDaemon {
    pub(super) fn media_command(
        self: &Arc<Self>,
        command: &str,
        request: Request,
        push_media_batch: MediaBatchListener,
    ) -> Option<Answer> {
        Some(match command {
            "inspectMedia" => {
                let path = PathBuf::from(request.text("filePath"));
                let relative_folder = self.relative_folder_of(&path);
                answer(self.library.read(vec![(path, relative_folder)]).pop())
            }
            "listFolderMedia" => self.list_folder_media(request, push_media_batch),
            "applyMetadataBatch" => self.apply_metadata_batch(request),
            "approveFaceSuggestions" => self.approve_faces(request),
            "rotateMediaLossless" => {
                let paths: Vec<PathBuf> = request.list("filePaths");
                let degrees = request.0.get("degreesClockwise").and_then(|v| v.as_i64());
                let group = request.optional_text("undoGroupID");
                let group = group.unwrap_or_else(|| unique_id("rotate"));
                answer(self.edit_photos(paths.len(), |library| {
                    library.rotate(&paths, degrees.unwrap_or(90), &group)
                }))
            }
            "undoMetadataBatch" => answer(self.undo_metadata()),
            "undoLatestAction" => answer(self.undo_latest_action()),
            _ => return None,
        })
    }

    /// With `fastOnly`, answers at once and sends the details later, in batches.
    fn list_folder_media(
        &self,
        request: Request,
        push_media_batch: MediaBatchListener,
    ) -> Answer {
        let rule_id = request.text("ruleID");
        let subfolder = request.optional_text("relativeSubfolderPath");
        let recursive = request.optional_flag("recursive").unwrap_or(subfolder.is_none());
        let Some(rule) = self.rules.rule(&rule_id) else {
            return Ok(json!([]));
        };
        let root = rule.root();
        let folder = subfolder.map_or_else(|| root.to_path_buf(), |subfolder| root.join(subfolder));
        if !folder.is_dir() {
            return Ok(json!([]));
        }

        let files = collect_folder_media_paths(root, &folder, recursive);
        if !request.flag("fastOnly") {
            return answer(self.library.read(files));
        }
        let mut items: Vec<MediaMetadataDTO> = files
            .into_iter()
            .filter_map(|(path, folder)| fast_media_summary(&path, folder))
            .collect();
        // Without the index, every photo is read again.
        let _ = self.index().recall_metadata(&mut items);
        let unread: Vec<(PathBuf, String)> = items
            .iter()
            .filter(|item| !item.metadata_loaded)
            .map(|item| (PathBuf::from(&item.file_path), item.relative_folder.clone()))
            .collect();
        if unread.is_empty() {
            let items = Vec::new();
            push_media_batch(MediaMetadataBatchEventDTO { rule_id, items, is_complete: true });
        } else {
            let library = Arc::clone(&self.library);
            std::thread::spawn(move || {
                let mut batches = unread.chunks(PHOTOS_PER_BATCH).peekable();
                while let Some(batch) = batches.next() {
                    push_media_batch(MediaMetadataBatchEventDTO {
                        rule_id: rule_id.clone(),
                        items: library.read(batch.to_vec()),
                        is_complete: batches.peek().is_none(),
                    });
                }
            });
        }
        answer(items)
    }

    fn apply_metadata_batch(&self, request: Request) -> Answer {
        let patch = request.0.get("patch").cloned().unwrap_or_default();
        let patch: MediaMetadataPatch = serde_json::from_value(patch)
            .map_err(|error| format!("Invalid metadata patch: {error}"))?;
        let paths = request.list("filePaths").into_iter();
        let edits: Vec<MetadataEdit> =
            paths.map(|path| MetadataEdit { path, patch: patch.clone() }).collect();
        answer(self.apply_metadata_edits(&edits, request.optional_text("undoGroupID")))
    }

    /// Writes all the faces approved in the same photo at once.
    fn approve_faces(&self, request: Request) -> Answer {
        let mut by_file: BTreeMap<String, Vec<FaceRegion>> = BTreeMap::new();
        for approved in request.list::<ApprovedFace>("approvals") {
            by_file.entry(approved.file_path).or_default().push(approved.face_region);
        }
        let edits: Vec<MetadataEdit> = by_file
            .into_iter()
            .map(|(path, faces)| MetadataEdit {
                path: PathBuf::from(path),
                patch: MediaMetadataPatch {
                    added_face_regions: Some(faces),
                    ..Default::default()
                },
            })
            .collect();
        answer(self.apply_metadata_edits(&edits, request.optional_text("undoGroupID")))
    }
}
