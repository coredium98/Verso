//! What the local analysis finds in photos: people, dates, scenes and similar photos.

use super::request::Request;
use super::VersoDaemon;
use crate::ai_engine::detect_faces_in_file;
use crate::local_faces::face_model;
use crate::metadata::{fast_media_summary, MediaMetadataDTO};
use crate::photo_index::{analyze_people, analyze_scans, find_similar_photos};
use crate::rules::{answer, Answer};
use serde_json::json;
use std::path::Path;
use std::sync::Arc;

impl VersoDaemon {
    pub(super) fn analysis_command(
        self: &Arc<Self>,
        command: &str,
        request: Request,
    ) -> Option<Answer> {
        Some(match command {
            "detectFaces" => answer(detect_faces_in_file(&request.text("filePath"))),
            "analyzeFolderPeople" => self.analyze_folder_people(request),
            "analyzeFolderScans" => self.analyze_folder_scans(request),
            "findVisuallySimilarPhotos" => self.find_similar(request),
            "dismissAISuggestions" => {
                let count = self.index().dismiss(&request.list::<String>("keys"));
                count.map(|count| json!({ "dismissedCount": count }))
            }
            "getAIIndexStats" => self.index_stats(),
            "clearAIIndex" => self.clear_index(),
            "getAIIndexProgress" => answer(self.photo_indexer.progress()),
            "setAIIndexPaused" => {
                let paused = request.flag("paused");
                let progress = self.photo_indexer.set_paused(paused);
                if !paused {
                    self.start_photo_indexing_if_shown();
                }
                answer(progress)
            }
            _ => return None,
        })
    }

    /// The photos of the folder that the interface shows.
    fn requested_photos(&self, request: Request) -> Vec<MediaMetadataDTO> {
        let subfolder = request.optional_text("relativeSubfolderPath");
        self.inspect_rule(&request.text("ruleID"), subfolder.as_deref())
    }

    fn analyze_folder_people(&self, request: Request) -> Answer {
        let photos = self.requested_photos(request);
        if request.flag("forceIndex") {
            self.photo_indexer.analyze_now(&photos)?;
        }
        // People named anywhere in the watched folder are recognized in its subfolders.
        let gallery = match request.optional_text("relativeSubfolderPath") {
            Some(_) => self.inspect_rule(&request.text("ruleID"), None),
            None => Vec::new(),
        };
        answer(analyze_people(self.index(), &photos, &gallery, face_model().id)?)
    }

    fn analyze_folder_scans(&self, request: Request) -> Answer {
        let photos = self.requested_photos(request);
        if request.flag("forceIndex") {
            self.photo_indexer.analyze_now(&photos)?;
        }
        answer(analyze_scans(self.index(), &photos)?)
    }

    fn find_similar(&self, request: Request) -> Answer {
        let anchor = request.text("anchorFilePath");
        let photos = self.requested_photos(request);
        let max_results = request.number("maxResults").unwrap_or(24) as usize;
        let min_similarity = request.number("minSimilarityPct").unwrap_or(74) as i32;
        let anchor_photo = fast_media_summary(Path::new(&anchor), String::new());
        self.photo_indexer.analyze_now(anchor_photo.as_slice())?;
        answer(find_similar_photos(self.index(), &anchor, &photos, max_results, min_similarity)?)
    }

    fn clear_index(self: &Arc<Self>) -> Answer {
        self.photo_indexer.clear()?;
        let stats = self.index_stats();
        self.start_photo_indexing_if_shown();
        stats
    }

    fn index_stats(&self) -> Answer {
        let model = face_model();
        let mut stats = answer(self.index().stats(model.id)?)?;
        stats["ownFaceModel"] = json!(model.own_file);
        Ok(stats)
    }
}
