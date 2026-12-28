import Foundation
import VersoMetadata

/// UI commands triggered from native macOS Menu Bar or Finder Drag-and-Drop and forwarded to the active workbench window.
struct NativeMenuActionEventDTO: Codable, Sendable {
    let action: String
    let addedRuleID: String?
}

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

enum UndoLatestActionResultDTO {
    case none
    case rename(snapshot: CoreJSON)
    case metadata(ApplyMetadataBatchResultDTO)
}

struct MediaMetadataBatchEventDTO: Codable, Sendable {
    let ruleID: String
    let items: [MediaMetadataSummary]
    let isComplete: Bool
}

struct PlaceSuggestionDTO: Codable, Sendable {
    let id: String
    let label: String
    let city: String
    let state: String
    let country: String
    let sublocation: String?
    let latitude: Double
    let longitude: Double
    let source: String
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
