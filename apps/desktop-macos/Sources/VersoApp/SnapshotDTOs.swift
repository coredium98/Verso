import Foundation
import VersoMetadata

struct ApplyMetadataBatchPayloadDTO: Codable, Sendable {
    let filePaths: [String]
    let patch: MediaMetadataPatch
    /// Requests that share it are undone together.
    let undoGroupID: String?
}

struct ApplyMetadataBatchResultDTO: Codable, Sendable {
    let updatedCount: Int
    let failedCount: Int
    let firstError: String?
    /// Translated by the interface. `firstError` keeps the technical detail.
    var firstErrorCode: String?
    let canUndoMetadata: Bool
    var updatedItems: [MediaMetadataSummary] = []
}

/// What was undone, or done again.
enum ReplayedActionDTO {
    case none
    case rename(WatchedLibrary?)
    case metadata(ApplyMetadataBatchResultDTO)
}

struct MediaMetadataBatchEventDTO: Codable, Sendable {
    let ruleID: String
    let items: [MediaMetadataSummary]
    let isComplete: Bool
}

struct FaceApprovalItemDTO: Codable, Sendable {
    let filePath: String
    let faceRegion: FaceRegion
}

struct ApproveFaceSuggestionsPayloadDTO: Codable, Sendable {
    let approvals: [FaceApprovalItemDTO]
    let undoGroupID: String?
}

struct AIIndexProgressEventDTO: Codable, Sendable, Equatable {
    var isIndexing: Bool
    var isPaused: Bool
    var processedCount: Int
    var totalCount: Int
    var currentFilename: String?
}
