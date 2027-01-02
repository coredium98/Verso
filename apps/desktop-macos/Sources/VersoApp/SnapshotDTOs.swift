import Foundation
import VersoMetadata
import VersoSystem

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
    var updatedItems: [MediaMetadataSummary] = []
}

/// What an action did, for the menu that offers to undo it.
enum ActionLabel: String, Decodable, CaseIterable, Sendable {
    case rename, move, trash, merge, details, rotate
    case createAlbum, renameAlbum, changeAlbumSearch, removeAlbum, addToAlbum, removeFromAlbum
    case stopWatching, lifeYears, answer
}

/// The next step back and the next step forward.
struct ActionSteps: Decodable, Equatable, Sendable {
    var undo: ActionLabel?
    /// When the action to undo was done.
    var undoAt: String?
    var redo: ActionLabel?
}

/// What was undone, or done again.
enum ReplayedAction {
    case nothing
    /// Names, places, albums or watched folders.
    case library(WatchedLibrary?)
    case photos(ApplyMetadataBatchResultDTO)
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

struct AIIndexProgressEventDTO: Sendable, Equatable {
    var isIndexing: Bool
    var isPaused: Bool
    /// The Mac has nothing to spare now. The analysis goes on by itself later.
    var waitsFor: PowerState.Wait?
    var processedCount: Int
    var totalCount: Int
    var currentFilename: String?
}
