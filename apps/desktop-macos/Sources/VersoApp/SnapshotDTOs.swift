import Foundation
import VersoMetadata

/// What a person chose in the menus, the toolbar or the sidebar. The interface runs it.
struct NativeMenuAction: Encodable, Sendable {
    enum Kind: String, Encodable {
        case toggleInspector
        case quickLookSelected
        case photoAction
        /// `value` is a number of stars.
        case ratePhotos
        /// Every photo on the screen, in its order.
        case showPhotos
        /// The chosen ones.
        case selectPhotos
        case openPhotosWith
        case focusSubfolderSearch
        case newSubfolder
        case undoLatestAction
        case checkForUpdates
        case selectTab
        case folderAdded
        case folderAction
        case selectFolder
    }

    let action: Kind
    var ruleID: String?
    var relativePath: String?
    var value: String?
    var request: Int?
    var paths: [String]?

    init(
        _ action: Kind,
        ruleID: String? = nil,
        relativePath: String? = nil,
        value: String? = nil,
        request: Int? = nil,
        paths: [String]? = nil
    ) {
        self.action = action
        self.ruleID = ruleID
        self.relativePath = relativePath
        self.value = value
        self.request = request
        self.paths = paths
    }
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
