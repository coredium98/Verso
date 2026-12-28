//! Reasons why a photo could not be edited.

use serde::{Deserialize, Serialize};

/// Stable codes. The interface owns the translated text shown for each of them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ErrorCode {
    /// ExifTool is not part of this installation.
    ToolMissing,
    /// ExifTool stopped or refused the request.
    ToolFailed,
    FileMissing,
    FileLocked,
    FileUnreadable,
    /// Another program changed the photo after Verso.
    ChangedElsewhere,
    /// The file system refused to write.
    WriteFailed,
    /// The values read back differ from the requested ones.
    VerificationFailed,
    RotationUnsupported,
    InvalidValue,
    /// The undo history could not be saved, so nothing was changed.
    HistoryUnavailable,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct EditError {
    pub code: ErrorCode,
    /// Technical detail in English, for logs and support.
    pub detail: String,
}

impl EditError {
    pub fn new(code: ErrorCode, detail: impl Into<String>) -> Self {
        Self {
            code,
            detail: detail.into(),
        }
    }
}
